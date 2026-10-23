#!/usr/bin/env python3
"""Bounded offline scan for complete recoverable PEM/OpenSSH private-key blocks."""
import argparse
from collections import Counter
import hashlib
import json
import os
from pathlib import Path
import re
import resource
import stat
import subprocess
import sys


def validate(path):
    resource.setrlimit(resource.RLIMIT_CPU, (5, 5))
    resource.setrlimit(resource.RLIMIT_AS, (256 * 1024**2, 256 * 1024**2))
    from cryptography.hazmat.primitives import hashes, serialization
    from cryptography.hazmat.primitives.asymmetric import rsa, ec, dsa, ed25519, ed448, x25519, x448, padding
    import base64
    data = path.read_bytes()
    try:
        key = (serialization.load_ssh_private_key if b'BEGIN OPENSSH PRIVATE KEY' in data else serialization.load_pem_private_key)(data, password=None)
        public, message = key.public_key(), b'ncc-offline-key-audit'
        if isinstance(key, rsa.RSAPrivateKey):
            public.verify(key.sign(message, padding.PKCS1v15(), hashes.SHA256()), message, padding.PKCS1v15(), hashes.SHA256())
            kind = 'RSA'
        elif isinstance(key, ec.EllipticCurvePrivateKey):
            public.verify(key.sign(message, ec.ECDSA(hashes.SHA256())), message, ec.ECDSA(hashes.SHA256()))
            kind = 'EC'
        elif isinstance(key, dsa.DSAPrivateKey):
            public.verify(key.sign(message, hashes.SHA256()), message, hashes.SHA256())
            kind = 'DSA'
        elif isinstance(key, (ed25519.Ed25519PrivateKey, ed448.Ed448PrivateKey)):
            public.verify(key.sign(message), message)
            kind = 'Ed25519' if isinstance(key, ed25519.Ed25519PrivateKey) else 'Ed448'
        elif isinstance(key, (x25519.X25519PrivateKey, x448.X448PrivateKey)):
            peer = type(key).generate()
            assert key.exchange(peer.public_key()) == peer.exchange(public)
            kind = 'X25519' if isinstance(key, x25519.X25519PrivateKey) else 'X448'
        else:
            return {'valid': False, 'category': 'unsupported-unknown'}
        try:
            encoded = public.public_bytes(serialization.Encoding.OpenSSH, serialization.PublicFormat.OpenSSH)
            fingerprint = 'SHA256:' + base64.b64encode(hashlib.sha256(base64.b64decode(encoded.split()[1])).digest()).decode().rstrip('=')
        except (ValueError, TypeError):
            fingerprint = None
        return {'valid': True, 'type': kind, 'fingerprint': fingerprint}
    except (ValueError, TypeError) as error:
        text = str(error).lower()
        encrypted = (b'BEGIN ENCRYPTED PRIVATE KEY' in data
                     or b'Proc-Type: 4,ENCRYPTED' in data
                     or isinstance(error, TypeError) and 'password' in text
                     or 'key is password-protected' in text)
        return {'valid': False, 'category': 'encrypted-unvalidated' if encrypted else 'rejected'}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--raw', required=True, type=Path)
    parser.add_argument('--known-fingerprints', required=True, type=Path)
    parser.add_argument('--output-directory', required=True, type=Path)
    args = parser.parse_args()
    raw = args.raw.absolute()
    if raw.is_symlink() or not stat.S_ISREG(raw.lstat().st_mode):
        raise SystemExit('Raw input must be an offline ordinary file')
    output = args.output_directory.absolute()
    parent = output.parent.resolve(strict=True)
    if '..' in output.parts or output.exists() or output.is_symlink() or parent != output.parent or parent.stat().st_uid != os.getuid() or parent.stat().st_mode & 0o022:
        raise SystemExit('Use a new output directory under an owned private parent')
    known = json.loads(args.known_fingerprints.read_text())
    if not isinstance(known, list) or not known or any(not isinstance(fp, str) or not re.fullmatch(r'SHA256:[A-Za-z0-9+/]+', fp) for fp in known):
        raise SystemExit('Supply independently recorded factory public fingerprints')
    # Fail before scanning if the host-only verifier dependency is unavailable.
    import cryptography  # noqa: F401
    os.umask(0o077)
    output.mkdir(mode=0o700)
    private = output / 'private'
    private.mkdir(mode=0o700)
    pattern = re.compile(rb'-----BEGIN (OPENSSH PRIVATE KEY|RSA PRIVATE KEY|EC PRIVATE KEY|DSA PRIVATE KEY|ENCRYPTED PRIVATE KEY|PRIVATE KEY)-----\r?\n')
    maximum, read, carried, headers, processed, unique = 65536, 0, b'', set(), set(), {}
    counts, types, matching = Counter(), Counter(), Counter()
    complete, records, hasher = True, [], hashlib.sha256()
    with raw.open('rb') as stream:
        while data := stream.read(8 * 1024**2):
            hasher.update(data)
            window, base = carried + data, read - len(carried)
            read += len(data)
            for match in pattern.finditer(window):
                offset = base + match.start()
                headers.add(offset)
                if len(headers) > 10000:
                    raise SystemExit('Header bound exceeded; preserve output, no exclusion claim')
                if offset in processed:
                    continue
                footer = b'-----END ' + match[1] + b'-----'
                end = window.find(footer, match.end(), match.start() + maximum)
                if end < 0:
                    if len(window) - match.start() >= maximum:
                        processed.add(offset)
                        counts['oversizedOrUnclosed'] += 1
                    continue
                processed.add(offset)
                block = window[match.start():end + len(footer)] + b'\n'
                digest = hashlib.sha256(block).hexdigest()
                if digest in unique:
                    unique[digest]['occurrences'] += 1
                    continue
                path = private / ('candidate-' + str(len(unique)).zfill(5) + '.pem')
                with path.open('xb') as target:
                    target.write(block)
                try:
                    child = subprocess.run([sys.executable, str(Path(__file__).resolve()), '--validate-private-block', str(path)], capture_output=True, text=True, timeout=10)
                    result = json.loads(child.stdout) if child.returncode == 0 else {'valid': False, 'category': 'validator-unknown'}
                except (subprocess.TimeoutExpired, ValueError):
                    result = {'valid': False, 'category': 'validator-unknown'}
                record = {'path': str(path), 'firstOffset': offset, 'occurrences': 1, **result}
                unique[digest] = record
                if result.get('valid'):
                    kind = result['type']
                    record['matchesKnownFactoryHostKey'] = result['fingerprint'] in known
                    types[kind] += 1
                    counts['validatedUniqueKeys'] += 1
                    if record['matchesKnownFactoryHostKey']:
                        matching[kind] += 1
                else:
                    category = result.get('category', 'validator-unknown')
                    counts[category] += 1
                    complete &= not category.endswith('unknown')
                records.append(record)
            carried = window[-maximum:]
    assert read == raw.stat().st_size
    (private / 'candidates.json').write_text(json.dumps(records, indent=2) + '\n')
    counts.update({'headers': len(headers), 'unclosedAtEof': len(headers - processed)})
    result = {'schemaVersion': 1, 'rawSha256': hasher.hexdigest(), 'scannedLogicalBytes': read,
              'scanCompleted': complete, 'maximumBlockBytes': maximum, 'counts': dict(counts),
              'validatedKeyTypes': dict(types), 'knownFactoryFingerprintCount': len(set(known)),
              'validatedMatchingFactoryHostKeys': sum(matching.values()), 'matchingFactoryKeyTypes': dict(matching),
              'distributionApproved': False,
              'scope': 'Contiguous complete PEM/OpenSSH blocks <=64KiB only; real private-key operation verified in bounded subprocesses. Encrypted, fragmented, oversized or other secret formats are not excluded. Attribute all other candidates before review.'}
    (output / 'key-scan.json').write_text(json.dumps(result, indent=2) + '\n')
    print(json.dumps(result))


if __name__ == '__main__':
    if len(sys.argv) == 3 and sys.argv[1] == '--validate-private-block':
        print(json.dumps(validate(Path(sys.argv[2]))))
    else:
        main()
