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
    const array = Array.isArray(value)
    const names = Object.getOwnPropertyNames(value)
    if (!array) names.sort()
    const fields: string[] = []
    for (const key of names) {
      if (array && key === 'length') continue
      const descriptor = Object.getOwnPropertyDescriptor(value, key)
      if (!descriptor?.enumerable || !('value' in descriptor)) throw new Error('JSON accessors or hidden properties are unsupported')
      if (array && key !== String(fields.length)) throw new Error('Sparse or extended JSON array')
      const child = encode(descriptor.value, depth + 1)
      fields.push(array ? child : JSON.stringify(key) + ':' + child)
    }
    if (array && fields.length !== value.length) throw new Error('Sparse or extended JSON array')
    const result = array ? '[' + fields.join(',') + ']' : '{' + fields.join(',') + '}'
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
