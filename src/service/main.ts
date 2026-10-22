#!/usr/bin/env node
import { parseArgs } from 'node:util'
import { readFileSync } from 'node:fs'
import { z } from 'zod'
import { loadServiceConfig } from './config.js'
import { ServiceStore } from './store.js'
import { createAccessService } from './server.js'
import { ProductionTaskRunner } from './runner.js'
import { name } from './protocol.js'
import type { SecurityReport } from '../report/report.js'
import { acquireServiceLease } from './lease.js'
import { randomUUID } from 'node:crypto'

async function main() {
  const { values } = parseArgs({
    options: {
      config: { type: 'string', default: '/etc/ncc/service.json' },
      pair: { type: 'boolean' },
      'cancel-queued': { type: 'boolean' },
      user: { type: 'string' },
      role: { type: 'string', default: 'operator' },
      sample: { type: 'string' }
    }
  })
  const config = loadServiceConfig(values.config!)
  if (values['cancel-queued']) {
    if (values.pair || values.user)
      throw new Error('Conflicting administrative operation')
    const lease = await acquireServiceLease(config.dataDirectory)
    let store: ServiceStore | undefined
    try {
      store = new ServiceStore(config.dataDirectory)
      store.transaction(() => {
        for (let task = store!.queued(); task; task = store!.queued()) {
          store!.event(task.id, randomUUID(), 'task.cancelled-by-local-owner', {
            reason: 'local-environment-stop'
          })
          store!.setState(task.id, 'stopped')
        }
      })
      process.stdout.write('Queued tasks cancelled before environment stop.\n')
    } finally {
      try {
        store?.close()
      } finally {
        await lease.release()
      }
    }
    return
  }
  if (values.pair) {
    const userId = name.parse(values.user),
      role = z.enum(['admin', 'operator', 'observer']).parse(values.role)
    if (!config.workspaces.some((item) => item.userId === userId))
      throw new Error('User has no configured workspace')
    const store = new ServiceStore(config.dataDirectory)
    try {
      process.stdout.write(
        JSON.stringify({
          instanceId: store.instanceId,
          code: store.issuePairing({ userId, role }),
          expiresInSeconds: 300
        }) + '\n'
      )
    } finally {
      store.close()
    }
    return
  }
  const sample = values.sample
    ? (JSON.parse(readFileSync(values.sample, 'utf8')) as SecurityReport)
    : undefined
  const service = await createAccessService(
    config,
    new ProductionTaskRunner(config),
    sample ? { sample } : {}
  )
  service.server.listen(config.port, '127.0.0.1', () =>
    process.stdout.write(
      '天蓬巡迹接入服务已启动，回环端口 ' + config.port + '\n'
    )
  )
  const close = () => {
    void service.close().catch(() => {
      process.exitCode = 1
    })
  }
  process.once('SIGINT', close)
  process.once('SIGTERM', close)
}
void main().catch(() => {
  process.stderr.write(
    'Access service failed. Check private configuration and deployment.\n'
  )
  process.exitCode = 1
})
