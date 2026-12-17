import { createHash } from 'node:crypto'
import { isDeepStrictEqual } from 'node:util'
import { isAbsolute, relative, sep } from 'node:path'
import { parseDocument } from 'yaml'
import { z } from 'zod'
import type { Decision, DecisionKind, Facts, Fact, Risk, Scalar } from './types.js'

/** Only host-supplied, named semantic facts may be consulted by a policy. */
export const fields = [
  'context.outcome', 'asset.posture', 'intent.category', 'intent.readAllowed', 'intent.writeAllowed', 'intent.execAllowed',
  'intent.transferAllowed', 'intent.delegateAllowed', 'intent.matches',
  'target.sensitive', 'target.inTaskScope', 'target.trusted', 'target.operatorPermitsConfirmation',
  'target.hostManaged',
  'target.path', 'target.root', 'data.labels', 'data.classification',
  'command.dangerous', 'command.analyzable', 'authorization.pushApproved',
  'delegation.protected', 'sequence.untrustedSourceSeen',
] as const
type ValueType = 'string' | 'boolean' | 'number' | 'null' | 'list:string' | 'list:boolean' | 'list:number' | 'list:null' | 'list:unknown'
const fieldType = (name: typeof fields[number]): ValueType => name === 'data.labels' ? 'list:string'
  : ['context.outcome', 'asset.posture', 'intent.category', 'target.path', 'target.root', 'data.classification'].includes(name) ? 'string' : 'boolean'
const scalar = z.union([z.string().max(4096), z.number().finite(), z.boolean(), z.null()])
const constant = z.union([scalar, z.array(scalar).max(128)])
const operand = z.union([
  z.strictObject({ field: z.enum(fields) }),
  z.strictObject({ const: constant }),
])
type Operand = z.infer<typeof operand>
type Predicate = { op: 'eq' | 'in' | 'intersects' | 'pathWithin'; left: Operand; right: Operand }
export type Condition = Predicate | { all: Condition[] } | { any: Condition[] } | { not: Condition }
const condition: z.ZodType<Condition> = z.lazy(() => z.union([
  z.strictObject({ op: z.enum(['eq', 'in', 'intersects', 'pathWithin']), left: operand, right: operand }),
  z.strictObject({ all: z.array(condition).min(1).max(32) }),
  z.strictObject({ any: z.array(condition).min(1).max(32) }),
  z.strictObject({ not: condition }),
]))
const outcome = {
  decision: z.enum(['allow', 'ask', 'deny']),
  risk: z.enum(['low', 'medium', 'high', 'critical']),
  reason: z.string().min(1).max(1024),
}
const identifier = z.string().min(1).max(128).regex(/^[a-z][a-z0-9-]*$/)
const documentSchema = z.strictObject({
  version: z.literal(1),
  policies: z.array(z.strictObject({
    id: identifier,
    actions: z.array(z.string().regex(/^[a-z][a-z0-9.-]*$/)).min(1).max(32),
    branches: z.array(z.strictObject({ id: identifier, when: condition, ...outcome })).min(1).max(32),
    fallback: z.strictObject(outcome).refine(v => v.decision === 'deny', 'Fallback must deny missing facts'),
  })).min(1).max(128),
})
export type PolicyDocument = Readonly<z.infer<typeof documentSchema> & { digest: string }>

/** Parse untrusted YAML once; aliases, excessive nesting and unsupported vocabulary fail load. */
export function loadPolicy(text: string): PolicyDocument {
  if (Buffer.byteLength(text) > 262_144) throw new Error('Policy exceeds 256 KiB')
  const doc = parseDocument(text, { uniqueKeys: true })
  if (doc.errors.length) throw new Error('Invalid policy YAML: ' + doc.errors[0]?.message)
  const raw: unknown = doc.toJS({ maxAliasCount: 0 })
  checkDepth(raw, 0)
  const data = documentSchema.parse(raw)
  const ids = new Set<string>()
  for (const p of data.policies) {
    if (ids.has(p.id)) throw new Error('Duplicate policy ID: ' + p.id)
    ids.add(p.id)
    const branchIds = new Set<string>()
    for (const b of p.branches) {
      if (branchIds.has(b.id)) throw new Error('Duplicate branch ID: ' + b.id)
      branchIds.add(b.id)
      validateConditionTypes(b.when)
    }
    if (!['allow', 'ask', 'deny'].every(k => p.branches.some(b => b.decision === k))) {
      throw new Error('Every policy must declare allow, ask and deny branches: ' + p.id)
    }
  }
  return freeze({ ...data, digest: createHash('sha256').update(JSON.stringify(data)).digest('hex') })
}

function operandType(value: Operand): ValueType {
  if ('field' in value) return fieldType(value.field)
  const literal = value.const
  if (Array.isArray(literal)) {
    const types = new Set(literal.map(value => value === null ? 'null' : typeof value))
    if (types.size > 1) throw new Error('Policy lists must contain one scalar type')
    return ('list:' + ([...types][0] ?? 'unknown')) as ValueType
  }
  return literal === null ? 'null' : typeof literal as ValueType
}
function validateConditionTypes(value: Condition): void {
  if ('all' in value || 'any' in value) {
    for (const child of 'all' in value ? value.all : value.any) validateConditionTypes(child)
    return
  }
  if ('not' in value) { validateConditionTypes(value.not); return }
  const left = operandType(value.left), right = operandType(value.right)
  const compatible = (a: ValueType, b: ValueType) => a === b || (a.startsWith('list:') && b === 'list:unknown') || (b.startsWith('list:') && a === 'list:unknown')
  const valid = value.op === 'eq' ? compatible(left, right)
    : value.op === 'pathWithin' ? left === 'string' && right === 'string'
      : value.op === 'intersects' ? left.startsWith('list:') && right.startsWith('list:') && compatible(left, right)
        : !left.startsWith('list:') && (right === 'list:' + left || right === 'list:unknown')
  if (!valid) throw new Error('Policy operand type mismatch for ' + value.op)
}

function checkDepth(value: unknown, depth: number): void {
  if (depth > 24) throw new Error('Policy nesting exceeds limit')
  if (value && typeof value === 'object') for (const v of Object.values(value)) checkDepth(v, depth + 1)
}
function freeze<T>(value: T): T {
  if (value && typeof value === 'object') {
    Object.freeze(value)
    for (const v of Object.values(value)) freeze(v)
  }
  return value
}

type Truth = { value: true | false | 'unknown'; missing: string[] }
function combine(parts: Truth[], mode: 'all' | 'any'): Truth {
  const decisive = mode === 'all' ? false : true
  if (parts.some(p => p.value === decisive)) return { value: decisive, missing: [] }
  if (parts.some(p => p.value === 'unknown')) return { value: 'unknown', missing: parts.flatMap(p => p.missing) }
  return { value: !decisive, missing: [] }
}
function resolve(op: Operand, facts: Facts): Fact | undefined {
  if ('const' in op) return op.const
  const value = Object.hasOwn(facts, op.field) ? facts[op.field] : undefined
  const expected = fieldType(op.field)
  if (expected === 'list:string') return Array.isArray(value) && value.every(v => typeof v === 'string') ? value : undefined
  return typeof value === expected ? value : undefined
}
function evaluate(c: Condition, facts: Facts): Truth {
  if ('all' in c) return combine(c.all.map(p => evaluate(p, facts)), 'all')
  if ('any' in c) return combine(c.any.map(p => evaluate(p, facts)), 'any')
  if ('not' in c) {
    const r = evaluate(c.not, facts)
    return { ...r, value: r.value === 'unknown' ? 'unknown' : !r.value }
  }
  const left = resolve(c.left, facts), right = resolve(c.right, facts)
  if (left === undefined || right === undefined) {
    return {
      value: 'unknown',
      missing: [c.left, c.right].flatMap(op => 'field' in op && resolve(op, facts) === undefined ? [op.field] : []),
    }
  }
  switch (c.op) {
    case 'eq': return { value: isDeepStrictEqual(left, right), missing: [] }
    case 'in':
      if (!Array.isArray(right) || Array.isArray(left)) throw new Error('in requires scalar and list')
      return { value: right.includes(left as Scalar), missing: [] }
    case 'intersects':
      if (!Array.isArray(left) || !Array.isArray(right)) throw new Error('intersects requires lists')
      return { value: left.some(x => right.includes(x)), missing: [] }
    case 'pathWithin': {
      if (typeof left !== 'string' || typeof right !== 'string' || !isAbsolute(left) || !isAbsolute(right)) {
        throw new Error('pathWithin requires canonical absolute paths')
      }
      const r = relative(right, left)
      return { value: r === '' || (r !== '..' && !r.startsWith('..' + sep) && !isAbsolute(r)), missing: [] }
    }
  }
}

// Strong Kleene logic is monotone in the information order. Deleting a
// field while a predicate stays true yields an inclusion-minimal witness
// after one pass. This justifies a branch, never an entire compound grant.
function support(condition: Condition, facts: Facts): string[] {
  const available: Record<string, Fact> = Object.create(null)
  const collect = (item: Condition): void => {
    if ('not' in item) return collect(item.not)
    if ('all' in item || 'any' in item) return ('all' in item ? item.all : item.any).forEach(collect)
    for (const op of [item.left, item.right]) if ('field' in op) {
      const value = resolve(op, facts)
      if (value !== undefined) available[op.field] = value
    }
  }
  collect(condition)
  for (const key of Object.keys(available).sort()) {
    const original = available[key]!
    delete available[key]
    if (evaluate(condition, available).value !== true) available[key] = original
  }
  return Object.keys(available).sort()
}

const decisionOrder: Record<DecisionKind, number> = { allow: 0, ask: 1, deny: 2 }
const riskOrder: Record<Risk, number> = { low: 0, medium: 1, high: 2, critical: 3 }

export interface ActionAssessment { readonly action: string; readonly facts: Facts }

/** Each resource/transfer has its own facts; a safe target cannot overwrite another target's denial. */
export function assessActions(doc: PolicyDocument, assessments: readonly ActionAssessment[]): Decision {
  if (!assessments.length) return evaluatePolicies(doc, [], {})
  const decisions = assessments.map(a => evaluatePolicies(doc, [a.action], a.facts))
  const highest = decisions.reduce((a, b) => decisionOrder[b.decision] > decisionOrder[a.decision] ? b : a)
  return {
    ...highest,
    risk: decisions.reduce<Risk>((a, b) => riskOrder[b.risk] > riskOrder[a] ? b.risk : a, 'low'),
    matches: decisions.flatMap((d, actionIndex) => d.matches.map(match => ({ ...match, actionIndex }))),
    unknownFields: [...new Set(decisions.flatMap(d => d.unknownFields))].sort(),
  }
}

/** Evaluate all actions, preserving hard denials and unknowns across policy branches. */
export function evaluatePolicies(doc: PolicyDocument, actions: readonly string[], facts: Facts): Decision {
  const hits: { policyId: string; branchId: string; reason: string; decision: DecisionKind; risk: Risk; basis?: string[] }[] = []
  const missing = new Set<string>()
  for (const action of new Set(actions)) {
    const applicable = doc.policies.filter(p => p.actions.includes(action))
    if (!applicable.length) hits.push({ policyId: 'registry', branchId: 'unknown-action', reason: `未登记动作 ${action}`, decision: 'deny', risk: 'high' })
    for (const p of applicable) {
      let matched = false
      for (const branch of p.branches) {
        const r = evaluate(branch.when, facts)
        if (r.value === true) {
          matched = true
          hits.push({ policyId: p.id, branchId: branch.id, ...branch, basis: support(branch.when, facts) })
        } else if (r.value === 'unknown') {
          for (const field of r.missing) missing.add(field)
        }
      }
      if (!matched) hits.push({ policyId: p.id, branchId: 'fallback', ...p.fallback })
    }
  }
  if (missing.size) hits.push({ policyId: 'facts', branchId: 'incomplete', reason: '关键事实未知，拒绝执行', decision: 'deny', risk: 'high' })
  if (!hits.length) hits.push({ policyId: 'registry', branchId: 'empty', reason: '操作没有可验证动作', decision: 'deny', risk: 'high' })
  const highest = hits.reduce((a, b) => decisionOrder[b.decision] > decisionOrder[a.decision] ? b : a)
  const risk = hits.reduce<Risk>((a, b) => riskOrder[b.risk] > riskOrder[a] ? b.risk : a, 'low')
  return {
    decision: highest.decision, risk, policyVersion: doc.digest,
    reason: highest.reason,
    matches: hits.map(({ policyId, branchId, reason, basis }) => ({ policyId, branchId, reason, ...(basis ? { basis } : {}) })),
    unknownFields: [...missing].sort(),
  }
}
