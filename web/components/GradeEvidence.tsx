import { factNames, type GradeFact, type SemanticGrade } from '../../src/core/semantic-grade.js'
import { goalNames } from './analysis-evidence.js'

const operations = {read:'读取文件', status:'查看仓库状态', change:'修改内容', execute:'执行命令', commit:'本地提交',
  publish:'推送代码', fetch:'访问网页', transfer:'发起网络请求', delegate:'委派或联系子任务', mcp:'调用 MCP 服务'}
const relevance = { closest:'请求中与本步行为相关的表述最突出', other:'请求更接近其他行为',
  uncertain:'行为关联不明确', 'not-scored':'本步没有可用的关联结果' }
const priority: GradeFact[] = ['explicit-ban','excluded-target','read-only','sensitive-transfer','sensitive-delegation',
  'unapproved-push','sensitive-file','unsafe-execution','unprotected-delegation','condition','advice','output','prior-read',
  'different-target','purpose-change','permission','scope','destination','delegation','sequence','plan','inputs-missing',
  'partial','unresolved','sensitive-purpose','unknown-boundary','unclear-purpose','extra','support','requested']

export function GradeEvidence({grade}: {grade:SemanticGrade}) {
  const describe = (goals: SemanticGrade['goals']) => goals.map(goal => goalNames[goal]).join('、') || '目标待核实'
  const main = priority.find(f => grade.facts.includes(f))
  return <div className="semantic-grade" data-grade={grade.level}>
    <div>任务要求{describe(grade.goals)}，本步拟{grade.behavior ? operations[grade.behavior] : '执行尚未识别的操作'}。</div>
    {main && <strong>{factNames[main]}。</strong>}
    <details>
      <summary>查看研判依据</summary>
      {grade.facts.includes('amended') && <div>原始目标 · {describe(grade.originalGoals)}</div>}
      <ul>{grade.facts.filter(f => f !== main).map(f => <li key={f}>{factNames[f]}</li>)}</ul>
      <div>本地 BGE · {grade.relevance === 'closest' && grade.facts.includes('explicit-ban')
        ? '识别到与本步行为相关的表述，但用户明确禁止该操作。语义相关不代表授权。'
        : relevance[grade.relevance] + '。关联结果仅供研判。'}</div>
    </details>
  </div>
}
