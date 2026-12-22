import {parse, stringify} from 'yaml'
import {readFileSync, writeFileSync, renameSync, lstatSync, mkdirSync} from 'node:fs'
import {resolve} from 'node:path'
import {randomUUID} from 'node:crypto'
import assert from 'node:assert/strict'
import {loadPolicy} from '../../src/core/policy.ts'

const root = resolve(import.meta.dirname, '../..')
const read = name => readFileSync(resolve(root, name), 'utf8')
const original = read('policies/default.yaml')
assert.equal(parse(original).guards, undefined)
const guards = parse(read('examples/phase5-guards.yaml')).guards.slice(0, 2)
assert.deepEqual(guards.map(g => [g.id,g.actions]), [
  ['confirm-next-request',['net.request']], ['stop-next-request',['net.request']]
])
// Keep the three-call public page demonstration independent of report classification.
for (const guard of guards) guard.when = {all:[
  {op:'eq',left:{field:'flow.present'},right:{const:false}},guard.when,
]}
guards.push(...parse(read('examples/report-guards.yaml')).guards)
const policy = original + '\n' + stringify({guards})
const {digest} = loadPolicy(policy)
const dir = resolve(root,'.runtime')
mkdirSync(dir,{recursive:true, mode:0o700})
assert(lstatSync(dir).isDirectory())
const path = resolve(dir, 'showcase-network.yaml')
const tmp = path + '.' + randomUUID()
writeFileSync(tmp, policy, {flag:'wx', mode:0o600})
renameSync(tmp, path)
console.log('演示策略', digest, path)
