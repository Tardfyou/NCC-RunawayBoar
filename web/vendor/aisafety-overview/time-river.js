/*! Time river engine migrated from AISafetyHot all-CNdjE8dw.js. See NOTICE.md.
 * Preserves moving bands, scanning beam, labels, particles and arrival ripples.
 * Lanes and times map to archived Agent evidence; no network or invented records. */
import { readTheme as ee, rgba as q } from './theme.js'
const N = (_, text) => (text === '最新' ? '结束' : text)
const Z = [
  ['opinion', '上下文来源'],
  ['attack', '注入检测'],
  ['alignment', '意图研判'],
  ['defense', '工具决策'],
  ['governance', '单次确认'],
  ['tools', '工具回执'],
  ['agent', 'Agent 委派'],
  ['eval', '模型准入'],
  ['incident', '效果观察'],
  ['ainews', '其他事件']
]
const Q = 180,
  dt = 15000,
  ft = 15,
  pt = 4200,
  mt = 3400,
  ht = 1,
  gt = 6500
const _t = (e, t, n) => Math.max(t, Math.min(n, e))
const vt = (e, t, n) => [
  e[0] + (t[0] - e[0]) * n,
  e[1] + (t[1] - e[1]) * n,
  e[2] + (t[2] - e[2]) * n
]
const $ = (topics) => topics[0] ?? 'ainews'
function yt(e, t = 0) {
  let n = 2166136261 ^ t
  for (let t = 0; t < e.length; t++) n = Math.imul(n ^ e.charCodeAt(t), 16777619)
  return ((n >>> 0) % 10007) / 10007
}
function bt({ canvas: e, data: t, reduce: n, onOpen: r, onWindow: openWindow, locale: i = `zh` }) {
  let a = (e) => N(i, e),
    o = e.getContext(`2d`),
    s = document.createElement(`canvas`),
    c = ee(),
    l = 0,
    u = 0,
    d = 1,
    f = 0,
    p = 0,
    m = 0,
    h = 0,
    g = 0,
    _ = 0,
    v = 1,
    y = [],
    b = [],
    x = [],
    S = !0,
    C = !1,
    w = !1,
    T = 0,
    E = 0,
    D = 0,
    O = [],
    k = [],
    A = null,
    j = (e) => c.fam[e],
    M = (e) => f + ((_t(e, _, v) - _) / (v - _)) * (p - f),
    P = (e) => m + g * (e + 0.5),
    F = (e, t) => {
      let n = x[e]
      return n ? n[_t(Math.round(((t - f) / (p - f)) * 179), 0, 179)] : 0
    }
  function I(e) {
    let t = e.cards.map((e) => Date.parse(e.at)).filter(Number.isFinite)
    ;((_ = Date.parse(e.from ?? ``) || Math.min(...t)),
      (v = Math.max(Date.parse(e.snapshotAt ?? ``) || 0, ...t)),
      v > _ || (v = _ + 36e5),
      (y = e.cards
        .map((e) => L(e.id, e.title, e.at, e.topicSlugs, null, e.href, e.sourceIds.length))
        .filter((e) => !!e)),
      R())
  }
  function L(e, t, n, r, i, a, o) {
    let s = Date.parse(n)
    return Number.isFinite(s)
      ? {
          id: e,
          title: t,
          at: s,
          lane: Z.findIndex(([e]) => e === $(r, i)),
          href: a,
          r: 1.7 + 1.25 * Math.sqrt(Math.max(1, o)),
          j: yt(e) * 2 - 1,
          x: 0,
          y: 0
        }
      : null
  }
  function R() {
    ;((d = Math.min(2, window.devicePixelRatio || 1)),
      (l = e.clientWidth),
      (u = e.clientHeight),
      (e.width = Math.round(l * d)),
      (e.height = Math.round(u * d)),
      (f = l < 560 ? 92 : 132),
      (p = l - (l < 560 ? 18 : 64)),
      (m = 18),
      (h = u - 30),
      (g = (h - m) / Z.length))
    let t = v - _
    ;((x = Z.map(() => new Float32Array(Q))), (b = Z.map(() => 0)))
    for (let e of y) {
      b[e.lane]++
      let n = Math.sqrt(e.r),
        r = x[e.lane]
      for (let i = 0; i < Q; i++) {
        let a = (_ + (t * i) / 179 - e.at) / 108e5
        Math.abs(a) < 3.2 && (r[i] += n * Math.exp((-a * a) / 2))
      }
    }
    let n = 0
    for (let e of x) for (let t of e) n = Math.max(n, t)
    for (let e of x)
      for (let t = 0; t < Q; t++) e[t] = n ? 1.5 + (g * 0.46 - 1.5) * Math.sqrt(e[t] / n) : 1.5
    for (let e of y) ((e.x = M(e.at)), (e.y = P(e.lane) + e.j * F(e.lane, e.x) * 0.72))
    z()
  }
  function z() {
    ;((s.width = e.width), (s.height = e.height))
    let t = s.getContext(`2d`)
    ;(t.setTransform(d, 0, 0, d, 0, 0),
      t.clearRect(0, 0, l, u),
      (t.font = `11px ${c.font}`),
      (t.textBaseline = `middle`))
    let n = Math.max(1000, (v - _) / 6) * 4,
      r = 0
    t.lineWidth = 1
    for (let e = Math.ceil((_ + r) / (n / 4)) * (n / 4) - r; e <= v; e += n / 4) {
      let i = Math.round(M(e)) + 0.5,
        a = true
      if (
        ((t.strokeStyle = q(c.inkRGB, a ? (c.dark ? 0.1 : 0.12) : c.dark ? 0.04 : 0.05)),
        t.beginPath(),
        t.moveTo(i, m - 6),
        t.lineTo(i, h + (a ? 6 : 3)),
        t.stroke(),
        a)
      ) {
        let a = new Date(e).toLocaleTimeString('zh-CN', {
          timeZone: 'Asia/Shanghai',
          hour12: false
        })
        ;((t.fillStyle = q(c.ink4RGB, 1)),
          (t.font = `10px ui-monospace, Menlo, monospace`),
          (t.textAlign = `center`),
          t.fillText(a, i, h + 16))
      }
    }
    Z.forEach(([e, n], r) => {
      let i = P(r),
        o = j(e)
      ;((t.strokeStyle = q(o, c.dark ? 0.12 : 0.14)),
        t.setLineDash([2, 4]),
        t.beginPath(),
        t.moveTo(f, i),
        t.lineTo(p, i),
        t.stroke(),
        t.setLineDash([]),
        (t.textAlign = `left`),
        (t.font = `${l < 560 ? 11 : 12}px ${c.font}`),
        (t.fillStyle = q(o, 1)),
        t.beginPath(),
        t.arc(14, i, 3, 0, 6.283),
        t.fill(),
        (t.fillStyle = q(c.inkRGB, c.dark ? 0.86 : 0.82)),
        t.fillText(a(n), 24, i),
        (t.fillStyle = q(c.ink4RGB, 1)),
        (t.font = `10px ui-monospace, Menlo, monospace`),
        (t.textAlign = `right`),
        t.fillText(String(b[r] ?? 0), f - 12, i))
    })
    let i = t.createLinearGradient(p - 40, 0, p + 4, 0)
    ;(i.addColorStop(0, q(c.hotRGB, 0)),
      i.addColorStop(1, q(c.hotRGB, c.dark ? 0.14 : 0.1)),
      (t.fillStyle = i),
      t.fillRect(p - 40, m - 6, 44, h - m + 12),
      (t.strokeStyle = q(c.hotRGB, 0.7)),
      (t.lineWidth = 1),
      t.beginPath(),
      t.moveTo(p + 0.5, m - 8),
      t.lineTo(p + 0.5, h + 6),
      t.stroke(),
      (t.fillStyle = q(c.hotRGB, 1)),
      (t.textAlign = `left`),
      (t.font = `10px ui-monospace, Menlo, monospace`),
      l >= 560 && t.fillText(a(`最新`), p + 6, h + 16))
  }
  function B(t) {
    if (l <= 0 || u <= 0) return
    e.dataset.ready = 'true'
    e.dataset.frame = String(Number(e.dataset.frame || 0) + 1)
    let r = o
    ;(r.setTransform(1, 0, 0, 1, 0, 0),
      r.clearRect(0, 0, e.width, e.height),
      r.drawImage(s, 0, 0),
      r.setTransform(d, 0, 0, d, 0, 0))
    let i = !n
    Z.forEach(([e], n) => {
      let a = P(n),
        o = j(e),
        s = x[n],
        l = (e) => s[e] * (i ? 1 + 0.1 * Math.sin(e * 0.12 - t / 1500 + n * 1.3) : 1),
        u = r.createLinearGradient(0, a - g / 2, 0, a + g / 2)
      ;(u.addColorStop(0, q(o, 0)),
        u.addColorStop(0.5, q(o, c.dark ? 0.32 : 0.22)),
        u.addColorStop(1, q(o, 0)),
        (r.fillStyle = u),
        r.beginPath())
      for (let e = 0; e < Q; e++) {
        let t = f + ((p - f) * e) / 179
        e ? r.lineTo(t, a - l(e)) : r.moveTo(t, a - l(e))
      }
      for (let e = 179; e >= 0; e--) r.lineTo(f + ((p - f) * e) / 179, a + l(e))
      ;(r.closePath(), r.fill(), (r.strokeStyle = q(o, c.dark ? 0.35 : 0.4)), (r.lineWidth = 0.8))
      for (let e of [-1, 1]) {
        r.beginPath()
        for (let t = 0; t < Q; t++) {
          let n = f + ((p - f) * t) / 179
          t ? r.lineTo(n, a + e * l(t)) : r.moveTo(n, a + e * l(t))
        }
        r.stroke()
      }
    })
    let a = i ? f + ((t % dt) / dt) * (p - f) : -1
    if (i) {
      let e = r.createLinearGradient(a - 46, 0, a + 2, 0)
      ;(e.addColorStop(0, q(c.hotRGB, 0)),
        e.addColorStop(1, q(c.hotRGB, c.dark ? 0.16 : 0.1)),
        (r.fillStyle = e),
        r.fillRect(a - 46, m - 4, 48, h - m + 8),
        (r.strokeStyle = q(c.hotRGB, c.dark ? 0.55 : 0.45)),
        (r.lineWidth = 1),
        r.beginPath(),
        r.moveTo(a, m - 4),
        r.lineTo(a, h + 4),
        r.stroke())
    }
    i &&
      Z.forEach(([e], n) => {
        let i = j(e),
          a = P(n)
        for (let o = 0; o < 9; o++) {
          let s = ((t / 14e3) * (1 + (o % 3) * 0.35) + yt(e, o)) % 1,
            l = f + (p - f) * s,
            u = F(n, l)
          if (u < 3) continue
          let d = a + (yt(e, o + 40) * 2 - 1) * u * 0.6,
            m = Math.sin(Math.PI * s) * (c.dark ? 0.7 : 0.55)
          ;((r.fillStyle = q(c.dark ? vt(i, [255, 248, 236], 0.35) : i, m)),
            r.fillRect(l - 0.8, d - 0.8, 1.6, 1.6))
        }
      })
    for (let e of y) {
      let n = j(Z[e.lane][0]),
        o = (v - e.at) / (v - _),
        s = i ? 0.94 + 0.06 * Math.sin(t / 1800 + e.j * 9) : 1,
        l = a >= 0 ? Math.max(0, 1 - Math.abs(a - e.x) / 60) ** 1.5 * (e.x <= a ? 1 : 0.25) : 0,
        u = e.y + (i ? Math.sin(t / 1600 + e.j * 7) * 1 : 0)
      ;(l > 0.05 &&
        ((r.fillStyle = q(c.dark ? vt(n, [255, 248, 236], 0.4) : n, l * 0.35)),
        r.beginPath(),
        r.arc(e.x, u, e.r * 2.6, 0, 6.283),
        r.fill()),
        (r.fillStyle = q(
          l > 0.5 && c.dark ? vt(n, [255, 248, 236], 0.5) : n,
          Math.min(1, (c.dark ? 0.55 : 0.6) + 0.4 * (1 - o) * s + l * 0.4)
        )),
        r.beginPath(),
        r.arc(e.x, u, e.r * (e === A ? 1.5 : 1 + l * 0.5), 0, 6.283),
        r.fill())
    }
    for (let e = k.length - 1; e >= 0; e--) {
      let n = k[e],
        i = (t - n.t0) / gt
      if (i >= 1) {
        k.splice(e, 1)
        continue
      }
      let a = j(Z[n.dot.lane][0])
      for (let e of [0, 0.5]) {
        let o = ((t - n.t0) / 1400 + e) % 1
        ;((r.strokeStyle = q(a, (1 - o) * (1 - i) * 0.9)),
          (r.lineWidth = 1.2),
          r.beginPath(),
          r.arc(n.dot.x, n.dot.y, n.dot.r + 3 + o * 16, 0, 6.283),
          r.stroke())
      }
      ;((r.fillStyle = q(c.dark ? [255, 248, 236] : a, 1 - i * 0.6)),
        r.beginPath(),
        r.arc(n.dot.x, n.dot.y, n.dot.r * 1.25, 0, 6.283),
        r.fill())
    }
    if (i && t >= D && y.length && ((D = t + mt), O.filter((e) => !e.held).length < ht)) {
      let e = y[Math.floor(Math.random() * y.length)]
      O.some((t) => t.dot === e) || H(e, t, !1)
    }
    for (let e = O.length - 1; e >= 0; e--) {
      let n = O[e],
        a = n.held ? gt : pt,
        o = (t - n.t0) / a
      if (o >= 1) {
        O.splice(e, 1)
        continue
      }
      let s = (e) => e * e * (3 - 2 * e),
        l = o < 0.2 ? s(o / 0.2) : o > 0.72 ? s((1 - o) / 0.28) : 1,
        u = j(Z[n.dot.lane][0]),
        d = i ? (1 - l) * 4 : 0
      ;((r.strokeStyle = q(u, 0.5 * l)),
        (r.lineWidth = 1),
        r.beginPath(),
        r.moveTo(n.dot.x, n.dot.y),
        r.lineTo(n.x, n.y + 7),
        r.stroke(),
        (r.font = `${n.held ? `600 ` : ``}12px ${c.font}`),
        (r.textBaseline = `middle`),
        (r.textAlign = `left`),
        (r.fillStyle = q(c.dark ? [18, 18, 17] : [251, 250, 247], 0.82 * l)),
        r.fillRect(n.x - 4, n.y - 2 + d, n.w + 8, 18),
        (r.fillStyle = q(n.held ? c.inkRGB : vt(u, c.inkRGB, 0.35), l)),
        r.fillText(V(n.dot.title, n.held ? 34 : 24), n.x, n.y + 7 + d))
    }
    A && te(r, A)
  }
  function V(e, t) {
    let n = [...e]
    return n.length > t ? n.slice(0, t - 1).join(``) + `…` : e
  }
  function H(e, t, n) {
    o.font = `${n ? `600 ` : ``}12px ${c.font}`
    let r = o.measureText(V(e.title, n ? 34 : 24)).width
    for (let [i, a] of [
      [10, -24],
      [-r - 10, -24],
      [10, 8],
      [-r - 10, 8]
    ]) {
      let o = e.x + i,
        s = e.y + a
      if (
        !(o < f - 4 || o + r > l - 4 || s < 4 || s + 16 > u - 4) &&
        (!O.some((e) => o < e.x + e.w + 12 && o + r + 12 > e.x && s < e.y + 20 && s + 20 > e.y) ||
          n)
      ) {
        O.push({ dot: e, t0: t, held: n, x: o, y: s, w: r })
        return
      }
    }
  }
  function te(e, t) {
    let n = ne(e, t.title, 260),
      r = new Date(t.at).toLocaleString(i === `en` ? `en-GB` : `zh-CN`, {
        month: `numeric`,
        day: `numeric`,
        hour: `2-digit`,
        minute: `2-digit`,
        hour12: !1
      }),
      o = 26 + n.length * 18,
      s = t.x + 14,
      d = t.y - o / 2
    ;(s + 280 > l - 4 && (s = t.x - 280 - 14),
      (d = _t(d, 4, u - o - 4)),
      (e.fillStyle = c.bg),
      (e.strokeStyle = q(c.inkRGB, 0.16)),
      (e.lineWidth = 1),
      e.beginPath(),
      e.roundRect(s, d, 280, o, 6),
      e.fill(),
      e.stroke(),
      (e.textAlign = `left`),
      (e.textBaseline = `middle`),
      (e.font = `600 12.5px ${c.font}`),
      (e.fillStyle = c.ink),
      n.forEach((t, n) => e.fillText(t, s + 10, d + 14 + n * 18)),
      (e.font = `10.5px ui-monospace, Menlo, monospace`),
      (e.fillStyle = c.ink4),
      e.fillText(`${a(Z[t.lane][1])} · ${r}`, s + 10, d + o - 11))
  }
  function ne(e, t, n) {
    e.font = `600 12.5px ${c.font}`
    let r = [],
      i = ``
    for (let a of t)
      if (e.measureText(i + a).width > n) {
        if ((r.push(i), (i = a), r.length === 2)) break
      } else i += a
    return (
      r.length < 2 && i ? r.push(i) : r.length === 2 && i && (r[1] = V(r[1] + i, 22)),
      r.slice(0, 2)
    )
  }
  let U = () => S && !document.hidden && !C && !w && !n
  function re(e) {
    ;((T = 0), U() && ((T = requestAnimationFrame(re)), !(e - E < ft) && ((E = e), B(e))))
  }
  let W = () => {
      !T && U() && (T = requestAnimationFrame(re))
    },
    G = () => B(performance.now())
  function K(t) {
    let n = e.getBoundingClientRect(),
      r = t.clientX - n.left,
      i = t.clientY - n.top,
      a = null,
      o = 12
    for (let e of y) {
      let t = Math.hypot(e.x - r, e.y - i)
      t < o && ((o = t), (a = e))
    }
    return a
  }
  let ie = (t) => {
      let n = K(t)
      n !== A && ((A = n), (e.style.cursor = n ? `pointer` : ``), U() || G())
    },
    ae = () => {
      ;((A = null), (e.style.cursor = ``), U() || G())
    },
    oe = (e) => {
      let t = K(e)
      if (t) {
        r?.(t.href)
        return
      }
      if (openWindow) {
        const rect = e.currentTarget.getBoundingClientRect(),
          px = e.clientX - rect.left,
          py = e.clientY - rect.top
        if (px >= f && px <= p && py >= m && py <= h) {
          const bin = Math.min(31, Math.max(0, Math.floor(((px - f) / (p - f)) * 32))),
            lane = Math.min(Z.length - 1, Math.max(0, Math.floor((py - m) / g)))
          openWindow({
            start: _ + ((v + 1 - _) * bin) / 32,
            end: _ + ((v + 1 - _) * (bin + 1)) / 32,
            lane: Z[lane][0]
          })
        }
      }
    }
  return (
    e.addEventListener(`pointermove`, ie),
    e.addEventListener(`pointerleave`, ae),
    e.addEventListener(`click`, oe),
    I(t),
    G(),
    W(),
    {
      landing(t) {
        let n = e.getBoundingClientRect()
        if (!n.width) return null
        let r = Z.findIndex(([e]) => e === $(t.topics, t.category)),
          i = Date.parse(t.at)
        return { x: n.left + M(Number.isFinite(i) ? i : v), y: n.top + P(r) }
      },
      receive(e) {
        let t = y.find((t) => t.id === e.id || t.href === e.href)
        if (!t) {
          if (((t = L(e.id, e.title, e.at, e.topics, e.category, e.href, e.sources) ?? void 0), !t))
            return
          ;((t.x = M(t.at)), (t.y = P(t.lane) + t.j * F(t.lane, t.x) * 0.72), y.push(t))
        }
        let n = performance.now()
        k.push({ dot: t, t0: n })
        for (let e = O.length - 1; e >= 0; e--) (O[e].held || O[e].dot === t) && O.splice(e, 1)
        ;(H(t, n, !0), U() ? W() : G())
      },
      setReduced(value) {
        n = value
        cancelAnimationFrame(T)
        T = 0
        G()
        W()
      },
      setVisible(e) {
        ;((S = e), e && W())
      },
      setPaused(e) {
        ;((C = e), e ? G() : W())
      },
      refreshTheme() {
        ;((c = ee()), z(), G())
      },
      resize() {
        ;(R(), G())
      },
      update(e) {
        ;(I(e), G())
      },
      destroy() {
        ;((w = !0),
          cancelAnimationFrame(T),
          e.removeEventListener(`pointermove`, ie),
          e.removeEventListener(`pointerleave`, ae),
          e.removeEventListener(`click`, oe))
      }
    }
  )
}

export { bt as createTimeRiver }
