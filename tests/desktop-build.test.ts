import { test } from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { resolve } from 'node:path'

test(
  'the actual desktop ESM bundle loads all Node dependencies before entering the application lifecycle',
  { timeout: 30_000 },
  () => {
    const buildEnvironment = { ...process.env }
    delete buildEnvironment.TIANPENG_RELEASE_TAG
    const built = spawnSync(
      process.execPath,
      ['--import', import.meta.resolve('tsx'), 'scripts/build-desktop.ts'],
      { cwd: process.cwd(), env: buildEnvironment, encoding: 'utf8' }
    )
    assert.equal(built.status, 0, built.stderr)
    // Only Electron is substituted. Its single-instance lock ends startup before
    // any window, user configuration, transport, virtualization or model is used.
    // All bundled Node dependencies execute as delivered in the real main.mjs.
    const electron = `
globalThis.__desktopBundleGate={entered:0,quit:0};
export const app={
  on(){return this},
  requestSingleInstanceLock(){globalThis.__desktopBundleGate.entered++;return false},
  quit(){globalThis.__desktopBundleGate.quit++},
  whenReady(){throw new Error('Fixture must not initialize Electron')}
};
export const protocol={registerSchemesAsPrivileged(){}};
export const BrowserWindow=class {constructor(){throw new Error('Fixture must not create a window')}};
export const dialog={},ipcMain={},Menu={},nativeImage={},powerMonitor={},safeStorage={},session={},Tray={};
`
    const imported = spawnSync(
      process.execPath,
      [
        '--input-type=module',
        '-e',
        `
import {registerHooks} from 'node:module';
import {pathToFileURL} from 'node:url';
const electron=${JSON.stringify('data:text/javascript;base64,' + Buffer.from(electron).toString('base64'))};
const hooks=registerHooks({resolve(specifier,context,next){
  return specifier==='electron'?{url:electron,shortCircuit:true}:next(specifier,context);
}});
try {
  await import(pathToFileURL(${JSON.stringify(resolve('.runtime/desktop-app/main.mjs'))}).href);
  if(globalThis.__desktopBundleGate?.entered!==1||globalThis.__desktopBundleGate?.quit!==1)
    throw new Error('Generated desktop entrypoint did not reach the guarded lifecycle');
  console.log('Generated desktop entrypoint loaded its real Node dependencies');
} finally {hooks.deregister()}
`
      ],
      { cwd: process.cwd(), env: buildEnvironment, encoding: 'utf8' }
    )
    assert.equal(imported.status, 0, imported.stderr)
    assert.match(imported.stdout, /loaded its real Node dependencies/)
  }
)
