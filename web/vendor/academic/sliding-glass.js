/*! Migrated from Tardfyou/academic studio/motion.js, commit 2aa6c68441ee8f6025e83693447d68f0d75ca631.
 * Retains the 430/33 position spring, 300/24 strain spring, 420/27 press spring,
 * area conservation and velocity-driven trailing reflection. See NOTICE.md. */
export function attachSlidingGlass(nav, allowed) {
  let disposed = false
  const removers = []
  const listen = (target, type, callback, options) => {
    target.addEventListener(type, callback, options)
    removers.push(() => target.removeEventListener(type, callback, options))
  }
  const animate = (el, frames, options) => el.animate?.(frames, options)
  const links = [...nav.querySelectorAll(':scope > button:not(:disabled),:scope > a[href]')]
  const indicator = document.createElement('span')
  indicator.className = 'glass-flow-indicator'
  indicator.setAttribute('aria-hidden', 'true')
  nav.append(indicator)
  nav.classList.add('glass-flow-track')
  let current = null,
    target = null,
    velocity = [0, 0, 0, 0]
  let frame = 0,
    time = 0,
    hover = null,
    axis = 0,
    strain = 0,
    strainVelocity = 0
  let pressure = 0,
    pressureTarget = 0,
    pressureVelocity = 0,
    held = null,
    pointerId = null
  let bounds = [nav.clientWidth, nav.clientHeight]
  const clamp = (n, min, max) => Math.min(Math.max(n, min), Math.max(min, max))
  const paint = () => {
    const liveBounds = [nav.clientWidth, nav.clientHeight]
    const load = clamp(pressure, -0.15, 1.15)
    const stretch = 1 + clamp(strain, -0.02, 0.12) + load * 0.025
    const depth = 1 - load * 0.014
    // Conserving area keeps a moving capsule liquid instead of inflating it.
    const width = Math.min(
      liveBounds[0],
      Math.max(1, current[2] * (axis === 0 ? stretch : 1 / stretch) * depth)
    )
    const height = Math.min(
      liveBounds[1],
      Math.max(1, current[3] * (axis === 1 ? stretch : 1 / stretch) * depth)
    )
    const speed = velocity[axis] + velocity[axis + 2] / 2
    const tail = clamp(speed * 0.004, -current[axis + 2] * 0.045, current[axis + 2] * 0.045)
    const x = clamp(
      current[0] + (current[2] - width) / 2 - (axis === 0 ? tail : 0),
      0,
      liveBounds[0] - width
    )
    const y = clamp(
      current[1] + (current[3] - height) / 2 - (axis === 1 ? tail : 0),
      0,
      liveBounds[1] - height
    )
    indicator.style.transform = `translate3d(${x}px, ${y}px, 0)`
    indicator.style.width = `${width}px`
    indicator.style.height = `${height}px`
    const light = clamp(speed / 20, -34, 34)
    indicator.style.setProperty('--nav-flow-x', `${50 + (axis === 0 ? light : 0)}%`)
    indicator.style.setProperty('--nav-flow-y', `${50 + (axis === 1 ? light : -28)}%`)
    indicator.style.setProperty(
      '--nav-flow-light',
      `${Math.min(0.6, 0.16 + Math.abs(strain) * 2.8 + Math.max(0, load) * 0.1)}`
    )
  }
  const stop = () => {
    cancelAnimationFrame(frame)
    frame = 0
    time = 0
    velocity.fill(0)
    strain = 0
    strainVelocity = 0
    pressure = pressureTarget
    pressureVelocity = 0
    if (target) {
      current = [...target]
      paint()
    }
    nav.classList.remove('is-travelling')
  }
  const resetSurface = () => {
    held = null
    pointerId = null
    pressureTarget = 0
    nav.classList.remove('is-pressed')
    stop()
  }

  const tick = (now) => {
    if (!allowed()) {
      resetSurface()
      return
    }
    const dt = Math.min((now - (time || now - 16)) / 1000, 0.025)
    time = now
    let resting = true
    for (let i = 0; i < 4; i++) {
      velocity[i] += ((target[i] - current[i]) * 430 - velocity[i] * 33) * dt
      current[i] += velocity[i] * dt
      if (Math.abs(target[i] - current[i]) > 0.1 || Math.abs(velocity[i]) > 0.8) resting = false
    }
    const speed = Math.abs(velocity[axis] + velocity[axis + 2] / 2)
    const desiredStrain = 0.11 * Math.tanh(speed / 480)
    strainVelocity += ((desiredStrain - strain) * 300 - strainVelocity * 24) * dt
    strain += strainVelocity * dt
    pressureVelocity += ((pressureTarget - pressure) * 420 - pressureVelocity * 27) * dt
    pressure += pressureVelocity * dt
    if (
      Math.abs(strain) > 0.0007 ||
      Math.abs(strainVelocity) > 0.008 ||
      Math.abs(pressureTarget - pressure) > 0.001 ||
      Math.abs(pressureVelocity) > 0.015
    )
      resting = false
    paint()
    if (resting) stop()
    else frame = requestAnimationFrame(tick)
  }
  const wake = () => {
    nav.classList.add('is-travelling')
    if (!frame) frame = requestAnimationFrame(tick)
  }
  const move = (link) => {
    if (disposed) return
    if (!link || !link.offsetWidth) {
      stop()
      indicator.style.opacity = '0'
      return
    }
    const nextBounds = [nav.clientWidth, nav.clientHeight]
    const changedBounds = nextBounds.some((size, index) => Math.abs(size - bounds[index]) > 0.5)
    bounds = nextBounds
    const first = links[0],
      last = links[links.length - 1]
    const nextAxis =
      Math.abs(last.offsetTop - first.offsetTop) > Math.abs(last.offsetLeft - first.offsetLeft)
        ? 1
        : 0
    const changedAxis = nextAxis !== axis
    axis = nextAxis
    target = [link.offsetLeft, link.offsetTop, link.offsetWidth, link.offsetHeight]
    indicator.style.opacity = '1'
    // Font/layout changes establish fresh geometry instead of springing from stale bounds.
    if (!current || !allowed() || changedAxis || changedBounds) {
      resetSurface()
      return
    }
    if (target.every((n, i) => Math.abs(n - current[i]) < 0.05)) {
      paint()
      return
    }
    wake()
  }
  const selected = () =>
    links.find((link) =>
      link.matches(
        '[aria-current]:not([aria-current=false]),[aria-pressed=true],[aria-selected=true],[aria-checked=true],.active,.selected'
      )
    )
  const restore = () =>
    move(
      hover ||
        (links.includes(document.activeElement) && document.activeElement.matches(':focus-visible')
          ? document.activeElement
          : selected())
    )
  const press = (link, id = null) => {
    if (!allowed()) return
    held = link
    pointerId = id
    pressureTarget = 1
    nav.classList.add('is-pressed')
    move(link)
    wake()
  }
  const release = (event) => {
    if (!held || (event?.pointerId != null && pointerId != null && event.pointerId !== pointerId))
      return
    held = null
    pointerId = null
    pressureTarget = 0
    nav.classList.remove('is-pressed')
    wake()
  }
  links.forEach((link) => {
    listen(link, 'pointerenter', (event) => {
      if (allowed() && event.pointerType !== 'touch') {
        hover = link
        move(link)
      }
    })
    listen(link, 'focus', () => {
      if (link.matches(':focus-visible')) move(link)
    })
    listen(link, 'pointerdown', (event) => {
      if (event.button === 0 && event.isPrimary !== false) press(link, event.pointerId)
    })
    listen(link, 'keydown', (event) => {
      if (event.key === 'Enter' && !event.repeat) press(link)
    })
    listen(link, 'keyup', (event) => {
      if (event.key === 'Enter') release()
    })
    listen(link, 'click', (event) => {
      if (
        event.defaultPrevented ||
        event.button > 0 ||
        event.metaKey ||
        event.ctrlKey ||
        event.shiftKey ||
        event.altKey
      )
        return
      hover = null
      move(link)
      const icon = link.querySelector('.nav-icon')
      if (icon && allowed())
        animate(icon, [{ scale: '1' }, { scale: '1.09', offset: 0.4 }, { scale: '1' }], {
          duration: 330,
          easing: 'cubic-bezier(.22,1,.36,1)'
        })
    })
  })
  listen(window, 'pointerup', release, { passive: true })
  listen(
    window,
    'pointercancel',
    (event) => {
      if (held && event.pointerId === pointerId) resetSurface()
    },
    { passive: true }
  )
  listen(nav, 'pointerleave', (event) => {
    release(event)
    hover = null
    restore()
  })
  listen(nav, 'focusout', (event) => {
    if (pointerId === null && !nav.contains(event.relatedTarget)) {
      release()
      move(selected())
    }
  })
  const observer = new MutationObserver(restore)
  observer.observe(nav, {
    subtree: true,
    attributes: true,
    attributeFilter: ['aria-current', 'aria-pressed', 'aria-selected', 'aria-checked']
  })
  const resize = new ResizeObserver(restore)
  resize.observe(nav)
  links.forEach((link) => resize.observe(link))
  document.fonts?.ready.then(() => {
    if (!disposed) restore()
  })
  restore()
  return {
    clear() {
      hover = null
      resetSurface()
      move(selected())
    },
    intact: () =>
      indicator.parentNode === nav &&
      links.every((link) => link.parentNode === nav) &&
      links.length ===
        nav.querySelectorAll(':scope > button:not(:disabled),:scope > a[href]').length,
    dispose() {
      disposed = true
      resetSurface()
      observer.disconnect()
      resize.disconnect()
      removers.forEach((remove) => remove())
      indicator.remove()
      nav.classList.remove('glass-flow-track', 'is-travelling', 'is-pressed')
    }
  }
}
