import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, writeFileSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { pathToFileURL } from 'node:url'
import { test } from 'node:test'
import { browser } from './fixtures/browser.js'
import { projectReport, renderReport, type SecurityReport } from '../src/report/report.js'

test('N14 workbench exposes reference checks and imports local GGUF evidence', { timeout: 25_000 }, async () => {
  const directory = mkdtempSync(join(tmpdir(), 'ncc-n14-ui-'))
  const report = projectReport([]) as SecurityReport
  const withMapping = {
    ...report,
    tokenMappings: [{
      nodeId: 'wire-reference', status: 'reference-only' as const,
      tokenizerId: 'deepseek/reference', revision: 'revision-1',
      tokenizerSha256: 'a'.repeat(64), coordinateSystem: 'decoded-chat-completions-field-utf8-byte',
      onlineEquivalence: 'unverified',
      fields: [{ requestMessageIndex: 0, field: 'content' as const, fieldByteLength: 5,
        tokens: [{ tokenIndex: 0, tokenId: 42, fieldStartByte: 0, fieldEndByte: 5,
          sources: [{ sourceId: 'source-1', kind: 'document', role: 'user', blockIndex: 0, sourceStartByte: 0, sourceEndByte: 5 }] }] }]
    }],
    tokenMapping: 'Reference-only mapping; online equivalence unverified'
  } as SecurityReport
  const originalMapping = withMapping.tokenMappings[0]!
  const firstField = originalMapping.fields[0]!
  const firstToken = firstField.tokens[0]!
  const html = renderReport({ ...withMapping, tokenMappings: [
    { ...originalMapping, fields: [...originalMapping.fields, { ...firstField, requestMessageIndex: 1, tokens: [{ ...firstToken, tokenId: 43, sources: [{ ...firstToken.sources[0]!, sourceId: 'source-2' }] }] }] },
    { ...originalMapping, nodeId: 'wire-second', fields: [{ ...firstField, tokens: [{ ...firstToken, tokenId: 77 }] }] }
  ] })
  const reportPath = join(directory, 'report.html')
  const artifactPath = join(directory, 'n14.json')
  writeFileSync(reportPath, html, { mode: 0o600 })
  writeFileSync(artifactPath, JSON.stringify({
    schema: 'n14-local-inference-evidence/1', outcome: 'completed', provider: 'local llama.cpp CPU inference',
    model: { file: 'Qwen-local.gguf', sha256: 'b'.repeat(64), runtime: 'llama.cpp' },
    tokenizerAndTemplate: { tokenizer: 'embedded-qwen2', chatTemplate: { id: 'template/1', sha256: 'c'.repeat(64) } },
    input: { sha256: 'd'.repeat(64), byteLength: 5, renderedText: '<|im_start|>user\nrelease 428<|im_end|>', tokenCount: 1, truncation: 'none', tokenPiecesReconstructInput: true, sentTokenIdsEqualRecordedTokenIds: true,
      sourceSpans: [{ sourceId: 'source-1', kind: 'document', role: 'user', startByte: 0, endByte: 5 }],
      tokens: [{ tokenIndex: 0, tokenId: 42, fieldStartByte: 0, fieldEndByte: 5, sourceCoverage: 'complete', sources: [{ sourceId: 'source-1', kind: 'document', role: 'user', blockIndex: 0, sourceStartByte: 0, sourceEndByte: 5 }] }] },
    inference: { completion: 'Release 428 passed.', usage: { prompt_tokens: 1, completion_tokens: 1, total_tokens: 2 } }
  }), { mode: 0o600 })
  const app = await browser()
  try {
    await app.open(pathToFileURL(reportPath).href + '#n14')
    assert.equal(await app.evaluate('document.querySelector("#n14")?.hidden'), false)
    assert.equal(await app.evaluate('document.querySelector("[aria-label=\\"N14 验证场景\\"]") !== null'), true)
    assert.equal(await app.evaluate('Array.from(document.querySelectorAll(".n14-actions button")).some((button) => button.textContent?.includes("运行本地 GGUF 验证"))'), true)
    assert.equal(await app.evaluate('document.querySelector(".n14-hero h2")?.textContent'), 'Token 来源验证工作台')
    assert.equal(await app.evaluate('document.querySelector(".n14-checks")?.textContent?.includes("参考映射")'), true)
    assert.equal(await app.evaluate('document.querySelectorAll(".n14-token-table tbody tr").length'), 2)
    await app.evaluate('document.querySelector(".n14-token-table tbody tr:nth-child(2)").click()')
    assert.equal(await app.evaluate('document.querySelectorAll(".n14-token-table tr[aria-selected=true]").length'), 1)
    assert.equal(await app.evaluate('document.querySelector(".n14-selected-token").textContent.includes("source-2")'), true)
    await app.evaluate('(()=>{const el=document.querySelector("[aria-label=选择词元映射请求]");el.value="wire-second";el.dispatchEvent(new Event("change",{bubbles:true}))})()')
    assert.equal(await app.evaluate('document.querySelector(".n14-token-table tbody tr").textContent.includes("77")'), true)
    await app.upload('.n14-actions input[type=file]', artifactPath)
    await app.evaluate('document.querySelector(".n14-actions input[type=file]")?.dispatchEvent(new Event("change", { bubbles: true }))')
    await app.evaluate('document.querySelector(".n14-actions input[type=file]")?.dispatchEvent(new Event("input", { bubbles: true }))')
    for (let attempt = 0; attempt < 100; attempt++) {
      if (await app.evaluate('document.querySelector(".n14-evidence")?.textContent?.includes("Qwen-local.gguf")')) break
      await new Promise(resolve => setTimeout(resolve, 20))
    }
    const evidenceText = await app.evaluate('document.querySelector(".n14-evidence")?.textContent ?? ""')
    assert.equal(evidenceText.includes('Qwen-local.gguf'), true, evidenceText)
    assert.equal(await app.evaluate('document.querySelector(".n14-route-card")?.textContent?.includes("真实本地 GGUF 推理路径")'), true)
    assert.equal(await app.evaluate('document.querySelector(".n14-full-text-grid")?.textContent?.includes("模型实际输入与模板边界")'), true)
    assert.equal(await app.evaluate('document.querySelector(".n14-full-text-grid")?.textContent?.includes("模型实际 completion")'), true)
    assert.equal(await app.evaluate('document.querySelector(".n14-full-text-grid")?.textContent?.includes("<|im_start|>user")'), true)
    assert.equal(await app.evaluate('document.querySelector(".n14-full-text-grid")?.textContent?.includes("Release 428 passed.")'), true)
    await app.evaluate('document.querySelector(".n14-token-table tbody tr").dispatchEvent(new KeyboardEvent("keydown",{key:"Enter",bubbles:true}))')
    assert.equal(await app.evaluate('document.querySelector(".n14-selected-token")?.textContent?.includes("#0")'), true)
    await app.evaluate('document.querySelector(".n14-evidence-switch button:first-child").click()')
    assert.equal(await app.evaluate('document.querySelector(".n14-token-table tbody tr").textContent.includes("77")'), true)
    await app.evaluate('document.querySelector(".n14-evidence-switch button:last-of-type").click()')
    assert.equal(await app.evaluate('document.querySelector(".n14-evidence").textContent.includes("Qwen-local.gguf")'), true)
    const liveResult = {
      scenario: 'mcp-sources', status: 'completed', admission: 'accepted',
      checks: [{ label: 'MCP 结果进入来源链', status: 'pass', detail: '来源已关联' }],
      artifact: JSON.parse(readFileSync(artifactPath, 'utf8')),
      evidence: {
        eventCount: 2,
        sources: [{ sourceId: 'source-1', kind: 'mcp-result', locator: '/mcp#field/content', digest: 'e'.repeat(64), trust: 'external', parents: ['source-parent'], parentSources: [{ sourceId: 'source-parent', kind: 'mcp', locator: '/mcp' }] }],
        timeline: [{ time: '2026-10-21T00:00:00.000Z', kind: 'mcp.call-response', spanId: 'call-1', details: { callId: 'call-1', status: 200 } }]
      }
    }
    const ndjson = JSON.stringify({ type: 'start', scenario: 'mcp-sources' }) + '\n' + JSON.stringify({ type: 'result', result: liveResult }) + '\n'
    await app.evaluate(`window.fetch = async () => new Response(${JSON.stringify(ndjson)}, { headers: { 'content-type': 'application/x-ndjson' } })`)
    await app.evaluate('Array.from(document.querySelectorAll(".n14-actions button")).find(button => button.textContent?.includes("运行本地 GGUF 验证"))?.click()')
    for (let attempt = 0; attempt < 100; attempt++) {
      if (await app.evaluate('document.querySelector(".n14-run-detail") !== null')) break
      await new Promise(resolve => setTimeout(resolve, 20))
    }
    assert.equal(await app.evaluate('document.querySelector(".n14-run-checks")?.textContent?.includes("MCP 结果进入来源链")'), true)
    assert.equal(await app.evaluate('document.querySelector(".n14-event-timeline")?.textContent?.includes("mcp.call-response")'), true)
    assert.equal(await app.evaluate('document.querySelector(".n14-source-lineage")?.textContent?.includes("mcp-result")'), true)
    assert.equal(await app.evaluate('document.querySelector(".n14-source-lineage")?.textContent?.includes("mcp /mcp")'), true)
    const legacy = { ...projectReport([]), tokenMappings: undefined }
    const legacyPath = join(directory, 'legacy.html')
    writeFileSync(legacyPath, renderReport(legacy as unknown as SecurityReport), { mode: 0o600 })
    await app.open(pathToFileURL(legacyPath).href + '#n14')
    assert.equal(await app.evaluate('document.querySelector(".n14-hero h2")?.textContent'), 'Token 来源验证工作台')
    assert.equal(await app.evaluate('document.querySelectorAll(".n14-token-table tbody tr").length'), 0)
    assert.deepEqual(app.exceptions, [])
  } finally {
    await app.close()
    rmSync(directory, { recursive: true, force: true })
  }
})
