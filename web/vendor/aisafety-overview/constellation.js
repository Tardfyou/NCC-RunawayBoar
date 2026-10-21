/*! Migrated AISafetyHot hot-constellation-B1y-26QI.js. See NOTICE.md. */
import { readTheme as e, rgba as t } from './theme.js'
import { t as n } from './avatar.js'
var r = 15,
  i = [150, 240],
  a = 3200,
  o = 2400,
  s = 0.42,
  c = 0.3,
  l = [255, 248, 236]
function u({ canvas: u, participants: d, heat: f, reduce: p }) {
  let m = u.getContext(`2d`),
    h = e(),
    g = 0,
    _ = 0,
    v = 1,
    y = 0,
    b = 0,
    x = 0,
    S = !0,
    C = !1,
    w = !1,
    T = 0,
    E = 0,
    D = 0,
    O = null,
    k,
    A = [],
    j = (e) => (e ? h.fam.agent : h.fam.eval),
    M = d.filter((e) => e.kind === `editorial`),
    N = d.filter((e) => e.kind === `signal`),
    P = [...M.map((e, t) => F(e, 0, t, M.length)), ...N.map((e, t) => F(e, 1, t, N.length))]
  function F(e, t, n, r) {
    let i = null
    return (
      e.iconUrl &&
        ((i = new Image()),
        (i.decoding = `async`),
        (i.src = e.iconUrl),
        (i.onload = () => {
          V() || W()
        }),
        (i.onerror = () => {
          let t = P.find((t) => t.p === e)
          t && (t.img = null)
        })),
      {
        p: e,
        ring: t,
        a: (n / Math.max(1, r)) * Math.PI * 2 + t * 0.4,
        img: i,
        x: 0,
        y: 0,
        depth: 0,
        s: 1
      }
    )
  }
  function I() {
    ;((v = Math.min(2, window.devicePixelRatio || 1)),
      (g = u.clientWidth),
      (_ = u.clientHeight),
      (u.width = Math.round(g * v)),
      (u.height = Math.round(_ * v)))
    let e = g > 640
    ;((y = e ? g * 0.27 : g / 2),
      (b = _ * 0.52),
      (x = Math.min(e ? g * 0.21 : g * 0.4, ((_ * 0.5 - 22) * 0.7) / s)))
  }
  let L = (e) => (e ? 1 : 0.55)
  function R(e) {
    for (let t of P) {
      let n = t.a + (p ? 0 : (((e / 1e3) * (Math.PI * 2)) / i[t.ring]) * (t.ring ? -1 : 1)),
        r = L(t.ring),
        a = Math.cos(n) * r,
        o = Math.sin(n) * r,
        l = 1 / (1 - c * o)
      ;((t.x = y + x * l * a), (t.y = b + x * s * l * o), (t.depth = o), (t.s = l))
    }
  }
  function z(e) {
    u.dataset.ready = 'true'
    let r = m
    ;(r.setTransform(v, 0, 0, v, 0, 0), r.clearRect(0, 0, g, _), R(e), (r.lineWidth = 1))
    for (let e of [0, 1]) {
      ;((r.strokeStyle = t(j(e), h.dark ? 0.18 : 0.2)), r.beginPath())
      for (let t = 0; t <= 96; t++) {
        let n = (t / 96) * Math.PI * 2,
          i = L(e),
          a = Math.sin(n) * i,
          o = 1 / (1 - c * a),
          l = y + x * o * Math.cos(n) * i,
          u = b + x * s * o * a
        t ? r.lineTo(l, u) : r.moveTo(l, u)
      }
      r.stroke()
    }
    let i = [...P].sort((e, t) => e.depth - t.depth)
    for (let n of i) {
      let i = (n.depth + 1) / 2,
        a = j(n.ring),
        o = n.p.name === O
      if (
        ((r.strokeStyle = t(a, o ? 0.75 : (h.dark ? 0.08 : 0.1) + 0.1 * i)),
        (r.lineWidth = o ? 1.4 : 0.8),
        r.beginPath(),
        r.moveTo(n.x, n.y),
        r.lineTo(y, b),
        r.stroke(),
        !p)
      ) {
        let i = (e / (n.ring ? 3200 : 2400) + n.a / 6.283) % 1,
          s = n.x + (y - n.x) * i,
          c = n.y + (b - n.y) * i
        ;((r.fillStyle = t(h.dark ? l : a, Math.sin(Math.PI * i) * (o ? 1 : 0.55))),
          r.beginPath(),
          r.arc(s, c, o ? 1.8 : 1.2, 0, 6.283),
          r.fill())
      }
    }
    let d = 26 + Math.min(40, f * 0.4),
      S = p ? 1 : 1 + 0.06 * Math.sin(e / 600),
      C = r.createRadialGradient(y, b, 0, y, b, d * S)
    ;(C.addColorStop(0, t(h.dark ? l : h.hotRGB, 0.95)),
      C.addColorStop(0.18, t(h.hotRGB, h.dark ? 0.75 : 0.5)),
      C.addColorStop(1, t(h.hotRGB, 0)),
      (r.fillStyle = C),
      r.beginPath(),
      r.arc(y, b, d * S, 0, 6.283),
      r.fill())
    for (let a of i) {
      let i = (a.depth + 1) / 2,
        o = j(a.ring),
        s = a.p.name === O,
        c = (a.ring ? 7 : 9.5) * a.s * (s ? 1.35 : 1)
      if (((r.globalAlpha = 0.45 + 0.55 * i), a.img?.complete && a.img.naturalWidth))
        (r.save(),
          r.beginPath(),
          r.arc(a.x, a.y, c, 0, 6.283),
          r.clip(),
          r.drawImage(a.img, a.x - c, a.y - c, c * 2, c * 2),
          r.restore())
      else {
        let { h1: e, h2: t, letter: i } = n(a.p.name),
          o = r.createLinearGradient(a.x - c, a.y - c, a.x + c, a.y + c)
        if (!h.dark) {
          e = 18 + (e % 32)
          t = e + 24
        }
        ;(o.addColorStop(0, `hsl(${e} 58% ${h.dark ? 48 : 56}%)`),
          o.addColorStop(1, `hsl(${t} 62% ${h.dark ? 36 : 44}%)`),
          (r.fillStyle = o),
          r.beginPath(),
          r.arc(a.x, a.y, c, 0, 6.283),
          r.fill(),
          (r.fillStyle = `rgba(255,255,255,.95)`),
          (r.font = `600 ${Math.round(c * 1.05)}px ${h.font}`),
          (r.textAlign = `center`),
          (r.textBaseline = `middle`),
          r.fillText(i, a.x, a.y + 0.5))
      }
      if (
        ((r.strokeStyle = t(o, s ? 1 : 0.7)),
        (r.lineWidth = s ? 1.6 : 1),
        r.beginPath(),
        r.arc(a.x, a.y, c + 0.5, 0, 6.283),
        r.stroke(),
        s && !p)
      ) {
        let n = (e / 1300) % 1
        ;((r.strokeStyle = t(o, 1 - n)),
          r.beginPath(),
          r.arc(a.x, a.y, c + 3 + n * 14, 0, 6.283),
          r.stroke())
      }
      r.globalAlpha = 1
    }
    let w = O ? P.find((e) => e.p.name === O) : null,
      T = w && k?.()
    if (w && T) {
      let e = u.getBoundingClientRect(),
        n = T.x - e.left,
        i = T.y - e.top
      ;((r.strokeStyle = t(j(w.ring), 0.55)),
        r.setLineDash([3, 3]),
        (r.lineWidth = 1),
        r.beginPath(),
        r.moveTo(w.x, w.y),
        r.quadraticCurveTo((w.x + n) / 2, Math.min(w.y, i) - 30, n, i),
        r.stroke(),
        r.setLineDash([]))
    }
    if (!p && e >= D && P.length) {
      D = e + o
      let t = P[Math.floor(Math.random() * P.length)]
      A.length < 2 && t.depth > -0.4 && !A.some((e) => e.star === t) && A.push({ star: t, t0: e })
    }
    ;((r.textAlign = `left`), (r.textBaseline = `middle`), (r.font = `11.5px ${h.font}`))
    let E = [...A.map((t) => ({ s: t.star, a: B((e - t.t0) / a) })), ...(w ? [{ s: w, a: 1 }] : [])]
    for (let t = A.length - 1; t >= 0; t--) e - A[t].t0 > a && A.splice(t, 1)
    for (let { s: e, a: n } of E) {
      if (n <= 0) continue
      let i = e.p.name.replace(/^X /, ``),
        a = r.measureText(i).width,
        o = Math.min(e.x + 12, g - a - 6),
        s = e.y - 12
      ;((r.fillStyle = t(h.dark ? [18, 18, 17] : [251, 250, 247], 0.8 * n)),
        r.fillRect(o - 3, s - 8, a + 6, 16),
        (r.fillStyle = t(h.inkRGB, n)),
        r.fillText(i, o, s))
    }
  }
  let B = (e) => (e < 0.15 ? e / 0.15 : e > 0.7 ? Math.max(0, (1 - e) / 0.3) : 1),
    V = () => S && !document.hidden && !C && !w && !p
  function H(e) {
    ;((T = 0), V() && ((T = requestAnimationFrame(H)), !(e - E < r) && ((E = e), z(e))))
  }
  let U = () => {
      !T && V() && (T = requestAnimationFrame(H))
    },
    W = () => z(performance.now())
  return (
    I(),
    W(),
    U(),
    {
      where(e) {
        let t = P.find((t) => t.p.name === e)
        if (!t) return null
        let n = u.getBoundingClientRect()
        return { x: n.left + t.x, y: n.top + t.y }
      },
      focus(e, t) {
        ;((O = e), (k = t), V() || W())
      },
      setReduced(value) {
        p = value
        cancelAnimationFrame(T)
        T = 0
        W()
        U()
      },
      setVisible(e) {
        ;((S = e), e && U())
      },
      setPaused(e) {
        ;((C = e), e ? W() : U())
      },
      refreshTheme() {
        ;((h = e()), W())
      },
      resize() {
        ;(I(), W())
      },
      destroy() {
        ;((w = !0), cancelAnimationFrame(T))
      }
    }
  )
}
export { u as createConstellation }
