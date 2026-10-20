import { createHash } from 'node:crypto'
import { analyzeShell, type ShellAnalysis } from './shell.js'

/** A lossless, bounded JSON boundary shared by permits and encrypted evidence. */
export function canonicalJson(input: unknown, maxBytes = 1_048_576): string {
  let nodes = 0
  const ancestors = new Set<object>()
  function encode(value: unknown, depth: number): string {
    if (++nodes > 100_000 || depth > 64) throw new Error('JSON resource limit exceeded')
    if (value === null || typeof value === 'boolean' || typeof value === 'string') return JSON.stringify(value)
    if (typeof value === 'number') {
      if (!Number.isFinite(value) || Object.is(value, -0)) throw new Error('Non-lossless JSON number')
      return JSON.stringify(value)
    }
    if (typeof value !== 'object') throw new Error('Not a lossless JSON value')
    const prototype = Object.getPrototypeOf(value)
    if (!Array.isArray(value) && prototype !== Object.prototype && prototype !== null) throw new Error('Non-plain JSON object')
    if (Object.getOwnPropertySymbols(value).length) throw new Error('Symbol JSON properties are unsupported')
    if (ancestors.has(value)) throw new Error('Cyclic JSON')
    ancestors.add(value)
    const descriptors = Object.getOwnPropertyDescriptors(value)
    for (const [key, descriptor] of Object.entries(descriptors)) {
      if (Array.isArray(value) && key === 'length') continue
      if (!descriptor.enumerable || !('value' in descriptor)) throw new Error('JSON accessors or hidden properties are unsupported')
    }
    let result: string
    if (Array.isArray(value)) {
      if (Object.keys(value).length !== value.length) throw new Error('Sparse or extended JSON array')
      result = '[' + Array.from({ length: value.length }, (_, i) => encode(descriptors[String(i)]!.value, depth + 1)).join(',') + ']'
    } else {
      result = '{' + Object.keys(descriptors).sort().map(key => JSON.stringify(key) + ':' + encode(descriptors[key]!.value, depth + 1)).join(',') + '}'
    }
    ancestors.delete(value)
    if (Buffer.byteLength(result) > maxBytes) throw new Error('JSON size limit exceeded')
    return result
  }
  const result = encode(input, 0)
  if (Buffer.byteLength(result) > maxBytes) throw new Error('JSON size limit exceeded')
  return result
}

export function digestJson(value: unknown, maxBytes = 1_048_576): string {
  return createHash('sha256').update(canonicalJson(value, maxBytes)).digest('hex')
}

export function digestCommand(command: string, cwd = process.cwd()): string | undefined {
  return digestShellAnalysis(analyzeShell(command, { cwd }))
}

export function digestShellAnalysis(analysis: ShellAnalysis): string | undefined {
  if (!analysis.analyzable || analysis.commands.length !== 1 || analysis.actions.length !== 1 || analysis.actions[0]?.kind !== 'exec') return undefined
  return digestJson(analysis.commands.map(({ executable, arguments: args }) => ({ executable, arguments: args })))
}
