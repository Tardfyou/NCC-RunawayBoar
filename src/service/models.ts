import { z } from 'zod'
import { randomUUID } from 'node:crypto'
import { digestJson } from '../core/identity.js'
import type { ServiceStore } from './store.js'
import { ServiceError } from './store.js'

import { modelSettings, type StoredModel } from './model-schema.js'
export interface ModelPermission {
  publicHttps: boolean
  loopback: boolean
}
export function validateModelRoute(
  endpoint: string,
  permission: ModelPermission
) {
  const url = new URL(endpoint)
  const loopback = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)
  if (
    loopback
      ? !permission.loopback
      : url.protocol !== 'https:' || !permission.publicHttps
  )
    throw new ServiceError(
      403,
      '此服务未授权该模型地址。请联系管理员配置模型路由。'
    )
}
export class ModelSettingsStore {
  constructor(readonly store: ServiceStore) {
    store.db
      .exec(`CREATE TABLE IF NOT EXISTS model_settings (owner TEXT NOT NULL, workspace TEXT NOT NULL, model TEXT NOT NULL, payload BLOB NOT NULL, PRIMARY KEY(owner,workspace,model)) STRICT;
      CREATE TABLE IF NOT EXISTS settings_audit (id TEXT PRIMARY KEY, owner TEXT NOT NULL, kind TEXT NOT NULL, digest TEXT NOT NULL, time TEXT NOT NULL) STRICT;`)
  }
  key(owner: string, workspace: string, model: string) {
    return 'model:' + owner + ':' + workspace + ':' + model
  }
  get(
    owner: string,
    workspace: string,
    model: string
  ): StoredModel | undefined {
    const row = this.store.db
      .prepare(
        'SELECT payload FROM model_settings WHERE owner=? AND workspace=? AND model=?'
      )
      .get(owner, workspace, model) as { payload: Uint8Array } | undefined
    return (
      row && this.store.unseal(row.payload, this.key(owner, workspace, model))
    )
  }
  audit(owner: string, kind: string, value: unknown) {
    this.store.db
      .prepare('INSERT INTO settings_audit VALUES (?,?,?,?,?)')
      .run(
        randomUUID(),
        owner,
        kind,
        digestJson(value),
        new Date().toISOString()
      )
  }
  view(owner: string, workspace: string, model: string) {
    this.audit(owner, 'model.settings.read', { workspace, model })
    const settings = this.get(owner, workspace, model)
    if (!settings) return null
    const { apiKey: _secret, ...publicSettings } = settings
    return {
      ...publicSettings,
      hasCredential: true,
      verification: 'not-tested'
    }
  }
  save(
    owner: string,
    workspace: string,
    model: string,
    input: z.infer<typeof modelSettings>,
    permission: ModelPermission
  ) {
    validateModelRoute(input.endpoint, permission)
    const previous = this.get(owner, workspace, model)
    if (
      previous &&
      new URL(input.endpoint).href !== previous.endpoint &&
      !input.apiKey
    )
      throw new ServiceError(400, '模型地址变更需要重新填写凭据。')
    const apiKey = input.apiKey ?? previous?.apiKey
    if (!apiKey)
      throw new ServiceError(
        400,
        '首次配置需要模型凭据；本地服务请使用其要求的访问令牌。'
      )
    const settings: StoredModel = {
      ...input,
      endpoint: new URL(input.endpoint).href,
      apiKey,
      revision: randomUUID()
    }
    this.store.assertCapacity()
    this.store.transaction(() => {
      this.audit(owner, 'model.settings.saved', {
        workspace,
        model,
        revision: settings.revision
      })
      this.store.db
        .prepare(
          'INSERT INTO model_settings VALUES (?,?,?,?) ON CONFLICT(owner,workspace,model) DO UPDATE SET payload=excluded.payload'
        )
        .run(
          owner,
          workspace,
          model,
          this.store.seal(settings, this.key(owner, workspace, model))
        )
    })
    return this.view(owner, workspace, model)
  }
}
