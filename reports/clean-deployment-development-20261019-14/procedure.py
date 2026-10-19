#!/usr/bin/env python3
"""Replay the 050250Z source from a clean directory with an empty pnpm store."""
from pathlib import Path
import types

ROOT = Path(__file__).resolve().parents[2]
OUTPUT = Path(__file__).resolve().parent
BASE = ROOT / 'reports/clean-deployment-development-20261019-11/procedure.py'
source = BASE.read_text()
replacements = [
    ('verification-development-20261019T041234Z', 'verification-development-20261019T050250Z', 1),
    ('clean_deployment_core_20261019_11', 'clean_deployment_core_20261019_14', 1),
    ('clean_deployment_replay_20261019_11', 'clean_deployment_replay_20261019_14', 2),
]
for old, new, expected in replacements:
    assert source.count(old) == expected, old
    source = source.replace(old, new)

old = '/tmp remains without a per-run disk quota.'
new = ('/tmp remains without a separate per-run disk quota. Launcher scratch is under the verified per-user runtime tmpfs; '
       'its pages are charged to the transient scope memory ceiling. The 64 MiB accounting probe and active CLI cleanup check are recorded in '
       '[G0 resource report](../g0-runtime-resource-limits-development-20261019.md#per-run-scratch-tmpfs-follow-up).')
assert source.count(old) == 1
source = source.replace(old, new)

module = types.ModuleType('clean_deployment_replay_20261019_14')
module.__file__ = str(OUTPUT / 'procedure.py')
exec(compile(source, module.__file__, 'exec'), module.__dict__)
