import type { MissionNode, MissionScene } from './mission-data.js'
export const traceColumns = ['上下文来源', '模型 / Agent / MCP', '工具准入', '影响对象']
export function layoutTrace(scene: MissionScene, available: number, zoom: number) {
  // A cell includes the complete card, label, count, focus ring and breathing halo.
  // Zoom scales the cell and its contents together; dense traces grow vertically.
  const width = Math.max(736, available / zoom)
  const gutter = 38,
    margin = 24,
    column = (width - margin * 2 + gutter) / 4
  const cardWidth = column - gutter,
    cardHeight = 74,
    row = 108,
    top = 24
  const groups = traceColumns.map((_, i) =>
    scene.nodes.filter(
      (n) =>
        (n.kind === 'source'
          ? 0
          : n.kind === 'agent' || n.kind === 'model' || n.kind === 'mcp'
            ? 1
            : n.kind === 'call'
              ? 2
              : 3) === i
    )
  )
  const rows = Math.max(1, ...groups.map((g) => g.length))
  const height = top + rows * row + 20
  const nodes = groups.flatMap((group, c) =>
    group.map((node: MissionNode, r) => ({
      node,
      x: margin + c * column,
      y: top + (r + (rows - group.length) / 2) * row,
      width: cardWidth,
      height: cardHeight
    }))
  )
  return { width, height, column, margin, nodes }
}
