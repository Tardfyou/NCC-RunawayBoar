import assert from 'node:assert/strict'
import { PinnedHttpTransport } from '../../src/runtime/http.js'

const [good, bad] = process.argv.slice(2)
if (!good || !bad) throw new Error('Expected two test HTTPS origins')
const transport = new PinnedHttpTransport({ privateAddresses: [good, bad].map(origin => ({ origin, address: '127.0.0.1' })) }, async () => [{ address: '127.0.0.1', family: 4 }])
const signal = new AbortController().signal
const response = await transport.send(await transport.plan(transport.normalize({ url: good + '/tls' }), signal), signal)
assert.equal(response.body, 'TLS peer accepted')
assert.equal(response.remoteAddress, '127.0.0.1')
await assert.rejects(transport.send(await transport.plan(transport.normalize({ url: bad + '/tls' }), signal), signal), /certificate|altname|hostname/i)
console.log('Pinned HTTPS accepted a trusted matching certificate and rejected the wrong hostname')
