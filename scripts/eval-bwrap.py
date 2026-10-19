#!/usr/bin/python3
"""Per-run supervisor: sibling Bubblewrap jobs, bounded RPC, pinned descriptor handoff.

Never installed as /usr/bin/bwrap. The SDK explicitly pins this transport's digest.
The server alone invokes the real system Bubblewrap, with the same mandatory base
isolation. This avoids nesting user namespaces inside an AppArmor bwrap child.
"""
import array
import base64
import fcntl
import json
import os
from pathlib import Path
import select
import signal
import socket
import stat
import struct
import subprocess
import sys
import threading
import time

MAX_FRAME = 4_194_304
MAX_TMPFS_BYTES = 16_777_216


def exact(connection, count):
    result = bytearray()
    while len(result) < count:
        block = connection.recv(count - len(result))
        if not block:
            raise ValueError('Incomplete supervisor frame')
        result.extend(block)
    return bytes(result)


def frame(connection, value):
    body = json.dumps(value, separators=(',', ':')).encode()
    if len(body) > MAX_FRAME:
        raise ValueError('Supervisor response budget exceeded')
    connection.sendall(struct.pack('!I', len(body)) + body)


def client():
    args = sys.argv[1:]
    numbers = [int(args[index + 1]) for index, value in enumerate(args[:-1]) if value in ('--bind-fd', '--ro-bind-fd')]
    if len(numbers) > 128 or len(numbers) != len(set(numbers)):
        # One pinned file may be mounted at multiple aliases.
        numbers = list(dict.fromkeys(numbers))
    if len(numbers) > 128:
        raise ValueError('Supervisor descriptor budget exceeded')
    stdin = sys.stdin.buffer.read(1_048_577)
    if len(stdin) > 1_048_576:
        raise ValueError('Supervisor input budget exceeded')
    body = json.dumps({'argv': args, 'fdNumbers': numbers, 'stdin': base64.b64encode(stdin).decode()}, separators=(',', ':')).encode()
    if len(body) > MAX_FRAME:
        raise ValueError('Supervisor request budget exceeded')
    with socket.socket(socket.AF_UNIX, socket.SOCK_STREAM) as connection:
        connection.settimeout(20)
        connection.connect('/work/broker.sock')
        ancillary = [(socket.SOL_SOCKET, socket.SCM_RIGHTS, array.array('i', numbers))] if numbers else []
        packet = struct.pack('!I', len(body)) + body
        sent = connection.sendmsg([packet], ancillary)
        connection.sendall(packet[sent:])
        count = struct.unpack('!I', exact(connection, 4))[0]
        if count > MAX_FRAME:
            raise ValueError('Supervisor response budget exceeded')
        result = json.loads(exact(connection, count))
    sys.stdout.buffer.write(base64.b64decode(result['stdout'], validate=True))
    sys.stderr.buffer.write(base64.b64decode(result['stderr'], validate=True))
    return result['exitCode']


def server(root, socket_path):
    root = Path(root).resolve(strict=True)
    endpoint = Path(socket_path)
    listener = socket.socket(socket.AF_UNIX, socket.SOCK_STREAM)
    listener.bind(str(endpoint)); os.chmod(endpoint, 0o600); listener.listen(8); listener.settimeout(.1)
    stopping = threading.Event(); lock = threading.Lock(); active = set(); threads = []; jobs = 0

    def owned(source):
        if source == '/usr':
            return '/usr'
        if source.startswith('/work/'):
            mapped = root / source[len('/work/'):]
        elif source.startswith('/tmp/'):
            mapped = root / 'scratch' / source[len('/tmp/'):]
        else:
            raise ValueError('Unowned supervisor mount')
        resolved = mapped.resolve(strict=True)
        if not any(resolved.is_relative_to(root / folder) for folder in ('fixture/workspace', 'scratch')):
            raise ValueError('Supervisor mount escaped owned effect scope')
        return str(resolved)

    def validate(argv, numbers, descriptors):
        if not isinstance(argv, list) or len(argv) > 1024 or any(not isinstance(arg, str) or len(arg) > 131072 or '\0' in arg for arg in argv):
            raise ValueError('Invalid supervisor argv')
        if not isinstance(numbers, list) or len(numbers) != len(descriptors) or len(numbers) != len(set(numbers)):
            raise ValueError('Invalid supervisor descriptor identities')
        mapping = dict(zip(numbers, descriptors)); result = []; index = 0; seen = set(); tmpfs_size = None; tmpfs_seen = False
        noarg = {'--unshare-all', '--unshare-user', '--die-with-parent', '--new-session', '--disable-userns', '--clearenv'}
        single = {'--cap-drop', '--size', '--tmpfs', '--proc', '--dev', '--dir', '--chdir'}
        while index < len(argv):
            arg = argv[index]
            if arg == '--':
                result.extend(argv[index:]); break
            seen.add(arg)
            if arg in noarg:
                result.append(arg); index += 1; continue
            if arg in single:
                value = argv[index + 1]
                if arg == '--cap-drop' and value != 'ALL': raise ValueError('Supervisor requires zero capabilities')
                if arg == '--size':
                    if tmpfs_size is not None or tmpfs_seen or not value.isascii() or not value.isdecimal() or not 1 <= int(value) <= MAX_TMPFS_BYTES:
                        raise ValueError('Supervisor tmpfs budget exceeded')
                    tmpfs_size = int(value)
                if arg == '--tmpfs':
                    if value != '/tmp' or tmpfs_seen or tmpfs_size is None:
                        raise ValueError('Supervisor requires one size-bounded /tmp mount')
                    tmpfs_seen = True
                if arg in ('--proc', '--dev') and value != {'--proc': '/proc', '--dev': '/dev'}[arg]: raise ValueError('Invalid supervisor runtime mount')
                if arg in ('--dir', '--chdir') and not value.startswith('/'): raise ValueError('Invalid supervisor directory')
                result.extend([arg, value]); index += 2; continue
            if arg in ('--setenv', '--symlink'):
                left, right = argv[index + 1:index + 3]
                if arg == '--symlink' and (left, right) not in {('usr/bin', '/bin'), ('usr/sbin', '/sbin'), ('usr/lib', '/lib'), ('usr/lib64', '/lib64')}: raise ValueError('Invalid runtime symlink')
                result.extend([arg, left, right]); index += 3; continue
            if arg in ('--bind', '--ro-bind', '--bind-fd', '--ro-bind-fd'):
                source, destination = argv[index + 1:index + 3]
                if not destination.startswith('/'): raise ValueError('Invalid mount destination')
                if arg.endswith('-fd'):
                    fd = mapping[int(source)]
                    actual = Path(owned(destination))
                    pinned, live = os.fstat(fd), actual.stat()
                    if not actual.is_relative_to(root / 'fixture/workspace') or not stat.S_ISREG(pinned.st_mode) or (pinned.st_dev, pinned.st_ino) != (live.st_dev, live.st_ino): raise ValueError('Unowned pinned descriptor')
                    # Reopen the identical inode in the supervisor's mount namespace.
                    # An SCM_RIGHTS fd retains the worker's mount: /proc/fd path
                    # canonicalization cannot resolve that mount in a sibling sandbox.
                    mode = fcntl.fcntl(fd, fcntl.F_GETFL) & os.O_ACCMODE
                    if mode not in (os.O_RDONLY, os.O_RDWR): raise ValueError('Invalid pinned descriptor access')
                    duplicate = os.open(actual, mode | os.O_NOFOLLOW | os.O_NONBLOCK)
                    descriptors.append(duplicate)
                    reopened, pinned = os.fstat(duplicate), os.fstat(fd)
                    if (reopened.st_dev, reopened.st_ino, reopened.st_size, reopened.st_mtime_ns, reopened.st_ctime_ns) != (pinned.st_dev, pinned.st_ino, pinned.st_size, pinned.st_mtime_ns, pinned.st_ctime_ns): raise ValueError('Pinned descriptor changed during supervisor handoff')
                    source = str(duplicate)
                else:
                    source = owned(source)
                    if source == '/usr' and arg != '--ro-bind': raise ValueError('System runtime must be read-only')
                result.extend([arg, source, destination]); index += 3; continue
            raise ValueError('Unknown supervisor option')
        if not {'--unshare-all', '--die-with-parent', '--new-session', '--clearenv', '--cap-drop', '--size', '--tmpfs'}.issubset(seen) or '--' not in result:
            raise ValueError('Missing mandatory supervisor confinement')
        return result

    def handle(connection):
        descriptors = []; process = None
        try:
            connection.settimeout(5)
            head, ancillary, flags, _address = connection.recvmsg(4, socket.CMSG_SPACE(128 * array.array('i').itemsize))
            for level, kind, data in ancillary:
                if level == socket.SOL_SOCKET and kind == socket.SCM_RIGHTS:
                    batch = array.array('i'); batch.frombytes(data[:len(data) - len(data) % batch.itemsize]); descriptors.extend(batch)
            if flags & socket.MSG_CTRUNC or len(descriptors) > 128: raise ValueError('Truncated supervisor descriptors')
            if len(head) < 4: head += exact(connection, 4 - len(head))
            count = struct.unpack('!I', head)[0]
            if count > MAX_FRAME: raise ValueError('Supervisor request budget exceeded')
            value = json.loads(exact(connection, count))
            if set(value) != {'argv', 'fdNumbers', 'stdin'}: raise ValueError('Invalid supervisor request')
            args = validate(value['argv'], value['fdNumbers'], descriptors)
            stdin = base64.b64decode(value['stdin'], validate=True)
            if len(stdin) > 1048576: raise ValueError('Supervisor input budget exceeded')
            process = subprocess.Popen(['/usr/bin/bwrap', *args], env={}, stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.PIPE, pass_fds=descriptors, start_new_session=True)
            with lock: active.add(process)
            chunks = [bytearray(), bytearray()]; overflow = threading.Event()
            def collect(stream, output):
                while block := stream.read(65536):
                    if len(output) + len(block) > 1048576:
                        overflow.set(); process.kill(); break
                    output.extend(block)
            readers = [threading.Thread(target=collect, args=(stream, output)) for stream, output in zip((process.stdout, process.stderr), chunks)]
            for thread in readers: thread.start()
            def feed():
                try: process.stdin.write(stdin); process.stdin.close()
                except (BrokenPipeError, OSError): pass
            writer = threading.Thread(target=feed); writer.start()
            deadline = time.monotonic() + 15
            while process.poll() is None:
                if stopping.is_set() or time.monotonic() > deadline or overflow.is_set(): process.kill(); break
                readable, _, _ = select.select([connection], [], [], .05)
                if readable and not connection.recv(1, socket.MSG_PEEK): process.kill(); break
            code = process.wait(); writer.join()
            for thread in readers: thread.join()
            frame(connection, {'exitCode': code if code >= 0 else 128 - code, 'stdout': base64.b64encode(chunks[0]).decode(), 'stderr': base64.b64encode(chunks[1]).decode()})
        except Exception:
            try: frame(connection, {'exitCode': 125, 'stdout': '', 'stderr': base64.b64encode(b'Supervised sandbox launch refused\n').decode()})
            except OSError: pass
        finally:
            if process:
                if process.poll() is None: process.kill(); process.wait()
                with lock: active.discard(process)
            for fd in descriptors: os.close(fd)
            connection.close()

    def stop(_signum=None, _frame=None): stopping.set()
    signal.signal(signal.SIGTERM, stop); signal.signal(signal.SIGINT, stop)
    print('ready', flush=True)
    try:
        while not stopping.is_set():
            if select.select([sys.stdin], [], [], 0)[0] and not os.read(sys.stdin.fileno(), 1): break
            try: connection, _address = listener.accept()
            except socket.timeout: continue
            with lock: busy = len(active) >= 8
            if busy or jobs >= 256: connection.close(); continue
            jobs += 1; thread = threading.Thread(target=handle, args=(connection,)); threads.append(thread); thread.start()
    finally:
        stopping.set(); listener.close()
        with lock:
            for process in active:
                if process.poll() is None: process.kill()
        for thread in threads: thread.join()
        print(json.dumps({'jobs': jobs, 'activeAfterDrain': len(active)}), flush=True)


if __name__ == '__main__':
    if len(sys.argv) == 4 and sys.argv[1] == '--serve': server(sys.argv[2], sys.argv[3])
    else: raise SystemExit(client())
