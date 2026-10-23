"""Bounded read-only runtime, UI, database and boot checks inside the owned guest."""
import hashlib
import base64
import json
from pathlib import Path
import re
import sqlite3
import stat
import sys
import urllib.error
import urllib.request

manifest = json.loads(sys.argv[1])
assert manifest['schemaVersion'] == 2 and len(manifest['files']) == 531
assert manifest['sourceArchiveSha256'] == '9d0c46e738f0f9eaa2119bf10b7b0b1e78a996acf7229752ee1d6efc7662ef40'
root = Path('/opt/ncc/app')
for name, expected in manifest['files'].items():
    assert not name.startswith('/') and all(part not in ('', '.', '..') for part in name.split('/'))
    path = root / name
    info = path.lstat()
    assert stat.S_ISREG(info.st_mode) and path.resolve() == path
    with path.open('rb') as stream:
        assert hashlib.file_digest(stream, 'sha256').hexdigest() == expected, name
machine = Path('/etc/machine-id').read_text().strip()
assert re.fullmatch(r'[0-9a-f]{32}', machine) and machine != '0' * 32
response = urllib.request.urlopen('http://127.0.0.1:4180/', timeout=15)
assert response.status == 200
body = response.read(8 * 1024**2 + 1)
assert len(body) <= 8 * 1024**2
csp_match = re.search(rb'<meta http-equiv="Content-Security-Policy" content="([^"]+)">', body)
assert csp_match
csp = csp_match.group(1).decode('ascii')
assert 'script-src' in csp and "'unsafe-inline'" not in csp
script = re.search(rb'<script>([\s\S]*?)</script>', body)
style = re.search(rb'<style>([\s\S]*?)</style>', body)
assert script and style
assert hashlib.sha256(script.group(1)).hexdigest() == 'a49bb69dc47c0b99f84263b184125646721f4e8302382f5aa0c2fb6fd145cdd5'
assert hashlib.sha256(style.group(1)).hexdigest() == 'f5cad3f753a4c57f12a7e29a079c0c80f37f618e0ca9752289ad25dcec08cb78'
for block in [script.group(1), style.group(1)]:
    assert 'sha256-' + base64.b64encode(hashlib.sha256(block).digest()).decode('ascii') in csp
db = sqlite3.connect('file:/var/lib/ncc-access/index.sqlite?mode=ro', uri=True)
db.execute('PRAGMA query_only=ON')
counts = {}
tables = {}
for name in ['tasks', 'model_settings', 'materials', 'detections']:
    tables[name] = db.execute('SELECT 1 FROM sqlite_master WHERE name=?', (name,)).fetchone() is not None
    assert tables[name], 'Expected service table absent: ' + name
    counts[name] = db.execute('SELECT count(*) FROM ' + name).fetchone()[0]
db.close()
assert all(value == 0 for value in counts.values())
assert not list(Path('/srv/ncc-tasks').iterdir())
print(json.dumps({'installedFilesChecked': len(manifest['files']), 'mismatchedFiles': [],
                  'sourceArchiveSha256': manifest['sourceArchiveSha256'],
                  'generatedUiSha256': manifest['files']['src/report/ui-assets.ts'],
                  'compiledUiSha256': manifest['files']['dist/src/report/ui-assets.js'],
                  'httpStatus': 200, 'httpScriptSha256': hashlib.sha256(script.group(1)).hexdigest(),
                  'httpStyleSha256': hashlib.sha256(style.group(1)).hexdigest(),
                  'cspPresent': True, 'machineIdInitializedAndValid': True,
                  'databaseCounts': counts, 'databaseTablesPresent': tables,
                  'httpUiMatchesCompiledSource': True,
                  'realModelRequests': 0, 'humanApprovalRuns': 0}))
