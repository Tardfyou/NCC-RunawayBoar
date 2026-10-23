#!/usr/bin/env python3
"""Single-use, GitHub-hosted Windows probe; never repair or adopt an existing distro."""
import argparse
import csv
import ctypes
from ctypes import wintypes
import hashlib
import io
import json
import ntpath
import os
from pathlib import Path, PurePosixPath
import re
import stat
import subprocess
import sys
import uuid

PINS = {
    'productSourceCommit': '9197cec92e5a3f06c133e5f5e34700679a1e99c9',
    'materialReleaseId': 421556796, 'materialTag': 'v0.1.0-desktop-materials.8',
    'materialAssetId': 668364330,  # Dispatch waits for root's independent uploaded/digest confirmation.
    'materialAssetName': 'win32-x64-kit.part-000',
    'materialSha256': 'ddd95fa6a4b57b763d30c09752c7b2c10d93e97a453aa316a355ce8a198b280a',
    'materialBytes': 1044295680,
    'manifestSha256': 'f50f24a3b9aebc94c1e1fc9125ae27deb1d422c81fd85026ea3f97a4638f1099',
    'manifestBytes': 637,
    'provenanceSha256': '0ae6bc4a03b47b00b2b1b8cb9752fded3ddf30032215ff664cfa204cb63f8baf',
    'provenanceBytes': 14202,
    'buildId': 'a191c9eb-1c13-4852-8794-b5ef5bd0c310',
    'imagePath': 'images/tianpeng-linux-x64-a191c9eb.tar.gz',
    'imageSha256': '4df27ac58d7e50334de296134e1fa16f83c2dadfefa48c5de80710a9405e4698',
    'imageBytes': 1044275558,
    'guestSourceCommit': '7413bda4820ac3904710f59beb07237b3520669d',
    'sourceArchiveSha256': '9d0c46e738f0f9eaa2119bf10b7b0b1e78a996acf7229752ee1d6efc7662ef40',
    'sourceManifestSha256': '30693a97e2519474abe171d698fb0b66378429700273cb8be3f4fad8ae9ef00a',
    'installedMetadataSha256': '20ceb319a3bf0a4942260ef8de8e0a7a085f3b2d960df4b3c7dc65fd9b26e708',
    'logicalInputSha256': '20c61c8428186c4022305d7336125e98d4f642b55b96e991a67d7f0efbfd73e1',
    'logicalInputBytes': 3165573120,
    'converterSourceCommit': '90a59596cf7af775c1a071ef8f0cc244602d4f84',
    'converterSha256': 'bc2a06298bbf6cebee4dad592549ebeec4adb9f546e48272b1a3106bca21c2f0',
    'uiTsSha256': 'ac307100aad742054614d4291d08afb1840f1090d739412884f47d61797157d0',
    'uiCompiledJsSha256': '67f3ae1644f93f12012e47a538c628f4d1704a51c74448a79513dde11f903a70',
    'httpUiSha256': {'script': 'a49bb69dc47c0b99f84263b184125646721f4e8302382f5aa0c2fb6fd145cdd5', 'style': 'f5cad3f753a4c57f12a7e29a079c0c80f37f618e0ca9752289ad25dcec08cb78'}
}


class Refused(RuntimeError):
    pass


def require(value, message):
    if not value:
        raise Refused(message)


def windows_path(value):
    value = str(value)
    if value.startswith('\\\\?\\'):
        value = value[4:]
    return ntpath.normcase(ntpath.normpath(value)).rstrip('\\')


def ordinary(path, directory=False):
    info = path.lstat()
    require(not (getattr(info, 'st_file_attributes', 0) & 0x400), 'Reparse point refused')
    require(stat.S_ISDIR(info.st_mode) if directory else stat.S_ISREG(info.st_mode), 'Unexpected file type')
    if not directory:
        require(info.st_nlink == 1, 'Multiple links refused')
    require(windows_path(path.resolve(strict=True)) == windows_path(path), 'Path alias refused')
    return info


def canonical_directory(path):
    require(path.is_absolute(), 'Absolute directory required')
    for item in (path, *path.parents):
        ordinary(item, True)
    return path.resolve(strict=True)


def identity(info):
    return (info.st_dev, info.st_ino)


def validate_kit(kit):
    canonical_directory(kit)
    loaded = {}
    for name, digest, size in [
        ('manifest.json', PINS['manifestSha256'], PINS['manifestBytes']),
        ('image-provenance.json', PINS['provenanceSha256'], PINS['provenanceBytes'])
    ]:
        require(ordinary(kit / name).st_size == size, 'Pinned material metadata size mismatch')
        raw = (kit / name).read_bytes()
        require(hashlib.sha256(raw).hexdigest() == digest, 'Pinned material metadata digest mismatch')
        loaded[name] = json.loads(raw)
    manifest, provenance = loaded['manifest.json'], loaded['image-provenance.json']
    require(manifest['schemaVersion'] == 1 and set(manifest['platforms']) == {'win32-x64'}, 'Unexpected material platform')
    item = manifest['platforms']['win32-x64']; image = item['image']
    require(item['buildId'] == PINS['buildId'] and item['tools'] == [{'path': 'image-provenance.json', 'sha256': PINS['provenanceSha256']}], 'Unexpected build or tool binding')
    require(image == {'path': PINS['imagePath'], 'sha256': PINS['imageSha256'], 'size': PINS['imageBytes'], 'format': 'wsl-rootfs-tar-gz'}, 'Unexpected WSL image binding')
    relative = PurePosixPath(image['path'])
    require(not relative.is_absolute() and all(part not in ('', '.', '..') for part in relative.parts), 'Unsafe WSL image path')
    image_path = kit.joinpath(*relative.parts)
    require(ordinary(image_path).st_size == PINS['imageBytes'], 'WSL image size mismatch')
    with image_path.open('rb') as source:
        require(hashlib.file_digest(source, 'sha256').hexdigest() == PINS['imageSha256'], 'WSL image digest mismatch')
    build = provenance['build']; derivation = provenance['wslDerivation']; logical = provenance['logicalFactoryInput']
    require(build['buildId'] == PINS['buildId'] and build['architecture'] == 'x64' and build['sourceCommit'] == PINS['guestSourceCommit'] and build['sourceArchiveSha256'] == PINS['sourceArchiveSha256'], 'Guest source/build provenance mismatch')
    require(build['uiSha256'] == PINS['uiTsSha256'] and build['compiledUiSha256'] == PINS['uiCompiledJsSha256'] and build['installedSourceFilesVerified'] == 531, 'Guest UI provenance mismatch')
    require(logical['sha256'] == PINS['logicalInputSha256'] and logical['size'] == PINS['logicalInputBytes'] and logical['installedBuildMetadataSha256'] == PINS['installedMetadataSha256'], 'Logical factory input mismatch')
    require(derivation['converterSourceCommit'] == PINS['converterSourceCommit'] and derivation['converterSha256'] == PINS['converterSha256'] and derivation['output'] == {'sha256': PINS['imageSha256'], 'size': PINS['imageBytes'], 'format': 'wsl-rootfs-tar-gz'}, 'WSL derivation mismatch')
    expected_paths = ['etc/cloud/cloud-init.disabled', 'etc/fstab', 'etc/machine-id', 'etc/netplan/50-cloud-init.yaml', 'etc/resolv.conf']
    require(derivation['changedPaths'] == expected_paths and derivation['normalizationWhitelist'] == expected_paths and derivation['allOtherMembersMetadataAndPayloadUnchanged'] is True and derivation['emptyMachineId'] is True and derivation['dbusMachineIdSymlinkPreserved'] is True, 'WSL normalization mismatch')
    require(len(derivation['archiveRepresentationNormalization']) == 1 and derivation['archiveRepresentationNormalization'][0]['path'] == 'usr/lib/locale/locale-archive' and len(derivation['representationAdditions']) == 5, 'Archive representation evidence mismatch')
    require(provenance['nativePlatformVerified'] is False and provenance['platformVerified'] is False and provenance['realModelRequests'] == 0 and provenance['humanApprovalRuns'] == 0, 'Unexpected upstream acceptance or model claim')
    source_path = Path(__file__).resolve().parents[1] / 'deploy/desktop/guest-source.json'
    recipe_path = Path(__file__).resolve().parents[1] / 'scripts/make-wsl-rootfs.py'
    require(hashlib.sha256(recipe_path.read_bytes()).hexdigest() == PINS['converterSha256'], 'Probe checkout converter changed')
    source_bytes = source_path.read_bytes()
    require(hashlib.sha256(source_bytes).hexdigest() == PINS['sourceManifestSha256'], 'Probe source manifest changed')
    expected_source = json.loads(source_bytes)
    require(expected_source['sourceCommit'] == PINS['guestSourceCommit'] and expected_source['sourceArchiveSha256'] == PINS['sourceArchiveSha256'] and len(expected_source['files']) == 531, 'Unexpected expected source files')
    require(expected_source['files']['src/report/ui-assets.ts'] == PINS['uiTsSha256'] and expected_source['files']['dist/src/report/ui-assets.js'] == PINS['uiCompiledJsSha256'], 'Expected UI source changed')
    return item, image_path, expected_source, provenance


def load_material_receipt(path):
    # Normalize a relative CLI path without following aliases before ordinary().
    path = path.absolute()
    require(ordinary(path).st_size < 8192, 'Unexpected material receipt')
    value = json.loads(path.read_text())
    require(value['releaseId'] == PINS['materialReleaseId'] and value['releaseTag'] == PINS['materialTag'] and value['assetId'] == PINS['materialAssetId'] and value['sha256'] == PINS['materialSha256'] and value['bytes'] == PINS['materialBytes'], 'Download receipt mismatch')
    return value


def decode(raw):
    if raw.startswith(b'\xff\xfe') or (len(raw) >= 4 and raw[1::2].count(0) >= len(raw) // 4):
        return raw.decode('utf-16-le', errors='replace').lstrip('\ufeff')
    return raw.decode('utf-8-sig', errors='replace')


def registry():
    import winreg
    result = {'default': None, 'entries': []}
    try:
        key = winreg.OpenKey(winreg.HKEY_CURRENT_USER, r'Software\Microsoft\Windows\CurrentVersion\Lxss', 0, winreg.KEY_READ)
    except FileNotFoundError:
        return result
    with key:
        try:
            value, kind = winreg.QueryValueEx(key, 'DefaultDistribution')
            require(kind == winreg.REG_SZ and isinstance(value, str), 'Unknown default registration')
            result['default'] = value
        except FileNotFoundError:
            pass
        index = 0
        while True:
            try:
                name = winreg.EnumKey(key, index)
            except OSError as error:
                if error.winerror == 259:
                    break
                raise
            index += 1
            guid = str(uuid.UUID(name.strip('{}')))
            with winreg.OpenKey(key, name, 0, winreg.KEY_READ) as child:
                entry = {'guid': guid}
                for field in ('DistributionName', 'BasePath', 'Version', 'VhdFileName'):
                    try:
                        entry[field] = winreg.QueryValueEx(child, field)[0]
                    except FileNotFoundError:
                        entry[field] = None
                result['entries'].append(entry)
    return result


def owned_registration(snapshot, name, directory, guid=None):
    require(len(snapshot['entries']) == 1, 'Registration inventory changed')
    entry = snapshot['entries'][0]
    require(entry['DistributionName'] == name and entry['Version'] == 2, 'Registration name/version mismatch')
    require(windows_path(entry['BasePath']) == windows_path(directory), 'Registration path mismatch')
    require(guid is None or entry['guid'] == guid, 'Registration GUID changed')
    default = str(uuid.UUID(snapshot['default'].strip('{}'))) if snapshot['default'] else None
    require(default == entry['guid'], 'Unexpected default registration')
    disk = entry['VhdFileName'] or 'ext4.vhdx'
    require(re.fullmatch(r'[A-Za-z0-9][A-Za-z0-9._-]{0,121}\.vhdx', disk, re.I), 'Unsafe disk filename')
    require(not re.match(r'^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)', disk, re.I), 'Reserved disk filename')
    return entry, disk


FACTS = r'''
import ctypes,json,os,platform,pwd,re,stat
from pathlib import Path
paths=['/usr/local/libexec/ncc-local-control','/opt/ncc/app/dist/src/service/local-control.js','/opt/ncc/app/deploy/service/task-control','/opt/ncc/app/dist/src/service/task-control.js','/etc/ncc/desktop-image.json']
for value in paths:
 p=Path(value);s=p.lstat()
 assert stat.S_ISREG(s.st_mode) and s.st_uid==0 and s.st_nlink==1 and not s.st_mode&0o022 and p.resolve()==p
assert platform.machine()=='x86_64'
libc=ctypes.CDLL(None,use_errno=True);libc.syscall.restype=ctypes.c_long
abi=libc.syscall(ctypes.c_long(444),ctypes.c_void_p(0),ctypes.c_size_t(0),ctypes.c_uint(1))
key=Path('/srv/ncc-control/model.key');needed=not key.exists()
if not needed:
 s=key.lstat();assert stat.S_ISREG(s.st_mode) and s.st_uid==pwd.getpwnam('ncc-agent').pw_uid and s.st_nlink==1 and not s.st_mode&0o077
machine_id=Path('/etc/machine-id').read_text().strip()
machine_id_valid=bool(re.fullmatch(r'[0-9a-f]{32}',machine_id)) and machine_id!='0'*32
print(json.dumps({'machineIdInitializedAndValid':machine_id_valid,'machineIdEmpty':machine_id=='','machineIdUninitializedSentinel':machine_id=='uninitialized','kernel':platform.release(),'machine':platform.machine(),'uid':os.getuid(),'pid1':Path('/proc/1/comm').read_text().strip(),'landlockAbi':abi,'landlockErrno':ctypes.get_errno() if abi<0 else 0,'trustedControlFiles':True,'initializationNeeded':needed}))
'''

COUNTS = r'''
import json,sqlite3
from pathlib import Path
p=Path('/var/lib/ncc-access/index.sqlite')
if not p.is_file():print(json.dumps({'status':'database-unavailable'}))
else:
 try:
  db=sqlite3.connect('file:'+str(p)+'?mode=ro',uri=True);db.execute('PRAGMA query_only=ON')
  print(json.dumps({'status':'read','tasks':db.execute('SELECT count(*) FROM tasks').fetchone()[0],'modelSettings':db.execute('SELECT count(*) FROM model_settings').fetchone()[0]}));db.close()
 except Exception:print(json.dumps({'status':'counts-unavailable'}))
'''

DIAGNOSTICS = r'''
import json,os,re,stat,subprocess
from pathlib import Path
machine_id=Path('/etc/machine-id').read_text().strip()
result={'uid':os.getuid(),'euid':os.geteuid(),'gid':os.getgid(),'SUDO_USER':os.environ.get('SUDO_USER'),'pid1':Path('/proc/1/comm').read_text().strip(),'paths':{},'queries':{}}
assert result['SUDO_USER'] is None or re.fullmatch(r'[A-Za-z0-9_-]{1,48}',result['SUDO_USER'])
for value in ['/run','/run/systemd','/run/systemd/private','/run/dbus','/run/dbus/system_bus_socket','/run/user/1000']:
 try:
  info=Path(value).lstat();result['paths'][value]={'present':True,'uid':info.st_uid,'gid':info.st_gid,'mode':oct(stat.S_IMODE(info.st_mode)),'directory':stat.S_ISDIR(info.st_mode),'socket':stat.S_ISSOCK(info.st_mode),'symlink':stat.S_ISLNK(info.st_mode)}
 except FileNotFoundError:result['paths'][value]={'present':False}
commands={
 'system-state':['/usr/bin/systemctl','is-system-running'],
 'fixed-unit-status':['/usr/bin/systemctl','--no-pager','--full','--lines=0','status','dbus.service','ncc-local-init.service','ncc-access.service'],
 'fixed-unit-state':['/usr/bin/systemctl','show','--property=LoadState,ActiveState,SubState,Result,ExecMainCode,ExecMainStatus','dbus.service','ncc-local-init.service','ncc-access.service']
}
def safe(value):
 if re.fullmatch(r'[0-9a-f]{32}',machine_id):
  value=value.replace(machine_id,'[machine-id]').replace(machine_id[:8]+'-'+machine_id[8:12]+'-'+machine_id[12:16]+'-'+machine_id[16:20]+'-'+machine_id[20:],'[machine-id]')
 value=re.sub(r'(?i)\b[0-9a-f]{32}\b|\b[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}\b','[redacted identity]',value)
 return '\n'.join('[redacted credential-related line]' if re.search(r'(?i)authorization|bearer\s|api[_ -]?key|password|passphrase|secret|token[=:]',line) else line for line in value.splitlines())[:8192]
for name,args in commands.items():
 try:
  done=subprocess.run(args,stdout=subprocess.PIPE,stderr=subprocess.PIPE,text=True,timeout=12,check=False,env={'PATH':'/usr/bin:/bin','LANG':'C.UTF-8'})
  result['queries'][name]={'exitCode':done.returncode,'stdout':safe(done.stdout),'stderr':safe(done.stderr)}
 except subprocess.TimeoutExpired:result['queries'][name]={'exitCode':None,'timedOut':True}
print(json.dumps(result))
'''

SOURCE_AND_UI = r'''
import hashlib,json,os,pwd,re,sqlite3,stat,subprocess,sys,urllib.request
from html.parser import HTMLParser
from pathlib import Path
context=json.load(sys.stdin);manifest=context['manifest'];expected=context['expected']
assert manifest['sourceArchiveSha256']==expected['sourceArchiveSha256'] and len(manifest['files'])==531
for name,digest in manifest['files'].items():
 p=Path('/opt/ncc/app')/name;s=p.lstat()
 assert stat.S_ISREG(s.st_mode) and not p.is_symlink() and p.resolve()==p and s.st_uid==0 and not s.st_mode&0o022
 with p.open('rb') as stream:assert hashlib.file_digest(stream,'sha256').hexdigest()==digest,'Installed source mismatch'
metadata=Path('/etc/ncc/desktop-image.json').read_bytes();assert hashlib.sha256(metadata).hexdigest()==expected['installedMetadataSha256']
build=json.loads(metadata);assert build['buildId']==expected['buildId'] and build['sourceArchiveSha256']==expected['sourceArchiveSha256'] and build['sourceCommit']==expected['guestSourceCommit']
machine=Path('/etc/machine-id').read_text().strip();machine_valid=bool(re.fullmatch('[0-9a-f]{32}',machine)) and machine!='0'*32
dbus=Path('/var/lib/dbus/machine-id');dbus_link=dbus.is_symlink() and os.readlink(dbus)=='/etc/machine-id'
units={}
for name in ['ncc-local-init.service','ncc-access.service','dbus.service','systemd-firstboot.service']:
 done=subprocess.run(['/usr/bin/systemctl','show',name,'--property=Id,ActiveState,SubState,Result,MainPID,ConditionResult'],stdout=subprocess.PIPE,stderr=subprocess.PIPE,text=True,timeout=12,check=False,env={'PATH':'/usr/bin:/bin','LANG':'C.UTF-8'})
 assert done.returncode==0
 units[name]=dict(line.split('=',1) for line in done.stdout.splitlines() if '=' in line)
key=Path('/srv/ncc-control/model.key');trusted_key=False
if key.exists():
 s=key.lstat();trusted_key=stat.S_ISREG(s.st_mode) and s.st_uid==pwd.getpwnam('ncc-agent').pw_uid and s.st_nlink==1 and not s.st_mode&0o077
automatic=units['ncc-local-init.service']['ActiveState']=='active' and units['ncc-local-init.service']['SubState']=='exited' and units['ncc-local-init.service'].get('Result')=='success' and units['ncc-access.service']['ActiveState']=='active' and units['ncc-access.service']['SubState']=='running' and units['dbus.service']['ActiveState']=='active' and trusted_key
firstboot=units['systemd-firstboot.service'];skipped=firstboot.get('MainPID')=='0' and firstboot.get('ConditionResult')=='no'
result={'installedFilesChecked':531,'allInstalledFilesMatched':True,'installedMetadataSha256':hashlib.sha256(metadata).hexdigest(),'uiTsSha256':manifest['files']['src/report/ui-assets.ts'],'uiCompiledJsSha256':manifest['files']['dist/src/report/ui-assets.js'],'machineIdInitializedAndValid':machine_valid,'dbusMachineIdSymlinkPreserved':dbus_link,'unitStates':units,'productCredentialPresentAndTrustedWithoutReadingIt':trusted_key,'automaticProductServicesVerified':bool(automatic),'interactiveFirstbootSkipped':skipped,'mutationsAttempted':False,'httpUiVerified':False,'userStateCounts':{'status':'unavailable'}}
class Page(HTMLParser):
 def __init__(self):super().__init__();self.kind=None;self.scripts=[];self.styles=[]
 def handle_starttag(self,tag,attrs):
  a=dict(attrs)
  if tag=='script' and a.get('type')!='application/json':self.kind='script';self.scripts.append('')
  elif tag=='style':self.kind='style';self.styles.append('')
 def handle_endtag(self,tag):
  if tag==self.kind:self.kind=None
 def handle_data(self,data):
  if self.kind=='script':self.scripts[-1]+=data
  elif self.kind=='style':self.styles[-1]+=data
try:
 with urllib.request.urlopen('http://127.0.0.1:4180/',timeout=20) as response:html=response.read(2*1024**2+1);assert response.status==200 and len(html)<=2*1024**2
 page=Page();page.feed(html.decode());assert len(page.scripts)==1 and len(page.styles)==1
 actual={'script':hashlib.sha256(page.scripts[0].encode()).hexdigest(),'style':hashlib.sha256(page.styles[0].encode()).hexdigest()}
 result.update({'httpUiSha256':actual,'httpUiVerified':actual==expected['httpUiSha256'],'htmlBytes':len(html),'httpUiRequest':'unauthenticated-read-only-GET-root'})
except Exception as error:result['httpUiErrorType']=type(error).__name__
try:
 db=sqlite3.connect('file:/var/lib/ncc-access/index.sqlite?mode=ro',uri=True);db.execute('PRAGMA query_only=ON')
 counts={table:db.execute('SELECT count(*) FROM '+table).fetchone()[0] for table in ['tasks','materials','detections','model_settings']};db.close()
 result['userStateCounts']={'status':'read',**counts}
except Exception as error:result['userStateCountErrorType']=type(error).__name__
print(json.dumps(result))
'''

BOOT_OBSERVE = r'''
import json,os,re,stat,subprocess,time
from pathlib import Path
machine_id=Path('/etc/machine-id').read_text().strip()
started=time.monotonic();deadline=started+180
result={'maximumSeconds':180,'maximumSamples':6,'intervalSeconds':30,'mutationsAttempted':False,'initialDetails':{},'samples':[]}
def scrub(value):
 if re.fullmatch(r'[0-9a-f]{32}',machine_id):
  value=value.replace(machine_id,'[machine-id]').replace(machine_id[:8]+'-'+machine_id[8:12]+'-'+machine_id[12:16]+'-'+machine_id[16:20]+'-'+machine_id[20:],'[machine-id]')
 value=re.sub(r'(?i)\b[0-9a-f]{32}\b|\b[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}\b','[redacted identity]',value)
 return '\n'.join('[redacted credential-related line]' if re.search(r'(?i)authorization|bearer\s|api[_ -]?key|password|passphrase|secret|token[=:]',line) else line for line in value.splitlines())
def query(args,limit=4096):
 remaining=deadline-time.monotonic()
 if remaining<0.1:return {'status':'observation-deadline'}
 try:
  done=subprocess.run(args,stdout=subprocess.PIPE,stderr=subprocess.PIPE,text=True,timeout=min(8,remaining),check=False,env={'PATH':'/usr/bin:/bin','LANG':'C.UTF-8'})
  output=scrub(done.stdout);errors=scrub(done.stderr)
  return {'exitCode':done.returncode,'stdout':output[:limit],'stderr':errors[:min(limit,2048)],'stdoutTruncated':len(output)>limit,'stderrTruncated':len(errors)>min(limit,2048)}
 except subprocess.TimeoutExpired:return {'status':'query-timeout'}
units=['sysinit.target','basic.target','multi-user.target','dbus.socket','dbus.service','ncc-local-init.service','ncc-access.service']
jobs=query(['/usr/bin/systemctl','--no-pager','--no-legend','list-jobs'],8192)
result['initialDetails']['jobs']=jobs
blocked=[]
for line in jobs.get('stdout','').splitlines():
 fields=line.split()
 if len(fields)>=4 and fields[0].isdigit() and re.fullmatch(r'[A-Za-z0-9][A-Za-z0-9:@_.\\-]{0,191}',fields[1]) and fields[3] in ('waiting','running'):
  blocked.append(fields[1])
result['initialDetails']['fixedDependencies']=query(['/usr/bin/systemctl','show','--property=Id,After,Requires,Wants,Job,ActiveState,SubState',*units],8192)
result['initialDetails']['blockedUnits']=blocked[:12]
if blocked:result['initialDetails']['blockedDependencies']=query(['/usr/bin/systemctl','show','--property=Id,After,Requires,Wants,Job,ActiveState,SubState,JobTimeoutUSec,JobRunningTimeoutUSec',*blocked[:12]],8192)
result['initialDetails']['criticalChain']=query(['/usr/bin/systemd-analyze','--no-pager','critical-chain','basic.target','multi-user.target'],4096)
result['initialDetails']['bootWarnings']=query(['/usr/bin/journalctl','--no-pager','-b','--priority=warning','--lines=30','--output=short-monotonic'],4096)
result['initialDetails']['runMount']=query(['/usr/bin/findmnt','--noheadings','--output','TARGET,FSTYPE,OPTIONS','--target','/run'],1024)
result['initialDetails']['cgroupMount']=query(['/usr/bin/findmnt','--noheadings','--output','TARGET,FSTYPE,OPTIONS','--target','/sys/fs/cgroup'],1024)
fstab=[]
for line in Path('/etc/fstab').read_text().splitlines():
 fields=line.split()
 if fields and not fields[0].startswith('#') and len(fields)>=4:fstab.append({'target':fields[1],'type':fields[2],'options':fields[3]})
result['initialDetails']['fstabEntries']=fstab
result['initialDetails']['wslBooleanConfiguration']=[line.strip() for line in Path('/etc/wsl.conf').read_text().splitlines() if re.fullmatch(r'\s*(?:systemd|enabled|mountFsTab|appendWindowsPath|generateResolvConf)\s*=\s*(?:true|false)\s*',line,re.I)]
result['initialDetails']['networkConfigurationFiles']=[{'name':p.name,'bytes':p.lstat().st_size,'symlink':p.is_symlink()} for directory in ['/etc/netplan','/etc/systemd/network'] if Path(directory).is_dir() for p in Path(directory).iterdir() if p.is_file() or p.is_symlink()][:32]
sampling_started=time.monotonic()
for index in range(6):
 target=sampling_started+index*30
 if time.monotonic()<target:time.sleep(min(target-time.monotonic(),max(0,deadline-time.monotonic())))
 if time.monotonic()>=deadline:break
 sample={'index':index,'elapsedSeconds':round(time.monotonic()-started,3),'uptime':Path('/proc/uptime').read_text().split()[0]}
 sample['systemState']=query(['/usr/bin/systemctl','is-system-running'],256)
 sample['jobs']=query(['/usr/bin/systemctl','--no-pager','--no-legend','list-jobs'],1536)
 sample['fixedUnitStates']=query(['/usr/bin/systemctl','show','--property=Id,ActiveState,SubState,Job',*units],2048)
 sample['systemBusSocketPresent']=Path('/run/dbus/system_bus_socket').is_socket()
 result['samples'].append(sample)
result['elapsedSeconds']=round(time.monotonic()-started,3)
print(json.dumps(result))
'''


class Probe:
    def __init__(self, kit, material_receipt):
        require(os.name == 'nt' and os.environ.get('GITHUB_ACTIONS') == 'true' and os.environ.get('RUNNER_ENVIRONMENT') == 'github-hosted', 'Only an ephemeral GitHub-hosted Windows runner is allowed')
        require(not any(os.environ.get(key) for key in ['GH_TOKEN', 'GITHUB_TOKEN', 'GH_ENTERPRISE_TOKEN', 'GITHUB_ENTERPRISE_TOKEN']), 'Download credentials must not enter the guest step')
        require(isinstance(PINS['materialAssetId'], int) and PINS['materialAssetId'] > 0, 'Final uploaded material asset is not pinned')
        self.material_receipt = material_receipt
        self.kit = kit.resolve(strict=True)
        self.wsl = Path(os.environ['SystemRoot']) / 'System32/wsl.exe'
        self.name = 'Tianpeng-Probe-' + os.environ['GITHUB_RUN_ID'] + '-' + uuid.uuid4().hex
        self.installation = str(uuid.uuid4())
        self.root = self.directory = self.marker = None
        self.guid = self.disk = self.disk_id = None
        self.guest_owned = False
        self.report = {'schemaVersion': 1, 'workflowRun': os.environ['GITHUB_RUN_ID'], 'probeSourceCommit': os.environ['GITHUB_SHA'], 'productSourceCommit': PINS['productSourceCommit'], 'guestBuildSourceCommit': PINS['guestSourceCommit'], 'runnerImageVersion': os.environ.get('ImageVersion'), 'scope': 'ephemeral-final-image-wsl-component-probe-without-model-or-human-approval', 'distribution': self.name, 'installationId': self.installation, 'importAttempts': 0, 'modelInferenceAttempted': False, 'realModelRequests': 0, 'humanApprovalPerformed': False, 'humanApprovalRuns': 0, 'taskScenarioAcceptancePerformed': False, 'manualCredentialInitializationPerformed': False, 'manualProductServiceStartPerformed': False, 'inputSource': None, 'commands': [], 'fullStrictPassed': False, 'finalImageComponentPassed': False, 'fullNativeApplicationAcceptancePassed': False, 'cleanup': {'status': 'not-needed'}}

    def run(self, label, args, timeout, expose=False, input_data=None):
        entry = {'operation': label, 'timeoutSeconds': timeout, 'timedOut': False, 'exitCode': None}
        output = errors = b''
        process = None
        try:
            process = subprocess.Popen([str(x) for x in args], stdout=subprocess.PIPE, stderr=subprocess.PIPE, stdin=subprocess.PIPE if input_data is not None else subprocess.DEVNULL, env={**os.environ, 'WSLENV': ''})
            try:
                output, errors = process.communicate(input=input_data, timeout=timeout)
            except subprocess.TimeoutExpired:
                entry['timedOut'] = True
                process.kill()  # Only this explicitly launched query/import client; never a distro/platform shutdown.
                try:
                    output, errors = process.communicate(timeout=5)
                except subprocess.TimeoutExpired:
                    process.stdout.close(); process.stderr.close()
                    entry['outputStatus'] = 'unknown-after-client-timeout'
            entry['exitCode'] = process.poll()
        except OSError as error:
            entry['error'] = type(error).__name__
        if expose:
            entry['stdout'] = decode(output)[:16384]
            entry['stderr'] = decode(errors)[:16384]
        else:
            entry['stdoutBytes'] = len(output); entry['stderrBytes'] = len(errors)
        if input_data is not None:
            entry['stdinBytes'] = len(input_data)
        self.report['commands'].append(entry)
        return entry, decode(output)

    def checked(self, label, args, timeout=30, expose=False):
        result, output = self.run(label, args, timeout, expose)
        require(result['exitCode'] == 0 and not result['timedOut'], label + ' failed or outcome unknown')
        return output

    def guest(self, label, args, root=False, timeout=45):
        return self.checked(label, [self.wsl, '--distribution', self.name, '--user', 'root' if root else 'ncc-desktop', '--exec', *args], timeout)

    def identify(self, expected):
        value = json.loads(self.guest('identify', ['/usr/local/libexec/ncc-local-control', 'identify']))
        require(set(value) == {'buildId', 'architecture', 'version', 'installationId'}, 'Unexpected guest identity fields')
        require(value['buildId'] == self.build_id and value['architecture'] == 'x64' and value['installationId'] == expected, 'Guest identity/installation mismatch')
        return value

    def verify_host(self):
        require(identity(ordinary(self.root, True)) == self.root_id, 'Private directory identity changed')
        for parent in self.root.parents:
            ordinary(parent, True)
        stamp = ordinary(self.marker)
        require(identity(stamp) == self.marker_id and stamp.st_size == len(self.marker_bytes), 'Installation marker identity changed')
        with self.marker.open('rb') as source:
            require(identity(os.fstat(source.fileno())) == self.marker_id and source.read(8193) == self.marker_bytes, 'Installation marker changed')
        require(identity(ordinary(self.marker)) == self.marker_id, 'Installation marker path changed')
        entry, disk = owned_registration(registry(), self.name, self.directory, self.guid)
        ordinary(self.directory, True)
        require(disk == self.disk and identity(ordinary(self.directory / disk)) == self.disk_id, 'Guest disk identity changed')
        return entry

    def create_private_root(self):
        parent = canonical_directory(Path(os.environ['RUNNER_TEMP']))
        whoami = Path(os.environ['SystemRoot']) / 'System32/whoami.exe'
        text = self.checked('current-user-sid', [whoami, '/user', '/fo', 'csv', '/nh'])
        sid = list(csv.reader(io.StringIO(text)))[0][-1]
        require(re.fullmatch(r'S-1-(?:\d+-)+\d+', sid), 'Unexpected current user SID')
        self.root = parent / ('tianpeng-wsl-full-' + uuid.uuid4().hex)
        class SecurityAttributes(ctypes.Structure):
            _fields_ = [('nLength', wintypes.DWORD), ('lpSecurityDescriptor', ctypes.c_void_p), ('bInheritHandle', wintypes.BOOL)]
        advapi = ctypes.WinDLL('advapi32', use_last_error=True)
        kernel = ctypes.WinDLL('kernel32', use_last_error=True)
        advapi.ConvertStringSecurityDescriptorToSecurityDescriptorW.argtypes = [wintypes.LPCWSTR, wintypes.DWORD, ctypes.POINTER(ctypes.c_void_p), ctypes.POINTER(wintypes.DWORD)]
        advapi.ConvertStringSecurityDescriptorToSecurityDescriptorW.restype = wintypes.BOOL
        kernel.CreateDirectoryW.argtypes = [wintypes.LPCWSTR, ctypes.POINTER(SecurityAttributes)]
        kernel.CreateDirectoryW.restype = wintypes.BOOL
        kernel.LocalFree.argtypes = [ctypes.c_void_p]
        descriptor = ctypes.c_void_p()
        require(advapi.ConvertStringSecurityDescriptorToSecurityDescriptorW('D:P(A;OICI;FA;;;SY)(A;OICI;FA;;;' + sid + ')', 1, ctypes.byref(descriptor), None), 'Private DACL creation failed')
        try:
            attributes = SecurityAttributes(ctypes.sizeof(SecurityAttributes), descriptor, False)
            require(kernel.CreateDirectoryW(str(self.root), ctypes.byref(attributes)), 'Private directory creation failed')
        finally:
            kernel.LocalFree(descriptor)
        self.root_id = identity(ordinary(self.root, True))
        self.directory = self.root / 'guest'
        self.marker = self.root / 'installation.json'
        self.marker_bytes = json.dumps({'run': self.report['workflowRun'], 'distribution': self.name, 'installationId': self.installation, 'buildId': self.build_id, 'directory': str(self.directory)}, sort_keys=True).encode()
        with self.marker.open('xb') as target:
            target.write(self.marker_bytes); target.flush(); os.fsync(target.fileno())
        self.marker_id = identity(ordinary(self.marker))
        self.report['privateHostDirectory'] = {'path': str(self.root), 'protectedDacl': True, 'markerCreatedExclusively': True}

    def execute(self):
        self.report['inputSource'] = load_material_receipt(self.material_receipt)
        self.checked('wsl-version', [self.wsl, '--version'], expose=True)
        self.checked('wsl-status', [self.wsl, '--status'], expose=True)
        names = self.checked('existing-distributions', [self.wsl, '--list', '--quiet'])
        before = registry()
        require(not names.strip() and not before['entries'], 'Existing distributions found; import refused')
        self.report['initialHost'] = {'distributionCount': 0, 'effectiveDefaultPresent': False, 'staleDefaultValuePresent': before['default'] is not None, 'ephemeralRunner': True}
        item, image_path, expected_source, provenance = validate_kit(self.kit)
        self.build_id = str(uuid.UUID(item['buildId']))
        self.report['materials'] = {'buildId': self.build_id, 'manifestSha256': PINS['manifestSha256'], 'imageProvenanceSha256': PINS['provenanceSha256'], 'imageSha256': PINS['imageSha256'], 'guestSourceArchiveSha256': PINS['sourceArchiveSha256'], 'guestSourceManifestSha256': PINS['sourceManifestSha256']}
        self.report['wslDerivation'] = provenance['wslDerivation']
        self.create_private_root()
        # Recheck the global inventory immediately before the only import attempt.
        require(not self.checked('pre-import-distributions', [self.wsl, '--list', '--quiet']).strip() and not registry()['entries'], 'Host inventory changed before import')
        self.report['importAttempts'] += 1
        self.report['cleanup'] = {'status': 'unknown-until-ownership-proven'}
        self.checked('import-once', [self.wsl, '--import', self.name, self.directory, image_path, '--version', '2'], 600, True)
        entry, self.disk = owned_registration(registry(), self.name, self.directory)
        self.guid = entry['guid']; self.disk_id = identity(ordinary(self.directory / self.disk))
        self.report['firstImportAutomaticallyBecameDefault'] = True
        self.report['registration'] = {'guid': self.guid, 'basePath': str(self.directory), 'version': 2}
        self.verify_host()
        facts = json.loads(self.guest('guest-kernel-and-abi', ['/usr/bin/python3', '-c', FACTS], timeout=120))
        require(facts['machine'] == 'x86_64' and facts['uid'] == 1000 and facts['trustedControlFiles'] is True, 'Unexpected guest facts')
        self.report['guestFacts'] = facts
        self.report['initialGuestIdentity'] = self.identify(None)
        self.verify_host()
        self.guest('claim-installation-once', ['/usr/local/libexec/ncc-local-control', 'own', self.installation], root=True)
        self.report['guestIdentity'] = self.identify(self.installation)
        self.guest_owned = True
        self.report['bootObservation'] = json.loads(self.guest('bounded-read-only-systemd-boot-observation', ['/usr/bin/python3', '-c', BOOT_OBSERVE], root=True, timeout=210))
        self.report['diagnosticsAfterAutomaticBoot'] = json.loads(self.guest('fixed-diagnostics-after-automatic-boot', ['/usr/bin/python3', '-c', DIAGNOSTICS], root=True, timeout=50))
        self.report['effectsBefore'] = json.loads(self.guest('read-counts-before', ['/usr/bin/python3', '-c', COUNTS], root=True))
        result, output = self.run('actual-full-preflight', [self.wsl, '--distribution', self.name, '--user', 'root', '--exec', '/opt/ncc/app/deploy/service/task-control', 'probe', 'default', 'default'], 75, True)
        require(not result['timedOut'] and result['exitCode'] in (0, 2), 'Full preflight failed or outcome unknown')
        receipt = json.loads(output)
        required = {'node', 'linux-identity', 'landlock', 'namespace-isolation', 'cgroup', 'resource-helper', 'profile', 'task-roots', 'scratch-tmpfs'}
        require(receipt['schemaVersion'] == 1 and len(receipt['checks']) == 9 and {c['id'] for c in receipt['checks']} == required and receipt['kernel'] == facts['kernel'], 'Invalid actual strict receipt')
        self.report['strict'] = receipt
        self.report['fullStrictPassed'] = result['exitCode'] == 0 and receipt['ready'] is True and all(c['status'] == 'pass' for c in receipt['checks'])
        context = json.dumps({'manifest': expected_source, 'expected': PINS}, separators=(',', ':')).encode()
        require(len(context) <= 2 * 1024 ** 2, 'Expected source manifest is too large')
        source_result, source_output = self.run('actual-531-files-and-http-ui-read-only', [self.wsl, '--distribution', self.name, '--user', 'root', '--exec', '/usr/bin/python3', '-c', SOURCE_AND_UI], 150, input_data=context)
        require(source_result['exitCode'] == 0 and not source_result['timedOut'], 'Actual source/UI verification failed or outcome unknown')
        observed = json.loads(source_output)
        self.report['sourceAndUi'] = observed
        self.report['effectsAfter'] = json.loads(self.guest('read-counts-after', ['/usr/bin/python3', '-c', COUNTS], root=True))
        counts = observed['userStateCounts']
        self.report['finalImageComponentPassed'] = self.report['fullStrictPassed'] and observed['installedFilesChecked'] == 531 and observed['allInstalledFilesMatched'] is True and observed['httpUiVerified'] is True and observed['automaticProductServicesVerified'] is True and observed['interactiveFirstbootSkipped'] is True and observed['machineIdInitializedAndValid'] is True and observed['dbusMachineIdSymlinkPreserved'] is True and counts.get('status') == 'read' and all(counts.get(name) == 0 for name in ['tasks', 'materials', 'detections', 'model_settings'])

    def cleanup(self):
        if not self.report['importAttempts']:
            return
        if not self.guest_owned:
            self.report['cleanup'] = {'status': 'unknown-retained', 'reason': 'Guest installation marker was not confirmed; no stop/unregister attempted'}
            return
        try:
            self.verify_host()
            self.identify(self.installation)
            self.verify_host()
            self.checked('terminate-owned-once', [self.wsl, '--terminate', self.name], 45, True)
            self.verify_host()  # Never start the guest again after termination.
            self.checked('unregister-owned-once', [self.wsl, '--unregister', self.name], 60, True)
            after = registry()
            names = self.checked('post-cleanup-distributions', [self.wsl, '--list', '--quiet'])
            require(not after['entries'] and not names.strip(), 'Cleanup registration outcome unknown')
            self.report['cleanup'] = {'status': 'confirmed-unregistered', 'remainingDistributionCount': 0, 'extraDefaultMutationPerformed': False, 'hostFilesLeftForEphemeralRunner': True}
        except Exception as error:
            self.report['cleanup'] = {'status': 'unknown-retained', 'reason': str(error)[:500]}


def main():
    parser = argparse.ArgumentParser(); parser.add_argument('--kit', type=Path, required=True); parser.add_argument('--material-receipt', type=Path, required=True); parser.add_argument('--output', type=Path, required=True)
    args = parser.parse_args()
    probe = Probe(args.kit, args.material_receipt)
    try:
        probe.execute()
    except Exception as error:
        probe.report['failure'] = str(error)[:500]
    finally:
        probe.cleanup()
        args.output.parent.mkdir(parents=True, exist_ok=True)
        with args.output.open('x', encoding='utf-8') as target:
            json.dump(probe.report, target, indent=2); target.write('\n')
        print(json.dumps(probe.report, indent=2), flush=True)
    return 0 if probe.report['finalImageComponentPassed'] and probe.report['cleanup']['status'] == 'confirmed-unregistered' else 1


if __name__ == '__main__':
    sys.exit(main())
