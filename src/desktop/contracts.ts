import { z } from 'zod'
import { taskInput, turnInput, approvalAnswer } from '../service/protocol.js'
import { modelSettings } from '../service/model-schema.js'
import { materialUpload } from '../service/files-schema.js'
import { materialFile } from '../service/files-schema.js'
export const sshConnection = z.strictObject({
  id: z.uuid(),
  name: z.string().trim().min(1).max(80),
  kind: z.literal('ssh'),
  host: z
    .string()
    .min(1)
    .max(253)
    .regex(/^(?:[a-zA-Z0-9][a-zA-Z0-9.-]*|[a-fA-F0-9:]+)$/u),
  port: z.number().int().min(1).max(65535).default(22),
  user: z.string().regex(/^[a-zA-Z_][a-zA-Z0-9_.-]{0,63}$/u),
  remotePort: z.number().int().min(1024).max(65535).default(4180),
  keyPath: z.string().max(4096).optional(),
  instanceId: z.uuid().optional()
})
export type SshConnection = z.infer<typeof sshConnection>
export interface ConnectionView {
  id: string
  name: string
  kind: 'ssh' | 'local'
  instanceId?: string
  /** Last authenticated application user; absent during explicit re-pairing. */
  userId?: string
  state: 'disconnected' | 'connecting' | 'connected' | 'error'
  error?: string
}
export interface DesktopState {
  connections: ConnectionView[]
  defaultId: string | null
  currentId: string | null
  platform: string
  local: {
    state: 'uninstalled' | 'preparing' | 'available' | 'unavailable'
    detail: string
    restorationId?: string
    maintenance?: { operation: string; phase: string; detail: string }
    lastBackup?: { directory: string; recordedAt: string }
  }
  autoConnect: boolean
  background: boolean
  credentialStorage?: 'session-only'
  connectionSettingsUnsaved?: true
}
export const apiCall = z.discriminatedUnion('operation', [
  z.strictObject({
    operation: z.literal('scan-file'),
    input: z.strictObject({
      sessionId: z.uuid().optional(),
      file: materialFile
    })
  }),
  z.strictObject({
    operation: z.literal('materials'),
    workspaceId: z.string().max(48),
    modelId: z.string().max(48)
  }),
  z.strictObject({
    operation: z.literal('upload-materials'),
    input: materialUpload
  }),
  z.strictObject({
    operation: z.literal('material-diff'),
    taskId: z.uuid(),
    batchId: z.uuid()
  }),
  z.strictObject({
    operation: z.literal('model'),
    workspaceId: z.string().max(48),
    modelId: z.string().max(48)
  }),
  z.strictObject({
    operation: z.literal('save-model'),
    workspaceId: z.string().max(48),
    modelId: z.string().max(48),
    input: modelSettings
  }),
  z.strictObject({ operation: z.literal('instance') }),
  z.strictObject({ operation: z.literal('tasks') }),
  z.strictObject({
    operation: z.literal('capabilities'),
    workspaceId: z.string().max(48),
    modelId: z.string().max(48)
  }),
  z.strictObject({ operation: z.literal('create'), input: taskInput }),
  z.strictObject({ operation: z.literal('task'), taskId: z.uuid() }),
  z.strictObject({
    operation: z.literal('continue'),
    taskId: z.uuid(),
    input: turnInput
  }),
  z.strictObject({ operation: z.literal('stop'), taskId: z.uuid() }),
  z.strictObject({ operation: z.literal('approvals'), taskId: z.uuid() }),
  z.strictObject({
    operation: z.literal('approve'),
    taskId: z.uuid(),
    approvalId: z.uuid(),
    input: approvalAnswer
  }),
  z.strictObject({ operation: z.literal('report'), taskId: z.uuid() }),
  z.strictObject({ operation: z.literal('html'), taskId: z.uuid() }),
  z.strictObject({
    operation: z.literal('scan'),
    input: z.strictObject({
      text: z.string().min(1).max(262_144),
      sessionId: z.uuid().optional(),
      kind: z.enum(['document', 'code', 'web']).default('document')
    })
  })
])
export type ApiCall = z.input<typeof apiCall>
export function apiRoute(input: z.output<typeof apiCall>): {
  path: string
  body?: unknown
  text?: boolean
} {
  switch (input.operation) {
    case 'scan-file':
      return { path: '/detections/file', body: input.input }
    case 'materials':
      return {
        path:
          '/materials?workspaceId=' +
          encodeURIComponent(input.workspaceId) +
          '&modelId=' +
          encodeURIComponent(input.modelId)
      }
    case 'upload-materials':
      return { path: '/materials', body: input.input }
    case 'material-diff':
      return { path: '/tasks/' + input.taskId + '/materials/' + input.batchId }
    case 'model':
    case 'save-model':
      return {
        path:
          '/model?workspaceId=' +
          encodeURIComponent(input.workspaceId) +
          '&modelId=' +
          encodeURIComponent(input.modelId),
        ...(input.operation === 'save-model' ? { body: input.input } : {})
      }
    case 'instance':
      return { path: '/instance' }
    case 'tasks':
      return { path: '/tasks' }
    case 'capabilities':
      return {
        path:
          '/capabilities?workspaceId=' +
          encodeURIComponent(input.workspaceId) +
          '&modelId=' +
          encodeURIComponent(input.modelId)
      }
    case 'create':
      return { path: '/tasks', body: input.input }
    case 'task':
      return { path: '/tasks/' + input.taskId }
    case 'continue':
      return { path: '/tasks/' + input.taskId + '/messages', body: input.input }
    case 'stop':
      return { path: '/tasks/' + input.taskId + '/stop', body: {} }
    case 'approvals':
      return { path: '/tasks/' + input.taskId + '/approvals' }
    case 'approve':
      return {
        path: '/tasks/' + input.taskId + '/approvals/' + input.approvalId,
        body: input.input
      }
    case 'report':
      return { path: '/tasks/' + input.taskId + '/report' }
    case 'html':
      return { path: '/tasks/' + input.taskId + '/report.html', text: true }
    case 'scan':
      return { path: '/detections', body: input.input }
  }
}
