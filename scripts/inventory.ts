import { readFileSync, statSync } from 'node:fs'
import { parseDocument } from 'yaml'
import { inventory, type InventoryPolicy } from '../src/core/inventory.js'
import { profileSnapshot } from '../src/runtime/profile-inventory.js'

function read(file: string): unknown {
  if (!file || !statSync(file).isFile() || statSync(file).size > 4_194_304) throw new Error('Expected bounded regular file')
  const text = readFileSync(file, 'utf8')
  const parsed = JSON.parse(text) as unknown
  const doc = parseDocument(text, { uniqueKeys: true, schema: 'json' })
  if (doc.errors.length) throw new Error('Invalid or duplicate keys')
  return parsed
}

try {
  const [format, file, approvals, ...extra] = process.argv.slice(2)
  if (!file || !approvals || extra.length || (format !== 'profile' && format !== 'snapshot')) throw new Error()
  const snapshot = read(file)
  const report = inventory(format === 'profile' ? profileSnapshot(snapshot) : snapshot, read(approvals) as InventoryPolicy)
  console.log(JSON.stringify(report, null, 2))
  if (report.records.some(asset => asset.posture !== 'clean')) process.exitCode = 1
} catch {
  console.error('盘点失败。请核对 JSON 文件、重复标识、预算和审批配置。用法 pnpm inventory profile|snapshot <环境文件> <审批文件>')
  process.exitCode = 2
}
