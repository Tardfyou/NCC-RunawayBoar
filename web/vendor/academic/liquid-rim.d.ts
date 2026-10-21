export interface LiquidGlassController {
  clear(): void
  intact(): boolean
  dispose(): void
}
export function attachLiquidGlass(
  element: HTMLElement,
  allowed: () => boolean
): LiquidGlassController
