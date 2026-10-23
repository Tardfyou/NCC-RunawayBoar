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
 return '\n'.join('[redacted credential-related line]' if re.search(r'(?i)authorization|bearer\s|api[_ -]?key|password|passphrase|secret|token[=:]',line) else line for line in value.splitlines())[:8192]
for name,args in commands.items():
 try:
  done=subprocess.run(args,stdout=subprocess.PIPE,stderr=subprocess.PIPE,text=True,timeout=12,check=False,env={'PATH':'/usr/bin:/bin','LANG':'C.UTF-8'})
  result['queries'][name]={'exitCode':done.returncode,'stdout':safe(done.stdout),'stderr':safe(done.stderr)}
 except subprocess.TimeoutExpired:result['queries'][name]={'exitCode':None,'timedOut':True}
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
    def __init__(self, kit):
        require(os.name == 'nt' and os.environ.get('GITHUB_ACTIONS') == 'true' and os.environ.get('RUNNER_ENVIRONMENT') == 'github-hosted', 'Only an ephemeral GitHub-hosted Windows runner is allowed')
        self.kit = kit.resolve(strict=True)
        self.wsl = Path(os.environ['SystemRoot']) / 'System32/wsl.exe'
        self.name = 'Tianpeng-Probe-' + os.environ['GITHUB_RUN_ID'] + '-' + uuid.uuid4().hex
        self.installation = str(uuid.uuid4())
        self.root = self.directory = self.marker = None
        self.guid = self.disk = self.disk_id = None
        self.guest_owned = False
        self.report = {'schemaVersion': 1, 'workflowRun': os.environ['GITHUB_RUN_ID'], 'probeSourceCommit': os.environ['GITHUB_SHA'], 'productSourceCommit': '8be2297dc74fdd4518711882d04b0e60f46293ff', 'runnerImageVersion': os.environ.get('ImageVersion'), 'scope': 'ephemeral-product-only-wsl-full-preflight-without-model-or-human-approval', 'distribution': self.name, 'installationId': self.installation, 'importAttempts': 0, 'modelInferenceAttempted': False, 'humanApprovalPerformed': False, 'taskScenarioAcceptancePerformed': False, 'inputSource': {'publishedReleaseId': 421130919, 'installerAssetId': 666951777, 'installerBytes': 1147072104, 'installerSha256': '9a65349fd0ab559b9cee839408e7b9285f7bb6a629d67b9e137ce23157d11362'}, 'commands': [], 'fullStrictPassed': False, 'cleanup': {'status': 'not-needed'}}

    def run(self, label, args, timeout, expose=False):
        entry = {'operation': label, 'timeoutSeconds': timeout, 'timedOut': False, 'exitCode': None}
        output = errors = b''
        process = None
        try:
            process = subprocess.Popen([str(x) for x in args], stdout=subprocess.PIPE, stderr=subprocess.PIPE, stdin=subprocess.DEVNULL, env={**os.environ, 'WSLENV': ''})
            try:
                output, errors = process.communicate(timeout=timeout)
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
        self.checked('wsl-version', [self.wsl, '--version'], expose=True)
        self.checked('wsl-status', [self.wsl, '--status'], expose=True)
        names = self.checked('existing-distributions', [self.wsl, '--list', '--quiet'])
        before = registry()
        require(not names.strip() and not before['entries'], 'Existing distributions found; import refused')
        self.report['initialHost'] = {'distributionCount': 0, 'effectiveDefaultPresent': False, 'staleDefaultValuePresent': before['default'] is not None, 'ephemeralRunner': True}
        manifest = json.loads((self.kit / 'manifest.json').read_text())
        item = manifest['platforms']['win32-x64']
        self.build_id = str(uuid.UUID(item['buildId']))
        image = item['image']; relative = PurePosixPath(image['path'])
        require(image['format'] == 'wsl-rootfs-tar-gz' and not relative.is_absolute() and all(part not in ('', '.', '..') for part in relative.parts), 'Invalid WSL image path/format')
        image_path = self.kit.joinpath(*relative.parts); ordinary(image_path)
        require(image_path.stat().st_size == image['size'], 'Image size mismatch')
        with image_path.open('rb') as source:
            require(hashlib.file_digest(source, 'sha256').hexdigest() == image['sha256'], 'Image digest mismatch')
        provenance = json.loads((self.kit / 'image-provenance.json').read_text())
        expected_source = json.loads(Path('deploy/desktop/guest-source.json').read_text())['sourceArchiveSha256']
        require(provenance['build']['buildId'] == self.build_id and provenance['build']['architecture'] == 'x64' and provenance['build']['sourceArchiveSha256'] == expected_source, 'Guest provenance mismatch')
        self.report['materials'] = {'buildId': self.build_id, 'imageSha256': image['sha256'], 'guestSourceArchiveSha256': expected_source}
        derivation = json.loads((self.kit / 'candidate-derivation.json').read_text())
        require(derivation['recipeSha256'] == '1bb039ede093ca759dce7b7e8a50a65ae71d172c5278de2981c2181f90d67836' and derivation['sourceImageSha256'] == '4e36ff3426e8ce520a3f8c0fc59adb1cfe305fa411586ec39f10e95656b4c37a' and derivation['candidateImageSha256'] == image['sha256'] and derivation['changedMembers'] == ['etc/machine-id'] and derivation['allOtherMemberMetadataAndPayloadsUnchanged'] is True, 'Candidate derivation identity mismatch')
        self.report['candidateDerivation'] = derivation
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
        if facts['initializationNeeded']:
            self.guest('initialize-product-credential-without-reading-it', ['/usr/local/libexec/ncc-local-control', 'init'], root=True)
        self.report['bootObservation'] = json.loads(self.guest('bounded-read-only-systemd-boot-observation', ['/usr/bin/python3', '-c', BOOT_OBSERVE], root=True, timeout=210))
        self.report['diagnosticsBeforeProductStart'] = json.loads(self.guest('fixed-diagnostics-before-start', ['/usr/bin/python3', '-c', DIAGNOSTICS], root=True, timeout=50))
        start, unused = self.run('product-local-control-start-once', [self.wsl, '--distribution', self.name, '--user', 'root', '--exec', '/usr/local/libexec/ncc-local-control', 'start'], 120, True)
        self.report['productServiceStartConfirmed'] = start['exitCode'] == 0 and not start['timedOut']
        self.report['diagnosticsAfterProductStart'] = json.loads(self.guest('fixed-diagnostics-after-start', ['/usr/bin/python3', '-c', DIAGNOSTICS], root=True, timeout=50))
        self.report['effectsBefore'] = json.loads(self.guest('read-counts-before', ['/usr/bin/python3', '-c', COUNTS], root=True))
        result, output = self.run('actual-full-preflight', [self.wsl, '--distribution', self.name, '--user', 'root', '--exec', '/opt/ncc/app/deploy/service/task-control', 'probe', 'default', 'default'], 75, True)
        require(not result['timedOut'] and result['exitCode'] in (0, 2), 'Full preflight failed or outcome unknown')
        receipt = json.loads(output)
        required = {'node', 'linux-identity', 'landlock', 'namespace-isolation', 'cgroup', 'resource-helper', 'profile', 'task-roots', 'scratch-tmpfs'}
        require(receipt['schemaVersion'] == 1 and len(receipt['checks']) == 9 and {c['id'] for c in receipt['checks']} == required and receipt['kernel'] == facts['kernel'], 'Invalid actual strict receipt')
        self.report['strict'] = receipt
        self.report['fullStrictPassed'] = result['exitCode'] == 0 and receipt['ready'] is True and all(c['status'] == 'pass' for c in receipt['checks'])
        self.report['effectsAfter'] = json.loads(self.guest('read-counts-after', ['/usr/bin/python3', '-c', COUNTS], root=True))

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
    parser = argparse.ArgumentParser(); parser.add_argument('--kit', type=Path, required=True); parser.add_argument('--output', type=Path, required=True)
    args = parser.parse_args()
    probe = Probe(args.kit)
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
    return 0 if probe.report['fullStrictPassed'] and probe.report['cleanup']['status'] == 'confirmed-unregistered' else 1


if __name__ == '__main__':
    sys.exit(main())
