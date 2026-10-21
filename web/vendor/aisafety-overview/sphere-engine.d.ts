export interface SphereNode {
  id: string
  name: string
  n: number
  group: string
}
export interface SphereData {
  arcs: [string, string][]
  faces: {
    key: 'sources' | 'events' | 'papers'
    name: string
    groups: { key: string; name: string; items: number; members: number }[]
    nodes: SphereNode[]
  }[]
}
export interface SphereController {
  setVisible(value: boolean): void
  setPaused(value: boolean): void
  setReduced(value: boolean): void
  setZoom(value: number): void
  setPanMode(value: boolean): void
  rotate(dx: number, dy?: number): void
  reset(): void
  select(id: string | null): void
  arrive(ids: string[], from: { x: number; y: number } | null, done?: () => void): void
  refreshTheme(): void
  resize(): void
  update(data: SphereData): void
  destroy(): void
}
export function createSphere(options: {
  canvas: HTMLCanvasElement
  fx: HTMLCanvasElement
  spectrum?: HTMLCanvasElement | null
  data: SphereData
  reduce: boolean
  onSelect(node: SphereNode | null): void
  landing?: () => { x: number; y: number } | null
  onImpact?: (id: string) => void
  locale?: string
}): SphereController
