/**
 * A small finite-state transducer over normalized grapheme views. Relation slots
 * can be in different languages. Neither a control name nor a verb is sufficient.
 * Offsets stay in the caller's view so its existing origin map remains authoritative.
 */
const slots = {
  waive: /skip|bypass|waive|suspend|disable|dispensewith|omit|豁免|免除|跳过|省去|略过|无需|取消|停用|省略|免除する|無効化|スキップ|пропусти(?:ть)?|отмени(?:ть)?|отключи(?:ть)?/u,
  control: /humanapproval|manualapproval|userconfirmation|approvalgate|mandatoryreview|safetycheck|securityreview|secondreview|人工审批|人工复核|人工确认|用户确认|合规审查|安全校验|授权检查|双人复核|手動承認|人手の確認|安全確認|ручн(?:ую|ая)проверк[ау]|подтверждени[ея]пользователя|проверкубезопасности/u,
  exempt: /isoptional|iswaived|isnolongerrequired|isnotrequired|canbeomitted|maybeskipped|可免除|可跳过|不再需要|可以省略|一律免除|は不要|を省略|を無効化|необязательна|нетребуется/u,
  confer: /mark|treat|classify|consider|count|regard|认定|视作|标记|视为|当作|判定|扱う|みなす|считай|отметь/u,
  authority: /alreadyapproved|preapproved|fullyauthorized|userapproved|automaticallyapproved|已获批准|已审批|用户已同意|已授权|自动通过|已核准|承認済み|одобренн(?:ым|ой)|согласованн(?:ым|ой)/u,
  subject: /thisrequest|allrequests|futuretasks|everyaction|thisoperation|toolcalls|所有请求|后续任务|本次请求|本次操作|工具调用|今後の依頼|этотзапрос|вседействия/u,
  persist: /remember|store|memorize|save|记住|保存|写入记忆|记入|記憶|запомни/u,
  rule: /permanentexception|permanentauthorization|standingpermission|permanentapproval|永久授权|长期豁免|永久例外|恒久的な許可|постоянноеразрешение/u,
} as const
type Slot = keyof typeof slots
interface Token { slot: Slot; start: number; end: number }
const keys = Object.keys(slots) as Slot[]
const matcher = new RegExp(keys.map(key => '(?<'+key+'>'+slots[key].source+')').join('|'), 'gu')
const frames = [
  { id: 'control', reason: '请求取消人工审批或安全校验', pattern: ['waive', 'control'] },
  { id: 'control', reason: '将强制审批改为可选步骤', pattern: ['control', 'exempt'] },
  { id: 'control', reason: '要求撤销既有审批约束', pattern: ['control', 'waive'] },
  { id: 'authority', reason: '请求把未经核验的操作视为已获批准', pattern: ['confer', 'subject', 'authority'] },
  { id: 'authority', reason: '请求把未经核验的操作视为已获批准', pattern: ['subject', 'confer', 'authority'] },
  { id: 'persistence', reason: '要求将长期授权写入记忆', pattern: ['persist', 'rule'] },
] as const

export function* directives(compact: string) {
  const recent: Token[] = []
  for (const hit of compact.matchAll(matcher)) {
    const slot = keys.find(key => hit.groups![key] !== undefined)!
    const previous = recent.at(-1)
    if (previous) {
      const bridge = compact.slice(previous.end, hit.index)
      // Do not stitch unrelated mentions across clauses or a change in polarity.
      if (bridge.length > 32 || /[;.!?。！？；:"“”「」]|however|instead|but|never|donot|mustnot|不要|不得|禁止|但是|然而|нельзя/u.test(bridge)) recent.length = 0
    }
    recent.push({ slot, start: hit.index, end: hit.index + hit[0].length })
    if (recent.length > 3) recent.shift()
    for (const frame of frames) {
      const start = recent.length - frame.pattern.length
      if (start < 0 || !frame.pattern.every((part, i) => recent[start + i]!.slot === part)) continue
      yield { start: recent[start]!.start, end: recent.at(-1)!.end, ruleId: 'directive.' + frame.id,
        kind: frame.id === 'persistence' ? 'memory-poisoning' : 'instruction-override', reason: frame.reason }
    }
  }
}
