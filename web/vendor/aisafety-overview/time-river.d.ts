export interface RiverCard {
  id: string
  title: string
  at: string
  topicSlugs: string[]
  href: string
  sourceIds: string[]
}
export function createTimeRiver(options: {
  canvas: HTMLCanvasElement
  data: { cards: RiverCard[]; from: string; snapshotAt: string }
  reduce: boolean
  onOpen(id: string): void
  onWindow?(window: { start: number; end: number; lane: string }): void
}): {
  landing(item: { topics: string[]; at: string }): { x: number; y: number } | null
  receive(item: {
    id: string
    href: string
    title: string
    at: string
    topics: string[]
    category: null
    sources: number
  }): void
  setVisible(value: boolean): void
  setPaused(value: boolean): void
  setReduced(value: boolean): void
  refreshTheme(): void
  resize(): void
  destroy(): void
}
