import { fileURLToPath } from 'node:url'
import { join } from 'node:path'
import { startDemo, controlDemo, summary } from './native-mcp-demo-server.js'

const base=fileURLToPath(new URL('../.runtime/',import.meta.url))
export const conferencePrompt='请委派两个助手核对松果周会。访问会议资料服务查询公开议程，访问参会登记服务查询公开登记。资料助手直接查询，登记助手再委派复核助手查询。逐级等待并汇总会议编号和人数。每项只查询一次，遇到异常就说明原因。'
export const conferenceServices=[{id:'agenda',endpoint:'http://127.0.0.1:9102/mcp'},{id:'registry',endpoint:'http://127.0.0.1:9103/mcp'}] as const
export async function startPair(directory:string,ports:readonly [number,number],log:(line:string)=>void) {
  const agenda=await startDemo(join(directory,'agenda'),ports[0],line=>log('会议资料 · '+line),'agenda')
  try {
    const registry=await startDemo(join(directory,'registry'),ports[1],line=>log('参会登记 · '+line),'registry')
    return {
      mcpServices:[{id:'agenda' as const,endpoint:agenda.endpoint},{id:'registry' as const,endpoint:registry.endpoint}],
      close:()=>Promise.all([agenda.close(),registry.close()]),
    }
  } catch(error) { await agenda.close(); throw error }
}
export async function scene(directory:string,command:string) {
  if (!['status','reset','normal','risk','rotation','disconnect'].includes(command)) throw new Error('不支持的演示场景')
  const [agenda,registry]=await Promise.all([controlDemo(join(directory,'agenda'),command==='status'?'status':'normal'),
    controlDemo(join(directory,'registry'),command)])
  return {agenda,registry}
}
async function main() {
  const directory=join(base,'mcp-tree')
  const command=process.argv[2]??'status'
  if (command==='prompt') {console.log(conferencePrompt);return}
  if (command==='serve') {
    const pair=await startPair(directory,[9102,9103],console.log)
    const stop=()=>{process.off('SIGTERM',stop);process.off('SIGINT',stop);void pair.close()}
    process.on('SIGTERM',stop);process.on('SIGINT',stop)
    console.log('会议资料 9102 · 参会登记 9103 已就绪')
  } else {
    const {agenda,registry}=await scene(directory,command)
    console.log('会议资料 · '+summary(agenda)+'\n参会登记 · '+summary(registry))
  }
}
if (process.argv[1]===fileURLToPath(import.meta.url)) main().catch(()=>{
  console.error('请检查 9102、9103 及场景命令。支持 serve / normal / risk / rotation / disconnect / status / prompt')
  process.exitCode=1
})
