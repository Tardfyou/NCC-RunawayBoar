import { test } from 'node:test'
import assert from 'node:assert/strict'
import { loadDeepSeekV41FlashReference, mapLocalReferenceTokens } from '../src/runtime/tokenizer-reference.js'

const reference = loadDeepSeekV41FlashReference()

test('an empty assistant content field needs no token or invented source attribution', () => {
  const result = mapLocalReferenceTokens(reference, [
    { requestMessageIndex: 0, field: 'content', text: '', component: 'message' },
  ], [])

  assert.equal(result.fields[0]!.fieldByteLength, 0)
  assert.equal(result.fields[0]!.sourceCoverage, 'complete')
  assert.deepEqual(result.fields[0]!.tokens, [])
})

test('local token reference reports unmapped tool-schema bytes explicitly', () => {
  const result = mapLocalReferenceTokens(reference, [
    { requestMessageIndex: 1, field: 'content', text: '{"type":"object"}', component: 'tool-definition' },
  ], [])

  assert.equal(result.status, 'reference-only')
  assert.equal(result.fields[0]!.sourceCoverage, 'unmapped')
  assert.ok(result.fields[0]!.tokens.length > 0)
  assert.ok(result.fields[0]!.tokens.every(token => token.sourceCoverage === 'unmapped' && token.sources.length === 0))
})

test('local token reference rejects out-of-range source offsets and incomplete message attribution', () => {
  const field = { requestMessageIndex: 0, field: 'content' as const, text: 'hello' }
  const source = { kind: 'document', role: 'user', sourceId: 'source-1', blockIndex: 0, blockStartByte: 0, blockEndByte: 5 }

  assert.throws(() => mapLocalReferenceTokens(reference, [field], [{
    requestMessageIndex: 0, field: 'content', fieldStartByte: 0, fieldEndByte: 6, source,
  }]), /outside its model field/u)
  assert.throws(() => mapLocalReferenceTokens(reference, [field], [{
    requestMessageIndex: 0, field: 'content', fieldStartByte: 0, fieldEndByte: 3,
    source: { ...source, blockEndByte: 3 },
  }]), /not fully covered/u)
})

test('local token reference marks partially attributed non-message fields without inventing provider tokens', () => {
  const result = mapLocalReferenceTokens(reference, [
    { requestMessageIndex: 2, field: 'content', text: 'schema-material', component: 'tool-definition' },
  ], [{ requestMessageIndex: 2, field: 'content', fieldStartByte: 0, fieldEndByte: 6,
    source: { kind: 'mcp-descriptor', role: 'tool', sourceId: 'descriptor-1', blockIndex: 0, blockStartByte: 0, blockEndByte: 6 } }])

  assert.equal(result.fields[0]!.sourceCoverage, 'partial')
  assert.ok(result.fields[0]!.tokens.some(token => token.sourceCoverage === 'complete'))
  assert.ok(result.fields[0]!.tokens.some(token => token.sourceCoverage === 'partial' || token.sourceCoverage === 'unmapped'))
  assert.equal(result.templateTokens, 'unavailable')
  assert.equal(result.onlineEquivalence, 'unverified')
})
