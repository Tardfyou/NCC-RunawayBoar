// NCC bridge for the upstream canvas: repaint on theme changes, pause on explicit user request.
export const reducedMotion = () => matchMedia('(prefers-reduced-motion: reduce)').matches
export function watchAppearance(callback: (change: string) => void): () => void {
 const observer = new MutationObserver(() => callback('theme'))
 observer.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] })
 return () => observer.disconnect()
}
