import type { Context } from '@deepseek-ai/cordis'
import { anchoredFileSystemPlugin } from '../runtime/anchored-fs.js'

export default function apply(ctx: Context, config: { workspace: string }): void {
  anchoredFileSystemPlugin({ cwd: config.workspace, readRoots: [config.workspace], writeRoots: [config.workspace] }).apply(ctx)
}
