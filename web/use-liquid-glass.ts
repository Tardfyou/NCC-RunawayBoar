import { useEffect } from 'react'
import { attachLiquidGlass, type LiquidGlassController } from './vendor/academic/liquid-rim.js'
const targets =
  '.home-explore,.home-capability,.theme-switch,.home-case-bar .pill-track,.mission-viewbar .pill-track,.analysis-header .pill-track,.top-actions > .btn.round,.trace-toolbar .icon-btn,.mission-focus-controls > .btn:not(.primary),.policy-card'
/** Bind existing surfaces without wrapping or moving React-managed foreground content. */
export function useLiquidGlass() {
  useEffect(() => {
    const queries = [
      matchMedia('(prefers-reduced-motion: reduce)'),
      matchMedia('(prefers-reduced-transparency: reduce)'),
      matchMedia('(prefers-contrast: more), (forced-colors: active)')
    ]
    const pointer = matchMedia('(hover: hover) and (pointer: fine)')
    const records = new Map<HTMLElement, LiquidGlassController>()
    let frame = 0,
      disposed = false
    const allowed = () =>
      !disposed &&
      !document.hidden &&
      document.documentElement.dataset.motion !== 'paused' &&
      pointer.matches &&
      !queries.some((q) => q.matches)
    const stop = () => records.forEach((r) => r.clear())
    const sync = () => {
      frame = 0
      if (disposed) return
      for (const [element, controller] of records)
        if (!element.isConnected || !controller.intact()) {
          controller.dispose()
          records.delete(element)
        }
      document.querySelectorAll<HTMLElement>(targets).forEach((element) => {
        if (!records.has(element)) records.set(element, attachLiquidGlass(element, allowed))
      })
    }
    const schedule = () => {
      if (!frame && !disposed) frame = requestAnimationFrame(sync)
    }
    const mutations = new MutationObserver(schedule)
    mutations.observe(document.body, { childList: true, subtree: true })
    const appearance = new MutationObserver(stop)
    appearance.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ['data-theme', 'data-motion']
    })
    const visibility = () => {
      if (document.hidden) stop()
    }
    const cancel = () => stop()
    for (const query of [...queries, pointer]) query.addEventListener('change', stop)
    document.addEventListener('visibilitychange', visibility)
    window.addEventListener('blur', cancel)
    window.addEventListener('resize', cancel)
    window.addEventListener('pointercancel', cancel)
    window.addEventListener('pagehide', cancel)
    sync()
    return () => {
      disposed = true
      cancelAnimationFrame(frame)
      mutations.disconnect()
      appearance.disconnect()
      for (const query of [...queries, pointer]) query.removeEventListener('change', stop)
      document.removeEventListener('visibilitychange', visibility)
      window.removeEventListener('blur', cancel)
      window.removeEventListener('resize', cancel)
      window.removeEventListener('pointercancel', cancel)
      window.removeEventListener('pagehide', cancel)
      records.forEach((r) => r.dispose())
      records.clear()
    }
  }, [])
}
