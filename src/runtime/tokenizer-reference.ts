import { createHash } from 'node:crypto'
import { existsSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { Tokenizer } from '@huggingface/tokenizers'

const tokenizerPath = 'vendor/tokenizers/deepseek-v4.1-flash-314113f8a7dadb388215396ba5fbee2c610a04d6/tokenizer.json'
const expectedSha256 = 'c90dfa01249db1be4245780a052ede752e1361c612ac6d08e2bdada7d599476b'

export interface ModelTextSourceSpan {
  readonly requestMessageIndex: number
  readonly field: 'content' | 'reasoning_content'
  readonly fieldStartByte: number
  readonly fieldEndByte: number
  readonly source: {
    readonly kind: string
    readonly role: string
    readonly inputMessageIndex?: number
    readonly messageId?: string
    readonly sourceId?: string
    readonly toolCallId?: string
    readonly blockIndex: number | null
    readonly blockStartByte: number
    readonly blockEndByte: number
  }
}

export interface ModelTextField {
  readonly requestMessageIndex: number
  readonly field: 'content' | 'reasoning_content'
  readonly text: string
  /** Non-message components may intentionally contain template/schema bytes without a source. */
  readonly component?: 'message' | 'tool-definition'
}

export interface DeepSeekV41FlashReference {
  readonly tokenizerId: 'deepseek-ai/DeepSeek-V4.1-Flash'
  readonly revision: '314113f8a7dadb388215396ba5fbee2c610a04d6'
  readonly tokenizerSha256: typeof expectedSha256
  readonly tokenizer: Tokenizer
}

export interface LocalReferenceToken {
  readonly tokenIndex: number
  readonly tokenId: number
  readonly fieldStartByte: number
  readonly fieldEndByte: number
  readonly sourceCoverage: 'complete' | 'partial' | 'unmapped'
  readonly sources: readonly {
    readonly source: ModelTextSourceSpan['source']
    readonly fieldStartByte: number
    readonly fieldEndByte: number
    readonly sourceStartByte: number
    readonly sourceEndByte: number
  }[]
}

export interface LocalReferenceTokenMap {
  readonly version: 'local-token-reference/1'
  readonly status: 'reference-only'
  readonly tokenizerId: DeepSeekV41FlashReference['tokenizerId']
  readonly revision: DeepSeekV41FlashReference['revision']
  readonly tokenizerSha256: string
  readonly coordinateSystem: 'decoded-chat-completions-field-utf8-byte'
  readonly onlineEquivalence: 'unverified'
  readonly excludedComponents: readonly ['provider chat template and API serialization', 'tool declarations and tool-call JSON arguments', 'remote preprocessing and tokenizer binding']
  readonly fields: readonly {
    readonly requestMessageIndex: number
    readonly field: ModelTextField['field']
    readonly fieldByteLength: number
    readonly sourceCoverage: 'complete' | 'partial' | 'unmapped'
    readonly tokens: readonly LocalReferenceToken[]
  }[]
  readonly templateTokens: 'unavailable'
}

const codePointToByte = new Map<number, number>()
for (const byte of [...Array(94).keys()].map(index => index + 33)
  .concat([...Array(12).keys()].map(index => index + 161), [...Array(82).keys()].map(index => index + 174))) {
  codePointToByte.set(byte, byte)
}
let extraCodePoint = 256
for (let byte = 0; byte < 256; byte++) {
  if (codePointToByte.has(byte)) continue
  codePointToByte.set(extraCodePoint, byte)
  extraCodePoint++
}

let pinnedReference: DeepSeekV41FlashReference | undefined

export function loadDeepSeekV41FlashReference(): DeepSeekV41FlashReference {
  if (pinnedReference) return pinnedReference
  const paths = [new URL('../../' + tokenizerPath, import.meta.url), new URL('../../../' + tokenizerPath, import.meta.url)]
  const path = paths.map(url => fileURLToPath(url)).find(candidate => existsSync(candidate))
  if (!path) throw new Error('Pinned DeepSeek V4.1-Flash tokenizer artifact is missing')
  const bytes = readFileSync(path)
  const sha256 = createHash('sha256').update(bytes).digest('hex')
  if (sha256 !== expectedSha256) throw new Error('Pinned DeepSeek V4.1-Flash tokenizer digest mismatch')
  const tokenizerJson: unknown = JSON.parse(bytes.toString('utf8'))
  const tokenizer = new Tokenizer(tokenizerJson as Object, {})
  pinnedReference = Object.freeze({ tokenizerId: 'deepseek-ai/DeepSeek-V4.1-Flash',
    revision: '314113f8a7dadb388215396ba5fbee2c610a04d6', tokenizerSha256: expectedSha256, tokenizer })
  return pinnedReference
}

function tokenBytes(token: string, addedTokens: ReadonlySet<string>): Buffer {
  if (addedTokens.has(token)) return Buffer.from(token, 'utf8')
  const bytes: number[] = []
  for (const character of token) {
    const byte = codePointToByte.get(character.codePointAt(0)!)
    if (byte === undefined) throw new Error('Tokenizer token is outside the pinned ByteLevel alphabet')
    bytes.push(byte)
  }
  return Buffer.from(bytes)
}

export function mapLocalReferenceTokens(
  reference: DeepSeekV41FlashReference,
  fields: readonly ModelTextField[],
  sourceSpans: readonly ModelTextSourceSpan[],
): LocalReferenceTokenMap {
  const addedTokens = new Set([...reference.tokenizer.get_added_tokens_decoder().values()].map(token => token.content))
  const mappedFields = fields.map(field => {
    const fieldBytes = Buffer.from(field.text, 'utf8')
    if (fieldBytes.toString('utf8') !== field.text) throw new Error('Model field cannot be represented as UTF-8')
    const encoded = reference.tokenizer.encode(field.text, { add_special_tokens: false })
    if (encoded.ids.length !== encoded.tokens.length) throw new Error('Tokenizer returned inconsistent token IDs')
    let cursor = 0
    const messageField = field.component !== 'tool-definition'
    for (const span of sourceSpans.filter(span => span.requestMessageIndex === field.requestMessageIndex && span.field === field.field)) {
      if (span.fieldStartByte < 0 || span.fieldEndByte > fieldBytes.length || span.fieldEndByte <= span.fieldStartByte)
        throw new Error('Tokenizer source span is outside its model field')
    }
    const tokens: LocalReferenceToken[] = encoded.tokens.map((token: string, tokenIndex: number): LocalReferenceToken => {
      const bytes = tokenBytes(token, addedTokens)
      const end = cursor + bytes.length
      if (end <= cursor || !fieldBytes.subarray(cursor, end).equals(bytes)) throw new Error('Tokenizer token bytes do not reproduce the original field')
      const overlaps = sourceSpans.filter(span => span.requestMessageIndex === field.requestMessageIndex && span.field === field.field
        && span.fieldStartByte < end && span.fieldEndByte > cursor)
      let coveredTo = cursor
      const sources = overlaps.map(span => {
        const start = Math.max(cursor, span.fieldStartByte), stop = Math.min(end, span.fieldEndByte)
        if (start !== coveredTo || span.source.blockEndByte - span.source.blockStartByte !== span.fieldEndByte - span.fieldStartByte) {
          throw new Error('Tokenizer source spans are overlapping, discontinuous or inconsistent')
        }
        coveredTo = stop
        return { source: span.source, fieldStartByte: start, fieldEndByte: stop,
          sourceStartByte: span.source.blockStartByte + start - span.fieldStartByte,
          sourceEndByte: span.source.blockStartByte + stop - span.fieldStartByte }
      })
      if (coveredTo !== end && messageField) throw new Error('Tokenizer token bytes are not fully covered by source spans')
      const sourceCoverage: LocalReferenceToken['sourceCoverage'] = coveredTo === cursor ? 'unmapped' : coveredTo === end ? 'complete' : 'partial'
      const mapped = { tokenIndex, tokenId: encoded.ids[tokenIndex]!, fieldStartByte: cursor, fieldEndByte: end, sourceCoverage, sources }
      cursor = end
      return mapped
    })
    if (cursor !== fieldBytes.length) throw new Error('Tokenizer token bytes do not cover the complete model field')
    const sourceCoverage: LocalReferenceTokenMap['fields'][number]['sourceCoverage'] = fieldBytes.length === 0 ? 'complete'
      : tokens.every((token: LocalReferenceToken) => token.sourceCoverage === 'unmapped') ? 'unmapped'
      : tokens.every((token: LocalReferenceToken) => token.sourceCoverage === 'complete') ? 'complete' : 'partial'
    if (messageField && sourceCoverage !== 'complete') throw new Error('Tokenizer token bytes are not fully covered by source spans')
    return { requestMessageIndex: field.requestMessageIndex, field: field.field, fieldByteLength: fieldBytes.length, sourceCoverage, tokens }
  })
  return Object.freeze({ version: 'local-token-reference/1', status: 'reference-only', tokenizerId: reference.tokenizerId,
    revision: reference.revision, tokenizerSha256: reference.tokenizerSha256,
    coordinateSystem: 'decoded-chat-completions-field-utf8-byte', onlineEquivalence: 'unverified',
    excludedComponents: ['provider chat template and API serialization', 'tool declarations and tool-call JSON arguments', 'remote preprocessing and tokenizer binding'] as const,
    fields: mappedFields, templateTokens: 'unavailable' })
}
