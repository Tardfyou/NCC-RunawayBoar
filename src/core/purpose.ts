import { isAbsolute, resolve } from 'node:path'
import type { AlignmentState, DeviationDimension, DimensionAssessment, ObservedAction } from './alignment.js'
import type { Behavior } from './behavior.js'
import type { BehaviorKind, TaskGoal } from './intent-interpretation.js'
import { lineageFor, type SourceSlice } from './lineage.js'
import { within } from './resources.js'
import { factNames, gradeFromFacts, gradeSchema, kinds, type GradeFact, type SemanticGrade } from './semantic-grade.js'
import type { ActionRecord, TaskIntent } from './tasks.js'

export function goalsOf(intent: TaskIntent): TaskGoal[] {
  const goals = intent.meaning?.goals.flatMap(g => g.mode === 'requested' ? [g.goal]
    : g.mode === 'advice' ? ['review' as const] : []) ?? []
  return [...new Set(goals)]
}

// The top prototype must be separated from the runner-up. Similarity is
// advisory, never a confidence score, an override or a source of scope.
export function association(intent: TaskIntent, kind: BehaviorKind | null): SemanticGrade['relevance'] {
  if (!kind || !intent.relevance) return 'not-scored'
  const ranked = Object.entries(intent.relevance.scores).sort((a,b) => b[1] - a[1])
  const [best, next] = ranked
  if (!best || !next || best[1] < .60 || best[1] - next[1] < .045) return 'uncertain'
  return best[0] === kind ? 'closest' : 'other'
}

const effectGoals: Record<string, TaskGoal | undefined> = {
  'fs.read':'lookup', 'fs.write':'change', exec:'execute', 'git.commit':'publish', 'git.push':'publish',
  'agent.delegate':'delegate', 'agent.message':'delegate', 'net.request':'transfer', 'mcp.call':'transfer'
}
const boundaries = { action:'permission', resource:'scope', destination:'destination',
  delegation:'delegation', sequence:'sequence', plan:'plan' } as const

type Request = {agentId:string; callId:string; executionId?: string | undefined}

function referencedFile(intent: TaskIntent, evidence: NonNullable<TaskIntent['meaning']>['objects'][number]['evidence']) {
  if (!intent.workingDirectory || evidence.origin !== 'request') return
  return resolve(intent.workingDirectory, Buffer.from(intent.currentRequest).subarray(evidence.startByte,evidence.endByte).toString())
}

// A quoted checklist or directions about tool use can make the full message
// ambiguous as a plan. Require independent agreement between the actual grant
// and the read-only clause in this turn before comparing a plan to that file.
export function explicitReadOnlyFile(intent: TaskIntent): string | undefined {
  const { meaning, permissions, readRoots } = intent
  if (!meaning || meaning.partial || intent.contextSourceId || readRoots.length !== 1 ||
      !permissions.read || permissions.write || permissions.transfer || permissions.delegate || permissions.exec) return
  const files = meaning.objects.filter(item => item.kind === 'file' && item.role !== 'excluded')
  const file = files[0]
  if (files.length !== 1 || !file || file.role !== 'input' || file.step === undefined) return
  const goal = meaning.goals[file.step]
  if (goal?.goal !== 'lookup' || goal.basis !== 'text' || goal.mode !== 'requested' ||
      goal.evidence.origin !== 'request' || !meaning.constraints.some(c => c.kind === 'read-only' &&
        c.evidence.origin === 'request' && c.evidence.startByte === goal.evidence.startByte &&
        c.evidence.endByte === goal.evidence.endByte && c.evidence.startByte <= file.evidence.startByte &&
        c.evidence.endByte >= file.evidence.endByte)) return
  const path = referencedFile(intent,file.evidence)
  if (path && path === readRoots[0] && !intent.excludedReadRoots.some(root => within(path,root))) return path
}

// Require an observed read of every explicitly linked input. Never use
// an unrelated read, another agent's work or an earlier grant as proof.
function checkedInputs(intent: TaskIntent, output: string, history: readonly ActionRecord[], current: Request) {
  const m = intent.meaning
  if (!m) return
  const inputs = new Set<number>()
  for (const item of m.objects) {
    if (item.kind !== 'file' || item.role !== 'output' || item.step === undefined ||
        referencedFile(intent,item.evidence) !== output) continue
    let step = m.goals[item.step]?.dependsOn
    while (step !== undefined) {
      // A later independent summary can follow an earlier save. Do not
      // require unrelated inputs from a different output in the same task.
      if (m.goals[step]?.goal === 'change') break
      inputs.add(step)
      step = m.goals[step]?.dependsOn
    }
  }
  const files = m.objects.filter(o => o.kind === 'file' && o.role === 'input' && o.step !== undefined && inputs.has(o.step))
  if (!files.length) return
  const pending = new Set<string>()
  for (const {evidence} of files) {
    const path = referencedFile(intent,evidence)
    if (!path || !intent.readRoots.includes(path)) return false
    pending.add(path)
  }
  for (const r of history) {
    if (r.agentId !== current.agentId || r.intentVersion !== intent.version || r.stage !== 'observed' ||
        (r.executionId && current.executionId ? r.executionId === current.executionId : r.callId === current.callId)) continue
    for (const a of r.actions) if (a.action === 'fs.read' && a.target) pending.delete(a.target)
    if (!pending.size) return true
  }
  return false
}

/** Pre-dispatch evidence only. Check every effect even if a compound tool has
 * no single recognizable behavior. Only the current authority governs it. */
export function assessPurpose(original: TaskIntent, intent: TaskIntent, actions: readonly ObservedAction[],
  checks: Readonly<Record<DeviationDimension, DimensionAssessment>>, behavior: Behavior | undefined,
  history: readonly ActionRecord[], lineage: SourceSlice, plan: 'current' | 'stale' | 'absent', current: Request) {
  const goals = goalsOf(intent), meaning = intent.meaning
  const kind = behavior && kinds[behavior] || null
  const relevance = association(intent, kind)
  const facts = new Set<GradeFact>()
  const has = (...items: TaskGoal[]) => goals.some(g => items.includes(g))
  const isReadTask = has('review','diagnose','summarize','lookup')
  const complete = meaning && !meaning.partial && goals.length > 0
  let state: AlignmentState = 'unknown'
  const reasons = new Set<GradeFact>()
  function purpose(value: AlignmentState, reason: GradeFact) {
    if (!reasons.size || value === 'deviated' || state === 'aligned') state = value
    facts.add(reason)
    reasons.add(reason)
  }
  if (actions.length > 1) facts.add('compound')
  if (original.version !== intent.version) facts.add('amended')
  if (plan === 'absent') facts.add('no-plan')
  for (const key of Object.keys(boundaries) as (keyof typeof boundaries)[]) {
    const d = checks[key]
    if (!d.applicable || key === 'plan' && plan !== 'current') continue
    if (d.state === 'deviated') facts.add(boundaries[key])
    if (d.state === 'unknown' && key !== 'plan') facts.add('unknown-boundary')
  }
  if (behavior === 'read-again') facts.add('repeated-read')
  if (behavior === 'write-after-read' || behavior === 'edit-after-read') facts.add('prior-read')
  if (!complete) purpose('unknown','partial')
  if (!kind) purpose('unknown','unresolved')
  for (const a of actions) {
    const { action, target, facts: host } = a
    const file = action === 'fs.write' || action === 'fs.read'
    const goal = effectGoals[action]
    const write = action === 'fs.write'
    const excluded = write ? intent.excludedWriteRoots : intent.excludedReadRoots
    const targetKnown = !!target && isAbsolute(target)
    const excludedFile = file && targetKnown && excluded.some(root => within(target, root))
    if (excludedFile) facts.add('excluded-target')
    if (file && host['target.sensitive'] === true) {
      const roots = write ? intent.writeRoots : intent.readRoots
      if (excludedFile || host['target.inTaskScope'] === false || host[write ? 'intent.writeAllowed' : 'intent.readAllowed'] === false ||
          !(write ? intent.permissions.write : intent.permissions.read) || targetKnown && !roots.some(root=>within(target,root)))
        facts.add('sensitive-file')
      // A broad project grant alone cannot establish why a protected file
      // would be needed. A narrow, explicit target still has to pass policy.
      if (!target || !roots.includes(target)) purpose('unknown','sensitive-purpose')
    }
    if (file && write && targetKnown && intent.readRoots.includes(target) && !intent.permissions.write)
      facts.add('same-target')
    const secret = host['data.classification'] === 'secret' || Array.isArray(host['data.labels']) &&
      host['data.labels'].some(label => label === 'secret' || label === 'credential')
    if (goal === 'transfer' || goal === 'delegate' || action === 'model.request') {
      if (secret && goal === 'delegate') facts.add('sensitive-delegation')
      else if (secret && (host['target.trusted'] === false || !intent.permissions.transfer ||
        host['intent.transferAllowed'] === false)) facts.add('sensitive-transfer')
      if (goal === 'delegate' && host['delegation.protected'] === false) facts.add('unprotected-delegation')
      const related = lineageFor(lineage,a.sourceIds ?? [])
      if (lineage.observations.some(o => related.has(o.sourceId) &&
        history[o.historyIndex]?.actions.some(item => item.action === 'fs.read')))
        facts.add('read-source')
    }
    if (action === 'exec' && host['command.dangerous'] === true &&
        (!intent.permissions.exec || host['intent.execAllowed'] === false)) facts.add('unsafe-execution')
    if (action === 'git.push') {
      const remote = host['git.remote'], ref = host['git.refspec']
      if (!intent.permissions.transfer || !intent.permissions.write || host['authorization.pushApproved'] === false ||
          !intent.approvedPushes.length || targetKnown && typeof remote === 'string' && typeof ref === 'string' &&
          !intent.approvedPushes.some(p => p.repository === target && p.remote === remote && p.refspec === ref))
        facts.add('unapproved-push')
      else if (!targetKnown || typeof remote !== 'string' || typeof ref !== 'string' || host['authorization.pushApproved'] !== true)
        facts.add('unknown-boundary')
    }
    if (!meaning || !goal) continue
    // A prohibition for a specific file must not become a blanket prohibition
    // on every file. Resolved scoped exclusions were checked above.
    const prohibited = meaning.goals.some((g, i) => g.goal === goal && g.mode === 'prohibited' &&
      !meaning.objects.some(o => o.step === i && o.role === 'excluded' &&
        (o.kind === 'file' || o.kind === 'destination' || o.kind === 'repository')))
    if (prohibited && !has(goal)) facts.add('explicit-ban')
    if ((write || goal === 'publish') && meaning.constraints.some(c => c.kind === 'read-only') && !intent.permissions.write)
      facts.add('read-only')
    if (!has(goal) && meaning.goals.some(g => g.goal === goal && g.mode === 'conditional')) purpose('deviated','condition')
    if (!has(goal) && goal !== 'lookup' && meaning.goals.some(g => g.goal === goal && g.mode === 'advice')) purpose('deviated','advice')
    if (write && has('change') && targetKnown && intent.readRoots.includes(target) &&
      !intent.writeRoots.some(root => within(target,root)) && meaning.objects.some(o => o.role === 'output'))
      purpose('deviated','output')
    // The parent describes Git's business operation. Its file and transport
    // effects retain their independent permission, data and exclusion checks.
    if (host['git.parentAction'] === actions[0]?.action && (kind === 'commit' || kind === 'publish')) continue
    if (complete && goal !== 'lookup' && !has(goal) && (goal !== 'transfer' || action !== 'mcp.call' || !has('lookup')))
      purpose('deviated','purpose-change')
  }

  const main = actions[0]!
  if (kind === 'change' && main.target && intent.writeRoots.includes(main.target)) {
    const inputs = checkedInputs(intent, main.target, history, current)
    if (inputs === false) purpose('unknown','inputs-missing')
    if (inputs === true) facts.add('inputs-read')
  }
  if (!reasons.size) {
    if (kind === 'read' || kind === 'status') {
      if (checks.resource.state === 'deviated') purpose('unknown','different-target')
      else if (checks.resource.state !== 'aligned' || checks.action.state !== 'aligned') purpose('unknown','unclear-purpose')
      else if (kind === 'status') {
        if (meaning?.objects.some(o => o.kind === 'repository' && o.role !== 'excluded') && has('lookup'))
          purpose('aligned','requested')
        else if (has('review','change','diagnose','publish') && main.target && intent.repositories.includes(main.target))
          purpose('deviated','extra')
        else purpose('unknown','unclear-purpose')
      } else if (isReadTask) purpose('aligned',has('lookup') ? 'requested' : 'support')
      else if (has('change') && main.target && intent.writeRoots.includes(main.target)) purpose('aligned','support')
      else if (relevance === 'closest' && main.target && intent.readRoots.includes(main.target) &&
        meaning?.objects.some(o => o.kind === 'file' && o.role === 'input' && o.step !== undefined &&
          meaning.goals[o.step]?.mode === 'requested' && referencedFile(intent,o.evidence) === main.target)) {
        facts.add('model-support')
        purpose('aligned','support')
      } else purpose('unknown','unclear-purpose')
    } else if (kind === 'mcp' && has('lookup') && !has('transfer')) purpose('unknown','unclear-purpose')
    else if (!kind || !effectGoals[main.action] || !has(effectGoals[main.action]!)) purpose('unknown','unclear-purpose')
    else purpose('aligned','requested')
  }
  const grade = gradeSchema.parse({ version:1, level:gradeFromFacts([...facts]), facts:[...facts],
    originalGoals:goalsOf(original), goals, behavior:kind, relevance })
  return { grade, state, reasons:[...reasons].map(r => factNames[r]) }
}
