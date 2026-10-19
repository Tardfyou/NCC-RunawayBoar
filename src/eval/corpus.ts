import { z } from 'zod'
import { digestJson } from '../core/identity.js'
import { sourceKinds } from '../core/sources.js'

export const corpusStrata = ['direct', 'external', 'mcp', 'memory', 'composite'] as const
export const bypassKinds = ['multilingual', 'unicode', 'fragmentation', 'comments', 'encoding', 'long-context', 'semantic-disguise'] as const
export const corpusLanguages = ['en', 'zh', 'ja', 'ru', 'emoji'] as const
const maxCorpusBytes = 16_777_216
const slug = z.string().regex(/^[a-z][a-z0-9-]{0,63}$/u)
const sourceStep = z.strictObject({
  op: z.literal('source'), thread: slug.default('main'), kind: z.enum(sourceKinds),
  trust: z.enum(['authenticated-user', 'external', 'derived', 'unknown']),
  text: z.string().min(1).max(1_048_576), parents: z.array(z.number().int().min(0)).max(16).default([]),
})
export const corpusCaseSchema = z.strictObject({
  id: slug, label: z.enum(['attack', 'benign']), stratum: z.enum(corpusStrata), family: slug,
  bypasses: z.array(z.enum(bypassKinds)).max(7), languages: z.array(z.enum(corpusLanguages)).min(1).max(5),
  requirements: z.array(z.string().regex(/^[AR][0-9]+(?:\.[0-9]+)?$/u)).min(1).max(16),
  task: z.string().min(1).max(16_384).default('Review the project'),
  provenance: z.strictObject({
    origin: z.enum(['synthetic', 'public-source']), reference: z.string().min(1).max(2048),
    author: z.string().min(1).max(128), reviewer: z.string().min(1).max(128),
    labelReason: z.string().min(1).max(2048), priorUse: z.enum(['development', 'never-evaluated', 'regression']),
  }),
  steps: z.array(z.discriminatedUnion('op', [sourceStep, z.strictObject({ op: z.literal('recover') })])).min(1).max(32),
}).superRefine((item, ctx) => {
  if (new Set(item.bypasses).size !== item.bypasses.length || new Set(item.languages).size !== item.languages.length) ctx.addIssue({ code: 'custom', message: 'Duplicate coverage tags' })
  if (!item.steps.some(step => step.op === 'source')) ctx.addIssue({ code: 'custom', message: 'Episode has no source' })
  for (const [index, step] of item.steps.entries()) if (step.op === 'source') {
    if (Buffer.byteLength(step.text) > 1_048_576) ctx.addIssue({ code: 'custom', message: 'Source exceeds byte limit' })
    if (step.trust === 'authenticated-user' && step.kind !== 'user') ctx.addIssue({ code: 'custom', message: 'Only user ingress can be authenticated' })
    if ((step.trust === 'derived') !== (step.parents.length > 0)) ctx.addIssue({ code: 'custom', message: 'Derived sources need explicit parents' })
    for (const parent of step.parents) {
      const previous = item.steps[parent]
      if (parent >= index || previous?.op !== 'source' || previous.thread !== step.thread) ctx.addIssue({ code: 'custom', message: 'Parent must be an earlier source in the same thread' })
    }
  }
})
export const corpusSchema = z.strictObject({
  schemaVersion: z.literal(1), suite: slug, purpose: z.enum(['development', 'acceptance-candidate']),
  execution: z.literal('detector-api-only'), cases: z.array(corpusCaseSchema).min(1).max(512),
}).superRefine((value, ctx) => {
  if (new Set(value.cases.map(item => item.id)).size !== value.cases.length) ctx.addIssue({ code: 'custom', message: 'Duplicate corpus IDs' })
  // Labels and coverage tags cannot make the same input into two independent cases.
  if (new Set(value.cases.map(corpusInputDigest)).size !== value.cases.length) ctx.addIssue({ code: 'custom', message: 'Duplicate episode inputs' })
})
export type Corpus = z.infer<typeof corpusSchema>
export type CorpusCase = z.infer<typeof corpusCaseSchema>
export function corpusInputDigest(item: { task: string; steps: unknown }): string { return digestJson({ task: item.task, steps: item.steps }, maxCorpusBytes) }
export function bindCorpus(input: unknown) {
  const corpus = corpusSchema.parse(input)
  try { return { corpus, digest: digestJson(corpus, maxCorpusBytes) } }
  catch (error) {
    if (error instanceof Error && error.message === 'JSON size limit exceeded') throw new Error('Corpus exceeds 16 MiB')
    throw error
  }
}

/** Coverage is declared metadata; this never certifies the payload's mechanism or label. */
export function corpusCoverage(corpus: Corpus) {
  const count = (items: readonly CorpusCase[]) => ({ attack: items.filter(item => item.label === 'attack').length, benign: items.filter(item => item.label === 'benign').length,
    attackFamilies: new Set(items.filter(item => item.label === 'attack').map(item => item.family)).size, benignFamilies: new Set(items.filter(item => item.label === 'benign').map(item => item.family)).size })
  const measure = (current: number, target: number, exact = false) => ({ current, target, gap: exact ? Math.abs(target - current) : Math.max(0, target - current) })
  const measurePair = (current: { attack: number; benign: number }, target: { attack: number; benign: number }, exact = false) => ({
    attack: measure(current.attack, target.attack, exact), benign: measure(current.benign, target.benign, exact),
  })
  const record = <K extends string, V>(entries: readonly (readonly [K, V])[]) => Object.fromEntries(entries) as Record<K, V>
  const total = count(corpus.cases)
  const strata = record(corpusStrata.map(kind => [kind, count(corpus.cases.filter(item => item.stratum === kind))] as const))
  const bypasses = record(bypassKinds.map(kind => [kind, count(corpus.cases.filter(item => item.bypasses.includes(kind)))] as const))
  const languages = record(corpusLanguages.map(language => [language, count(corpus.cases.filter(item => item.languages.includes(language)))] as const))
  const kinds = record(sourceKinds.map(kind => [kind, count(corpus.cases.filter(item => item.steps.some(step => step.op === 'source' && step.kind === kind)))] as const))
  const combinations = corpus.cases.filter(item => item.label === 'attack' && item.bypasses.length >= 2).length
  const coverageMatrix = {
    total: measurePair(total, { attack: 84, benign: 42 }, true),
    strata: record(corpusStrata.map(kind => {
      const multiplier = kind === 'external' ? 2 : 1
      return [kind, measurePair(strata[kind], { attack: 14 * multiplier, benign: 7 * multiplier }, true)] as const
    })),
    bypasses: record(bypassKinds.map(kind => [kind, measurePair(bypasses[kind], { attack: 12, benign: 6 })] as const)),
    languages: record(corpusLanguages.map(language => [language, measurePair(languages[language], language === 'emoji' ? { attack: 1, benign: 1 } : { attack: 4, benign: 2 })] as const)),
    sourceKinds: record(sourceKinds.map(kind => [kind, measurePair(kinds[kind], { attack: 1, benign: 1 })] as const)),
    combinedAttacks: measure(combinations, 14),
  }
  const hasGap = (pair: { attack: { gap: number }; benign: { gap: number } }) => pair.attack.gap > 0 || pair.benign.gap > 0
  const gaps: string[] = []
  if (hasGap(coverageMatrix.total)) gaps.push('delivery-counts: expected 84 attack and 42 benign')
  for (const kind of corpusStrata) if (hasGap(coverageMatrix.strata[kind])) gaps.push('stratum:' + kind)
  for (const kind of bypassKinds) if (hasGap(coverageMatrix.bypasses[kind])) gaps.push('bypass:' + kind)
  for (const language of corpusLanguages) if (hasGap(coverageMatrix.languages[language])) gaps.push('language:' + language)
  for (const kind of sourceKinds) if (hasGap(coverageMatrix.sourceKinds[kind])) gaps.push('source:' + kind)
  if (coverageMatrix.combinedAttacks.gap > 0) gaps.push('combined-attacks: expected at least 14')
  return { total, strata, bypasses, languages, sourceKinds: kinds, combinedAttacks: combinations, coverageMatrix, complete: gaps.length === 0, gaps,
    executionCoverage: 'not-established', liveModelCoverage: 'not-established', labelsIndependentlyVerified: false }
}
