/** A single owned Windows WSL lifecycle, on an otherwise empty ephemeral runner.
 * No model, secret export, global WSL configuration, repair, or unknown replay.
 * The controller source is recorded separately from the unchanged published app.
 */
import assert from 'node:assert/strict'
import { spawn, execFileSync } from 'node:child_process'
import { createHash, randomBytes, randomUUID } from 'node:crypto'
import {
  existsSync, lstatSync, mkdirSync, readFileSync, realpathSync,
  statfsSync, writeFileSync, readdirSync
} from 'node:fs'
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from 'node:path'
import { parseArgs } from 'node:util'
import { z } from 'zod'
import { LocalEnvironment, localChildPath, localDigest, localManifest } from '../src/desktop/local.js'
import { ServiceClient } from '../src/desktop/client.js'
import { assertHostDirectory, inspectLocalHost, sameLocalHost, type HostIdentity } from '../src/desktop/local-host.js'
import { verifyLocalBackup, type LocalBackupReceipt } from '../src/desktop/local-backup.js'
import { hashFile, verifyEmbeddedBuild } from './verify-desktop-package.js'

const pins = {
  productCommit: '40cd2df4e44fb03c7fe2c3dc905e7547ed6dec2c',
  releaseTag: 'v0.1.0-desktop.8', installerBytes: 1150647955,
  installerSha256: '91a226c55864920b009dc9717d514173dc51ebc9f6c52fbfc87afed1533be3b1',
  originalReceiptSha256: '230508418f27eebe894f81be5cea4a51a698b6e0cb4f921f2cb469f7365e5a2d',
  manifestSha256: 'f50f24a3b9aebc94c1e1fc9125ae27deb1d422c81fd85026ea3f97a4638f1099',
  provenanceSha256: '0ae6bc4a03b47b00b2b1b8cb9752fded3ddf30032215ff664cfa204cb63f8baf',
  imageSha256: '4df27ac58d7e50334de296134e1fa16f83c2dadfefa48c5de80710a9405e4698',
  imageBytes: 1044275558, logicalInputBytes: 3165573120,
  buildId: 'a191c9eb-1c13-4852-8794-b5ef5bd0c310',
  sourceManifestSha256: '30693a97e2519474abe171d698fb0b66378429700273cb8be3f4fad8ae9ef00a',
  sourceArchiveSha256: '9d0c46e738f0f9eaa2119bf10b7b0b1e78a996acf7229752ee1d6efc7662ef40',
  guestSourceCommit: '7413bda4820ac3904710f59beb07237b3520669d',
  installedMetadataSha256: '20ceb319a3bf0a4942260ef8de8e0a7a085f3b2d960df4b3c7dc65fd9b26e708',
  httpUiSha256: { script: 'a49bb69dc47c0b99f84263b184125646721f4e8302382f5aa0c2fb6fd145cdd5', style: 'f5cad3f753a4c57f12a7e29a079c0c80f37f618e0ca9752289ad25dcec08cb78' }
} as const
const { values } = parseArgs({ options: Object.fromEntries(
  ['app', 'installer', 'source-checkout', 'original-receipt', 'release-tag', 'output']
    .map(name => [name, { type: 'string' as const }])
) })
const commands: Array<Record<string, unknown>> = [], spaceSamples: Array<Record<string, unknown>> = []
const report: Record<string, unknown> = {
  schemaVersion: 1, workflowRun: process.env.GITHUB_RUN_ID ?? null,
  scope: 'native-windows-product-controller-encrypted-backup-remove-restore-component',
  passed: false, phases: [], commands, spaceSamples,
  realModelRequests: 0, humanApprovalRuns: 0, taskRequests: 0,
  installerUiVerified: false, productionCredentialInvalidationVerified: false,
  formalProductAcceptancePassed: false, globalWslConfigurationWrites: 0,
  productPrepareCalls: 0, productRestoreCalls: 0, initialRegistrationVerified: false, restoredRegistrationVerified: false,
  cleanup: { status: 'not-needed' }
}
const phases = report.phases as Array<Record<string, unknown>>
const margin = 1024 ** 3
const sha = (bytes: Buffer | string) => createHash('sha256').update(bytes).digest('hex')
let output: string | undefined, local: LocalEnvironment | undefined
let privateRoot: string | undefined, rootStamp: ReturnType<typeof assertHostDirectory> | undefined
let marker: { path: string; sha256: string; dev: string; ino: string } | undefined
let hostPin: { host: HostIdentity; dev: string; ino: string } | undefined
let installationId: string | undefined, instanceId: string | undefined
let activePhase = 'bootstrap'
function phase(name: string) { activePhase = name; phases.push({ phase: name, at: new Date().toISOString() }) }
function inside(path: string, parent: string) {
  const rel = relative(parent, path)
  return !!rel && rel !== '..' && !rel.startsWith('..' + sep) && !isAbsolute(rel)
}
function file(path: string, maximum = Number.MAX_SAFE_INTEGER) {
  assertHostDirectory(dirname(path))
  const s = lstatSync(path, { bigint: true })
  assert(s.isFile() && !s.isSymbolicLink() && s.nlink === 1n && s.size <= BigInt(maximum))
  assert.equal(realpathSync.native(path).toLowerCase(), resolve(path).toLowerCase())
  return s
}
function json(path: string, maximum = 262144) { file(path, maximum); return JSON.parse(readFileSync(path, 'utf8')) }
function decode(bytes: Buffer) {
  return (bytes[0] === 255 && bytes[1] === 254 || bytes.subarray(0, 64).includes(0)
    ? bytes.toString('utf16le') : bytes.toString('utf8')).replace(/^\uFEFF/u, '').replaceAll('\0', '')
}
async function run(label: string, executable: string, args: string[], timeout = 30000, input?: string) {
  const record: Record<string, unknown> = { label, timeoutMs: timeout, exitCode: null, timedOut: false }
  commands.push(record)
  return await new Promise<{ code: number | null; text: string }>((done, reject) => {
    const child = spawn(executable, args, { windowsHide: true, env: { ...process.env, WSLENV: '' }, stdio: ['pipe', 'pipe', 'pipe'] })
    const chunks: Buffer[] = []; let bytes = 0, errors = 0, settled = false
    const finish = (error?: Error, code: number | null = null) => {
      if (settled) return; settled = true; clearTimeout(timer)
      record.exitCode = code; record.stdoutBytes = bytes; record.stderrBytes = errors
      if (error) reject(error); else done({ code, text: decode(Buffer.concat(chunks)) })
    }
    const timer = setTimeout(() => {
      record.timedOut = true; child.kill() // Only our explicit client; no VM/global kill.
      finish(new Error(label + ': client timeout; guest outcome retained as unknown'))
    }, timeout)
    child.stdout.on('data', (b: Buffer) => {
      bytes += b.length
      if (bytes > 2 * 1024 ** 2) { child.kill(); finish(new Error(label + ': output limit')) }
      else chunks.push(b)
    })
    child.stderr.on('data', (b: Buffer) => { errors += b.length })
    child.stdin.on('error', () => {})
    child.once('error', () => finish(new Error(label + ': command unavailable')))
    child.once('close', code => finish(undefined, code))
    child.stdin.end(input)
  })
}
async function checked(label: string, executable: string, args: string[], timeout = 30000, input?: string) {
  const result = await run(label, executable, args, timeout, input)
  assert.equal(result.code, 0, label + ': failed; no retry')
  return result.text
}
const python = 'python'
const wsl = join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'wsl.exe')
const registrationSchema = z.object({ default: z.string().nullable(), entries: z.array(z.object({
  guid: z.uuid(), DistributionName: z.string().nullable(), BasePath: z.string().nullable(),
  Version: z.number().nullable(), VhdFileName: z.string().nullable()
})) })
async function registry() { return registrationSchema.parse(JSON.parse(await checked('read-wsl-registration', python, ['-B', '-c', registryScript]))) }
async function emptyInventory(label: string, cliReady = true) {
  const inventory = await registry()
  assert.equal(inventory.entries.length, 0, 'Existing WSL registration: do not import or adopt')
  if (cliReady) assert.equal((await checked(label, wsl, ['--list', '--quiet'])).trim(), '')
  return { registeredDistributions: 0, cliListChecked: cliReady, staleDefaultValuePresent: inventory.default !== null }
}
async function guest(label: string, args: string[], root = false, timeout = 120000, input?: string) {
  return await checked(label, wsl, ['--distribution', 'Tianpeng', '--user', root ? 'root' : 'ncc-desktop', '--exec', ...args], timeout, input)
}
async function identify() {
  const value = z.object({ buildId: z.uuid(), architecture: z.literal('x64'), installationId: z.uuid(), version: z.string() })
    .parse(JSON.parse(await guest('verify-product-guest-identity', ['/usr/local/libexec/ncc-local-control', 'identify'])))
  assert.equal(value.buildId, pins.buildId); assert.equal(value.installationId, installationId)
  return value
}
function checkRoot() {
  assert(privateRoot && rootStamp && marker)
  const actual = assertHostDirectory(privateRoot), stamp = file(marker.path, 8192)
  assert.deepEqual(actual, rootStamp)
  assert.equal(String(stamp.dev), marker.dev); assert.equal(String(stamp.ino), marker.ino)
  assert.equal(sha(readFileSync(marker.path)), marker.sha256)
}
async function host(rebind = false) {
  assert(local); checkRoot()
  const actual = await inspectLocalHost(local.directory, async (exe, args) => checked('inspect-product-host', exe, args))
  const inventory = await registry()
  assert.equal(inventory.entries.length, 1)
  const entry = inventory.entries[0]!
  assert.equal(entry.DistributionName?.toLowerCase(), 'tianpeng')
  assert.equal(entry.guid, actual.registrationId)
  assert.equal(inventory.default?.replace(/[{}]/gu, '').toLowerCase(), entry.guid)
  const disk = file(join(actual.directory, actual.diskName))
  if (!rebind) {
    assert(hostPin && sameLocalHost(hostPin.host, actual), 'Host registration/directory changed')
    assert.equal(String(disk.dev), hostPin.dev); assert.equal(String(disk.ino), hostPin.ino)
  } else hostPin = { host: actual, dev: String(disk.dev), ino: String(disk.ino) }
  const observations = (report.hostObservations ??= []) as Array<Record<string, unknown>>
  observations.push({ phase: activePhase, host: actual, diskDev: String(disk.dev), diskIno: String(disk.ino), diskBytes: Number(disk.size), newBinding: rebind })
  return { host: actual, diskBytes: Number(disk.size), diskPath: join(actual.directory, actual.diskName) }
}
function space(label: string, directory: string, needed: number, details: Record<string, unknown> = {}) {
  assertHostDirectory(directory)
  const stat = statfsSync(directory), available = stat.bavail * stat.bsize
  const sample = { phase: label, directory, volumeDevice: String(lstatSync(directory, { bigint: true }).dev), availableBytes: available, requiredBytes: needed, passed: available >= needed, ...details }
  spaceSamples.push(sample); assert(sample.passed, label + ': insufficient free space; guest removal is not authorized')
}
function encryptedBytes(directory: string) {
  return readdirSync(directory).reduce((sum, name) => sum + Number(file(join(directory, name)).size), 0)
}
async function authenticate() {
  assert(local)
  const started = await local.start(true)
  assert(started.code)
  const client = await ServiceClient.pair(started.port, started.code)
  await client.request({ operation: 'instance' })
  if (instanceId) assert.equal(client.instanceId, instanceId)
  instanceId = client.instanceId
  await local.rememberInstance(client.instanceId)
  // Pairing code and bearer token remain solely in these in-memory objects.
  assert.equal(local.expectedInstanceId, instanceId)
  const recorded = json(join(local.directory, 'host-owned.json'))
  assert.equal(recorded.installationId, installationId)
  assert.equal(recorded.buildId, pins.buildId)
  assert.equal(recorded.instanceId, instanceId)
  return { transport: started, authenticated: true }
}
async function oracle(name: string, expectedSource: unknown) {
  const result: Record<string, unknown> = { phase: name, passed: false }
  const observations = (report.oracles ??= []) as Array<Record<string, unknown>>
  observations.push(result)
  const facts = JSON.parse(await guest(name + '-facts', ['/usr/bin/python3', '-c', factsScript]))
  result.facts = facts
  assert.equal(facts.machine, 'x86_64'); assert.equal(facts.uid, 1000)
  assert.equal(facts.trustedControlFiles, true); assert.equal(facts.machineIdInitializedAndValid, true)
  const strictCommand = await run(name + '-full-strict', wsl, ['--distribution', 'Tianpeng', '--user', 'root', '--exec', '/opt/ncc/app/deploy/service/task-control', 'probe', 'default', 'default'], 120000)
  assert(strictCommand.code === 0 || strictCommand.code === 2)
  const strict = JSON.parse(strictCommand.text)
  result.strict = strict
  const ids = ['node', 'linux-identity', 'landlock', 'namespace-isolation', 'cgroup', 'resource-helper', 'profile', 'task-roots', 'scratch-tmpfs']
  assert.equal(strict.ready, true); assert.equal(strict.checks.length, 9)
  assert.deepEqual(strict.checks.map((c: { id: string }) => c.id).sort(), ids.sort())
  assert(strict.checks.every((c: { status: string }) => c.status === 'pass'))
  const observed = JSON.parse(await guest(name + '-531-source-http-ui-counters', ['/usr/bin/python3', '-c', sourceAndUiScript], true, 150000, JSON.stringify({ manifest: expectedSource, expected: pins })))
  result.sourceAndUi = observed
  result.observedAfterExplicitStartAndPairing = true
  result.automaticServiceBootVerifiedByThisOracle = false
  assert.equal(observed.installedFilesChecked, 531); assert.equal(observed.allInstalledFilesMatched, true)
  for (const key of ['httpUiVerified', 'productServicesVerifiedAfterExplicitStart', 'interactiveFirstbootSkipped', 'machineIdInitializedAndValid', 'dbusMachineIdSymlinkPreserved']) assert.equal(observed[key], true)
  assert.equal(observed.userStateCounts.status, 'read')
  for (const table of ['tasks', 'materials', 'detections', 'model_settings']) assert.equal(observed.userStateCounts[table], 0)
  result.passed = true
  return result
}

// Read-only guest oracles adapted from the actual 39921924563 final-image probe;
// here the service state is observed only after explicit product start/pairing.
const registryScript = String.raw`import json,uuid
def require(v,m):
 if not v:raise RuntimeError(m)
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
print(json.dumps(registry()))
`
const privateRootScript = String.raw`import ctypes,json,os,re,sys
from ctypes import wintypes
from pathlib import Path
import subprocess,csv,io
p=Path(sys.argv[1]);assert not p.exists() and p.parent.resolve()==Path(os.environ['RUNNER_TEMP']).resolve()
sid=list(csv.reader(io.StringIO(subprocess.check_output([str(Path(os.environ['SystemRoot'])/'System32/whoami.exe'),'/user','/fo','csv','/nh'],text=True))))[0][-1]
assert re.fullmatch(r'S-1-(?:\d+-)+\d+',sid)
class SA(ctypes.Structure):
 _fields_=[('nLength',wintypes.DWORD),('lpSecurityDescriptor',ctypes.c_void_p),('bInheritHandle',wintypes.BOOL)]
a=ctypes.WinDLL('advapi32',use_last_error=True);k=ctypes.WinDLL('kernel32',use_last_error=True)
a.ConvertStringSecurityDescriptorToSecurityDescriptorW.argtypes=[wintypes.LPCWSTR,wintypes.DWORD,ctypes.POINTER(ctypes.c_void_p),ctypes.POINTER(wintypes.DWORD)];a.ConvertStringSecurityDescriptorToSecurityDescriptorW.restype=wintypes.BOOL
k.CreateDirectoryW.argtypes=[wintypes.LPCWSTR,ctypes.POINTER(SA)];k.CreateDirectoryW.restype=wintypes.BOOL;k.LocalFree.argtypes=[ctypes.c_void_p]
d=ctypes.c_void_p();assert a.ConvertStringSecurityDescriptorToSecurityDescriptorW('D:P(A;OICI;FA;;;SY)(A;OICI;FA;;;'+sid+')',1,ctypes.byref(d),None)
try:
 s=SA(ctypes.sizeof(SA),d,False);assert k.CreateDirectoryW(str(p),ctypes.byref(s))
finally:k.LocalFree(d)
print(json.dumps({'privateRootCreated':True,'protectedDacl':True}))
`
const factsScript = String.raw`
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
`
const sourceAndUiScript = String.raw`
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
result={'installedFilesChecked':531,'allInstalledFilesMatched':True,'installedMetadataSha256':hashlib.sha256(metadata).hexdigest(),'uiTsSha256':manifest['files']['src/report/ui-assets.ts'],'uiCompiledJsSha256':manifest['files']['dist/src/report/ui-assets.js'],'machineIdInitializedAndValid':machine_valid,'dbusMachineIdSymlinkPreserved':dbus_link,'unitStates':units,'productCredentialPresentAndTrustedWithoutReadingIt':trusted_key,'productServicesVerifiedAfterExplicitStart':bool(automatic),'interactiveFirstbootSkipped':skipped,'mutationsAttempted':False,'httpUiVerified':False,'userStateCounts':{'status':'unavailable'}}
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
`

try {
  assert.equal(process.platform, 'win32', 'Native Windows is required')
  assert.equal(process.arch, 'x64'); assert.equal(process.env.GITHUB_ACTIONS, 'true')
  assert.equal(process.env.RUNNER_ENVIRONMENT, 'github-hosted')
  for (const key of ['GH_TOKEN', 'GITHUB_TOKEN', 'GH_ENTERPRISE_TOKEN', 'GITHUB_ENTERPRISE_TOKEN']) assert(!process.env[key], 'Download credentials must not enter this step')
  process.env.WSLENV = '' // Only this process; never a host/global configuration.
  for (const key of ['app', 'installer', 'source-checkout', 'original-receipt', 'release-tag', 'output']) assert(typeof values[key] === 'string', 'Missing ' + key)
  const runner = assertHostDirectory(resolve(process.env.RUNNER_TEMP!)).directory
  const probe = assertHostDirectory(resolve(process.env.PROBE_ROOT!)).directory
  assert(inside(probe, runner))
  const candidateOutput = resolve(values.output as string)
  assert(inside(candidateOutput, join(probe, 'witnesses'))); assertHostDirectory(dirname(candidateOutput))
  assert(!existsSync(candidateOutput)); output = candidateOutput
  report.controllerCommit = execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8', timeout: 30000 }).trim()
  report.controllerSourceSha256 = Object.fromEntries(['src/desktop/local.ts', 'src/desktop/local-backup.ts', 'src/desktop/local-host.ts'].map(path => [path, sha(readFileSync(path))]))
  phase('bind-unchanged-published-installer')
  const app = assertHostDirectory(resolve(values.app as string)).directory
  assert(inside(app, probe))
  const installer = resolve(values.installer as string), originalPath = resolve(values['original-receipt'] as string)
  file(installer); file(originalPath, 65536)
  assert.equal(Number(lstatSync(installer).size), pins.installerBytes); assert.equal(await hashFile(installer), pins.installerSha256)
  const originalRaw = readFileSync(originalPath), original = JSON.parse(originalRaw.toString('utf8'))
  assert.equal(sha(originalRaw), pins.originalReceiptSha256)
  const source = assertHostDirectory(resolve(values['source-checkout'] as string)).directory
  assert.equal(values['release-tag'], pins.releaseTag)
  const embedded = verifyEmbeddedBuild(join(app, 'resources', 'app.asar'), source, pins.releaseTag)
  assert.equal(embedded.sourceCommit, pins.productCommit); assert.equal(original.sourceCommit, pins.productCommit)
  assert.equal(original.sha256, pins.installerSha256); assert.equal(original.asset, basename(installer))
  assert.equal(await hashFile(join(app, 'resources', 'app.asar')), original.appAsarSha256)
  const materials = join(app, 'resources', 'local'), manifestRaw = readFileSync(join(materials, 'manifest.json'))
  assert.equal(sha(manifestRaw), pins.manifestSha256)
  assert.equal(original.localMaterials.bundledManifestSha256, pins.manifestSha256)
  const manifest = localManifest.parse(JSON.parse(manifestRaw.toString('utf8'))), item = manifest.platforms['win32-x64']!
  assert.equal(item.buildId, pins.buildId); assert.equal(item.image.sha256, pins.imageSha256); assert.equal(item.image.size, pins.imageBytes)
  for (const entry of [item.image, ...item.tools]) assert.equal(await localDigest(localChildPath(materials, entry.path)), entry.sha256)
  assert.equal(await hashFile(join(materials, 'image-provenance.json')), pins.provenanceSha256)
  const expectedSourceRaw = readFileSync(join(source, 'deploy/desktop/guest-source.json'))
  assert.equal(sha(expectedSourceRaw), pins.sourceManifestSha256)
  const expectedSource = JSON.parse(expectedSourceRaw.toString('utf8'))
  assert.equal(Object.keys(expectedSource.files).length, 531)
  report.input = { publishedProductCommit: pins.productCommit, releaseTag: pins.releaseTag, installerSha256: pins.installerSha256, originalReceiptSha256: pins.originalReceiptSha256, installedArchiveSha256: original.appAsarSha256, manifestSha256: pins.manifestSha256, provenanceSha256: pins.provenanceSha256, imageSha256: pins.imageSha256, guestSourceCommit: pins.guestSourceCommit, guestSourceArchiveSha256: pins.sourceArchiveSha256 }
  phase('read-existing-platform-and-refuse-existing-distributions')
  const version = await run('wsl-version', wsl, ['--version'])
  const status = await run('wsl-status', wsl, ['--status'])
  report.platform = { runnerImageVersion: process.env.ImageVersion ?? null, versionQueryExitCode: version.code, statusQueryExitCode: status.code, version: version.code === 0 ? version.text.trim() : null, setup: 'existing-system-runtime-or-public-prepare-system-authorization-only', separateMsiOrFeatureSetupPerformed: false }
  report.initialInventory = await emptyInventory('initial-distributions', status.code === 0)
  privateRoot = join(runner, 'tianpeng-maintenance-' + process.env.GITHUB_RUN_ID + '-' + randomUUID())
  await checked('create-exclusive-private-dacl-root', python, ['-B', '-c', privateRootScript, privateRoot])
  rootStamp = assertHostDirectory(privateRoot)
  const markerPath = join(privateRoot, 'owner.json'), markerBytes = JSON.stringify({ run: process.env.GITHUB_RUN_ID, nonce: randomUUID(), directory: privateRoot, productCommit: pins.productCommit, buildId: pins.buildId })
  writeFileSync(markerPath, markerBytes, { flag: 'wx', mode: 0o600, flush: true })
  const mark = file(markerPath)
  marker = { path: markerPath, sha256: sha(markerBytes), dev: String(mark.dev), ino: String(mark.ino) }
  const directory = join(privateRoot, 'local'), backups = join(privateRoot, 'backups')
  mkdirSync(directory); mkdirSync(backups)
  report.privateHostRoot = { directory: privateRoot, rootIdentity: rootStamp, protectedDacl: true, exclusiveMarker: true, markerSha256: marker.sha256, markerDev: marker.dev, markerIno: marker.ino }
  const retainedBytes = pins.imageBytes + Number(file(join(materials, 'image-provenance.json')).size) + 65536
  // Actual VHD length is sampled after prepare. This planning estimate is not a
  // guarantee; all destructive confirmation uses actual VHD and free-space data.
  const plannedDisk = pins.logicalInputBytes + margin
  space('before-prepare-planning', privateRoot, plannedDisk + retainedBytes + margin, { estimatedVhdBytes: plannedDisk, estimateOnly: true, formula: 'D+R+margin for initial import; later gates use actual VHD and retained backup sizes' })
  local = new LocalEnvironment(directory, materials)
  await emptyInventory('immediately-before-product-prepare', status.code === 0)
  phase('public-prepare'); report.productPrepareCalls = 1
  report.cleanup = { status: 'unknown-until-product-ownership-proven' }
  await local.prepare()
  const owned = json(join(directory, 'owned.json'))
  assert.equal(owned.buildId, pins.buildId); assert.equal(owned.imageSha256, pins.imageSha256)
  installationId = z.uuid().parse(owned.installationId)
  await identify(); await host(true); report.initialRegistrationVerified = true
  phase('explicit-initial-authentication')
  let connection = await authenticate()
  report.beforeBackup = await oracle('before-backup', expectedSource)
  const fixtureNonce = randomBytes(32).toString('hex'), fixtureName = 'native-maintenance-' + randomUUID() + '.txt'
  const fixtureScript = "import hashlib,json,os,pwd,sys;from pathlib import Path;p=Path('/srv/ncc/workspace')/sys.argv[1];b=sys.argv[2].encode();f=p.open('xb');f.write(b);f.flush();os.fsync(f.fileno());f.close();os.chmod(p,0o600);u=pwd.getpwnam('ncc-agent');os.chown(p,u.pw_uid,u.pw_gid);print(json.dumps({'created':True,'sha256':hashlib.sha256(b).hexdigest()}))"
  const fixture = JSON.parse(await guest('seed-owned-synthetic-workspace-fixture', ['/usr/bin/python3', '-c', fixtureScript, fixtureName, fixtureNonce], true))
  assert.equal(fixture.sha256, sha(fixtureNonce))
  report.syntheticWorkspaceFixture = { created: true, sha256: fixture.sha256, taskOrModelExecution: false }
  connection.transport.close()
  phase('public-stop-before-backup'); await local.stop(); assert.equal(await local.isRunning(), false)
  const originalHost = await host(), diskSha = await hashFile(originalHost.diskPath)
  const payloadBytes = originalHost.diskBytes + retainedBytes
  const backupBound = Math.ceil(payloadBytes * 1.01) + 1024 ** 2
  space('before-first-backup', backups, backupBound + margin, { vhdBytes: originalHost.diskBytes, formula: 'one uncompressed backup bound+margin; original D+R already allocated, no removal is permitted at this phase' })
  const passphrase = randomBytes(48).toString('base64url') // Memory only; never in receipts, argv or environment.
  phase('verified-backup-decline-removal')
  let declined = 0
  const first = await local.backup(backups, passphrase, true, async receipt => {
    declined++; assert.equal((await verifyLocalBackup(receipt.directory, passphrase)).manifestSha256, receipt.manifestSha256)
    await host(); assert.equal(await local!.isRunning(), false)
    return false
  })
  assert.equal(declined, 1); assert.equal(first.removed, false)
  assert.equal(await hashFile((await host()).diskPath), diskSha)
  const firstBytes = encryptedBytes(first.receipt.directory)
  report.declinedRemoval = { callbackCount: declined, removed: false, verifiedManifestSha256: first.receipt.manifestSha256, encryptedBytes: firstBytes, originalDiskSha256Unchanged: true, hostOwnershipUnchanged: true }
  space('before-second-backup', backups, backupBound + margin, { firstBackupBytes: firstBytes, vhdBytes: originalHost.diskBytes, formula: 'one uncompressed backup bound+margin; original D+R and actual B1 already allocated' })
  phase('verified-backup-confirm-removal')
  let confirmed = 0, secondReceipt: LocalBackupReceipt | undefined
  const second = await local.backup(backups, passphrase, true, async receipt => {
    confirmed++; secondReceipt = receipt
    await host(); assert.equal(await local!.isRunning(), false)
    assert.equal(await hashFile(originalHost.diskPath), diskSha)
    assert.equal((await verifyLocalBackup(receipt.directory, passphrase)).manifestSha256, receipt.manifestSha256)
    // Give no space credit for unregister: sparse/compressed VHD logical size
    // need not equal reclaimed allocation, and host handles can delay release.
    // Both verified ciphertext backups remain allocated throughout restoration.
    space('before-destructive-confirmation', directory, 2 * originalHost.diskBytes + retainedBytes + margin, { vhdBytes: originalHost.diskBytes, firstBackupBytes: firstBytes, secondBackupBytes: encryptedBytes(receipt.directory), deletionSpaceCreditBytes: 0, formula: 'free>=2D+R+margin before deletion; stage+final fit without assuming reclaimed space' })
    return true
  })
  assert.equal(confirmed, 1); assert.equal(second.removed, true); assert(secondReceipt)
  assert.equal((await registry()).entries.length, 0)
  assert.equal((await checked('after-confirmed-removal-distributions', wsl, ['--list', '--quiet'])).trim(), '')
  assert.equal(await local.isRunning(), false)
  report.confirmedRemoval = { callbackCount: confirmed, removed: true, manifestSha256: second.receipt.manifestSha256, encryptedBytes: encryptedBytes(second.receipt.directory), registrationAbsent: true, firstBackupPreserved: encryptedBytes(first.receipt.directory) === firstBytes }
  space('before-restore', directory, 2 * originalHost.diskBytes + retainedBytes + margin, { vhdBytes: originalHost.diskBytes, formula: '2D+R+margin; existing image cache and both ciphertext backups retained' })
  phase('public-restore-at-original-root'); report.productRestoreCalls = 1
  const restored = await local.restore(second.receipt.directory, passphrase)
  assert.equal(restored.directory, directory); assert.equal(restored.binding.instanceId, instanceId)
  assert.equal(restored.binding.installationId, installationId); assert.equal(restored.binding.buildId, pins.buildId)
  phase('host-only-no-autostart-observation')
  // Absolutely no guest command, identity read, HTTP request or connection here.
  const restoredHost = await host(true); report.restoredRegistrationVerified = true
  assert.equal(await local.isRunning(), false)
  assert.equal(local.expectedInstanceId, instanceId); assert(local.restorationId)
  const diskRecord = second.receipt.files.find(entry => entry.name === 'wsl/' + restoredHost.host.diskName)
  assert(diskRecord); assert.equal(await hashFile(restoredHost.diskPath), diskRecord.sha256)
  assert.equal(json(join(directory, 'owned.json')).installationId, installationId)
  report.restoredWithoutAutomaticStart = { observedBeforeAnyGuestCommandOrAuthentication: true, running: false, sameInstallationId: true, sameExpectedServiceInstance: true, copiedDiskMatchesVerifiedBackup: true, newHostIdentityBound: true, originalHost: originalHost.host, restoredHost: restoredHost.host }
  space('after-restore', directory, margin)
  phase('explicit-manual-reconnect-and-fresh-pair')
  connection = await authenticate(); await identify(); await host()
  report.afterRestore = await oracle('after-explicit-reconnect', expectedSource)
  const fixtureCheck = JSON.parse(await guest('verify-restored-synthetic-workspace-fixture', ['/usr/bin/python3', '-c', "import hashlib,json,sys;from pathlib import Path;p=Path('/srv/ncc/workspace')/sys.argv[1];print(json.dumps({'sha256':hashlib.sha256(p.read_bytes()).hexdigest()}))", fixtureName], true))
  assert.equal(fixtureCheck.sha256, fixture.sha256)
  report.manualReconnect = { explicitlyRequested: true, freshPairingPerformed: true, sameAuthenticatedServiceInstance: true, originalWorkspaceFixturePreserved: true }
  phase('ownership-proven-final-cleanup')
  await identify(); await host(); checkRoot()
  connection.transport.close(); await local.stop(); assert.equal(await local.isRunning(), false)
  await host(); checkRoot() // Never execute guest code again after stopping it.
  await checked('unregister-only-owned-restored-product', wsl, ['--unregister', 'Tianpeng'], 120000)
  assert.equal((await registry()).entries.length, 0)
  assert.equal((await checked('final-distributions', wsl, ['--list', '--quiet'])).trim(), '')
  report.cleanup = { status: 'confirmed-unregistered', distributionsRemaining: 0, backupsAndPrivateHostFilesRetainedForEphemeralRunner: true, globalShutdownOrExplicitDefaultChangePerformed: false }
  report.passed = true; phase('complete')
} catch (error) {
  report.failedPhase = activePhase
  // No raw stdout, pairing code, token, passphrase, model credential or machine ID.
  report.failure = error instanceof Error ? error.message.slice(0, 1000) : 'Unknown failure'
  if (privateRoot) report.cleanup = { status: 'unknown-retained', automaticRetry: false, guestOrPartialStateLeftForEphemeralRunnerExpiry: true, actualGuestPresenceUnconfirmed: true }
  process.exitCode = 1
} finally {
  local?.closeRelay()
  report.recordedAt = new Date().toISOString()
  if (output) writeFileSync(output, JSON.stringify(report, null, 2) + '\n', { flag: 'wx', mode: 0o600, flush: true })
  console.log(JSON.stringify({ passed: report.passed, failedPhase: report.failedPhase ?? null, receipt: output ?? null, cleanup: report.cleanup }))
}
