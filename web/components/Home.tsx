import { useMemo, useState } from 'react'
import type { SecurityReport } from '../../src/report/report.js'
import { summarizeTasks, sourceLabels } from '../report-tasks.js'
import { missionTitle } from './mission-data.js'
import { HomeScene } from './HomeScene.js'
import Starfield from '../vendor/reactbits/Starfield.jsx'
import { BorderBeam } from '../vendor/magicui/BorderBeam.js'
import { PillTabs } from '../vendor/aihot/Tabs.js'
import { Sparkline } from '../vendor/aihot/Sparkline.js'
import { taskPulse } from './task-pulse.js'
import {
  IconArrowUpRight,
  IconArrowRight,
  IconDoc,
  IconBolt,
  IconPlug,
  IconFlame
} from '../vendor/aihot/icons.js'
export function Home({
  report,
  paused,
  onOpen,
  onTask
}: {
  report: SecurityReport
  paused: boolean
  onOpen(page: string): void
  onTask(root: string): void
}) {
  const tasks = useMemo(() => summarizeTasks(report).filter((t) => t.hasUser), [report])
  const featured = useMemo(() => {
    const chosen = [
      tasks.find((t) => t.label?.startsWith('Implement changes and delegate')),
      tasks.find((t) => t.label?.includes('研发协作 · 邮件')),
      tasks.find((t) => t.label?.includes('研发协作 · 知识库'))
    ].filter((t): t is NonNullable<typeof t> => !!t)
    return chosen.length ? chosen : tasks.slice(0, 3)
  }, [tasks])
  const [selected, setSelected] = useState('0'),
    task = featured[Number(selected)] ?? featured[0]
  const decisions = report.nodes.filter((n) => n.kind === 'tool.decision'),
    sources = new Set(report.nodes.flatMap((n) => (n.source ? [n.source.kind] : []))),
    links = report.edges.filter((e) => e.kind !== 'recorded-after').length
  const scroll = () =>
    document
      .getElementById('home-path')
      ?.scrollIntoView({ behavior: paused ? 'instant' : 'smooth', block: 'start' })
  const metrics = [
    { value: tasks.length, label: '任务流程', unit: 'TRACES' },
    { value: report.nodes.length, label: '归档事件', unit: 'EVENTS' },
    { value: decisions.length, label: '准入决策', unit: 'DECISIONS' },
    { value: report.impacts.objects.length, label: '影响对象', unit: 'OBJECTS' }
  ]
  const abilities = [
    {
      icon: IconDoc,
      index: '01',
      title: '让来源可见',
      text: '从网页、文档到工具返回，检视上下文归属与命中片段。',
      count: sources.size,
      unit: '类已记录来源',
      page: 'timeline',
      label: '检视来源证据'
    },
    {
      icon: IconBolt,
      index: '02',
      title: '让调用可解释',
      text: '对照原始任务、执行计划与工具动作，定位语义偏离。',
      count: decisions.length,
      unit: '条实际准入决策',
      page: 'policies',
      label: '查看工具策略'
    },
    {
      icon: IconPlug,
      index: '03',
      title: '让关系可追踪',
      text: '在主 Agent、MCP 与子 Agent 之间，沿显式关系回溯。',
      count: links,
      unit: '条显式关联',
      page: 'trace',
      label: '展开调用链路'
    },
    {
      icon: IconFlame,
      index: '04',
      title: '让影响有依据',
      text: '关联文件、网络与执行对象，区分已完成、阻断和未知效果。',
      count: report.impacts.objects.length,
      unit: '个已关联对象',
      page: 'impacts-section',
      label: '查看影响范围'
    }
  ]
  return (
    <div className="launch-home" aria-label="RunawayBoar 项目首页">
      <section className="home-hero">
        <div className="home-starfield" aria-hidden="true">
          <Starfield
            disableAnimation={paused}
            density={0.6}
            starColors={['#12ccd8', '#8197ac', '#a994dc']}
            glowIntensity={0.22}
            starSpeed={0.045}
            speed={0.2}
            rotationSpeed={0.005}
            mouseInteraction={false}
            clickWarp={false}
            intro={!paused}
            opacity={0.6}
            dpr={1.2}
          />
        </div>
        <div className="home-hero-grid">
          <div className="home-intro">
            <div className="home-edition">
              <i />
              揭榜挂帅 · 华为杯<span>AGENT SECURITY</span>
            </div>
            <p className="home-product">
              RUNAWAY<span>BOAR</span>
              <b> / 智能体安全观测台</b>
            </p>
            <h1>
              让每次调用
              <br />
              <em>都有迹可循。</em>
            </h1>
            <p className="home-lede">
              看清上下文从哪里来，工具为什么被调用，
              <br className="home-desktop-break" />
              以及一次决策究竟留下了什么影响。
            </p>
            <div className="home-actions">
              <button className="home-enter" onClick={() => onOpen('overview')}>
                进入研判工作台
                <IconArrowUpRight size={18} />
              </button>
              <button className="home-explore" onClick={scroll}>
                探索证据链<span>↓</span>
              </button>
            </div>
            <div className="home-mode">
              <span>
                <i />
                本地归档 · 离线可用
              </span>
              <span>来源 → 研判 → 决策 → 溯源</span>
            </div>
          </div>
          <div className="home-visual">
            <div className="home-visual-head">
              <span>EVIDENCE FIELD</span>
              <span>CONTEXT / ACTION / EFFECT</span>
            </div>
            <div className="home-sphere">
              <HomeScene paused={paused} />
              <div className="home-core-word" aria-hidden="true">
                <span>RB</span>
                <small>TRACE EVERY DECISION</small>
              </div>
            </div>
            <div className="home-visual-foot">
              <span>
                <i />
                可视化安全研判
              </span>
              <span>RUNAWAYBOAR / 01</span>
            </div>
          </div>
        </div>
        <div className="home-proof-strip" aria-label="当前报告数据">
          {metrics.map((m, i) => (
            <div key={m.label} className="home-proof">
              <span>
                {String(i + 1).padStart(2, '0')} / {m.unit}
              </span>
              <strong>
                {m.value.toLocaleString()}
                <small>{m.label}</small>
              </strong>
            </div>
          ))}
        </div>
      </section>
      <section className="home-path-section" id="home-path">
        <header className="home-section-heading">
          <div>
            <span className="home-overline">FOLLOW THE EVIDENCE</span>
            <h2>一次任务，一条完整证据链。</h2>
          </div>
          <p>从已有任务出发，进入同一份可检视、可回放的记录。</p>
        </header>
        {task ? (
          <div className="home-case">
            <BorderBeam duration={12} />
            <div className="home-case-bar">
              <PillTabs
                label="首页任务案例"
                layoutId="home-cases"
                active={String(Math.max(0, featured.indexOf(task)))}
                onSelect={setSelected}
                items={featured.map((t, i) => ({
                  key: String(i),
                  label: missionTitle(t.label, t.id).replace('研发协作 · ', '')
                }))}
              />
              <span className="home-case-status">
                <i />
                归档记录
              </span>
            </div>
            <div className="home-case-content">
              <div className="home-case-summary">
                <span className="home-overline">SELECTED TRACE</span>
                <h3>{missionTitle(task.label, task.id)}</h3>
                <p>沿同一根任务核对来源扫描、工具决策与影响记录。</p>
                <div className="home-case-wave">
                  <Sparkline
                    values={taskPulse(task.nodes, 20).map((p) => p.count)}
                    className="home-spark"
                    label="所选任务真实记录时间分布"
                  />
                </div>
                <button className="home-case-open" onClick={() => onTask(task.id)}>
                  打开这条任务
                  <IconArrowRight size={15} />
                </button>
              </div>
              <div className="home-chain" aria-label="所选任务概况">
                {[
                  {
                    name: '上下文来源',
                    value: task.sources.size,
                    unit: '类来源',
                    detail: [...task.sources]
                      .slice(0, 3)
                      .map((k) => sourceLabels[k] ?? k)
                      .join(' / ')
                  },
                  {
                    name: '来源检测',
                    value: task.detections,
                    unit: '次检出',
                    detail: '按实际检测记录计数'
                  },
                  {
                    name: '工具准入',
                    value: Object.values(task.decisions).reduce((a, b) => a + b, 0),
                    unit: '次决策',
                    detail: `${task.decisions.allow} 放行 · ${task.decisions.ask} 确认 · ${task.decisions.deny} 阻断`
                  },
                  {
                    name: '证据归档',
                    value: task.count,
                    unit: '条事件',
                    detail: '完整记录可在工作台回放'
                  }
                ].map((step, i) => (
                  <div className="home-chain-step" key={step.name}>
                    <div className="home-chain-index">
                      <span>0{i + 1}</span>
                      <i />
                    </div>
                    <h4>{step.name}</h4>
                    <strong>
                      {step.value.toLocaleString()}
                      <small>{step.unit}</small>
                    </strong>
                    <p>{step.detail}</p>
                  </div>
                ))}
              </div>
            </div>
          </div>
        ) : (
          <div className="home-case-empty">
            当前报告没有用户任务，可从证据检视查看已有记录。
            <button className="text-link" onClick={() => onOpen('timeline')}>
              打开证据检视 ↗
            </button>
          </div>
        )}
      </section>
      <section className="home-capabilities">
        <header className="home-section-heading">
          <div>
            <span className="home-overline">ONE WORKSPACE. FOUR PERSPECTIVES.</span>
            <h2>从看见风险，到看清证据。</h2>
          </div>
        </header>
        <div className="home-capability-grid">
          {abilities.map((a) => (
            <button key={a.index} className="home-capability" onClick={() => onOpen(a.page)}>
              <div className="home-cap-top">
                <a.icon size={22} />
                <span>{a.index}</span>
              </div>
              <h3>{a.title}</h3>
              <p>{a.text}</p>
              <div className="home-cap-metric">
                <strong>{a.count.toLocaleString()}</strong>
                <span>{a.unit}</span>
              </div>
              <footer>
                <span>{a.label}</span>
                <IconArrowUpRight size={16} />
              </footer>
            </button>
          ))}
        </div>
      </section>
      <div className="home-closing">
        <div>
          <span className="home-overline">READY TO TRACE</span>
          <h2>进入任务现场。</h2>
        </div>
        <button className="home-enter" onClick={() => onOpen('overview')}>
          打开工作台
          <IconArrowUpRight size={18} />
        </button>
      </div>
    </div>
  )
}
