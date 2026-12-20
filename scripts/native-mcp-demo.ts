import { fileURLToPath } from 'node:url'
import { controlDemo, isCommand, scenes, startDemo, summary } from './native-mcp-demo-server.js'

const directory = fileURLToPath(new URL('../.runtime/mcp-demo/', import.meta.url))
const help = [
  '在项目目录使用 node --import tsx scripts/native-mcp-demo.ts 启动服务。',
  '在另一个终端执行同一命令并追加以下参数。每次选择场景从零开始计数。',
  ...Object.entries(scenes).map(([key, label]) => key.padEnd(9) + label),
  'status   查看当前场景的服务端实收计数',
  'reset    恢复正常场景并重新计数',
  '演示时一次只运行一个任务。是否阻断请同时核对 dsh 防护证据。',
].join('\n')

async function main(args: string[]) {
  const [command] = args
  if (args.length > 1 || (command !== undefined && command !== 'help' && !isCommand(command))) {
    console.error(help)
    process.exitCode = 2
    return
  }
  if (command === 'help') return console.log(help)
  if (command) return console.log(summary(await controlDemo(directory, command)))
  const server = await startDemo(directory, 9101, console.log)
  console.log('MCP ' + server.endpoint + '\n' + help)
  const stop = () => {
    process.off('SIGINT', stop)
    process.off('SIGTERM', stop)
    void server.close()
  }
  process.on('SIGINT', stop)
  process.on('SIGTERM', stop)
}

main(process.argv.slice(2)).catch(error => {
  const code = (error as NodeJS.ErrnoException).code
  console.error(code === 'EADDRINUSE' ? '演示服务已在运行或端口被占用。使用 status 核对。'
    : code === 'ENOENT' || code === 'ECONNREFUSED' ? '未连接到新版演示服务，请先在项目目录启动。'
    : 'MCP 演示服务异常，请检查控制目录权限与服务状态。')
  process.exitCode = 1
})
