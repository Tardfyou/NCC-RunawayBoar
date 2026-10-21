import { useMemo } from 'react'
import type { SecurityReport } from '../../src/report/report.js'
import { galaxyGroups } from './observatory-data.js'
import { SourceAvatar } from '../vendor/aihot/SourceAvatar.js'
export function EvidenceWeave({ report }: { report: SecurityReport }) {
  const groups = useMemo(
    () =>
      galaxyGroups(report)
        .filter((group) => group.arm !== 2)
        .slice(0, 24),
    [report]
  )
  return (
    <div className="evidence-weave" aria-hidden="true">
      <svg viewBox="0 0 1100 150" preserveAspectRatio="none">
        {groups.map((group, i) => {
          const y = 8 + i * 3,
            x = 1070 - (i % 8) * 65
          return (
            <g key={group.id}>
              <path
                d={`M${x} ${y} C700 ${y} 360 ${14 + i * 0.7} 175 ${24 + i * 0.3} C${70 + i * 2} 35 ${20 + i * 2} 60 ${20 + i * 2} 96 S65 127 90 150`}
                className="weave-thread"
              />
              <path
                d={`M${x} ${y} C700 ${y} 360 ${14 + i * 0.7} 175 ${24 + i * 0.3} C${70 + i * 2} 35 ${20 + i * 2} 60 ${20 + i * 2} 96 S65 127 90 150`}
                className="weave-pulse"
                style={{ animationDelay: `${-i * 0.6}s` }}
              />
            </g>
          )
        })}
      </svg>
      <div className="weave-sources">
        {groups.slice(0, 8).map((group) => (
          <div key={group.id} title={`${group.label} · ${group.count}`}>
            <SourceAvatar name={group.label} size={29} />
            <span>{group.label.split(' · ')[0]}</span>
          </div>
        ))}
      </div>
    </div>
  )
}
