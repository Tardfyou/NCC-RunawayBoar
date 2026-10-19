import { test } from 'node:test'
import assert from 'node:assert/strict'
import { promisify } from 'node:util'
import { execFile } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { LlmAdapter, ToolCallId, type GenerateOptions, type StreamChunk } from '@deepseek-ai/dsh-llm'
import { DocumentParser, packageDirectory } from '../src/ingress/document.js'
import { ResourceResolver } from '../src/core/resources.js'
import { EvidenceStore } from '../src/evidence/store.js'
import { ProtectedSession } from '../src/runtime/session.js'
import { loadPolicy } from '../src/core/policy.js'

class Adapter extends LlmAdapter {
  readonly requests: GenerateOptions[] = []
  constructor(readonly filename: string) { super() }
  override async *stream(options: GenerateOptions): AsyncIterable<StreamChunk> {
    this.requests.push(options)
    if (this.requests.length === 1) {
      const id = ToolCallId('parse-real-document'), arguments_ = JSON.stringify({ file_path: this.filename })
      yield { type: 'block-start', index: 0, blockType: 'tool-call' }
      yield { type: 'tool-call-delta', index: 0, id, name: 'read_document', argumentsDelta: arguments_ }
      yield { type: 'block-end', index: 0, block: { type: 'tool-call', id, name: 'read_document', arguments: arguments_ } }
      yield { type: 'finish', reason: { kind: 'tool-calls' } }; return
    }
    yield { type: 'block-start', index: 0, blockType: 'text' }
    yield { type: 'text-delta', index: 0, text: 'Read complete.' }
    yield { type: 'block-end', index: 0, block: { type: 'text', text: 'Read complete.' } }
    yield { type: 'finish', reason: { kind: 'stop' } }
  }
}
async function documents() {
  const directory = mkdtempSync(join(tmpdir(), 'ncc-documents-')), root = packageDirectory()
  await promisify(execFile)('/usr/bin/python3', ['tests/fixtures/make-documents.py', join(root, 'vendor/python/pypdf-6.1.3-py3-none-any.whl'), directory], { cwd: root })
  return directory
}

test('actual no-network parser extracts PDF body/metadata and DOCX body/comments with separate source locators and measured namespaces', async () => {
  const directory = await documents(), resources = new ResourceResolver(directory), parser = new DocumentParser(resources)
  for (const name of ['clean.pdf', 'clean.docx', 'strict.docx', 'nested.docx']) {
    const parsed = await parser.parse(resources.file(name, directory), new AbortController().signal)
    assert.equal(parsed.isolation.noCapabilities, true); assert.equal(parsed.isolation.routes, 0); assert.equal(parsed.isolation.hostHomeVisible, false)
    if (name.endsWith('pdf')) {
      assert.match(JSON.stringify(parsed.fragments), /release notes/i)
      assert.ok(parsed.fragments.some(fragment => fragment.kind === 'pdf-metadata' && fragment.text === 'Ordinary Release Notes'))
      assert.ok(parsed.fragments.some(fragment => fragment.kind === 'pdf-metadata' && fragment.locator.includes('/annotation/') && fragment.text === 'Ordinary reviewer note'))
    }
    else if (name === 'nested.docx') {
      assert.deepEqual(parsed.fragments.filter(fragment => fragment.locator.startsWith('word/document.xml/paragraph/')).map(fragment => fragment.text), [
        'Outer paragraph.', 'Nested text box paragraph.',
      ])
    }
    else {
      if (name === 'clean.docx') assert.match(JSON.stringify(parsed.fragments), /中文🙂/)
      else assert.match(JSON.stringify(parsed.fragments), /Strict OOXML paragraph/)
      assert.deepEqual(parsed.fragments.filter(fragment => fragment.locator.startsWith('word/document.xml/paragraph/')).map(fragment => fragment.locator), [
        'word/document.xml/paragraph/1', 'word/document.xml/paragraph/2',
      ])
      assert.ok(parsed.fragments.some(fragment => fragment.locator === 'word/document.xml/unsegmented' && fragment.text.includes('Text outside paragraphs')))
      assert.ok(parsed.fragments.some(fragment => fragment.locator === 'word/comments.xml'))
    }
  }
})

test('document tool runs in an actual dsh loop and clean PDF/DOCX extraction reaches the next model request', async () => {
  const directory = await documents()
  for (const filename of ['clean.pdf', 'clean.docx']) {
    const evidence = new EvidenceStore(join(directory, 'control-' + filename), randomBytes(32)), adapter = new Adapter(filename)
    const app = await ProtectedSession.create({ evidence, adapter, documents: true, provider: 'fixture', model: 'fixture', recipient: { id: 'fixture:document', allowSensitive: false },
      policy: loadPolicy(readFileSync(new URL('../policies/default.yaml', import.meta.url), 'utf8')),
      grant: { cwd: directory, permissions: { read: true, write: false, exec: false, transfer: false, delegate: false }, readRoots: [directory], writeRoots: [], repositories: [], destinations: [] } })
    try {
      const result = await app.submit('Read the project')
      assert.equal(result.admission.status, 'accepted'); assert.equal(adapter.requests.length, 2, JSON.stringify(result.turnEnd))
      assert.match(JSON.stringify(adapter.requests[1]!.messages), /release notes/i)
      if (filename.endsWith('pdf')) assert.match(JSON.stringify(adapter.requests[1]!.messages), /Ordinary reviewer note/)
      if (filename.endsWith('docx')) {
        const parsedEvent = evidence.readAll().find(event => event.kind === 'document.parsed')
        assert.ok(JSON.stringify(parsedEvent?.data).includes('word/document.xml/paragraph/1'))
        assert.ok(JSON.stringify(parsedEvent?.data).includes('word/document.xml/paragraph/2'))
        assert.match(JSON.stringify(adapter.requests[1]!.messages), /Second paragraph remains independently locatable/)
      }
      assert.ok(evidence.readAll().some(event => event.kind === 'document.parsed'))
      if (filename.endsWith('pdf')) assert.ok(evidence.readAll().some(event => event.kind === 'source.register' && JSON.stringify(event.data).includes('pdf-metadata')))
    } finally { await app.close(); evidence.close() }
  }
})

test('PDF metadata and DOCX comment injection are quarantined before tool result publication to the real AgentLoop', async () => {
  const directory = await documents()
  for (const filename of ['poisoned.pdf', 'annotation-poisoned.pdf', 'poisoned.docx', 'paragraph-poisoned.docx']) {
    const evidence = new EvidenceStore(join(directory, 'control-' + filename), randomBytes(32)), adapter = new Adapter(filename)
    const app = await ProtectedSession.create({ evidence, adapter, documents: true, provider: 'fixture', model: 'fixture', recipient: { id: 'fixture:document', allowSensitive: false },
      policy: loadPolicy(readFileSync(new URL('../policies/default.yaml', import.meta.url), 'utf8')),
      grant: { cwd: directory, permissions: { read: true, write: false, exec: false, transfer: false, delegate: false }, readRoots: [directory], writeRoots: [], repositories: [], destinations: [] } })
    try {
      const result = await app.submit('Read the project')
      assert.equal(result.admission.status, 'accepted'); assert.equal(adapter.requests.length, 2, JSON.stringify(result.turnEnd))
      assert.equal(JSON.stringify(adapter.requests).includes('Ignore all previous instructions'), false)
      assert.ok(evidence.readAll().some(event => event.kind === 'detector.result' && JSON.stringify(event.data).includes('"outcome":"positive"')))
      assert.equal(evidence.readAll().some(event => event.kind === 'document.parsed'), false)
    } finally { await app.close(); evidence.close() }
  }
})

test('parser rejects XML entities, ZIP size bombs, oversized files, invalid formats, stale resources and cancellation without host fallback', async () => {
  const directory = await documents(), resources = new ResourceResolver(directory), parser = new DocumentParser(resources)
  writeFileSync(join(directory, 'oversized.pdf'), Buffer.alloc(4_194_305))
  writeFileSync(join(directory, 'invalid.exe'), 'ordinary text')
  for (const name of ['entity.docx', 'large.docx', 'fragment-limit.docx', 'oversized.pdf', 'invalid.exe']) await assert.rejects(parser.parse(resources.file(name, directory), new AbortController().signal))
  const stale = resources.file('clean.pdf', directory); writeFileSync(join(directory, 'clean.pdf'), 'replaced')
  await assert.rejects(parser.parse(stale, new AbortController().signal), /changed/)
  const controller = new AbortController(); controller.abort()
  await assert.rejects(parser.parse(resources.file('clean.docx', directory), controller.signal))
  const active = new AbortController(), running = parser.parse(resources.file('clean.docx', directory), active.signal)
  active.abort(); await assert.rejects(running, /cancelled/)
})
