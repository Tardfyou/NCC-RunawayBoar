#!/usr/bin/python3
"""Run bounded, structured Bubblewrap jobs beside the Landlock-confined CLI."""
import array
import base64
import ctypes
import fcntl
import hashlib
import json
import os
import select
import signal
import socket
import stat
import struct
import subprocess
import sys
import threading
import time

MAX_FRAME = 1_500_000
MAX_FDS = 128
MAX_OUTPUT = 1_048_576
MAX_TMPFS = 16_777_216
GIT_COMMANDS = {'fsck', 'rev-parse', 'write-tree', 'commit-tree', 'merge-base', 'ls-tree', 'cat-file', 'diff-tree', 'rev-list'}


def strict_object(pairs):
    result = {}
    for key, value in pairs:
        if key in result:
            raise ValueError('duplicate key')
        result[key] = value
    return result


def decode_json(raw):
    return json.loads(raw, object_pairs_hook=strict_object)


def read_exact(connection, count):
    result = bytearray()
    while len(result) < count:
        block = connection.recv(count - len(result))
        if not block:
            raise ValueError('incomplete frame')
        result.extend(block)
    return bytes(result)


def process_info(pid):
    with open('/proc/%d/stat' % pid, 'r', encoding='ascii') as source:
        raw = source.read(4096)
    end = raw.rfind(')')
    if end < 0:
        raise ValueError('invalid process identity')
    fields = raw[end + 2:].split()
    if len(fields) < 20:
        raise ValueError('incomplete process identity')
    return int(fields[1]), int(fields[19])


def has_registered_ancestor(peer_pid, registered):
    if registered is None:
        return False
    task_pid, task_start = registered
    current = peer_pid
    seen = set()
    for _ in range(128):
        if current in seen or current < 2:
            return False
        seen.add(current)
        parent_pid, start_time = process_info(current)
        if current == task_pid:
            return start_time == task_start
        if parent_pid == current:
            return False
        current = parent_pid
    return False


def send_frame(connection, value):
    body = json.dumps(value, separators=(',', ':')).encode('utf-8')
    if len(body) > MAX_FRAME:
        raise ValueError('frame too large')
    connection.sendall(struct.pack('!I', len(body)) + body)


def client(endpoint):
    if not endpoint.startswith('/') or len(endpoint.encode()) > 100:
        raise ValueError('invalid endpoint')
    raw = sys.stdin.buffer.read(MAX_FRAME + 1)
    if len(raw) > MAX_FRAME:
        raise ValueError('request too large')
    request = decode_json(raw)
    if not isinstance(request, dict):
        raise ValueError('invalid request')
    fd_count = len(request.get('files', [])) if request.get('kind') == 'shell' else 0
    if fd_count > MAX_FDS:
        raise ValueError('descriptor budget exceeded')
    numbers = list(range(3, 3 + fd_count))
    body = json.dumps({'request': request, 'descriptorCount': fd_count}, separators=(',', ':')).encode('utf-8')
    if len(body) > MAX_FRAME:
        raise ValueError('request too large')
    packet = struct.pack('!I', len(body)) + body
    with socket.socket(socket.AF_UNIX, socket.SOCK_STREAM) as connection:
        connection.settimeout(65)
        connection.connect(endpoint)
        ancillary = [(socket.SOL_SOCKET, socket.SCM_RIGHTS, array.array('i', numbers))] if numbers else []
        sent = connection.sendmsg([packet], ancillary)
        if sent < len(packet):
            connection.sendall(packet[sent:])
        count = struct.unpack('!I', read_exact(connection, 4))[0]
        if count > MAX_FRAME:
            raise ValueError('response too large')
        result = decode_json(read_exact(connection, count))
    sys.stdout.write(json.dumps(result, separators=(',', ':')))
    return 0 if result.get('ok') else 125


def is_within(path, roots):
    for root in roots:
        try:
            if os.path.commonpath((path, root)) == root:
                return True
        except ValueError:
            pass
    return False


def canonical_roots(values):
    if not isinstance(values, list) or len(values) > 256:
        raise ValueError('invalid roots')
    roots = []
    for value in values:
        if not isinstance(value, str) or not value.startswith('/') or len(value) > 4096:
            raise ValueError('invalid root')
        resolved = os.path.realpath(value, strict=True)
        info = os.stat(resolved, follow_symlinks=False)
        if resolved != value or not stat.S_ISDIR(info.st_mode):
            raise ValueError('noncanonical root')
        roots.append(resolved)
    return sorted(set(roots))


def validate_config(config, endpoint):
    keys = {'scratchRoot', 'readRoots', 'writeRoots', 'targetRoots', 'bwrapPath', 'bwrapSha256', 'requireTaskAttestation'}
    if not isinstance(config, dict) or set(config) != keys:
        raise ValueError('invalid config')
    if type(config['requireTaskAttestation']) is not bool:
        raise ValueError('invalid task attestation policy')
    scratch = config['scratchRoot']
    if not isinstance(scratch, str) or os.path.realpath(scratch, strict=True) != scratch:
        raise ValueError('invalid scratch root')
    scratch_stat = os.stat(scratch, follow_symlinks=False)
    if not stat.S_ISDIR(scratch_stat.st_mode) or scratch_stat.st_uid != os.getuid() or stat.S_IMODE(scratch_stat.st_mode) != 0o700:
        raise ValueError('untrusted scratch root')
    if os.path.dirname(endpoint) != scratch or os.path.lexists(endpoint):
        raise ValueError('invalid socket path')
    if config['bwrapPath'] != '/usr/bin/bwrap' or len(config['bwrapSha256']) != 64:
        raise ValueError('invalid bwrap identity')
    roots = canonical_roots(config['readRoots'])
    write_roots = canonical_roots(config['writeRoots'])
    target_roots = canonical_roots(config['targetRoots'])
    if any(is_within(scratch, [root]) or is_within(root, [scratch]) for root in roots + write_roots + target_roots):
        raise ValueError('scratch overlaps grant')
    return {**config, 'readRoots': roots, 'writeRoots': write_roots, 'targetRoots': target_roots,
            'scratchIdentity': (scratch_stat.st_dev, scratch_stat.st_ino)}


def verify_bwrap(config):
    path = config['bwrapPath']
    if os.path.realpath(path, strict=True) != path or not stat.S_ISREG(os.stat(path, follow_symlinks=False).st_mode):
        raise ValueError('invalid bwrap')
    digest = hashlib.sha256()
    with open(path, 'rb') as source:
        for block in iter(lambda: source.read(65536), b''):
            digest.update(block)
    if digest.hexdigest() != config['bwrapSha256']:
        raise ValueError('bwrap identity changed')


def base_args():
    return ['--unshare-all', '--unshare-user', '--die-with-parent', '--new-session', '--disable-userns', '--cap-drop', 'ALL', '--clearenv',
            '--ro-bind', '/usr', '/usr', '--symlink', 'usr/bin', '/bin', '--symlink', 'usr/sbin', '/sbin',
            '--symlink', 'usr/lib', '/lib', '--symlink', 'usr/lib64', '/lib64', '--proc', '/proc', '--dev', '/dev',
            '--size', str(MAX_TMPFS), '--tmpfs', '/tmp', '--dir', '/nonexistent',
            '--setenv', 'PATH', '/usr/bin:/bin', '--setenv', 'HOME', '/nonexistent',
            '--setenv', 'LANG', 'C.UTF-8', '--setenv', 'LC_ALL', 'C.UTF-8']


def limits(timeout_ms):
    return ['/usr/bin/prlimit', '--cpu=10:10', '--as=2147483648:2147483648', '--nproc=64:64',
            '--fsize=67108864:67108864', '--nofile=256:256', '--core=0:0', '--']


def make_probe_args():
    source = "import os,json,re;print(json.dumps({**{k:os.readlink('/proc/self/ns/'+k) for k in ['net','pid','mnt']},'hostHomeVisible':os.path.exists('/home'),'noCapabilities':bool(re.search(r'^CapEff:\\s*0+$',open('/proc/self/status').read(),re.M)),'defaultRoutes':len(open('/proc/net/route').read().strip().splitlines()[1:]),'limits':open('/proc/self/limits').read()}))"
    return [*base_args(), '--', *limits(5000), '/usr/bin/python3', '-I', '-S', '-c', source]


def check_path(value, roots):
    if not isinstance(value, str) or not value.startswith('/') or len(value) > 4096 or '\x00' in value:
        raise ValueError('invalid path')
    resolved = os.path.realpath(value, strict=True)
    if resolved != value or not is_within(resolved, roots):
        raise ValueError('path outside grant')
    return resolved


def check_target(value, roots):
    if not isinstance(value, str) or not value.startswith('/') or len(value) > 4096 or '\x00' in value:
        raise ValueError('invalid target')
    path = os.path.normpath(value)
    if path != value or not is_within(path, roots):
        raise ValueError('target outside grant')
    if path == '/tmp' or any(path == root or path.startswith(root + '/') for root in ('/proc', '/dev', '/usr', '/bin', '/sbin', '/lib', '/lib64', '/nonexistent')):
        raise ValueError('reserved target')
    return path


def validate_shell(request, received, config, reopened):
    keys = {'kind', 'command', 'cwd', 'files', 'timeoutMs', 'maxOutputBytes'}
    if set(request) != keys or not isinstance(request['command'], str) or not request['command'] or len(request['command']) > 65536:
        raise ValueError('invalid shell request')
    timeout_ms, output_limit = request['timeoutMs'], request['maxOutputBytes']
    if type(timeout_ms) is not int or not 1 <= timeout_ms <= 60000 or type(output_limit) is not int or not 1 <= output_limit <= 262144:
        raise ValueError('invalid shell budget')
    cwd = request['cwd']
    if not isinstance(cwd, str) or not cwd.startswith('/') or len(cwd) > 4096:
        raise ValueError('invalid cwd')
    target_roots = config['targetRoots']
    if cwd != '/' and not is_within(os.path.normpath(cwd), target_roots):
        raise ValueError('cwd outside grant')
    files = request['files']
    if not isinstance(files, list) or len(files) != len(received) or len(files) > MAX_FDS:
        raise ValueError('invalid mounts')
    args = base_args()
    seen_targets = set()
    for index, item in enumerate(files):
        if not isinstance(item, dict) or set(item) != {'source', 'targets', 'writable', 'fdIndex'}:
            raise ValueError('invalid mount')
        if type(item['writable']) is not bool or type(item['fdIndex']) is not int or item['fdIndex'] != index:
            raise ValueError('invalid descriptor mapping')
        roots = config['writeRoots'] if item['writable'] else config['readRoots'] + config['writeRoots']
        source = check_path(item['source'], roots)
        source_stat = os.stat(source, follow_symlinks=False)
        pinned = os.fstat(received[index])
        if not stat.S_ISREG(source_stat.st_mode) or not stat.S_ISREG(pinned.st_mode) or (source_stat.st_dev, source_stat.st_ino) != (pinned.st_dev, pinned.st_ino):
            raise ValueError('descriptor identity mismatch')
        if item['writable'] and (source_stat.st_nlink != 1 or fcntl.fcntl(received[index], fcntl.F_GETFL) & os.O_ACCMODE != os.O_RDWR):
            raise ValueError('invalid writable descriptor')
        if not item['writable'] and fcntl.fcntl(received[index], fcntl.F_GETFL) & os.O_ACCMODE != os.O_RDONLY:
            raise ValueError('invalid read-only descriptor')
        access = os.O_RDWR if item['writable'] else os.O_RDONLY
        duplicate = os.open(source, access | os.O_NOFOLLOW | os.O_NONBLOCK)
        reopened_stat = os.fstat(duplicate)
        if (reopened_stat.st_dev, reopened_stat.st_ino, reopened_stat.st_size, reopened_stat.st_mtime_ns, reopened_stat.st_ctime_ns) != (pinned.st_dev, pinned.st_ino, pinned.st_size, pinned.st_mtime_ns, pinned.st_ctime_ns):
            os.close(duplicate)
            raise ValueError('descriptor changed')
        reopened.append(duplicate)
        targets = item['targets']
        if not isinstance(targets, list) or not 1 <= len(targets) <= 2:
            raise ValueError('invalid target set')
        for target_index, raw_target in enumerate(targets):
            target = check_target(raw_target, target_roots)
            if target in seen_targets:
                raise ValueError('duplicate target')
            seen_targets.add(target)
            mount_fd = duplicate if target_index == 0 else os.dup(duplicate)
            if mount_fd != duplicate:
                reopened.append(mount_fd)
            args.extend(['--bind-fd' if item['writable'] else '--ro-bind-fd', str(mount_fd), target])
    args.extend(['--dir', cwd, '--chdir', cwd, '--', *limits(timeout_ms), '/bin/bash', '--noprofile', '--norc', '-c', request['command']])
    return args, None, timeout_ms, output_limit


def validate_git(request, config):
    keys = {'kind', 'snapshot', 'snapshotIdentity', 'args', 'inputBase64', 'timeoutMs', 'maxOutputBytes'}
    if set(request) != keys:
        raise ValueError('invalid git request')
    snapshot = request['snapshot']
    if not isinstance(snapshot, str) or not snapshot.startswith('/') or len(snapshot) > 4096:
        raise ValueError('invalid snapshot')
    resolved = os.path.realpath(snapshot, strict=True)
    info = os.stat(resolved, follow_symlinks=False)
    scratch_stat = os.stat(config['scratchRoot'], follow_symlinks=False)
    identity = request['snapshotIdentity']
    if not isinstance(identity, dict) or set(identity) != {'dev', 'ino'} or any(not isinstance(identity[key], str) or not identity[key].isdecimal() for key in ('dev', 'ino')):
        raise ValueError('invalid snapshot identity')
    if (scratch_stat.st_dev, scratch_stat.st_ino) != config['scratchIdentity'] or resolved != snapshot or not stat.S_ISDIR(info.st_mode) \
        or stat.S_IMODE(info.st_mode) & 0o077 or info.st_uid != os.getuid() \
        or (str(info.st_dev), str(info.st_ino)) != (identity['dev'], identity['ino']) or not is_within(snapshot, [config['scratchRoot']]):
        raise ValueError('snapshot outside run scratch')
    timeout_ms, output_limit = request['timeoutMs'], request['maxOutputBytes']
    if type(timeout_ms) is not int or not 1 <= timeout_ms <= 60000 or type(output_limit) is not int or not 1 <= output_limit <= MAX_OUTPUT:
        raise ValueError('invalid git budget')
    args = request['args']
    if not isinstance(args, list) or not 1 <= len(args) <= 64 or any(not isinstance(arg, str) or len(arg) > 8192 or '\x00' in arg for arg in args):
        raise ValueError('invalid git arguments')
    if args[0] not in GIT_COMMANDS:
        raise ValueError('git operation is not allowed')
    try:
        stdin = base64.b64decode(request['inputBase64'], validate=True)
    except (ValueError, TypeError):
        raise ValueError('invalid git input')
    if len(stdin) > 1_048_576:
        raise ValueError('git input too large')
    env = ['--setenv', 'GIT_CONFIG_NOSYSTEM', '1', '--setenv', 'GIT_CONFIG_GLOBAL', '/dev/null',
           '--setenv', 'GIT_NO_REPLACE_OBJECTS', '1', '--setenv', 'GIT_TERMINAL_PROMPT', '0',
           '--setenv', 'GIT_AUTHOR_NAME', 'NCC Agent', '--setenv', 'GIT_AUTHOR_EMAIL', 'agent@example.invalid',
           '--setenv', 'GIT_COMMITTER_NAME', 'NCC Agent', '--setenv', 'GIT_COMMITTER_EMAIL', 'agent@example.invalid']
    argv = [*base_args(), '--bind', snapshot, '/git', '--chdir', '/', *env, '--', *limits(timeout_ms), '/usr/bin/git', '--git-dir=/git',
            '-c', 'core.hooksPath=/nonexistent', '-c', 'core.attributesFile=/dev/null', '-c', 'protocol.allow=never', *args]
    return argv, stdin, timeout_ms, output_limit


def run_child(connection, args, descriptors, stdin, timeout_ms, output_limit, active, lock):
    process = subprocess.Popen(['/usr/bin/bwrap', *args], env={}, stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.PIPE,
                               pass_fds=descriptors, start_new_session=True)
    with lock:
        active.add(process)
    output = [bytearray(), bytearray()]
    total = [0]
    failed = threading.Event()
    output_lock = threading.Lock()

    def collect(stream, index):
        while True:
            block = stream.read(65536)
            if not block:
                return
            with output_lock:
                total[0] += len(block)
                if total[0] > output_limit:
                    failed.set()
                    try:
                        process.kill()
                    except ProcessLookupError:
                        pass
                    return
                output[index].extend(block)

    readers = [threading.Thread(target=collect, args=(process.stdout, 0), daemon=True),
               threading.Thread(target=collect, args=(process.stderr, 1), daemon=True)]
    for reader in readers:
        reader.start()

    def feed():
        try:
            process.stdin.write(stdin or b'')
            process.stdin.close()
        except (BrokenPipeError, OSError):
            pass

    writer = threading.Thread(target=feed, daemon=True)
    writer.start()
    deadline = time.monotonic() + timeout_ms / 1000
    disconnected = False
    while process.poll() is None:
        if failed.is_set() or time.monotonic() >= deadline:
            process.kill()
            break
        readable, _, _ = select.select([connection], [], [], 0.05)
        if readable:
            try:
                disconnected = not connection.recv(1, socket.MSG_PEEK)
            except OSError:
                disconnected = True
            if disconnected:
                process.kill()
                break
    code = process.wait()
    writer.join()
    for reader in readers:
        reader.join()
    with lock:
        active.discard(process)
    if disconnected:
        return None
    return {'ok': not failed.is_set() and time.monotonic() < deadline,
            'exitCode': code if code >= 0 else 128 - code,
            'stdoutBase64': base64.b64encode(output[0]).decode('ascii'),
            'stderrBase64': base64.b64encode(output[1]).decode('ascii')}


def serve(endpoint):
    parent = os.getppid()
    parent_identity = process_info(parent)
    try:
        ctypes.CDLL(None, use_errno=True).prctl(1, signal.SIGTERM)
        if os.getppid() != parent:
            os.kill(os.getpid(), signal.SIGTERM)
    except (AttributeError, OSError):
        pass
    raw = sys.stdin.buffer.readline(MAX_FRAME + 1)
    if len(raw) > MAX_FRAME or not raw.endswith(b'\n'):
        raise ValueError('invalid startup configuration')
    config = validate_config(decode_json(raw), endpoint)
    verify_bwrap(config)
    listener = socket.socket(socket.AF_UNIX, socket.SOCK_STREAM)
    listener.bind(endpoint)
    os.chmod(endpoint, 0o600)
    listener.listen(8)
    listener.settimeout(0.1)
    stopping = threading.Event()
    active = set()
    lock = threading.Lock()
    threads = []
    jobs = [0]
    registered_task = [None]
    registration_ready = threading.Event()

    def stop(_signum=None, _frame=None):
        stopping.set()

    def register_task():
        raw = sys.stdin.buffer.readline(MAX_FRAME + 1)
        pid = -1
        try:
            if not raw or len(raw) > MAX_FRAME or not raw.endswith(b'\n'):
                raise ValueError('invalid task registration frame')
            message = decode_json(raw)
            if not isinstance(message, dict) or set(message) != {'kind', 'pid'} or message['kind'] != 'register-task' \
                or type(message['pid']) is not int or message['pid'] < 2 or registered_task[0] is not None:
                raise ValueError('invalid task registration')
            pid = message['pid']
            parent_pid, start_time = process_info(pid)
            if parent_pid != parent or process_info(parent)[1] != parent_identity[1] or os.stat('/proc/%d' % pid).st_uid != os.getuid():
                raise ValueError('untrusted task process')
            registered_task[0] = (pid, start_time)
            registration_ready.set()
            print('registered:%d' % pid, flush=True)
        except Exception:
            if pid >= 2:
                print('registration-error:%d' % pid, flush=True)
            stopping.set()

    def control_ready():
        if select.select([sys.stdin.buffer], [], [], 0)[0]:
            register_task()

    signal.signal(signal.SIGTERM, stop)
    signal.signal(signal.SIGINT, stop)
    print('ready', flush=True)

    def handle(connection):
        received = []
        reopened = []
        stage = 'request-frame'
        try:
            connection.settimeout(5)
            credentials = connection.getsockopt(socket.SOL_SOCKET, socket.SO_PEERCRED, struct.calcsize('3i'))
            peer_pid, peer_uid, _peer_gid = struct.unpack('3i', credentials)
            if peer_uid != os.getuid():
                raise ValueError('unexpected peer uid')
            if config['requireTaskAttestation']:
                stage = 'attestation-validation'
                if not registration_ready.wait(5) or not has_registered_ancestor(peer_pid, registered_task[0]):
                    raise ValueError('task ancestry mismatch')
            header, ancillary, flags, _ = connection.recvmsg(4, socket.CMSG_SPACE(MAX_FDS * array.array('i').itemsize))
            if flags & socket.MSG_CTRUNC:
                raise ValueError('truncated descriptors')
            for level, kind, data in ancillary:
                if level == socket.SOL_SOCKET and kind == socket.SCM_RIGHTS:
                    values = array.array('i')
                    values.frombytes(data[:len(data) - len(data) % values.itemsize])
                    received.extend(values)
            if len(received) > MAX_FDS:
                raise ValueError('descriptor budget exceeded')
            if len(header) < 4:
                header += read_exact(connection, 4 - len(header))
            size = struct.unpack('!I', header)[0]
            if size > MAX_FRAME:
                raise ValueError('request too large')
            envelope = decode_json(read_exact(connection, size))
            if not isinstance(envelope, dict) or set(envelope) != {'request', 'descriptorCount'} or type(envelope['descriptorCount']) is not int:
                raise ValueError('invalid envelope')
            if envelope['descriptorCount'] != len(received):
                raise ValueError('descriptor count mismatch')
            request = envelope['request']
            if not isinstance(request, dict) or not isinstance(request.get('kind'), str):
                raise ValueError('invalid request')
            stage = 'binary-identity'
            verify_bwrap(config)
            stage = 'request-validation'
            if request['kind'] == 'attest':
                stage = 'attestation-validation'
                if set(request) != {'kind'} or received or not config['requireTaskAttestation']:
                    raise ValueError('invalid attestation request')
                result = {'ok': True, 'attested': True, 'exitCode': 0, 'stdoutBase64': '', 'stderrBase64': ''}
            elif request['kind'] == 'probe':
                stage = 'probe-validation'
                if set(request) != {'kind'} or received:
                    raise ValueError('invalid probe')
                args, stdin, timeout_ms, output_limit = make_probe_args(), None, 5000, 65536
            elif request['kind'] == 'shell':
                stage = 'shell-validation'
                args, stdin, timeout_ms, output_limit = validate_shell(request, received, config, reopened)
            elif request['kind'] == 'git':
                stage = 'git-validation'
                if received:
                    raise ValueError('unexpected descriptors')
                args, stdin, timeout_ms, output_limit = validate_git(request, config)
            else:
                raise ValueError('unknown operation')
            if request['kind'] != 'attest':
                stage = 'bwrap-execution'
                result = run_child(connection, args, reopened, stdin, timeout_ms, output_limit, active, lock)
            if result is not None:
                stage = 'response-frame'
                send_frame(connection, result)
        except Exception:
            try:
                send_frame(connection, {'ok': False, 'error': stage})
            except OSError:
                pass
        finally:
            for fd in set(received + reopened):
                try:
                    os.close(fd)
                except OSError:
                    pass
            connection.close()

    try:
        while not stopping.is_set():
            control_ready()
            if stopping.is_set():
                break
            try:
                connection, _ = listener.accept()
            except socket.timeout:
                continue
            with lock:
                busy = len(active) >= 8
            if busy or jobs[0] >= 1024:
                connection.close()
                continue
            jobs[0] += 1
            thread = threading.Thread(target=handle, args=(connection,), daemon=True)
            threads.append(thread)
            thread.start()
    finally:
        stopping.set()
        listener.close()
        with lock:
            for process in list(active):
                if process.poll() is None:
                    process.kill()
        for thread in threads:
            thread.join(timeout=5)
        try:
            info = os.lstat(endpoint)
            if stat.S_ISSOCK(info.st_mode) and info.st_uid == os.getuid():
                os.unlink(endpoint)
        except FileNotFoundError:
            pass
        print(json.dumps({'jobs': jobs[0], 'activeAfterDrain': len(active)}, separators=(',', ':')), flush=True)


if __name__ == '__main__':
    try:
        if len(sys.argv) == 3 and sys.argv[1] == '--serve':
            serve(sys.argv[2])
        elif len(sys.argv) == 3 and sys.argv[1] == '--client':
            raise SystemExit(client(sys.argv[2]))
        else:
            raise ValueError('invalid invocation')
    except Exception:
        if len(sys.argv) > 1 and sys.argv[1] == '--client':
            sys.stdout.write(json.dumps({'ok': False, 'error': 'Supervisor unavailable'}, separators=(',', ':')))
            raise SystemExit(125)
        raise SystemExit(1)
