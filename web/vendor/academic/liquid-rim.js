/*! Adapted from Tardfyou/academic studio/lens.js (liquid rim) and studio/motion.js (sheen).
 * Source: 2aa6c68441ee8f6025e83693447d68f0d75ca631. See NOTICE.md.
 * Geometry, Gaussian meniscus and spring constants retained. No bitmap displacement filter.
 */
let serial = 0
export function attachLiquidGlass(element, allowed) {
  let disposed = false
  const listeners = []
  const listen = (target, type, callback, options) => {
    target.addEventListener(type, callback, options)
    listeners.push(() => target.removeEventListener(type, callback, options))
  }
  const ns = 'http://www.w3.org/2000/svg'
  const make = (name, attributes) => {
    const node = document.createElementNS(ns, name)
    Object.entries(attributes).forEach(([key, value]) => node.setAttribute(key, value))
    return node
  }
  const state = { id: 'ncc-liquid-' + ++serial, width: 0, height: 0, radius: 0, geometry: '' }
  const measure = () => {
    const width = element.offsetWidth,
      height = element.offsetHeight
    const radius = Math.min(
      parseFloat(getComputedStyle(element).borderTopLeftRadius) || 0,
      width / 2,
      height / 2
    )
    state.width = width
    state.height = height
    state.radius = radius
    state.geometry = `${width}:${height}:${radius}`
  }
  const finePointer = matchMedia('(hover: hover) and (pointer: fine)')
  const liquidAllowed = () => !disposed && element.isConnected && allowed()
  // Use the reference's inward-rim mode so adjacent controls keep their clearance.
  const insetRim = true
  const sheen = document.createElement('i')
  sheen.className = 'glass-sheen'
  sheen.setAttribute('aria-hidden', 'true')
  element.append(sheen)
  element.classList.add('glass-surface')
  let lightFrame = 0,
    lightPoint = null
  const clearLight = () => {
    cancelAnimationFrame(lightFrame)
    lightFrame = 0
    element.classList.remove('is-illuminated')
  }
  listen(
    element,
    'pointermove',
    (event) => {
      if (
        !liquidAllowed() ||
        !finePointer.matches ||
        event.pointerType === 'touch' ||
        event.target.closest('.liquid-surface') !== element
      )
        return
      lightPoint = [event.clientX, event.clientY]
      if (lightFrame) return
      lightFrame = requestAnimationFrame(() => {
        lightFrame = 0
        if (!liquidAllowed()) return
        const bounds = element.getBoundingClientRect()
        element.style.setProperty('--light-x', `${lightPoint[0] - bounds.left}px`)
        element.style.setProperty('--light-y', `${lightPoint[1] - bounds.top}px`)
        element.classList.add('is-illuminated')
      })
    },
    { passive: true }
  )
  listen(element, 'pointerleave', clearLight)
  const rim = make('svg', {
    class: 'liquid-rim',
    'aria-hidden': 'true',
    focusable: 'false',
    preserveAspectRatio: 'none'
  })
  const gradient = make('radialGradient', {
    id: `${state.id}-light`,
    gradientUnits: 'userSpaceOnUse',
    r: 100
  })
  ;[
    [0, '#fff', 0.98],
    [0.32, '#edf5ff', 0.9],
    [0.7, '#9eb6d2', 0.55],
    [1, '#bdcfe2', 0.28]
  ].forEach(([offset, color, opacity]) =>
    gradient.append(make('stop', { offset, 'stop-color': color, 'stop-opacity': opacity }))
  )
  const causticLight = make('radialGradient', {
    id: `${state.id}-caustic`,
    gradientUnits: 'userSpaceOnUse',
    r: 100
  })
  ;[
    [0, 0.32],
    [0.5, 0.15],
    [1, 0]
  ].forEach(([offset, opacity]) =>
    causticLight.append(make('stop', { offset, 'stop-color': '#607fa5', 'stop-opacity': opacity }))
  )
  const rimDefs = make('defs', {})
  rimDefs.append(gradient, causticLight)
  const path = make('path', {
    fill: 'none',
    stroke: `url(#${state.id}-light)`,
    'stroke-width': 1.25,
    'vector-effect': 'non-scaling-stroke'
  })
  const shade = make('path', {
    fill: 'none',
    stroke: 'rgba(85,119,160,.22)',
    'stroke-width': 1.4,
    transform: 'translate(0 .45)',
    'vector-effect': 'non-scaling-stroke'
  })
  const meniscus = make('path', {
    class: 'liquid-meniscus',
    fill: `url(#${state.id}-light)`,
    'fill-rule': 'evenodd',
    opacity: 0.24
  })
  const caustic = make('path', {
    class: 'liquid-caustic',
    fill: 'none',
    stroke: `url(#${state.id}-caustic)`,
    'stroke-width': 0.65,
    'vector-effect': 'non-scaling-stroke'
  })
  rim.append(rimDefs, meniscus, shade, caustic, path)
  element.append(rim)
  element.classList.add('liquid-surface')
  let points = [],
    perimeter = 0,
    geometry = '',
    frame = 0,
    previousTime = 0
  let center = 0,
    targetCenter = 0,
    centerSpeed = 0,
    height = 0,
    targetHeight = 0,
    speed = 0,
    pressed = false,
    pointerId = null
  let lastPointer = null,
    spread = 42,
    targetSpread = 42
  const borderColor = element.style.borderColor

  const prepare = () => {
    if (geometry === state.geometry) return
    geometry = state.geometry
    const width = state.width,
      height = state.height
    if (!width || !height) return
    rim.setAttribute('viewBox', `0 0 ${width} ${height}`)
    const inset = 0.65,
      right = width - inset,
      bottom = height - inset
    const radius = Math.max(1, state.radius - inset)
    const horizontal = Math.max(0, width - 2 * inset - 2 * radius)
    const vertical = Math.max(0, height - 2 * inset - 2 * radius)
    const arc = (Math.PI * radius) / 2
    const lengths = [horizontal, arc, vertical, arc, horizontal, arc, vertical, arc]
    const oldPerimeter = perimeter
    perimeter = lengths.reduce((sum, length) => sum + length, 0)
    if (oldPerimeter) {
      center *= perimeter / oldPerimeter
      targetCenter *= perimeter / oldPerimeter
      centerSpeed *= perimeter / oldPerimeter
    }
    const count = Math.max(48, Math.min(240, Math.ceil(perimeter / 10)))
    points = Array.from({ length: count }, (_, index) => {
      const distance = (index / count) * perimeter
      let t = distance,
        segment = 0
      while (segment < 7 && t > lengths[segment]) t -= lengths[segment++]
      if (segment === 0) return { x: inset + radius + t, y: inset, nx: 0, ny: -1, distance }
      if (segment === 2) return { x: right, y: inset + radius + t, nx: 1, ny: 0, distance }
      if (segment === 4) return { x: right - radius - t, y: bottom, nx: 0, ny: 1, distance }
      if (segment === 6) return { x: inset, y: bottom - radius - t, nx: -1, ny: 0, distance }
      const corner = (segment - 1) / 2
      const angle = -Math.PI / 2 + (corner * Math.PI) / 2 + t / radius
      const cx = corner < 2 ? right - radius : inset + radius
      const cy = corner === 0 || corner === 3 ? inset + radius : bottom - radius
      return {
        x: cx + Math.cos(angle) * radius,
        y: cy + Math.sin(angle) * radius,
        nx: Math.cos(angle),
        ny: Math.sin(angle),
        distance
      }
    })
  }
  const paint = () => {
    let lightPoint = points[0],
      lightDistance = Infinity
    // Mobile chrome keeps its menu clipping; its rim responds inward instead of being cut off.
    const rimHeight = insetRim ? -height : height
    const vertices = points.map((point) => {
      const gap = Math.abs(point.distance - center) % perimeter
      const distance = Math.min(gap, perimeter - gap)
      if (distance < lightDistance) {
        lightPoint = point
        lightDistance = distance
      }
      const wave =
        Math.exp((-distance * distance) / (2 * spread * spread)) -
        0.15 * Math.exp((-distance * distance) / (5 * spread * spread))
      return [point.x + point.nx * rimHeight * wave, point.y + point.ny * rimHeight * wave]
    })
    const curveOf = (vertices) => {
      const midpoint = (a, b) =>
        `${((a[0] + b[0]) / 2).toFixed(2)} ${((a[1] + b[1]) / 2).toFixed(2)}`
      let curve = `M ${midpoint(vertices.at(-1), vertices[0])}`
      vertices.forEach((point, index) => {
        curve += ` Q ${point[0].toFixed(2)} ${point[1].toFixed(2)} ${midpoint(point, vertices[(index + 1) % vertices.length])}`
      })
      return `${curve} Z`
    }
    const outerCurve = curveOf(vertices)
    // A thin inner caustic separates the moving outer reflection from the clear center.
    const depth = 1.1 + Math.min(1.3, Math.abs(height) * 0.35)
    const innerCurve = curveOf(
      vertices.map((point, index) => [
        point[0] - points[index].nx * depth,
        point[1] - points[index].ny * depth
      ])
    )
    path.setAttribute('d', outerCurve)
    shade.setAttribute('d', outerCurve)
    meniscus.setAttribute('d', `${outerCurve} ${innerCurve}`)
    caustic.setAttribute('d', innerCurve)
    ;[gradient, causticLight].forEach((light) => {
      light.setAttribute('cx', lightPoint.x)
      light.setAttribute('cy', lightPoint.y)
      light.setAttribute('r', spread * 2.5)
    })
    rim.style.opacity = Math.min(
      0.95,
      Math.abs(height) * 0.55 + Math.min(0.25, Math.abs(speed) * 0.008)
    )
  }
  const clear = () => {
    clearLight()
    cancelAnimationFrame(frame)
    frame = 0
    previousTime = 0
    height = 0
    targetHeight = 0
    speed = 0
    centerSpeed = 0
    pressed = false
    pointerId = null
    lastPointer = null
    spread = targetSpread = 42
    rim.style.opacity = '0'
    element.style.borderColor = borderColor
    element.classList.remove('is-liquid-active', 'is-pressed')
  }
  const tick = (now) => {
    prepare()
    if (!liquidAllowed() || !points.length) {
      clear()
      return
    }
    const dt = Math.min((now - (previousTime || now - 16)) / 1000, 0.025)
    previousTime = now
    let gap = targetCenter - center
    if (Math.abs(gap) > perimeter / 2) gap -= Math.sign(gap) * perimeter
    centerSpeed += (gap * 520 - centerSpeed * 38) * dt
    center = (center + centerSpeed * dt + perimeter) % perimeter
    spread += (targetSpread - spread) * Math.min(1, dt * 18)
    speed += ((targetHeight - height) * 240 - speed * 21) * dt
    height += speed * dt
    paint()
    if (
      Math.abs(targetHeight - height) < 0.012 &&
      Math.abs(speed) < 0.025 &&
      Math.abs(gap) < 0.1 &&
      Math.abs(centerSpeed) < 0.6 &&
      Math.abs(targetSpread - spread) < 0.06
    ) {
      frame = 0
      previousTime = 0
      if (!targetHeight) clear()
    } else frame = requestAnimationFrame(tick)
  }
  const wake = () => {
    if (!frame) frame = requestAnimationFrame(tick)
  }
  const pointAt = (event) => {
    measure()
    prepare()
    if (!points.length) return
    const bounds = element.getBoundingClientRect()
    const x = ((event.clientX - bounds.left) * state.width) / bounds.width
    const y = ((event.clientY - bounds.top) * state.height) / bounds.height
    let nearest = points[0],
      distance = Infinity
    points.forEach((point) => {
      const d = Math.hypot(point.x - x, point.y - y)
      if (d < distance) {
        nearest = point
        distance = d
      }
    })
    const now = performance.now()
    const pointerSpeed = lastPointer
      ? Math.min(
          1,
          Math.hypot(x - lastPointer.x, y - lastPointer.y) / Math.max(16, now - lastPointer.time)
        )
      : 0
    lastPointer = { x, y, time: now }
    if (!element.classList.contains('is-liquid-active')) {
      center = nearest.distance
      centerSpeed = 0
    }
    targetCenter = nearest.distance
    const reach = Math.max(0, 1 - distance / 42)
    const compact = state.height < 48
    targetHeight =
      (pressed ? (compact ? 2.4 : 3.7) : reach * (compact ? 1.7 : 2.8)) + reach * pointerSpeed * 0.7
    targetSpread = Math.min(64, Math.max(24, state.height * 0.55)) + pointerSpeed * 12
    element.style.setProperty('--light-x', `${x}px`)
    element.style.setProperty('--light-y', `${y}px`)
    if (targetHeight > 0.08) {
      element.classList.add('is-liquid-active')
      element.style.borderColor = 'transparent'
    }
    wake()
  }
  listen(
    element,
    'pointermove',
    (event) => {
      if (
        liquidAllowed() &&
        finePointer.matches &&
        event.pointerType !== 'touch' &&
        event.target.closest('.liquid-surface') === element
      )
        pointAt(event)
    },
    { passive: true }
  )
  listen(
    element,
    'pointerdown',
    (event) => {
      if (
        event.pointerType === 'touch' ||
        !liquidAllowed() ||
        event.button !== 0 ||
        event.isPrimary === false ||
        event.target.closest('.liquid-surface') !== element
      )
        return
      pressed = true
      pointerId = event.pointerId
      element.classList.add('is-pressed')
      pointAt(event)
      // A quick tap can begin and end before the next frame; retain its impulse.
      speed = Math.min(36, speed + 26)
    },
    { passive: true }
  )
  const release = (event) => {
    if (event?.pointerId != null && pointerId != null && event.pointerId !== pointerId) return
    pressed = false
    pointerId = null
    targetHeight = 0
    lastPointer = null
    targetSpread = Math.min(76, targetSpread + 8)
    element.classList.remove('is-pressed')
    if (points.length && (height || speed)) wake()
  }
  listen(
    window,
    'pointerup',
    (event) => {
      if (pressed) release(event)
    },
    { passive: true }
  )
  ;['pointerleave', 'pointerup'].forEach((type) => listen(element, type, release))
  const activationKey = (event, control) =>
    event.key === 'Enter' ||
    (event.key === ' ' && control.matches('button, summary, [role="button"]'))
  listen(element, 'keydown', (event) => {
    const control = event.target.closest('a[href], button, summary, [role="button"]')
    if (
      !control ||
      event.repeat ||
      !activationKey(event, control) ||
      !liquidAllowed() ||
      control.closest('.liquid-surface') !== element
    )
      return
    const bounds = control.getBoundingClientRect()
    pressed = true
    pointerId = null
    element.classList.add('is-pressed')
    pointAt({ clientX: bounds.left + bounds.width / 2, clientY: bounds.top + bounds.height / 2 })
    speed = Math.min(36, speed + 22)
  })
  listen(element, 'keyup', (event) => {
    const control = event.target.closest('a[href], button, summary, [role="button"]')
    if (control && activationKey(event, control)) release()
  })
  listen(element, 'focusout', (event) => {
    if (pointerId === null && !element.contains(event.relatedTarget)) clear()
  })

  listen(element, 'pointercancel', clear)
  const resize = new ResizeObserver(() => {
    clear()
    measure()
  })
  resize.observe(element)
  measure()
  return {
    clear,
    intact: () => rim.parentNode === element && sheen.parentNode === element,
    dispose: () => {
      disposed = true
      clear()
      resize.disconnect()
      listeners.forEach((remove) => remove())
      rim.remove()
      sheen.remove()
      element.classList.remove('liquid-surface', 'glass-surface')
      element.style.removeProperty('--light-x')
      element.style.removeProperty('--light-y')
    }
  }
}
