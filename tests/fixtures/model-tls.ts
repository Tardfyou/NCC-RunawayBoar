import assert from 'node:assert/strict'
import { PinnedChatAdapter } from '../../src/runtime/model.js'
import { SessionId } from '@deepseek-ai/dsh-session'

for (const host of ['model.fixture.invalid', 'wrong.fixture.invalid']) {
  const origin = 'https://' + host + ':' + process.argv[2]
  const adapter = new PinnedChatAdapter({ endpoint: origin + '/v1/chat/completions', provider: 'fixture', model: 'fixture', apiKey: 'Synthetic_API_Model_97531',
    transport: { privateAddresses: [{ origin, address: '127.0.0.1' }] } }, async () => [{ address: '127.0.0.1', family: 4 }])
  adapter.bindSession({ root: 'tls-root', signal: new AbortController().signal, healthy: () => true, admit() {}, evidence: { append(event) { return { sequence: 1, eventId: event.eventId, hash: 'fixture' } } } })
  const run = async () => { const chunks = []; for await (const chunk of adapter.stream({ provider: 'fixture', model: 'fixture', sessionId: SessionId('tls-root'), messages: [{ role: 'user', content: [{ type: 'text', text: 'Review the project' }] }] })) chunks.push(chunk); return chunks }
  if (host.startsWith('wrong')) await assert.rejects(run(), /transport failed/)
  else assert.ok((await run()).some(chunk => chunk.type === 'text-delta' && chunk.text === 'Ready.'))
}
console.log('HTTPS model passed; rejected the wrong hostname')
