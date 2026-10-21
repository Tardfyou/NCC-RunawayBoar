export function createConstellation(options: {
  canvas: HTMLCanvasElement
  participants: { name: string; kind: 'editorial' | 'signal' }[]
  heat: number
  reduce: boolean
}): {
  where(name: string): { x: number; y: number } | null
  focus(name: string | null, from?: { x: number; y: number }): void
  setVisible(value: boolean): void
  setPaused(value: boolean): void
  setReduced(value: boolean): void
  refreshTheme(): void
  resize(): void
  destroy(): void
}
