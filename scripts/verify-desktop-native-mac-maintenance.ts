/** One product-owned Mac VZ backup/restore round trip on a dedicated native Mac.
 * Published .8 app/material bytes and current controller are bound separately.
 * No model, system configuration, repair, existing Lima home or unknown replay.
 */
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { createHash, randomBytes, randomUUID } from 'node:crypto'
import { existsSync, lstatSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { basename, dirname, join, resolve } from 'node:path'
import { parseArgs } from 'node:util'
import { z } from 'zod'
import { LocalEnvironment, localChildPath, localDigest, localManifest } from '../src/desktop/local.js'
import { ServiceClient } from '../src/desktop/client.js'
import { assertHostDirectory, inspectLocalHost, localHostFiles, sameLocalHost, type HostIdentity } from '../src/desktop/local-host.js'
import { verifyLocalBackup } from '../src/desktop/local-backup.js'
import { hashFile, verifyEmbeddedBuild } from './verify-desktop-package.js'
import { assertMacGuestAbsent, checkMacProbeRoot, createMacProbeRoot, insideMacProbe, probeFile, runMacProbeCommand, sampleMacSpace, type ProbeCommandRecord } from './native-mac-maintenance-host.js'

// .9 has no published native installer. Reject other releases before preparing a VM.
const pins = {
  productCommit: '40cd2df4e44fb03c7fe2c3dc905e7547ed6dec2c', releaseTag: 'v0.1.0-desktop.8', releaseId: 421664440,
  sourceManifestSha256: '30693a97e2519474abe171d698fb0b66378429700273cb8be3f4fad8ae9ef00a',
  sourceArchiveSha256: '9d0c46e738f0f9eaa2119bf10b7b0b1e78a996acf7229752ee1d6efc7662ef40',
  guestSourceCommit: '7413bda4820ac3904710f59beb07237b3520669d',
  httpUiSha256: { script: 'a49bb69dc47c0b99f84263b184125646721f4e8302382f5aa0c2fb6fd145cdd5', style: 'f5cad3f753a4c57f12a7e29a079c0c80f37f618e0ca9752289ad25dcec08cb78' },
  buildId: '', architecture: process.arch
}
const { values } = parseArgs({ options: Object.fromEntries(['app', 'installer', 'source-checkout', 'original-receipt', 'release-tag', 'output'].map(name => [name, { type: 'string' as const }])) })
const commands: ProbeCommandRecord[] = [], spaceSamples: Array<Record<string, unknown>> = []
const report: Record<string, unknown> = { schemaVersion: 1, scope: 'native-mac-product-controller-encrypted-backup-remove-restore-component', workflowRun: process.env.GITHUB_RUN_ID ?? null, runnerContext: { githubActions: process.env.GITHUB_ACTIONS ?? null, runnerEnvironment: process.env.RUNNER_ENVIRONMENT ?? null }, passed: false, phases: [], commands, spaceSamples, productPrepareCalls: 0, productRestoreCalls: 0, realModelRequests: 0, humanApprovalRuns: 0, taskRequests: 0, installerUiVerified: false, productionCredentialInvalidationVerified: false, formalProductAcceptancePassed: false, cleanup: { status: 'not-needed' } }
const sha = (bytes: Buffer | string) => createHash('sha256').update(bytes).digest('hex'), margin = 1024 ** 3
let output: string | undefined, local: LocalEnvironment | undefined, root: ReturnType<typeof createMacProbeRoot> | undefined
let hostPin: { host: HostIdentity; dev: string; ino: string } | undefined
let installationId: string | undefined, instanceId: string | undefined, activePhase = 'bootstrap'
function phase(name: string) { activePhase = name; (report.phases as unknown[]).push({ phase: name, at: new Date().toISOString() }) }
function json(path: string, maximum = 262144) { probeFile(path, maximum); return JSON.parse(readFileSync(path, 'utf8')) }
function checkRoot() { assert(root); checkMacProbeRoot(root) }
async function run(label: string, executable: string, args: string[], timeout = 30000, input?: string) {
  return await runMacProbeCommand(commands, label, executable, args, local?.env ?? process.env, timeout, input)
}
async function checked(label: string, executable: string, args: string[], timeout = 30000, input?: string) {
  const result = await run(label, executable, args, timeout, input)
  assert.equal(result.code, 0, label + ': failed; no retry')
  return result.text
}
async function guest(label: string, args: string[], asRoot = false, timeout = 120000, input?: string) {
  assert(local); checkRoot()
  return await checked(label, local.lima, ['shell', '--workdir=/', local.name, ...(asRoot ? ['sudo', '-n', '--'] : []), ...args], timeout, input)
}
async function identify() {
  const value = z.object({ buildId: z.uuid(), architecture: z.enum(['x64', 'arm64']), installationId: z.uuid(), version: z.string() }).parse(JSON.parse(await guest('verify-product-guest-identity', ['/usr/local/libexec/ncc-local-control', 'identify'])))
  assert.equal(value.buildId, pins.buildId); assert.equal(value.installationId, installationId); assert.equal(value.architecture, process.arch)
}
async function host(rebind = false) {
  assert(local && root); checkRoot()
  const actual = await inspectLocalHost(local.directory, async () => { throw new Error('Mac host inspection must not execute a guest command') })
  assert.equal(actual.platform, 'darwin'); assert.equal(actual.directory, join(local.directory, 'lima', 'tianpeng')); assert.equal(actual.diskName, 'disk')
  assert(insideMacProbe(actual.directory, root.root.directory))
  const diskPath = join(actual.directory, actual.diskName), disk = probeFile(diskPath)
  if (!rebind) {
    assert(hostPin && sameLocalHost(hostPin.host, actual)); assert.equal(String(disk.dev), hostPin.dev); assert.equal(String(disk.ino), hostPin.ino)
  }
  if (existsSync(join(local.directory, 'host-owned.json'))) {
    const saved = json(join(local.directory, 'host-owned.json'))
    assert.equal(saved.installationId, installationId); assert.equal(saved.buildId, pins.buildId)
    assert(sameLocalHost(saved.host, actual)); assert.equal(saved.diskDev, String(disk.dev)); assert.equal(saved.diskIno, String(disk.ino))
  } else assert(rebind, 'Authenticated host pin missing')
  if (rebind) hostPin = { host: actual, dev: String(disk.dev), ino: String(disk.ino) }
  return { host: actual, diskPath, diskBytes: Number(disk.size) }
}
function noGuestDirectory() {
  assert(local)
  assertMacGuestAbsent(local.directory)
}
function space(label: string, directory: string, needed: number, detail: Record<string, unknown> = {}) {
  const sample = { phase: label, ...sampleMacSpace(directory, needed), ...detail }
  spaceSamples.push(sample); assert(sample.passed, label + ': insufficient space; removal not authorized')
}
function encryptedBytes(directory: string) { return readdirSync(directory).reduce((sum, name) => sum + Number(probeFile(join(directory, name)).size), 0) }
async function authenticate() {
  assert(local)
  const started = await local.start(true); assert(started.code)
  const client = await ServiceClient.pair(started.port, started.code)
  await client.request({ operation: 'instance' })
  if (instanceId) assert.equal(client.instanceId, instanceId)
  instanceId = client.instanceId; await local.rememberInstance(instanceId)
  assert.equal(local.expectedInstanceId, instanceId); await host()
  return started // Code/token are never serialized or placed in argv/env.
}
async function oracle(name: string, expectedSource: unknown) {
  const facts = JSON.parse(await guest(name + '-facts', ['/usr/bin/python3', '-c', factsScript]))
  assert.equal(facts.machine, process.arch === 'arm64' ? 'aarch64' : 'x86_64'); assert.equal(facts.uid, 1000)
  assert.equal(facts.trustedControlFiles, true); assert.equal(facts.machineIdInitializedAndValid, true)
  assert(local)
  const strictResult = await run(name + '-strict', local.lima, ['shell', '--workdir=/', local.name, 'sudo', '-n', '--', '/opt/ncc/app/deploy/service/task-control', 'probe', 'default', 'default'], 120000)
  assert(strictResult.code === 0 || strictResult.code === 2)
  const strict = JSON.parse(strictResult.text), ids = ['node', 'linux-identity', 'landlock', 'namespace-isolation', 'cgroup', 'resource-helper', 'profile', 'task-roots', 'scratch-tmpfs']
  assert.equal(strict.ready, true); assert.equal(strict.checks.length, 9); assert.deepEqual(strict.checks.map((c: { id: string }) => c.id).sort(), ids.sort()); assert(strict.checks.every((c: { status: string }) => c.status === 'pass'))
  const observed = JSON.parse(await guest(name + '-source-ui-counters', ['/usr/bin/python3', '-c', sourceAndUiScript], true, 150000, JSON.stringify({ manifest: expectedSource, expected: pins })))
  assert.equal(observed.installedFilesChecked, 531); assert.equal(observed.allInstalledFilesMatched, true)
  for (const key of ['httpUiVerified', 'productServicesVerifiedAfterExplicitStart', 'interactiveFirstbootSkipped', 'machineIdInitializedAndValid', 'dbusMachineIdSymlinkPreserved']) assert.equal(observed[key], true)
  assert.equal(observed.userStateCounts.status, 'read'); for (const key of ['tasks', 'materials', 'detections', 'model_settings']) assert.equal(observed.userStateCounts[key], 0)
  return { passed: true, facts, strict, sourceAndUi: observed, observedAfterExplicitStartAndPairing: true, automaticServiceBootVerifiedByThisOracle: false }
}

const factsScript = String.raw`
import ctypes,json,os,platform,pwd,re,stat
from pathlib import Path
paths=['/usr/local/libexec/ncc-local-control','/opt/ncc/app/dist/src/service/local-control.js','/opt/ncc/app/deploy/service/task-control','/opt/ncc/app/dist/src/service/task-control.js','/etc/ncc/desktop-image.json']
for value in paths:
 p=Path(value);s=p.lstat()
 assert stat.S_ISREG(s.st_mode) and s.st_uid==0 and s.st_nlink==1 and not s.st_mode&0o022 and p.resolve()==p
assert platform.machine() in ('x86_64','aarch64')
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
metadata=Path('/etc/ncc/desktop-image.json').read_bytes()
build=json.loads(metadata);assert build['architecture']==expected['architecture'];assert build['buildId']==expected['buildId'] and build['sourceArchiveSha256']==expected['sourceArchiveSha256'] and build['sourceCommit']==expected['guestSourceCommit']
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
  for (const key of ['app', 'installer', 'source-checkout', 'original-receipt', 'release-tag', 'output']) assert(typeof values[key] === 'string', 'Required input missing')
  const runner = assertHostDirectory(resolve(process.env.RUNNER_TEMP!)).directory
  const probe = assertHostDirectory(resolve(process.env.PROBE_ROOT!)).directory
  assert(insideMacProbe(probe, runner))
  const candidateOutput = resolve(values.output as string)
  assert(insideMacProbe(candidateOutput, join(probe, 'witnesses'))); assertHostDirectory(dirname(candidateOutput)); assert(!existsSync(candidateOutput)); output = candidateOutput
  assert.equal(process.platform, 'darwin', 'Native Mac required')
  assert(['x64', 'arm64'].includes(process.arch))
  for (const name of ['GH_TOKEN', 'GITHUB_TOKEN', 'GH_ENTERPRISE_TOKEN', 'GITHUB_ENTERPRISE_TOKEN']) assert(!process.env[name], 'Download credentials must not enter this step')
  // Match a GUI-like system PATH. Do not hide missing bundle dependencies with Homebrew.
  process.env.PATH = '/usr/bin:/bin:/usr/sbin:/sbin'
  delete process.env.SSH_AUTH_SOCK; delete process.env.SSH_AGENT_PID
  report.controllerCommit = execFileSync('/usr/bin/git', ['rev-parse', 'HEAD'], { encoding: 'utf8', timeout: 30000 }).trim()
  report.controllerSourceSha256 = Object.fromEntries(['src/desktop/local.ts', 'src/desktop/local-backup.ts', 'src/desktop/local-host.ts', 'scripts/verify-desktop-native-mac-maintenance.ts', 'scripts/native-mac-maintenance-host.ts'].map(path => [path, sha(readFileSync(path))]))
  phase('bind-published-mac-app-and-download-receipt')
  assert.equal(values['release-tag'], pins.releaseTag)
  const platform = 'darwin-' + process.arch, app = assertHostDirectory(resolve(values.app as string)).directory
  assert(insideMacProbe(app, probe))
  const installer = resolve(values.installer as string), originalPath = resolve(values['original-receipt'] as string)
  assert(insideMacProbe(installer, probe) && insideMacProbe(originalPath, probe)); probeFile(installer); probeFile(originalPath, 65536)
  const originalBytes = readFileSync(originalPath), original = JSON.parse(originalBytes.toString('utf8'))
  const binding = json(join(probe, 'witnesses', 'download-binding.json'))
  assert.equal(binding.releaseId, pins.releaseId); assert.equal(binding.tag, pins.releaseTag); assert.equal(binding.sourceCommit, pins.productCommit); assert.equal(binding.platform, platform)
  assert.equal(binding.serverDigestsMatchedAfterDownload, true); assert.equal(binding.originalNativeReceiptMatched, true)
  const receiptName = 'verification-' + platform + '.json', installerName = 'Tianpeng-' + pins.releaseTag.slice(1) + '-mac-' + process.arch + '-development.dmg'
  assert.equal(basename(installer), installerName)
  const bound = (name: string) => {
    const matches = binding.assets.filter((x: { name: string }) => x.name === name)
    assert.equal(matches.length, 1); const asset = matches[0]
    assert(Number.isSafeInteger(asset.id) && asset.id > 0 && asset.state === 'uploaded' && /^sha256:[a-f0-9]{64}$/u.test(asset.digest))
    return asset
  }
  const installerAsset = bound(installerName), receiptAsset = bound(receiptName)
  assert.equal(installerAsset.digest, 'sha256:' + await hashFile(installer)); assert.equal(installerAsset.size, Number(probeFile(installer).size))
  assert.equal(receiptAsset.digest, 'sha256:' + sha(originalBytes)); assert.equal(receiptAsset.size, originalBytes.length)
  const source = assertHostDirectory(resolve(values['source-checkout'] as string)).directory, resources = join(app, 'Contents/Resources'), materials = join(resources, 'local')
  const embedded = verifyEmbeddedBuild(join(resources, 'app.asar'), source, pins.releaseTag)
  assert.equal(embedded.sourceCommit, pins.productCommit); assert.equal(original.sourceCommit, pins.productCommit); assert.equal(original.platform, platform)
  assert.equal(original.releaseTag, pins.releaseTag); assert.equal(original.asset, installerName); assert.equal(original.sha256, installerAsset.digest.slice(7))
  assert.equal(original.appAsarSha256, await hashFile(join(resources, 'app.asar')))
  const manifestBytes = readFileSync(join(materials, 'manifest.json')), manifest = localManifest.parse(JSON.parse(manifestBytes.toString('utf8')))
  assert.equal(original.localMaterials.bundledManifestSha256, sha(manifestBytes))
  const item = manifest.platforms[platform as 'darwin-arm64' | 'darwin-x64']; assert(item); assert.equal(item.image.format, 'qcow2'); assert.equal(original.buildId, item.buildId)
  assert.equal(original.localMaterials.imageSha256, item.image.sha256); pins.buildId = item.buildId
  for (const entry of [item.image, ...item.tools]) assert.equal(await localDigest(localChildPath(materials, entry.path)), entry.sha256)
  assert.equal(Number(probeFile(localChildPath(materials, item.image.path)).size), item.image.size)
  assert(item.tools.some(x => x.path === 'image-provenance.json'))
  const provenance = json(join(materials, 'image-provenance.json'))
  assert.equal(provenance.build.sourceArchiveSha256, pins.sourceArchiveSha256); assert.equal(provenance.build.sourceCommit, pins.guestSourceCommit); assert.equal(provenance.build.buildId, pins.buildId)
  const sourceRaw = readFileSync(join(source, 'deploy/desktop/guest-source.json')); assert.equal(sha(sourceRaw), pins.sourceManifestSha256)
  const expectedSource = JSON.parse(sourceRaw.toString('utf8')); assert.equal(Object.keys(expectedSource.files).length, 531)
  await checked('verify-unchanged-app-signature', '/usr/bin/codesign', ['--verify', '--deep', '--strict', app])
  report.input = { productCommit: pins.productCommit, releaseTag: pins.releaseTag, platform, installerAssetId: installerAsset.id, installerSha256: installerAsset.digest.slice(7), originalReceiptAssetId: receiptAsset.id, originalReceiptSha256: sha(originalBytes), appAsarSha256: original.appAsarSha256, manifestSha256: sha(manifestBytes), imageSha256: item.image.sha256, provenanceSha256: await hashFile(join(materials, 'image-provenance.json')), guestSourceCommit: pins.guestSourceCommit, sourceArchiveSha256: pins.sourceArchiveSha256 }
  phase('native-platform-readiness')
  const osVersion = (await checked('read-real-os-version', '/usr/bin/sw_vers', ['-productVersion'])).trim(); assert(/^\d+\.\d+(?:\.\d+)?$/u.test(osVersion))
  const usedOsVersionAdapter = !process.getSystemVersion
  if (process.getSystemVersion) assert.equal(process.getSystemVersion(), osVersion)
  else Object.defineProperty(process, 'getSystemVersion', { value: () => osVersion, configurable: true })
  const hv = (await checked('read-hardware-virtualization-flag', '/usr/sbin/sysctl', ['-n', 'kern.hv_support'])).trim()
  report.platform = { osVersion, osVersionSource: '/usr/bin/sw_vers -productVersion', standardNodeCompatibilityAdapter: usedOsVersionAdapter, kernHvSupport: hv, virtualMachineSupportInferredFromFlag: false, systemOnlyPath: process.env.PATH, homebrewOrSystemSetupPerformed: false }
  assert.equal(hv, '1', 'Native virtualization unavailable')
  root = createMacProbeRoot(runner, 'tm-' + randomBytes(6).toString('hex'))
  const directory = join(root.root.directory, 'l'), backups = join(root.root.directory, 'b')
  mkdirSync(directory, { mode: 0o700 }); mkdirSync(backups, { mode: 0o700 }); mkdirSync(join(directory, 'lima'), { mode: 0o700 })
  assert.deepEqual(readdirSync(join(directory, 'lima')), [])
  report.privateHostRoot = { directory: root.root.directory, rootIdentity: root.root, exclusiveMarker: true, mode: '0700', defaultLimaHomeInspectedOrUsed: false, sameNamedGuestInOtherHomesTouched: false }
  const cachedMaterialsBytes = item.image.size + item.tools.reduce((sum, x) => sum + Number(probeFile(localChildPath(materials, x.path)).size), 0)
  const planningR = cachedMaterialsBytes + 64 * 1024 ** 2
  space('before-prepare-planning', directory, item.diskGiB * 1024 ** 3 + planningR + margin, { estimateOnly: true, declaredGuestDiskGiB: item.diskGiB, formula: 'declared D+estimated R+margin; destructive gates use actual stopped disk and files' })
  local = new LocalEnvironment(directory, materials); assert.equal(local.env.LIMA_HOME, join(directory, 'lima'))
  phase('public-prepare'); report.productPrepareCalls = 1; report.cleanup = { status: 'unknown-until-product-ownership-proven' }
  await local.prepare()
  const owned = json(join(directory, 'owned.json')); assert.equal(owned.buildId, pins.buildId); assert.equal(owned.imageSha256, item.image.sha256)
  installationId = z.uuid().parse(owned.installationId)
  await identify(); await host(true)
  phase('explicit-initial-authentication'); let connection = await authenticate()
  report.beforeBackup = await oracle('before-backup', expectedSource)
  const nonce = randomBytes(32).toString('hex'), fixtureName = 'native-maintenance-' + randomUUID() + '.txt'
  const fixtureScript = "import hashlib,json,os,pwd,sys;from pathlib import Path;p=Path('/srv/ncc/workspace')/sys.argv[1];b=sys.argv[2].encode();f=p.open('xb');f.write(b);f.flush();os.fsync(f.fileno());f.close();os.chmod(p,0o600);u=pwd.getpwnam('ncc-agent');os.chown(p,u.pw_uid,u.pw_gid);print(json.dumps({'sha256':hashlib.sha256(b).hexdigest()}))"
  const fixture = JSON.parse(await guest('seed-owned-synthetic-workspace-fixture', ['/usr/bin/python3', '-c', fixtureScript, fixtureName, nonce], true)); assert.equal(fixture.sha256, sha(nonce))
  connection.close(); phase('public-stop-before-backup'); await local.stop(); assert.equal(await local.isRunning(), false)
  const originalHost = await host(), diskSha = await hashFile(originalHost.diskPath)
  const persistentBytes = localHostFiles(directory, originalHost.host).filter(x => x.name !== 'lima/tianpeng/disk').reduce((sum, x) => sum + Number(probeFile(x.path).size), 0)
  const retainedBytes = cachedMaterialsBytes + persistentBytes + Number(probeFile(join(directory, 'tianpeng.yaml')).size) + 131072
  const backupBound = Math.ceil((originalHost.diskBytes + retainedBytes) * 1.01) + 1024 ** 2
  const passphrase = randomBytes(48).toString('base64url')
  space('before-first-backup', backups, backupBound + margin, { diskBytes: originalHost.diskBytes })
  phase('verified-backup-decline-removal'); let declined = 0
  const first = await local.backup(backups, passphrase, true, async receipt => {
    declined++; assert.equal((await verifyLocalBackup(receipt.directory, passphrase)).manifestSha256, receipt.manifestSha256)
    await host(); assert.equal(await local!.isRunning(), false); return false
  })
  assert.equal(declined, 1); assert.equal(first.removed, false); assert.equal(await hashFile((await host()).diskPath), diskSha)
  const firstBytes = encryptedBytes(first.receipt.directory)
  report.declinedRemoval = { callbackCount: declined, removed: false, backupManifestSha256: first.receipt.manifestSha256, originalDiskSha256Unchanged: true }
  space('before-second-backup', backups, backupBound + margin, { firstBackupBytes: firstBytes })
  phase('verified-backup-confirm-removal'); let confirmed = 0
  const second = await local.backup(backups, passphrase, true, async receipt => {
    confirmed++; await host(); assert.equal(await local!.isRunning(), false); assert.equal(await hashFile(originalHost.diskPath), diskSha)
    assert.equal((await verifyLocalBackup(receipt.directory, passphrase)).manifestSha256, receipt.manifestSha256)
    space('before-destructive-confirmation', directory, 2 * originalHost.diskBytes + retainedBytes + margin, { firstBackupBytes: firstBytes, secondBackupBytes: encryptedBytes(receipt.directory), deletionSpaceCreditBytes: 0, formula: 'free>=2D+R+margin; both encrypted backups already allocated; no deleted/sparse space credit' })
    return true
  })
  assert.equal(confirmed, 1); assert.equal(second.removed, true); noGuestDirectory(); assert.equal(await local.isRunning(), false)
  report.confirmedRemoval = { callbackCount: confirmed, removed: true, privateGuestAbsent: true, firstBackupPreserved: encryptedBytes(first.receipt.directory) === firstBytes }
  space('before-restore', directory, 2 * originalHost.diskBytes + retainedBytes + margin, { deletionSpaceCreditBytes: 0 })
  phase('public-restore-at-original-root'); report.productRestoreCalls = 1
  const restored = await local.restore(second.receipt.directory, passphrase)
  assert.equal(restored.directory, directory); assert.equal(restored.binding.instanceId, instanceId); assert.equal(restored.binding.installationId, installationId)
  phase('host-only-no-autostart-observation')
  // No guest command, identity query, HTTP access or authentication in this window.
  const restoredHost = await host(true); assert.equal(await local.isRunning(), false)
  assert.equal(local.expectedInstanceId, instanceId); assert(local.restorationId)
  const diskRecord = second.receipt.files.find(x => x.name === 'lima/tianpeng/disk'); assert(diskRecord)
  assert.equal(await hashFile(restoredHost.diskPath), diskRecord.sha256)
  report.restoredWithoutAutomaticStart = { observedBeforeAnyGuestCommandOrAuthentication: true, running: false, sameInstallationIdAndExpectedServiceInstance: true, copiedDiskMatchesVerifiedBackup: true, currentHostAndDiskIdentityBound: true }
  phase('explicit-manual-reconnect-and-fresh-pair'); connection = await authenticate(); await identify(); await host()
  report.afterRestore = await oracle('after-reconnect', expectedSource)
  const fixtureCheck = JSON.parse(await guest('verify-restored-synthetic-workspace', ['/usr/bin/python3', '-c', "import hashlib,json,sys;from pathlib import Path;print(json.dumps({'sha256':hashlib.sha256((Path('/srv/ncc/workspace')/sys.argv[1]).read_bytes()).hexdigest()}))", fixtureName], true)); assert.equal(fixtureCheck.sha256, fixture.sha256)
  report.manualReconnect = { explicitlyRequested: true, freshPairingPerformed: true, sameAuthenticatedServiceInstance: true, syntheticWorkspacePreserved: true }
  phase('ownership-proven-final-cleanup'); await identify(); await host(); checkRoot()
  connection.close(); await local.stop(); assert.equal(await local.isRunning(), false); await host(); checkRoot()
  // Only the independently pinned, stopped guest in our new LIMA_HOME is deleted.
  await checked('delete-only-owned-stopped-product', local.lima, ['delete', '--force', local.name], 120000)
  noGuestDirectory(); assert.equal((await checked('final-private-lima-inventory', local.lima, ['list', '--json'])).trim(), '')
  report.cleanup = { status: 'confirmed-private-guest-deleted', backupsAndPrivateFilesRetained: true, automaticHostFileCleanup: false, globalStopDeleteOrDefaultChangePerformed: false }
  report.passed = true; phase('complete')
} catch (error) {
  report.failedPhase = activePhase
  // No raw OS/guest diagnostics, assert operands, tokens, codes or passphrases.
  report.failure = { kind: error instanceof Error ? error.name : 'UnknownFailure', detail: 'Check failed; inspect bounded phase/command/space observations.' }
  if (report.productPrepareCalls !== 0) report.cleanup = { status: 'unknown-retained', automaticRetry: false, actualGuestPresenceUnconfirmed: true, guestAndPartialStateRetained: true, automaticHostFileCleanup: false }
  process.exitCode = 1
} finally {
  local?.closeRelay(); report.recordedAt = new Date().toISOString()
  if (output) writeFileSync(output, JSON.stringify(report, null, 2) + '\n', { flag: 'wx', mode: 0o600, flush: true })
  console.log(JSON.stringify({ passed: report.passed, failedPhase: report.failedPhase ?? null, receipt: output ?? null, cleanup: report.cleanup }))
}
