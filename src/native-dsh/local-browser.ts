import { readFile } from 'node:fs/promises'
import type { IncomingMessage } from 'node:http'
import { endianness } from 'node:os'
import type { Socket } from 'node:net'

const owners = new WeakSet<Socket>()

// Match the client end, not the listener or accepted server socket. A connection
// cannot change its TCP tuple while it remains established. Never trust proxy headers.
export async function localBrowser(request: IncomingMessage, mode: 'navigation' | 'feed'): Promise<boolean> {
  const { headers, socket } = request
  const uid = process.getuid?.()
  if (process.platform !== 'linux' || uid === undefined || uid === 65534 || socket.destroyed ||
      socket.remoteAddress !== '127.0.0.1' || socket.localAddress !== '127.0.0.1' ||
      !socket.remotePort || !socket.localPort || request.method !== 'GET' ||
      !['127.0.0.1:' + socket.localPort, 'localhost:' + socket.localPort].includes(headers.host ?? '') ||
      Object.keys(headers).some(name => /^(?:forwarded$|x-forwarded-|x-real-ip$)/u.test(name)) ||
      (headers.origin !== undefined && headers.origin !== 'http://' + headers.host)) return false
  const site = headers['sec-fetch-site']
  if (mode === 'navigation') {
    if ((site !== 'none' && site !== 'same-origin') || headers['sec-fetch-mode'] !== 'navigate' ||
        headers['sec-fetch-dest'] !== 'document') return false
  } else if (site !== 'same-origin' || headers['x-ncc-request'] !== 'native' ||
      headers['sec-fetch-dest'] !== 'empty') return false
  if (owners.has(socket)) return true
  const port = (n: number) => n.toString(16).padStart(4, '0').toUpperCase()
  const source = port(socket.remotePort), target = port(socket.localPort)
  const v4 = endianness() === 'LE' ? '0100007F' : '7F000001'
  const mapped = (endianness() === 'LE' ? '0000000000000000FFFF0000' : '00000000000000000000FFFF') + v4
  for (const [path, address] of [['/proc/net/tcp', v4], ['/proc/net/tcp6', mapped]] as const) {
    try {
      const table = await readFile(path, 'utf8')
      for (const row of table.split('\n')) {
        const fields = row.trim().split(/\s+/u)
        if (fields[1] !== address + ':' + source || fields[2] !== address + ':' + target || fields[3] !== '01') continue
        if (fields[7] !== String(uid) || !Number(fields[9]) || socket.destroyed) return false
        owners.add(socket)
        return true
      }
    } catch { /* An unavailable kernel table grants no access. */ }
  }
  return false
}
