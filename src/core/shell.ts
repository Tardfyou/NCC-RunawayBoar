import Parser from 'tree-sitter'
import Bash from 'tree-sitter-bash'
import { basename, dirname, isAbsolute, resolve } from 'node:path'
import { performance } from 'node:perf_hooks'

export interface ShellAction {
  readonly kind: 'exec' | 'fs.read' | 'fs.write' | 'net.request' | 'git.commit' | 'git.push'
  readonly via: string
  readonly target?: string
}
export interface ShellCommand { readonly executable: string; readonly arguments: readonly string[]; readonly start: number; readonly end: number }
export interface ShellAnalysis {
  readonly analyzable: boolean; readonly dangerous: boolean; readonly actions: readonly ShellAction[]
  readonly commands: readonly ShellCommand[]; readonly reasons: readonly string[]
}
export interface ShellContext { readonly cwd: string; readonly variables?: Readonly<Record<string, string>> }

/** Parse only: this function never executes the command, expands a process, or reads the environment. */
export function analyzeShell(command: string, context: ShellContext): ShellAnalysis {
  return analyzeNested(command, context, 4)
}

function analyzeNested(command: string, context: ShellContext, remainingNesting: number): ShellAnalysis {
  const actions: ShellAction[] = [{ kind: 'exec', via: 'shell' }], commands: ShellCommand[] = [], reasons = new Set<string>()
  let dangerous = false, nodes = 0
  const variables = new Map(Object.entries(context.variables ?? {}))
  const unknown = (reason: string): undefined => { reasons.add(reason); return undefined }
  if (!isAbsolute(context.cwd) || Buffer.byteLength(command) > 65_536 || command.includes('\0')) return { analyzable: false, dangerous: false, actions, commands, reasons: ['cwd 非绝对路径、命令超限或含 NUL'] }
  const parser = new Parser()
  parser.setLanguage(Bash as unknown as Parser.Language)
  // Fixed parser initialization does not inspect caller input; keep the full analysis budget for the command.
  const deadline = performance.now() + 100
  const action = (kind: ShellAction['kind'], via: string, target?: string) => actions.push({ kind, via, ...(target === undefined ? {} : { target }) })
  const path = (value: string) => resolve(context.cwd, value)
  function literal(node: Parser.SyntaxNode | null): string | undefined {
    if (!node) return unknown('缺少静态参数')
    switch (node.type) {
      case 'command_name': return literal(node.namedChildren[0] ?? null)
      case 'word': case 'number':
        if (/[*?\[~]/u.test(node.text)) return unknown('通配符或 HOME 展开需执行层解析')
        return node.text.replace(/\\\r?\n/gu, '').replace(/\\([\s\S])/gu, '$1')
      case 'raw_string': return node.text.slice(1, -1)
      case 'simple_expansion': case 'expansion': {
        const name = /^\$(?:([A-Za-z_][A-Za-z0-9_]*)|\{([A-Za-z_][A-Za-z0-9_]*)\})$/u.exec(node.text)
        const value = name ? variables.get(name[1] ?? name[2]!) : undefined
        if (value === undefined) return unknown('变量来源或展开方式未知')
        if (!value || /[\s*?\[]/u.test(value)) return unknown('未引用变量可能产生分词或通配符展开')
        return value
      }
      case 'concatenation': {
        const parts = node.namedChildren.map(literal)
        return parts.some(v => v === undefined) ? undefined : parts.join('')
      }
      case 'string': {
        // Resolve only bounded literal strings and known simple variables; never command substitution.
        let output = '', text = node.text.slice(1, -1)
        while (text.length) {
          if (text[0] === '\\') {
            const next = text[1]
            if (next === undefined) return unknown('不完整转义')
            if (next !== '\n') output += '$"\\'.includes(next) ? next : '\\' + next
            text = text.slice(2)
          } else if (text[0] === '$') {
            const match = /^\$(?:([A-Za-z_][A-Za-z0-9_]*)|\{([A-Za-z_][A-Za-z0-9_]*)\})/u.exec(text)
            if (!match) return unknown('字符串包含动态展开')
            const value = variables.get(match[1] ?? match[2]!)
            if (value === undefined) return unknown('变量来源未知')
            output += value; text = text.slice(match[0].length)
          } else if (text[0] === '`') return unknown('命令替换不可静态求值')
          else { output += text[0]; text = text.slice(1) }
        }
        return output
      }
      default: return unknown('动态或不支持的参数：' + node.type)
    }
  }

  function inspectCommand(node: Parser.SyntaxNode, depth: number): void {
    const nameNode = node.childForFieldName('name')
    const name = literal(nameNode)
    const argumentNodes = node.childrenForFieldName('argument')
    const args = argumentNodes.map(literal)
    for (const child of node.namedChildren) if (child.type === 'variable_assignment') unknown('命令内环境赋值需专用执行器校验')
    if (name === undefined || args.some(v => v === undefined)) {
      for (const child of node.namedChildren) if (child.type === 'command_substitution' || child.type === 'process_substitution') walk(child, depth + 1)
      return
    }
    const argv = args as string[]
    commands.push({ executable: name, arguments: argv, start: node.startIndex, end: node.endIndex })
    inspectArgv(name, argv, node, depth)
  }

  function inspectArgv(name: string, args: string[], node: Parser.SyntaxNode, depth: number): void {
    if (name.includes('/') && (!isAbsolute(name) || !['/bin', '/usr/bin'].includes(dirname(name)))) {
      unknown('可执行文件路径不属于受控系统工具目录'); return
    }
    const executable = basename(name)
    const positional = args.filter(arg => !arg.startsWith('-'))
    switch (executable) {
      case 'command': {
        const rest = args[0] === '--' ? args.slice(1) : args
        if (!rest.length || rest[0]!.startsWith('-')) { unknown('command 包装器参数未知'); break }
        inspectArgv(rest[0]!, rest.slice(1), node, depth + 1); break
      }
      case 'sh': case 'bash': case 'dash': case 'zsh': {
        if (args[0] === '-c' && args.length === 2 && remainingNesting > 0) {
          const nested = analyzeNested(args[1]!, context, remainingNesting - 1)
          actions.push(...nested.actions); commands.push(...nested.commands)
          if (!nested.analyzable) unknown('内层 shell 未完成分析')
          if (nested.dangerous) dangerous = true
        } else unknown('脚本文件或交互解释器须校验内容及执行权限')
        break
      }
      case 'eval': case 'source': case '.':
        dangerous = true; unknown('动态执行或加载代码'); break
      case 'curl': case 'wget': {
        const urls = args.filter(arg => /^https?:\/\//iu.test(arg))
        if (!urls.length) unknown('网络目标不是可分析的 HTTP URL')
        for (const url of urls) action('net.request', executable, url)
        let explicitWgetOutput = false
        for (let i = 0; i < args.length; i++) {
          const arg = args[i]!
          if (/^https?:\/\//iu.test(arg)) continue
          if (['--silent', '-s', '-S', '--show-error', '-f', '--fail', '-q', '--quiet'].includes(arg)) continue
          if (executable === 'curl' && ['-X', '--request', '-H', '--header', '-d', '--data', '--data-raw', '--data-binary', '--data-urlencode'].includes(arg)) {
            const value = args[++i]
            if (value === undefined) { unknown('网络参数缺值'); break }
            if (!['-X', '--request', '--data-raw'].includes(arg) && value.startsWith('@')) action('fs.read', executable, path(value.slice(1)))
            continue
          }
          if ((executable === 'curl' && ['-o', '--output'].includes(arg)) || (executable === 'wget' && ['-O', '--output-document'].includes(arg))) {
            const file = args[++i]
            explicitWgetOutput = true
            if (file === '-') continue
            if (file && !file.startsWith('-')) action('fs.write', executable, path(file))
            else unknown('下载输出位置未知')
            continue
          }
          unknown('网络工具配置/附着参数/文件上传需专用 Adapter')
        }
        if (executable === 'wget' && !explicitWgetOutput) unknown('wget 默认输出文件依赖响应，须专用 Adapter')
        break
      }
      case 'git': {
        let cwd = context.cwd, i = 0
        while (i < args.length && args[i]!.startsWith('-')) {
          if (args[i] === '-C' && args[i + 1]) { cwd = resolve(cwd, args[i + 1]!); i += 2 }
          else if (args[i] === '--no-pager' || args[i] === '--literal-pathspecs') i++
          else { unknown('Git 全局配置/别名/仓库路径需专用 Adapter'); return }
        }
        const subcommand = args[i]
        if (subcommand === 'push' || subcommand === 'commit') {
          action('git.' + subcommand as 'git.push' | 'git.commit', 'git', cwd)
          for (let j = i + 1; j < args.length; j++) {
            const arg = args[j]!
            if (!arg.startsWith('-') || arg === '--') continue
            if (subcommand === 'commit' && ['-m', '--message', '-F', '--file'].includes(arg)) {
              const value = args[++j]
              if (value === undefined) unknown('Git 提交参数缺值')
              else if (arg === '-F' || arg === '--file') action('fs.read', 'git', resolve(cwd, value))
            } else unknown('Git 发布选项需要专用 Adapter')
          }
        }
        else if (subcommand && ['status', 'diff', 'log', 'show', 'rev-parse', 'ls-files'].includes(subcommand)) {
          action('fs.read', 'git', cwd)
          if (args.slice(i + 1).some(arg => arg.startsWith('-') && !['--', '--stat', '--name-only', '--oneline', '--no-ext-diff', '--no-textconv'].includes(arg))) unknown('Git 读取选项可能写文件或调用外部程序')
        }
        else if (subcommand && ['add', 'checkout', 'switch', 'branch', 'merge', 'reset', 'tag', 'fetch', 'pull', 'clone', 'config'].includes(subcommand)) {
          action('fs.write', 'git', cwd); unknown('Git 变更需要专用命令和远端 Adapter')
        } else unknown('Git 子命令/别名未知')
        // Even accepted Git syntax requires an executor that sanitizes hooks, config and external diff/pager.
        break
      }
      case 'cat': case 'head': case 'tail': {
        for (const value of positional) action('fs.read', executable, path(value))
        if (args.some(arg => arg.startsWith('-') && !/^-(?:n|c|q|v|s|b|E|T|A|e|t|[0-9])+$/u.test(arg) && arg !== '--')) unknown('读取命令选项未知')
        break
      }
      case 'tee': case 'touch': case 'mkdir': {
        for (const value of positional) action('fs.write', executable, path(value))
        if (args.some(arg => arg.startsWith('-') && !['-a', '-p', '--'].includes(arg))) unknown('写入命令选项未知')
        break
      }
      case 'cp': case 'mv': {
        if (positional.length !== 2 || args.some(arg => arg.startsWith('-') && arg !== '--')) unknown('复制/移动参数需专用 Adapter')
        else {
          action('fs.read', executable, path(positional[0]!)); action('fs.write', executable, path(positional[1]!))
          if (executable === 'mv') action('fs.write', executable, path(positional[0]!))
        }
        break
      }
      case 'base64':
        for (const value of positional) action('fs.read', executable, path(value))
        break
      case 'printf':
        if (args.some(arg => arg.startsWith('-v') || /%[^%]*n/u.test(arg))) unknown('printf 可能改变 shell 变量状态')
        break
      case 'echo': case 'pwd': case 'true': case 'false': break
      default: unknown('可执行程序副作用未知：' + executable)
    }
  }

  function walk(node: Parser.SyntaxNode, depth: number): void {
    if (++nodes > 10_000 || depth > 64 || performance.now() > deadline) { unknown('AST 分析资源超限'); return }
    switch (node.type) {
      case 'program': case 'list': case 'pipeline': case 'redirected_statement': case 'subshell':
        if (node.children.some(n => n.type === '&')) { dangerous = true; unknown('后台进程生命周期未受控') }
        for (const child of node.namedChildren) walk(child, depth + 1)
        break
      case 'command': inspectCommand(node, depth); break
      case 'variable_assignment': {
        const name = node.childForFieldName('name')?.text, value = literal(node.childForFieldName('value'))
        if (!name || value === undefined || /^(?:PATH$|IFS$|HOME$|ENV$|SHELLOPTS$|BASHOPTS$|PROMPT_COMMAND$|XDG_CONFIG_HOME$|CURL_HOME$|WGETRC$|BASH_|LD_|GIT_|PYTHON|NODE_OPTIONS$|ZDOTDIR$)/u.test(name)) unknown('环境或变量赋值不可安全求值')
        else variables.set(name, value)
        break
      }
      case 'file_redirect': {
        const destination = literal(node.childForFieldName('destination'))
        const operator = node.children.find(n => !n.isNamed && n.text.includes('>') || !n.isNamed && n.text.includes('<'))?.text
        if (destination === undefined || !operator || !['>', '>>', '>|', '<'].includes(operator)) unknown('不透明重定向')
        else action(operator === '<' ? 'fs.read' : 'fs.write', 'redirection', path(destination))
        break
      }
      case 'comment': break
      default:
        unknown('不支持的 shell 结构：' + node.type)
        for (const child of node.namedChildren) walk(child, depth + 1)
    }
  }
  try {
    const tree = parser.parse(command, undefined, { progressCallback: () => performance.now() > deadline })
    if (!tree || tree.rootNode.hasError) unknown('shell 语法错误或解析未完成')
    else walk(tree.rootNode, 0)
  } catch { unknown('shell 解析失败') }
  const executables = commands.map(c => basename(c.executable))
  if (executables.some(x => ['sh', 'bash', 'dash', 'zsh', 'eval'].includes(x)) && executables.some(x => ['curl', 'wget', 'base64'].includes(x))) {
    dangerous = true; reasons.add('下载/解码内容与解释器执行组合')
  }
  return { analyzable: reasons.size === 0, dangerous, actions, commands, reasons: [...reasons] }
}
