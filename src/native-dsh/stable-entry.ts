import type { Context } from '@deepseek-ai/cordis'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { localBrowser } from './local-browser.js'

type WebServer = {
  getOrigin(): string
  register(route: { kind: 'exact'; path: string; handler(req: IncomingMessage, res: ServerResponse): Promise<void> }): () => void
}
type Connection = {
  authenticatedUrl(baseUrl: string): string
  authorizeIndex(req: IncomingMessage, res: ServerResponse): boolean
  requestRejection(req: IncomingMessage): number | undefined
}

function apply(ctx: Context) {
  const web = ctx.get('webServer') as WebServer
  const connection = ctx.get('connection') as Connection
  ctx.effect(() => web.register({
    kind: 'exact', path: '/',
    async handler(req, res) {
      res.setHeader('Cache-Control', 'no-store')
      res.setHeader('Referrer-Policy', 'no-referrer')
      res.setHeader('X-Frame-Options', 'DENY')
      if (req.method !== 'GET' && req.method !== 'HEAD') {
        res.writeHead(405, { allow: 'GET, HEAD' }).end()
        return
      }
      // Only an owner navigation to the clean root may sign in locally. Keep
      // all explicit login URLs and existing sessions on the native auth path.
      const original = req.url
      if (original === '/' && connection.requestRejection(req) === 401 && await localBrowser(req, 'navigation')) {
        ctx.nccProtection.assertHealthy()
        // Exchange internally, so only dsh's HttpOnly cookie reaches the browser.
        req.url = '/' + new URL(connection.authenticatedUrl(web.getOrigin())).search
      }
      try {
        // The original static handler still authenticates and renders index.html.
        if (connection.authorizeIndex(req, res)) res.writeHead(303, { location: './index.html' }).end()
      } finally { req.url = original }
    }
  }), 'ncc-stable-entry: fixed local dsh URL')
}

export default { name: 'ncc-stable-entry', inject: ['webServer', 'connection', 'nccProtection', 'nccNativeReady'], apply }
