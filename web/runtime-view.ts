import { z } from './offline-schema.js'
import type { DesktopState } from '../src/desktop/contracts.js'

export const runtimeViewStorageKey = 'ncc-runtime-view-v1'
const identitySchema = z.strictObject({
  connectionId: z.uuid(),
  instanceId: z.uuid(),
  userId: z.string().regex(/^[A-Za-z0-9][A-Za-z0-9_-]{0,47}$/u),
  restorationId: z.uuid().nullable()
})
export type RuntimeViewIdentity = z.infer<typeof identitySchema>
const referenceSchema = identitySchema
  .extend({
    taskId: z.uuid().nullable(),
    reportTaskId: z.uuid().nullable()
  })
  .refine(
    (entry) =>
      entry.reportTaskId === null || entry.reportTaskId === entry.taskId
  )
const cacheSchema = z
  .strictObject({
    schemaVersion: z.literal(1),
    views: z.array(referenceSchema).max(33)
  })
  .refine(
    (cache) =>
      new Set(cache.views.map((entry) => entry.connectionId)).size ===
      cache.views.length
  )
type Reference = z.infer<typeof referenceSchema>
let views: Reference[] | undefined

function read() {
  if (views) return views
  views = []
  try {
    const raw = localStorage.getItem(runtimeViewStorageKey)
    if (raw !== null && raw.length <= 32768)
      views = cacheSchema.parse(JSON.parse(raw)).views
  } catch {
    /* Corrupt or unavailable storage leaves the current session usable. */
  }
  return views
}
function save(next: Reference[]) {
  views = next.slice(0, 33)
  try {
    localStorage.setItem(
      runtimeViewStorageKey,
      JSON.stringify({ schemaVersion: 1, views })
    )
  } catch {
    /* Keep references in memory when persistence is unavailable. */
  }
}
export function sameRuntimeView(
  left: RuntimeViewIdentity,
  right: RuntimeViewIdentity
) {
  return (
    left.connectionId === right.connectionId &&
    left.instanceId === right.instanceId &&
    left.userId === right.userId &&
    left.restorationId === right.restorationId
  )
}
export const runtimeViews = {
  identity(value: RuntimeViewIdentity) {
    return identitySchema.parse(value)
  },
  get(identity: RuntimeViewIdentity) {
    const entry = read().find(
      (entry) => entry.connectionId === identity.connectionId
    )
    if (entry && !sameRuntimeView(entry, identity)) {
      this.forget(identity.connectionId)
      return undefined
    }
    return entry ? { ...entry } : undefined
  },
  select(identity: RuntimeViewIdentity, taskId: string | null, report = false) {
    const entry = referenceSchema.parse({
      ...identitySchema.parse(identity),
      taskId,
      reportTaskId: report ? taskId : null
    })
    save([
      entry,
      ...read().filter((prior) => prior.connectionId !== identity.connectionId)
    ])
  },
  clearReport(identity: RuntimeViewIdentity) {
    const entry = this.get(identity)
    if (entry?.reportTaskId) this.select(identity, entry.taskId)
  },
  forget(connectionId: string) {
    const previous = read(),
      next = previous.filter((entry) => entry.connectionId !== connectionId)
    if (next.length !== previous.length) save(next)
  },
  prune(state: DesktopState) {
    const previous = read(),
      next = previous.filter((entry) => {
        const connection = state.connections.find(
          (connection) => connection.id === entry.connectionId
        )
        return (
          connection &&
          (!connection.instanceId ||
            connection.instanceId === entry.instanceId) &&
          entry.restorationId ===
            (connection.kind === 'local'
              ? (state.local.restorationId ?? null)
              : null)
        )
      })
    if (next.length !== previous.length) save(next)
  }
}

const dismissed = 'ncc-runtime-report-dismissed'
const navigated = 'ncc-runtime-view-navigated'
/** Explicit example/import choices cancel pending service reports without storing their contents. */
export function dismissRuntimeReport() {
  window.dispatchEvent(new Event(dismissed))
}
export function onRuntimeReportDismissed(callback: () => void) {
  window.addEventListener(dismissed, callback)
  return () => window.removeEventListener(dismissed, callback)
}
/** New navigation cancels pending report reads while keeping an already shown report. */
export function notifyRuntimeNavigation() {
  window.dispatchEvent(new Event(navigated))
}
export function onRuntimeNavigation(callback: () => void) {
  window.addEventListener(navigated, callback)
  return () => window.removeEventListener(navigated, callback)
}
