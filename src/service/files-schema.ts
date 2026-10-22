import { z } from 'zod'
import { name } from './protocol.js'

// Flat names keep import paths independent of both client and server directory syntax.
export const materialName = z
  .string()
  .min(1)
  .max(160)
  .refine(
    (value) =>
      value === value.normalize('NFC') &&
      !/[\x00-\x1f\x7f/\\:]/u.test(value) &&
      !/[. ]$/u.test(value) &&
      !value.startsWith('.') &&
      !/^(?:CON|PRN|AUX|NUL|COM[0-9]|LPT[0-9])(?:\.|$)/iu.test(value) &&
      !/^(?:credentials|id_(?:rsa|dsa|ed25519|ecdsa)|.*\.(?:pem|key|p12|pfx|exe|dll|com|bat|cmd|ps1|vbs|lnk|url|app|scpt|webloc|desktop|service|plist))$/iu.test(
        value
      ),
    'Unsupported material filename'
  )
export const materialFile = z.strictObject({
  name: materialName,
  base64: z.string().max(1_398_104),
  sha256: z.string().regex(/^[a-f0-9]{64}$/u)
})
export const materialUpload = z.strictObject({
  requestId: z.uuid(),
  workspaceId: name,
  modelId: name,
  files: z.array(materialFile).min(1).max(32)
})
export interface MaterialBatch {
  id: string
  workspaceId: string
  modelId: string
  directory: string
  state?: 'ready' | 'unconfirmed'
  files: { name: string; sha256: string; bytes: number }[]
}
export interface MaterialSnapshot {
  files: {
    name: string
    sha256: string
    bytes: number
    base64: string
    originalSha256: string | null
    state: 'unchanged' | 'modified' | 'created'
  }[]
  missing: string[]
}
export const materialSnapshot = z.strictObject({
  files: z
    .array(
      materialFile.extend({
        bytes: z.number().int().min(0).max(1_048_576),
        originalSha256: z
          .string()
          .regex(/^[a-f0-9]{64}$/u)
          .nullable(),
        state: z.enum(['unchanged', 'modified', 'created'])
      })
    )
    .max(64),
  missing: z.array(materialName).max(32)
})
