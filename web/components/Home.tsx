import { scrollBehavior } from '../vendor/aihot/motion.js'
import { useMemo, useState } from 'react'
import type { SecurityReport } from '../../src/report/report.js'
import { summarizeTasks, sourceLabels } from '../report-tasks.js'
import { missionTitle } from './mission-data.js'
import { WorkspaceLinks } from './WorkspaceLinks.js'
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
  const metrics = [
    { value: tasks.length, label: '任务', unit: 'TRACES' },
    { value: report.nodes.length, label: '事件记录', unit: 'EVENTS' },
    { value: decisions.length, label: '工具决策', unit: 'DECISIONS' },
    { value: report.impacts.objects.length, label: '影响对象', unit: 'OBJECTS' }
  ]
  const abilities = [
    {
      icon: IconDoc,
      index: '01',
      title: '来源与检测',
      text: '查看网页、文档和工具返回的来源，定位命中片段。',
      count: sources.size,
      unit: '类来源',
      page: 'timeline',
      label: '查看来源记录'
    },
    {
      icon: IconBolt,
      index: '02',
      title: '工具策略',
      text: '核对任务意图和调用动作，查看放行、确认或阻断记录。',
      count: decisions.length,
      unit: '条工具决策',
      page: 'policies',
      label: '查看工具策略'
    },
    {
      icon: IconPlug,
      index: '03',
      title: '调用链路',
      text: '查看 Agent、MCP 和子任务之间的调用关系。',
      count: links,
      unit: '条显式关联',
      page: 'trace',
      label: '查看调用链路'
    },
    {
      icon: IconFlame,
      index: '04',
      title: '影响对象',
      text: '查看涉及的文件、网络目标及执行结果，区分已完成、阻断和未知状态。',
      count: report.impacts.objects.length,
      unit: '个关联对象',
      page: 'impacts-section',
      label: '查看影响范围'
    }
  ]
  return (
    <div className="launch-home" aria-label="天蓬巡迹 项目首页">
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
              NCC<span>在逃野猪</span>
              <b>研发团队</b>
            </p>
            <h1>
              天蓬<em>巡迹</em>
            </h1>
            <p className="home-platform-name">
              <span>智能体安全防护</span>
              <span>与行为溯源平台</span>
            </p>
            <p className="home-lede">
              查看注入检测结果，
              <br className="home-desktop-break" />
              追踪 Agent 的工具调用和执行记录。
            </p>
            <div className="home-actions">
              <button className="home-enter" onClick={() => onOpen('observatory')}>
                进入工作台
                <IconArrowUpRight size={18} />
              </button>
              <button
                className="home-explore"
                onClick={() =>
                  document
                    .getElementById('home-path')
                    ?.scrollIntoView({ behavior: scrollBehavior(), block: 'start' })
                }
              >
                查看案例<span>↓</span>
              </button>
            </div>
            <div className="home-mode">
              <span>
                <i />
                报告可离线查看
              </span>
              <span>来源 → 研判 → 决策 → 溯源</span>
            </div>
          </div>
          <div className="home-visual">
            <div className="home-visual-head">
              <span>AGENT SECURITY</span>
              <span>CONTEXT / ACTION / EFFECT</span>
            </div>
            <div className="home-sphere" aria-label="来源、工具、策略与溯源关系示意">
              <HomeScene paused={paused} />
              <div className="home-scene-caption" aria-hidden="true">
                <span>CONTEXT</span>
                <i />
                <span>ACTION</span>
                <i />
                <span>EVIDENCE</span>
              </div>
              <div className="home-scene-modules">
                {[
                  {
                    icon: IconDoc,
                    label: '来源上下文',
                    sub: 'WEB · DOC · MEMORY',
                    type: 'context'
                  },
                  { icon: IconBolt, label: '策略研判', sub: 'ALLOW · ASK · DENY', type: 'policy' },
                  { icon: IconPlug, label: '工具调用', sub: 'AGENT · MCP · TOOLS', type: 'tools' },
                  {
                    icon: IconFlame,
                    label: '行为溯源',
                    sub: 'CALL · SOURCE · EFFECT',
                    type: 'trace'
                  }
                ].map((module, i) => (
                  <div className={'home-scene-module home-module-' + module.type} key={module.type}>
                    <div className="home-module-heading">
                      <module.icon size={15} />
                      <span>{module.label}</span>
                      <small>0{i + 1}</small>
                    </div>
                    <svg
                      className="home-module-diagram"
                      viewBox="0 0 120 26"
                      fill="none"
                      aria-hidden="true"
                    >
                      {i === 0 ? (
                        <>
                          <path d="M3 6h18m-18 7h27m-27 7h18M34 6h18m-18 7h26m-26 7h18M68 13h16l7-7h25M84 13l7 7h25" />
                          <circle cx="62" cy="13" r="3" />
                        </>
                      ) : i === 1 ? (
                        <>
                          <path d="M4 13h22m17 0h22m17 0h30" />
                          <circle cx="34" cy="13" r="8" />
                          <circle cx="74" cy="13" r="8" />
                          <path d="m30 13 3 3 5-6m32 0 8 6m0-6-8 6" />
                        </>
                      ) : i === 2 ? (
                        <>
                          <path d="M6 13h16l12-8h30l12 8h37M22 13l12 8h30l12-8" />
                          <circle cx="6" cy="13" r="3" />
                          <circle cx="48" cy="5" r="3" />
                          <circle cx="48" cy="21" r="3" />
                          <circle cx="113" cy="13" r="3" />
                        </>
                      ) : (
                        <>
                          <path d="M5 18 26 7l22 12L70 7l22 11 23-12" />
                          {[
                            [5, 18],
                            [26, 7],
                            [48, 19],
                            [70, 7],
                            [92, 18],
                            [115, 6]
                          ].map(([x, y]) => (
                            <circle key={x} cx={x} cy={y} r="3" />
                          ))}
                        </>
                      )}
                    </svg>
                    <p>{module.sub}</p>
                  </div>
                ))}
              </div>
              <div className="home-core-word" aria-hidden="true">
                <b>TRACE CORE</b>
                <span>天蓬</span>
                <small>任务 · 调用 · 证据</small>
              </div>
              <div className="home-scene-rail" aria-hidden="true">
                <span>输入来源</span>
                <i />
                <span>调用决策</span>
                <i />
                <span>执行回执</span>
              </div>
            </div>
            <div className="home-visual-foot">
              <span>
                <i />
                来源与调用记录
              </span>
              <span>天蓬巡迹 / 01</span>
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
            <span className="home-overline">RECORDED TASKS</span>
            <h2>任务记录</h2>
          </div>
          <p>选择任务，查看检测结果、调用顺序和执行记录。</p>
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
                <p>来源、工具调用和执行结果按任务关联。</p>
                <div className="home-case-wave">
                  <Sparkline
                    values={taskPulse(task.nodes, 20).map((p) => p.count)}
                    className="home-spark"
                    label="所选任务的事件时间分布"
                  />
                </div>
                <button className="home-case-open" onClick={() => onTask(task.id)}>
                  查看任务详情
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
                    detail: '提示注入检测结果'
                  },
                  {
                    name: '工具决策',
                    value: Object.values(task.decisions).reduce((a, b) => a + b, 0),
                    unit: '次决策',
                    detail: `${task.decisions.allow} 放行 · ${task.decisions.ask} 确认 · ${task.decisions.deny} 阻断`
                  },
                  {
                    name: '事件记录',
                    value: task.count,
                    unit: '条事件',
                    detail: '支持按事件回放'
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
            报告中没有用户任务。可打开事件列表查看其他记录。
            <button className="text-link" onClick={() => onOpen('timeline')}>
              打开事件列表 ↗
            </button>
          </div>
        )}
      </section>
      <section className="home-capabilities">
        <header className="home-section-heading">
          <div>
            <span className="home-overline">WORKSPACES</span>
            <h2>分析工具</h2>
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
      <div className="home-workspace-links">
        <WorkspaceLinks label="专项验证" pages={['n12', 'n15', 'n14']} onOpen={onOpen} />
      </div>
      <div className="home-closing">
        <div>
          <span className="home-overline">WORKBENCH</span>
          <h2>查看完整记录</h2>
        </div>
        <button className="home-enter" onClick={() => onOpen('observatory')}>
          打开工作台
          <IconArrowUpRight size={18} />
        </button>
      </div>
    </div>
  )
}
