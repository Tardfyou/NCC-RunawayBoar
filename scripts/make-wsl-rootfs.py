#!/usr/bin/env python3
"""Derive the WSL variant from the sealed factory tar, without changing the VZ disk."""
import argparse
import copy
import gzip
import hashlib
import io
import json
from pathlib import Path
import tarfile

def main():
    parser=argparse.ArgumentParser()
    parser.add_argument('--source',required=True)
    parser.add_argument('--output',required=True)
    args=parser.parse_args()
    source=Path(args.source);output=Path(args.output)
    if output.exists():raise SystemExit('Output already exists; preserve the existing artifact')
    excluded={'etc/fstab','etc/resolv.conf','etc/cloud/cloud-init.disabled','etc/netplan/50-cloud-init.yaml','etc/machine-id'}
    seen=set()
    with tarfile.open(source,'r:*') as incoming, output.open('xb') as raw:
      with gzip.GzipFile(filename='',fileobj=raw,mode='wb',mtime=0) as compressed, tarfile.open(fileobj=compressed,mode='w|',format=tarfile.PAX_FORMAT) as outgoing:
        for member in incoming:
          name=member.name.removeprefix('./').rstrip('/')
          if name in seen:raise ValueError('Duplicate archive member')
          seen.add(name)
          if name.startswith('/') or '..' in name.split('/'):raise ValueError('Invalid archive path')
          if name in excluded:continue
          emitted=member
          if member.sparse is not None:
            # extractfile expands sparse extents; emit a regular logical payload.
            # Keep the input member intact so its reader still decodes the extents.
            emitted=copy.copy(member)
            emitted.type=tarfile.REGTYPE
            emitted.sparse=None
            emitted.pax_headers={k:v for k,v in member.pax_headers.items() if not k.startswith('GNU.sparse.')}
          outgoing.addfile(emitted,incoming.extractfile(member) if member.isfile() else None)
        for name,body in {'etc/fstab':b'# Managed WSL guest: no cloud EFI/root device mounts.\n','etc/cloud/cloud-init.disabled':b'','etc/machine-id':b''}.items():
          member=tarfile.TarInfo(name);member.uid=0;member.gid=0;member.mode=0o444 if name=='etc/machine-id' else 0o644;member.mtime=0;member.size=len(body)
          outgoing.addfile(member,io.BytesIO(body))
    print(json.dumps({'path':str(output),'bytes':output.stat().st_size,'sha256':hashlib.file_digest(output.open('rb'),'sha256').hexdigest(),'format':'wsl-rootfs-tar-gz','platformVerified':False}))
if __name__=='__main__':main()
