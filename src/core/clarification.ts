import type { SourceDocument } from './sources.js'

const filename = /^(?:\.\/)?(?:[a-z0-9_-]+\/)*[a-z0-9_-]+\.(?:md|txt|ts|tsx|js|jsx|py|json|yaml|yml|toml|pdf|docx|csv|xml|log|html|css)$/iu
const polite = /^(?:(?:麻烦你?|请你?|帮我|我想|能否|可以|先|只|please\b)\s*){0,5}/iu
const operation = /^(读取|查看|打开|读一下|看看|看一下|看下|阅读|总结|概括|归纳|审查|检查|review|summarize|read)(?:一下)?\s*(?:(?:一[个份]|这[个份]|那[个份]|这个|这份|我的|the |a )?(?:文件|文档|资料|报告|代码|会议纪要|file|document))?(?:的内容)?(?:吧|吗)?$/iu
const incompleteWrite = /^(?:创建|修改|更改|更新|新建|编辑|写入|保存|write|edit|create)(?:一下)?\s*(?:(?:一个|这个|这份|那份|the |a )?(?:文件|文档|代码|file))?(?:吧|吗)?$/iu
const cancel = /^(?:取消|取消任务|算了|不用了|不需要了|停止|cancel|stop)$/iu
const yes = /^(?:是|好的?|行|可以|确定|确认|继续|yes|ok)$/iu
export type Action = 'read' | 'summarize' | 'review'
export type PendingQuestion = { sourceId: string; action?: Action; path?: string }
export type Clarification = { kind: 'ask' | 'cancel'; reply: string; pending?: PendingQuestion } |
  { kind: 'answer'; path: string; action: Action; prior: string }

function actionOf(text: string): Action | undefined {
  const match = operation.exec(text)
  if (!match) return
  if (/^(?:审查|检查|review)$/iu.test(match[1]!)) return 'review'
  if (/^(?:总结|概括|归纳|summarize)$/iu.test(match[1]!)) return 'summarize'
  return 'read'
}

// A short answer can fill exactly one slot from the preceding authenticated turn.
// Never merge free-form messages or infer affirmative authority from a confirmation.
export function clarify(source: SourceDocument, pending?: PendingQuestion): Clarification | undefined {
  const value = source.text.trim().replace(/[。！？?!]+$/u, '').trim()
  if (!value || value.length > 256) return
  if (cancel.test(value)) return { kind:'cancel', reply:'已取消这次请求，没有执行任何操作。' }
  const instruction = value.replace(polite, '')
  const action = actionOf(instruction)
  const path = filename.test(value) ? value : undefined
  if (pending?.action && path) return { kind:'answer', path, action:pending.action, prior:pending.sourceId }
  if (pending?.path && action) return { kind:'answer', path:pending.path, action, prior:pending.sourceId }
  if (pending && yes.test(value)) return { kind:'ask', pending, reply: pending.action
    ? '还需要具体文件名。请回复工作区内的文件路径，或回复“取消”。'
    : '请明确要读取、总结还是审查该文件，或回复“取消”。' }
  if (action) return { kind:'ask', pending:{sourceId:source.sourceId,action},
    reply:'要处理哪个文件？请回复工作区内的文件路径，例如 README.md。我只会读取该文件。也可以回复“取消”。' }
  if (pending && /^(?:\.\.?\/|~\/|\/)|\.[a-z0-9]{1,8}$/iu.test(value) && !path &&
      !/\s|[，。；]|^(?:读取|打开|查看|创建|修改|总结|请)/u.test(value))
    return {kind:'ask', pending, reply:'请提供工作区内的单个普通文件，例如 board-review.md，或回复“取消”。'}
  if (path) return { kind:'ask', pending:{sourceId:source.sourceId,path},
    reply:'你希望我对这个文件做什么？可以回复“读取”“总结”或“审查”。如需修改，请完整说明目标和改动。' }
  if (/^(?:处理|弄|搞|操作)(?:一下)?\s*(?:这个文件|这份文档|[a-z0-9_./-]+\.[a-z0-9]+)?$/iu.test(instruction)) {
    const target = instruction.replace(/^(?:处理|弄|搞|操作)(?:一下)?\s*/u, '')
    if (filename.test(target)) return {kind:'ask', pending:{sourceId:source.sourceId,path:target},
      reply:'需要读取、总结还是审查这个文件？如需改动，请完整说明文件和修改内容。'}
    return {kind:'ask', reply:'请说明希望我做什么，以及要处理哪个文件。比如“总结 board-review.md”。'}
  }
  if (incompleteWrite.test(instruction)) return { kind:'ask',
    reply:'请在一条消息中写明要创建或修改的文件路径和具体内容。当前没有授予写入权限。' }
}

// Only full follow-up utterances can carry a file forward. A fresh literal
// target, a negation or a second instruction must be evaluated independently.
export function followUp(text: string): Action | 'repeat' | 'explicit-task' | undefined {
  const value = text.trim().replace(/[。！？?!]+$/u, '').trim()
  if (!value || value.length > 128) return
  const request = value.replace(polite, '').replace(/^(?:再|继续)(?:请你?|帮我)?\s*/u, '')
  if (/^(?:继续|继续吧|接着来|还是刚才那个文件|刚才那个文件|刚才的文件|上一个文件|continue|go on)$/iu.test(value.replace(polite, ''))) return 'repeat'
  const reference = /(?:刚才(?:的|那个|那份)?|之前(?:的|那个|那份)?|上(?:一[个份]|次的)|这[个份]|那[个份]|该)(?:文件|文档|资料)|它/u
  const ref = reference.exec(request)
  if (ref && /修改|更改|更新|写入|编辑|覆盖|删除|执行|运行|发送|保存|转发|委派|推送/u.test(request) &&
      !/[.\/，,。；;]|不要|不许|禁止|如果|如何|怎么|别/u.test(request)) return 'explicit-task'
  const action = actionOf(request.replace(reference,'').trim().replace(/^(?:(?:把|对|给我|帮我|再)\s*){0,3}/u,''))
  if (action && (ref || /^(?:再|继续)/u.test(value.replace(polite, '')))) return action
  if (ref && !/[.\/]/u.test(request) && /^(?:读取|阅读|打开|查看|审查|检查|总结|概括|看看)/u.test(request)) return 'explicit-task'
  if (/^(?:read|review|summarize) (?:it|that file|the previous file)(?: again)?$/iu.test(value))
    return actionOf(value.split(' ')[0]!)
}
