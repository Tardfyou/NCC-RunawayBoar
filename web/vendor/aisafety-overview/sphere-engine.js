/*! Migrated from AISafetyHot sphere-engine-Bd-lDks7.js. See NOTICE.md.
 * Geometry, label cycling, scan arrivals, particles, route trails and spectrum springs retained.
 * Added local camera controls, strict pause/reduced-motion and report vocabulary. */
import { readTheme as t, rgba as n } from './theme.js'
const e = (_, text) => text
var r = [`sources`, `events`, `papers`],
  i = {
    news_media: `eval`,
    company: `company`,
    research_org: `alignment`,
    government: `governance`,
    security_vendor: `attack`,
    individual: `agent`,
    paper_repo: `defense`,
    community: `tools`,
    wechat: `incident`,
    none: `ainews`,
    active: `attack`,
    watching: `incident`,
    kind: `eval`,
    attack: `attack`,
    risk: `alignment`,
    defense: `defense`,
    tech: `agent`,
    ctx: `tools`,
    access: `opinion`,
    comp: `incident`,
    layer: `ainews`,
    surface: `governance`,
    impact: `attack`,
    conference: `alignment`
  },
  a = 3.5,
  o = 0.14,
  s = 0.3,
  c = 24,
  l = 1.06,
  u = 160,
  d = 1250,
  f = 560,
  p = 260,
  m = 900,
  h = 5200,
  ee = 8,
  te = 5200,
  ne = 7e3,
  re = { events: [!0, !0, 0], papers: [!1, !0, 1], sources: [!0, !1, 2] },
  ie = 10,
  ae = { events: `次调用`, papers: `条事件`, sources: `条来源` },
  oe = (e) => e * e * e,
  g = (e) => 1 - (1 - e) ** 3,
  se = (e) => (e < 0.5 ? 4 * e * e * e : 1 - (-2 * e + 2) ** 3 / 2),
  _ = (e, t, n) => Math.max(t, Math.min(n, e)),
  v = (e, t, n) => [e[0] + (t[0] - e[0]) * n, e[1] + (t[1] - e[1]) * n, e[2] + (t[2] - e[2]) * n],
  y = [255, 248, 236]
function b({
  canvas: b,
  fx: x,
  data: ce,
  reduce: S,
  onSelect: le,
  landing: ue,
  spectrum: C = null,
  onImpact: de,
  locale: fe = `zh`
}) {
  let cameraZoom = 1,
    panX = 0,
    panY = 0,
    tilt = 0,
    panMode = false
  let w = (t) => e(fe, t),
    pe = (e) => e.toLocaleString(fe === `en` ? `en` : `zh-CN`),
    me = b.getContext(`2d`),
    he = x.getContext(`2d`),
    ge = C?.getContext(`2d`) ?? null,
    T = t(),
    _e = [],
    E = new Map(),
    D = [],
    ve = [],
    O = [],
    k = [],
    A = -1,
    ye = -1,
    j = null,
    M = 0,
    be = [],
    N = 0,
    P = 0,
    F = 1,
    xe = 0,
    Se = 0,
    I = 0,
    Ce = 0,
    L = 0,
    R = 0,
    we = 0,
    Te = -0.4,
    z = 1,
    B = 0,
    V = 0.55,
    H = 1,
    U = 0,
    W = 0,
    Ee = !1,
    De = !0,
    Oe = 0,
    ke = 0,
    Ae = !1,
    G = null,
    K = null,
    q = null,
    je = [],
    Me = [],
    Ne = [],
    Pe = [],
    Fe = [],
    Ie = [`attack`, `agent`, `defense`, `alignment`, `eval`, `incident`, `governance`, `tools`]
  function Le(e, t, n, r, i) {
    Fe.push({ x: e, y: t, t0: i, r: 14 + 16 * n })
    let a = Math.round(14 + 30 * n),
      o = Math.random() * 6.283
    for (let s = 0; s < a; s++) {
      let c = o + (s / a) * 6.283 + (Math.random() - 0.5) * 0.5,
        l = (90 + 170 * n) * (0.45 + Math.random() * 0.75),
        u = Math.random() < 0.3 ? r : Y(Ie[Math.floor(Math.random() * Ie.length)])
      Pe.push({
        x: e,
        y: t,
        vx: Math.cos(c) * l,
        vy: Math.sin(c) * l * 0.72 - 18 * n,
        t0: i,
        life: 520 + Math.random() * 520,
        col: u,
        drag: 3.2 + Math.random() * 1.6,
        glint: Math.random() < 0.25
      })
    }
  }
  let Re = [],
    ze = 7,
    J = () => (ze = (ze * 16807) % 2147483647) / 2147483647,
    Be = () => {
      let e = 0,
        t = 0
      for (; !e; ) e = J()
      for (; !t; ) t = J()
      return Math.sqrt(-2 * Math.log(e)) * Math.cos(2 * Math.PI * t)
    },
    Y = (e) => T.fam[e]
  function Ve(e) {
    ;((ze = 7), (_e = []), (E = new Map()), (D = []))
    let t = r.map((t) => e.faces.find((e) => e.key === t)).filter((e) => !!e)
    ;(t.forEach((e, n) => {
      let r = -Math.PI / 2 + (n * 2 * Math.PI) / t.length,
        s = [...e.groups].sort((e, t) => t.items - e.items),
        c = (e) => i[e] ?? i[s[0]?.key ?? ``] ?? `ainews`,
        l = []
      for (let t of s) {
        let n = e.nodes.filter((e) => e.group === t.key).sort((e, t) => t.n - e.n)
        l.push({ gap: !0, key: t.key, name: t.name })
        for (let e of n) l.push({ gap: !1, node: e, groupName: t.name })
      }
      let u = l.reduce((e, t) => e + (t.gap ? 1.6 : 1), 0) || 1,
        d = Math.max(1, ...e.nodes.map((e) => e.n)),
        f = {
          key: e.key,
          name: e.name,
          a0: r,
          total: e.groups.reduce((e, t) => e + t.members, 0),
          fam: c(s[0]?.key ?? ``),
          groups: []
        },
        p = 0
      for (let t of l) {
        let i = (p + (t.gap ? 0.8 : 0.5)) / u
        p += t.gap ? 1.6 : 1
        let s = o + 0.86 * i ** 0.9,
          l = r + a * i
        if (t.gap) {
          ;(f.groups.push({ key: t.key, name: t.name, fam: c(t.key), t: i }),
            e.key === `sources` &&
              He({
                id: `k:${t.key}`,
                face: n,
                name: t.name,
                n: 0,
                group: t.key,
                groupName: t.name,
                fam: c(t.key),
                node: null,
                x: Math.cos(l) * s,
                y: Math.sin(l) * s,
                w: 0
              }))
          continue
        }
        let m = Be() * (0.012 + 0.045 * i),
          h = Be() * 0.01
        He({
          id: t.node.id,
          face: n,
          name: t.node.name,
          n: t.node.n,
          group: t.node.group,
          groupName: t.groupName,
          fam: c(t.node.group),
          node: t.node,
          x: Math.cos(l + h) * s - Math.sin(l) * m,
          y: Math.sin(l + h) * s + Math.cos(l) * m,
          w: Math.sqrt(t.node.n / d)
        })
      }
      D.push(f)
    }),
      (ve = e.arcs.map(([e, t]) => [E.get(e), E.get(t)]).filter((e) => !!e[0] && !!e[1])))
    let n = performance.now(),
      s = (e, t) =>
        _e
          .filter((t) => t.face === e)
          .sort((e, t) => t.n - e.n)
          .slice(0, t)
    ;((O = D.map((e, t) => {
      let r = s(t, ee)
      return {
        arm: t,
        list: r,
        i: 0,
        cur: r[0] ?? null,
        t0: n - t * 1700,
        hit: !1,
        until: 0,
        x: 0,
        y: 0,
        w: 0,
        h: 0,
        left: !0
      }
    })),
      (k = D.flatMap((e, t) => {
        let n = s(t, ie),
          r = Math.max(1, n[0]?.n ?? 1)
        return n.map((e) => ({
          p: e,
          arm: t,
          h0: 0.12 + 0.88 * Math.sqrt(e.n / r),
          lv: 0,
          cap: 0,
          kick: 0,
          x: 0,
          w: 0
        }))
      })),
      et(),
      rt())
  }
  function He(e) {
    let t = {
      ...e,
      bx: 0,
      by: 0,
      sx: 0,
      sy: 0,
      depth: 0,
      g: 1,
      lit: 0,
      e: 0.5
    }
    ;(E.set(t.id, t), t.node && _e.push(t))
  }
  let Ue = (e, t) => {
    let n = D[e].groups[0]?.fam ?? D[e].fam
    for (let r of D[e].groups) r.t <= t && (n = r.fam)
    return n
  }
  function We() {
    ;((M = Math.round(_(H * F * 1.15, 360, 900))),
      (ze = 11),
      (j = document.createElement(`canvas`)),
      (j.width = j.height = M * 2))
    let e = j.getContext(`2d`),
      t = T.dark,
      r = M,
      i = r / 900,
      s = e.createRadialGradient(r, r, 0, r, r, r * 0.42)
    ;(s.addColorStop(0, n(v(T.hotRGB, y, t ? 0.35 : 0), t ? 0.32 : 0.16)),
      s.addColorStop(0.35, n(T.hotRGB, t ? 0.08 : 0.05)),
      s.addColorStop(1, n(T.hotRGB, 0)),
      (e.fillStyle = s),
      e.fillRect(0, 0, r * 2, r * 2),
      (be = []))
    let c = (t, a, o, s, c) => {
      e.fillStyle = n(s, c)
      let l = Math.max(0.7, o * i * 1.6)
      e.fillRect(r + t * r - l / 2, r + a * r - l / 2, l, l)
    }
    D.forEach((e, n) => {
      for (let r = 0; r < 2300; r++) {
        let r = J() ** 0.75,
          i = o * 0.6 + (1.04 - o * 0.6) * r ** 0.9,
          s = e.a0 + a * r,
          l = Be() * (0.02 + 0.09 * r),
          u = Be() * 0.03,
          d = Math.cos(s + u) * i - Math.sin(s) * l,
          f = Math.sin(s + u) * i + Math.cos(s) * l,
          p = v(Y(Ue(n, r)), t ? [255, 250, 240] : T.inkRGB, J() * 0.25),
          m = J() < 0.08
        ;(c(d, f, m ? 2.4 : 0.7 + J() * 1.1, p, (t ? 0.18 : 0.22) + J() * (t ? 0.45 : 0.35)),
          m &&
            J() < 0.5 &&
            be.push({
              x: d,
              y: f,
              col: p,
              ph: J() * 6.28,
              sp: 0.6 + J() * 1.4
            }))
      }
    })
    for (let e = 0; e < 2200; e++) {
      let e = Math.min(1.12, -Math.log(1 - J() * 0.985) * 0.32),
        n = J() * 6.283
      c(
        Math.cos(n) * e,
        Math.sin(n) * e,
        0.6 + J() * 0.8,
        t ? [220, 215, 205] : T.ink4RGB,
        (t ? 0.08 : 0.1) + J() * 0.14
      )
    }
    for (let e = 0; e < 700; e++) {
      let e = Math.abs(Be()) * 0.07,
        n = J() * 6.283
      c(
        Math.cos(n) * e,
        Math.sin(n) * e,
        1 + J() * 1.4,
        v(T.hotRGB, t ? [255, 236, 210] : T.inkRGB, J() * 0.6),
        0.25 + J() * 0.5
      )
    }
  }
  let Ge = (e) => 1 / (1 - s * e)
  function Ke() {
    V = Math.max(0.2, Math.min(0.9, (N < 520 ? 0.62 : 0.56) + tilt))
    let e = V * l * Ge(l),
      t = V * l * Ge(-1.06),
      n = N - we
    ;((H = Math.min(n * 0.43, (P - 46) / (e + t)) * cameraZoom),
      (U = we + n * 0.5 + panX),
      (W = P * 0.54 + panY),
      (z = Math.cos(Te)),
      (B = Math.sin(Te)))
  }
  let qe = (e, t) => {
      let n = e * z - t * B,
        r = e * B + t * z,
        i = Ge(r)
      return [U + H * i * n, W + H * V * i * r, r, i]
    },
    Je = (e, t) => [
      (e.sx + t.sx) / 2,
      (e.sy + t.sy) / 2 - Math.hypot(t.sx - e.sx, t.sy - e.sy) * 0.42 - 12
    ]
  function Ye(e) {
    if (N <= 0 || P <= 0) return
    Ke()
    b.dataset.camera = `${Te.toFixed(4)},${V.toFixed(4)},${cameraZoom},${panX},${panY}`
    b.dataset.ready = 'true'
    let t = me
    ;(t.setTransform(F, 0, 0, F, 0, 0), t.clearRect(0, 0, N, P), (t.lineWidth = 1))
    for (let e of [0.33, 0.66, 1]) {
      ;((t.strokeStyle = n(T.inkRGB, T.dark ? 0.06 : 0.07)), t.beginPath())
      for (let n = 0; n <= 96; n++) {
        let r = (n / 96) * 6.283,
          [i, a] = qe(Math.cos(r) * e, Math.sin(r) * e)
        n ? t.lineTo(i, a) : t.moveTo(i, a)
      }
      t.stroke()
    }
    ;((t.strokeStyle = n(T.inkRGB, T.dark ? 0.14 : 0.16)), t.beginPath())
    for (let e = 0; e < 72; e++) {
      let n = (e / 72) * 6.283,
        r = e % 6 ? 0.02 : 0.045,
        [i, a] = qe(Math.cos(n) * 1.08, Math.sin(n) * 1.08),
        [o, s] = qe(Math.cos(n) * (1.08 + r), Math.sin(n) * (1.08 + r))
      ;(t.moveTo(i, a), t.lineTo(o, s))
    }
    if ((t.stroke(), j))
      for (let e = 0; e < c; e++) {
        let n = -1.06 + (2 * l * e) / c,
          r = n + (2 * l) / c,
          i = Ge((n + r) / 2),
          a = Ge(n),
          o = Ge(r)
        ;(t.save(),
          t.setTransform(F, 0, 0, F, 0, 0),
          t.beginPath(),
          t.moveTo(U - H * a * l, W + H * V * a * n - 0.6),
          t.lineTo(U + H * a * l, W + H * V * a * n - 0.6),
          t.lineTo(U + H * o * l, W + H * V * o * r + 0.6),
          t.lineTo(U - H * o * l, W + H * V * o * r + 0.6),
          t.clip())
        let s = H * i,
          u = (s * z) / M,
          d = (s * V * B) / M,
          f = (-s * B) / M,
          p = (s * V * z) / M
        ;(t.setTransform(
          F * u,
          F * d,
          F * f,
          F * p,
          F * (U - s * z + s * B),
          F * (W - s * V * B - s * V * z)
        ),
          t.drawImage(j, 0, 0),
          t.restore())
      }
    t.setTransform(F, 0, 0, F, 0, 0)
    let r = Math.sqrt(1 - V * V),
      i = !S && !Ee
    for (let t of E.values()) {
      let [n, a, o, s] = qe(t.x, t.y),
        c = t.w > 0.05 ? 0.05 + 0.23 * t.w : 0
      t.e = i ? 0.5 + 0.5 * Math.sin(e / 1500 - Math.hypot(t.x, t.y) * 6 + t.face * 2.1) : 0.5
      let l = c * (0.8 + 0.4 * t.e)
      ;((t.bx = n), (t.by = a), (t.sx = n), (t.sy = a - H * s * r * l), (t.depth = o), (t.g = s))
    }
    let a = [..._e].sort((e, t) => e.depth - t.depth),
      o = H / 360
    for (let r of a) {
      let i = (r.depth + 1) / 2,
        a = Y(r.fam),
        s = r.lit > e || r.id === K || r === G,
        c = Math.max(0.9, (1.1 + 4.6 * r.w) * r.g * o)
      ;(r.sy < r.by - 1 &&
        ((t.strokeStyle = n(a, (s ? 0.7 : 0.2 + 0.35 * r.e) * (0.6 + 0.4 * i))),
        (t.lineWidth = s ? 1.2 : 0.8),
        t.beginPath(),
        t.moveTo(r.bx, r.by),
        t.lineTo(r.sx, r.sy),
        t.stroke(),
        (t.fillStyle = n(a, 0.35)),
        t.beginPath(),
        t.ellipse(r.bx, r.by, 2.2 * r.g, 2.2 * r.g * V, 0, 0, 6.283),
        t.fill()),
        (t.fillStyle = n(a, (0.5 + 0.45 * i) * (s ? 1 : 0.82 + 0.18 * r.e))),
        t.beginPath(),
        t.arc(r.sx, r.sy, c * (0.92 + 0.16 * r.e), 0, 6.283),
        t.fill(),
        (r.w > 0.35 || s) &&
          ((t.strokeStyle = n(a, s ? 0.9 : 0.35)),
          (t.lineWidth = 1),
          t.beginPath(),
          t.arc(r.sx, r.sy, c + (s ? 4 : 2.2), 0, 6.283),
          t.stroke()))
    }
    for (let [e, r] of ve) {
      let [i, a] = Je(e, r)
      ;((t.strokeStyle = n(v(Y(e.fam), Y(r.fam), 0.5), T.dark ? 0.22 : 0.28)),
        t.beginPath(),
        t.moveTo(e.sx, e.sy),
        t.quadraticCurveTo(i, a, r.sx, r.sy),
        t.stroke())
    }
    ;($e(t), nt(t, e))
  }
  let Xe = (e) => (D[e.face]?.key === `events` ? e.name : w(e.name)),
    Ze = `ui-monospace,SFMono-Regular,Menlo,monospace`
  function Qe(e, t, n) {
    if (e.measureText(t).width <= n) return t
    let r = 0,
      i = t.length
    for (; r < i; ) {
      let a = (r + i + 1) >> 1
      e.measureText(`${t.slice(0, a)}…`).width <= n ? (r = a) : (i = a - 1)
    }
    return `${t.slice(0, r).trimEnd()}…`
  }
  function $e(e) {
    ;((e.textBaseline = `middle`), (e.font = `600 12px ${T.font}`))
    for (let t of D) {
      let r = t.a0 + a * 1.02,
        [i, o] = qe(Math.cos(r) * 1.04, Math.sin(r) * 1.04),
        s = w(t.name),
        c = e.measureText(s).width
      ;((e.fillStyle = n(Y(t.fam), 0.95)), e.fillText(s, _(i + 8, 8, N - c - 8), _(o, 26, P - 12)))
    }
  }
  function et() {
    let e = N >= 560,
      t = e ? _(N * 0.27, 150, 210) : Math.min(140, (N - 30) / 2),
      n = e ? 60 : 50
    we = e ? 10 + t + 8 : 0
    let r = e ? Math.max(30, (P - (n * 3 + 20)) / 2 + 8) : 30
    for (let i of O) {
      let [a, o, s] = re[D[i.arm].key]
      ;((i.w = t),
        (i.h = n),
        (i.left = e || a),
        e
          ? ((i.x = 10), (i.y = r + s * (n + 10)))
          : ((i.x = a ? 10 : N - t - 10), (i.y = o ? 30 : P - n - 10)))
    }
  }
  function tt(e, t) {
    for (let t = 1; t <= e.list.length; t++) {
      let n = (e.i + t) % e.list.length,
        r = e.list[n]
      if (r.depth > -0.45 || t === e.list.length) {
        ;((e.i = n), (e.cur = r))
        break
      }
    }
    ;((e.t0 = t), (e.hit = !1))
  }
  function nt(e, t) {
    let r = !S && !Ee
    for (let [i, a] of O.entries()) {
      r && i !== A && t > a.until && t - a.t0 > te && tt(a, t)
      let o = a.cur
      if (!o) continue
      let s = D[a.arm],
        c = Y(o.fam),
        l = r ? _((t - a.t0) / 520, 0, 1) : 1,
        u = g(l),
        d = a.left ? a.x + a.w : a.x,
        f = a.y + a.h / 2,
        p = d + (a.left ? 14 : -14),
        m = Math.abs(p - d),
        h = Math.hypot(o.sx - p, o.sy - f),
        ee = (m + h) * u
      if (
        ((e.strokeStyle = n(c, T.dark ? 0.6 : 0.7)),
        (e.lineWidth = 1),
        e.beginPath(),
        e.moveTo(d, f),
        ee <= m)
      )
        e.lineTo(d + ((p - d) * ee) / m, f)
      else {
        let t = (ee - m) / Math.max(1, h)
        ;(e.lineTo(p, f), e.lineTo(p + (o.sx - p) * t, f + (o.sy - f) * t))
      }
      if ((e.stroke(), l >= 1)) {
        let i = r ? (t / 1600) % 1 : 0
        ;((e.strokeStyle = n(c, 0.9)),
          e.beginPath(),
          e.arc(o.sx, o.sy, 5.5, 0, 6.283),
          e.stroke(),
          r &&
            ((e.strokeStyle = n(c, 0.5 * (1 - i))),
            e.beginPath(),
            e.arc(o.sx, o.sy, 6 + i * 10, 0, 6.283),
            e.stroke()))
      }
      let ne = i === A
      ;((e.fillStyle = n(T.dark ? [17, 17, 16] : [251, 250, 247], 0.86)),
        (e.strokeStyle = n(ne ? c : T.inkRGB, ne ? 0.6 : T.dark ? 0.16 : 0.14)),
        e.beginPath(),
        e.roundRect(a.x, a.y, a.w, a.h, 5),
        e.fill(),
        e.stroke(),
        (e.fillStyle = n(c, 0.95)),
        e.fillRect(a.x, a.y + 6, 2, a.h - 12))
      let re = a.w - 20,
        ie = a.h < 56
      ;((e.textBaseline = `middle`), (e.font = `10px ${Ze}`), (e.fillStyle = n(Y(s.fam), 1)))
      let oe = `${w(s.name)} · ${pe(s.total)}`
      e.fillText(Qe(e, oe, re - 44), a.x + 10, a.y + 11)
      let se = a.hit ? w(`刚汇入`) : `${a.i + 1}/${a.list.length}`
      ;((e.font = `${a.hit ? `600 ` : ``}10px ${a.hit ? T.font : Ze}`),
        (e.fillStyle = a.hit ? T.hot : T.ink4),
        (e.textAlign = `right`),
        e.fillText(se, a.x + a.w - 10, a.y + 11),
        (e.textAlign = `left`),
        (e.globalAlpha = 0.25 + 0.75 * u),
        (e.font = `600 ${ie ? 11.5 : 12.5}px ${T.font}`),
        (e.fillStyle = T.ink),
        e.fillText(Qe(e, Xe(o), re), a.x + 10, a.y + (ie ? 27 : 29)),
        (e.font = `${ie ? 10 : 10.5}px ${T.font}`),
        (e.fillStyle = T.ink3),
        e.fillText(
          Qe(e, `${w(o.groupName)} · ${pe(o.n)} ${w(ae[s.key])}`, re),
          a.x + 10,
          a.y + (ie ? 41 : 46)
        ),
        (e.globalAlpha = 1))
    }
  }
  function rt() {
    if (!I) return
    let e = 2.4,
      t = k.length + e * Math.max(0, D.length - 1),
      n = (I - 20) / Math.max(1, t),
      r = 10,
      i = 0
    for (let t of k)
      (t.arm !== i && ((r += n * e), (i = t.arm)), (t.x = r + n * 0.18), (t.w = n * 0.64), (r += n))
  }
  let it = 0
  function at(e) {
    if (!ge || !I) return
    let t = ge,
      r = Math.min(100, it ? e - it : 16),
      i = !S && !Ee
    ;((it = e), t.setTransform(F, 0, 0, F, 0, 0), t.clearRect(0, 0, I, Ce))
    let a = Ce - 18,
      o = a - 18,
      s = new Set(O.map((e) => e.cur))
    ;((t.strokeStyle = n(T.inkRGB, T.dark ? 0.12 : 0.14)),
      (t.lineWidth = 1),
      t.beginPath(),
      t.moveTo(6, a + 0.5),
      t.lineTo(I - 6, a + 0.5),
      t.stroke())
    for (let [c, l] of k.entries()) {
      let u = i
          ? 0.5 +
            0.5 * Math.sin(e / (1150 + (c % 7) * 140) + c * 1.3) * Math.cos(e / 4300 + c * 0.7)
          : 0.5,
        d = Math.min(1, l.h0 * (0.8 + 0.2 * u) + l.kick)
      ;((l.lv += (d - l.lv) * Math.min(1, r / 180)),
        (l.kick *= Math.exp(-r / 1300)),
        (l.cap = Math.max(l.lv, l.cap - r * 11e-5)))
      let f = Y(l.p.fam),
        p = s.has(l.p) || c === ye || l.p.id === K,
        m = Math.max(1, Math.floor((l.lv * o) / 4.5))
      for (let e = 0; e < m; e++) {
        let r = a - (e + 1) * 4.5 + 1.5
        ;((t.fillStyle = n(f, (p ? 0.55 : 0.25) + (e / m) * (p ? 0.45 : 0.4))),
          t.fillRect(l.x, r, l.w, 3))
      }
      let h = a - l.cap * o - 2
      ;((t.fillStyle = p ? n(T.dark ? y : T.inkRGB, 0.9) : n(f, 0.8)), t.fillRect(l.x, h, l.w, 1.5))
    }
    ;((t.textBaseline = `middle`),
      (t.font = `10px ${Ze}`),
      (t.fillStyle = T.ink4),
      (t.textAlign = `center`))
    for (let e = 0; e < D.length; e++) {
      let n = k.filter((t) => t.arm === e)
      n.length &&
        t.fillText(w(D[e].name), (n[0].x + n[n.length - 1].x + n[n.length - 1].w) / 2, a + 10)
    }
    t.textAlign = `left`
    let c = k[ye]
    if (c) {
      let e = `${Xe(c.p)}  ${pe(c.p.n)}`
      ;((t.font = `11px ${T.font}`), (t.fillStyle = T.ink2))
      let n = t.measureText(e).width,
        r = _(c.x + c.w / 2 - n / 2, 6, I - n - 6)
      t.fillText(e, r, 8)
    }
  }
  let X = (e) => [L + e.sx, R + e.sy],
    ot = (e, t, n, r, i) => {
      let a = 1 - i
      return [
        a * a * a * e[0] + 3 * a * a * i * t[0] + 3 * a * i * i * n[0] + i * i * i * r[0],
        a * a * a * e[1] + 3 * a * a * i * t[1] + 3 * a * i * i * n[1] + i * i * i * r[1]
      ]
    },
    st = (e, t, n, r) => [
      (1 - r) ** 2 * e[0] + 2 * (1 - r) * r * t[0] + r * r * n[0],
      (1 - r) ** 2 * e[1] + 2 * (1 - r) * r * t[1] + r * r * n[1]
    ]
  function ct(e, t, n) {
    ;((e.lit = t + h), Me.push({ p: e, t0: t, big: n }))
    let [r, i] = X(e)
    ;(Le(r, i, n ? 1 : 0.45, Y(e.fam), t), lt(e, t))
  }
  function lt(e, t) {
    let n = O[e.face]
    if (n && e.node) {
      let r = n.list.indexOf(e)
      ;((n.cur = e), (n.i = r >= 0 ? r : n.i), (n.t0 = t), (n.hit = !0), (n.until = t + ne))
    }
    for (let t of k) t.p === e && (t.kick = 0.55)
    de?.(e.id)
  }
  function ut(e, t) {
    let r = t.hist
    if (!(r.length < 2)) {
      e.lineCap = `round`
      for (let i = 1; i < r.length; i++) {
        let a = i / r.length
        ;((e.strokeStyle = n(t.col, a ** 2.2 * (T.dark ? 0.8 : 0.9))),
          (e.lineWidth = Math.max(0.35, r[i][2] * 1.9 * a ** 1.8)),
          e.beginPath(),
          e.moveTo(r[i - 1][0], r[i - 1][1]),
          e.lineTo(r[i][0], r[i][1]),
          e.stroke())
      }
    }
  }
  function dt(e, t, r, i, a, o) {
    ut(e, t)
    let s = 1.6 * a,
      c = t.hist,
      l = c.length > 2 ? c[c.length - 3] : [r - 1, i],
      u = r - l[0],
      d = i - l[1],
      f = _((Math.hypot(u, d) || 1) / 6, 1, 7),
      p = T.dark ? v(t.col, y, 0.7) : v(t.col, T.inkRGB, 0.2)
    ;(e.save(), e.translate(r, i), e.rotate(Math.atan2(d, u)))
    let m = e.createRadialGradient(0, 0, 0, 0, 0, s * 3)
    if (
      (m.addColorStop(0, n(t.col, T.dark ? 0.38 : 0.3)),
      m.addColorStop(1, n(t.col, 0)),
      (e.fillStyle = m),
      e.beginPath(),
      e.ellipse(-s * f * 0.8, 0, s * 3 * f * 0.7, s * 1.65, 0, 0, 6.283),
      e.fill(),
      (e.fillStyle = n(p, 1)),
      e.beginPath(),
      e.ellipse(-s * (f - 1) * 0.5, 0, s * (f * 0.9 + 0.4), s * 0.62, 0, 0, 6.283),
      e.fill(),
      e.restore(),
      o > 0.35 && o < 0.98 && c.length > 3)
    ) {
      let [a, o] = c[c.length - 4],
        l = r - a,
        u = i - o,
        d = Math.hypot(l, u) || 1
      ;((e.strokeStyle = n(t.col, T.dark ? 0.22 : 0.28)), (e.lineWidth = 1))
      for (let t of [-1, 1]) {
        let n = (-u / d) * t * s * 2.4,
          a = (l / d) * t * s * 2.4
        ;(e.beginPath(),
          e.moveTo(r + n - l * 2.2, i + a - u * 2.2),
          e.lineTo(r + n * 0.5, i + a * 0.5),
          e.stroke())
      }
    }
  }
  function ft(e, t, n) {
    let r = n - t.t0
    if (t.stage === 0) {
      let i = t.route[0],
        a = X(i),
        o = _(r / d, 0, 1),
        s = oe(o),
        [c, l] = ot(t.from, [t.from[0] + 170, t.from[1] + 90], [a[0] - 60, a[1] - 260], a, s),
        u = o < 0.22 ? 1 + 2.2 * g(o / 0.22) : 3.2 - (3.2 - 0.8 * i.g) * ((o - 0.22) / 0.78) ** 1.3
      return (
        t.hist.push([c, l, u]),
        t.hist.length > 30 && t.hist.shift(),
        dt(e, t, c, l, u, o),
        o >= 1 && (ct(i, n, !0), (t.stage = 1), (t.t0 = n), (t.hist = []), (t.hop = 1)),
        !0
      )
    }
    if (t.hop >= t.route.length) {
      if (!t.to)
        return (t.done?.(), (t.done = void 0), t.hist.length ? (t.hist.shift(), ut(e, t), !0) : !1)
      if (r < p) return (t.hist.length && t.hist.shift(), ut(e, t), !0)
      let i = t.route[t.route.length - 1],
        a = X(i),
        o = t.to,
        s = _((r - p) / m, 0, 1),
        c = g(s),
        [l, u] = ot(a, [a[0] + 40, a[1] - 160], [o[0] - 120, o[1] - 60], o, c),
        d = 0.6 + 1.6 * Math.sin(Math.PI * s * 0.8)
      return (
        t.hist.push([l, u, d]),
        t.hist.length > 26 && t.hist.shift(),
        dt(e, t, l, u, d, s),
        s >= 1 &&
          (t.done?.(),
          (t.done = void 0),
          (t.to = null),
          (t.hist = []),
          Le(o[0], o[1], 0.85, t.col, n),
          Re.push({
            x: o[0],
            y: o[1],
            t0: n,
            col: Y(Ie[Math.floor(Math.random() * Ie.length)])
          })),
        !0
      )
    }
    let i = t.route[t.hop - 1],
      a = t.route[t.hop]
    if (r < p) return (t.hist.length && t.hist.shift(), ut(e, t), !0)
    let o = _((r - p) / f, 0, 1),
      s = se(o),
      [c, l] = Je(i, a),
      [u, h] = st(X(i), [L + c, R + l], X(a), s)
    return (
      t.hist.push([u, h, 0.55]),
      t.hist.length > 18 && t.hist.shift(),
      (t.col = v(Y(i.fam), Y(a.fam), s)),
      dt(e, t, u, h, 0.6, 1),
      o >= 1 && (ct(a, n, !1), Ne.push({ a: i, b: a, t0: n, col: Y(a.fam) }), t.hop++, (t.t0 = n)),
      !0
    )
  }
  function pt(e) {
    let t = he
    if ((t.setTransform(F, 0, 0, F, 0, 0), t.clearRect(0, 0, xe, Se), !S))
      for (let r of be) {
        let [i, a, o] = qe(r.x, r.y),
          s =
            (0.65 + 0.35 * Math.sin((e / 1e3) * r.sp * 0.45 + r.ph)) * (0.25 + (0.3 * (o + 1)) / 2)
        s < 0.05 ||
          i < 0 ||
          i > N ||
          a < 0 ||
          a > P ||
          ((t.fillStyle = n(T.dark ? v(r.col, y, 0.4) : r.col, s)),
          t.fillRect(L + i - 1, R + a - 1, 2, 2))
      }
    if (!S)
      for (let [r, i] of ve) {
        let [a, o] = Je(r, i),
          s = v(Y(r.fam), Y(i.fam), 0.5)
        for (let c = 0; c < 2; c++) {
          let l = (e / 2600 + c / 2 + (Math.abs(r.x * 7) % 1)) % 1,
            [u, d] = st([r.sx, r.sy], [a, o], [i.sx, i.sy], l)
          ;((t.fillStyle = n(s, 0.75 * Math.sin(Math.PI * l))),
            t.beginPath(),
            t.arc(L + u, R + d, 1.4, 0, 6.283),
            t.fill())
        }
      }
    for (let r = Ne.length - 1; r >= 0; r--) {
      let i = Ne[r],
        a = (e - i.t0) / h
      if (a >= 1) {
        Ne.splice(r, 1)
        continue
      }
      let [o, s] = Je(i.a, i.b),
        c = X(i.a),
        l = X(i.b),
        u = [L + o, R + s],
        d = 1 - a
      if (
        ((t.strokeStyle = n(i.col, 0.55 * d)),
        (t.lineWidth = 1.4),
        t.beginPath(),
        t.moveTo(c[0], c[1]),
        t.quadraticCurveTo(u[0], u[1], l[0], l[1]),
        t.stroke(),
        !S)
      )
        for (let r = 0; r < 4; r++) {
          let [a, o] = st(c, u, l, ((e - i.t0) / 1400 + r / 4) % 1)
          ;((t.fillStyle = n(i.col, d * 0.9)), t.beginPath(), t.arc(a, o, 1.7, 0, 6.283), t.fill())
        }
    }
    for (let r = Me.length - 1; r >= 0; r--) {
      let i = Me[r],
        a = (e - i.t0) / (i.big ? 1100 : 800)
      if (a >= 1) {
        Me.splice(r, 1)
        continue
      }
      let [o, s] = X(i.p),
        c = Y(i.p.fam)
      for (let e of i.big ? [0, 0.18] : [0]) {
        let r = _((a - e) / (1 - e), 0, 1)
        if (!r) continue
        let l = (i.big ? 52 : 28) * g(r) * i.p.g,
          u = e ? Y(Ie[(i.p.face * 3 + 2) % Ie.length]) : c
        ;((t.strokeStyle = n(u, (1 - r) * 0.85)),
          (t.lineWidth = (i.big ? 2 : 1.3) * (1 - r * 0.6)),
          t.beginPath(),
          t.ellipse(o, s, l, l * V, 0, 0, 6.283),
          t.stroke())
      }
    }
    for (let r = Fe.length - 1; r >= 0; r--) {
      let i = Fe[r],
        a = (e - i.t0) / 260
      if (a >= 1) {
        Fe.splice(r, 1)
        continue
      }
      let o = i.r * (0.6 + 0.6 * g(a)),
        s = t.createRadialGradient(i.x, i.y, 0, i.x, i.y, o)
      ;(s.addColorStop(0, n(T.dark ? y : T.hotRGB, (1 - a) * (T.dark ? 0.95 : 0.55))),
        s.addColorStop(0.35, n(T.dark ? v(T.hotRGB, y, 0.5) : T.hotRGB, (1 - a) * 0.35)),
        s.addColorStop(1, n(T.hotRGB, 0)),
        (t.fillStyle = s),
        t.beginPath(),
        t.arc(i.x, i.y, o, 0, 6.283),
        t.fill())
    }
    t.lineCap = `round`
    for (let r = Pe.length - 1; r >= 0; r--) {
      let i = Pe[r],
        a = (e - i.t0) / i.life
      if (a >= 1) {
        Pe.splice(r, 1)
        continue
      }
      let o = (e - i.t0) / 1e3,
        s = Math.exp(-i.drag * o),
        c = (1 - s) / i.drag,
        l = i.x + i.vx * c,
        u = i.y + i.vy * c + 46 * o * o,
        d = i.vx * s,
        f = i.vy * s + 92 * o,
        p = 0.028,
        m = T.dark ? v(i.col, y, 0.25 * (1 - a)) : i.col,
        h = (1 - a) ** 1.3
      if (i.glint && a > 0.55) {
        let r = 0.5 + 0.5 * Math.sin(e / 45 + i.t0)
        ;((t.fillStyle = n(m, h * r)), t.fillRect(l - 1, u - 1, 2, 2))
        continue
      }
      ;((t.strokeStyle = n(m, h * 0.95)),
        (t.lineWidth = 1.5 * (1 - a * 0.5)),
        t.beginPath(),
        t.moveTo(l - d * p, u - f * p),
        t.lineTo(l, u),
        t.stroke())
    }
    for (let r = Re.length - 1; r >= 0; r--) {
      let i = Re[r],
        a = (e - i.t0) / 900
      if (a >= 1) {
        Re.splice(r, 1)
        continue
      }
      let o = 34 * g(a)
      ;((t.strokeStyle = n(i.col, (1 - a) * 0.8)),
        (t.lineWidth = 1.4),
        t.beginPath(),
        t.arc(i.x, i.y, o, 0, 6.283),
        t.stroke())
    }
    for (let n = je.length - 1; n >= 0; n--) ft(t, je[n], e) || je.splice(n, 1)
    G && mt(t, G)
  }
  function mt(e, t) {
    let r = D[t.face],
      i = Xe(t),
      a = `${pe(t.n)} · ${w(r.name)} / ${w(t.groupName)}`
    e.font = `600 12px ${T.font}`
    let o = e.measureText(i).width
    e.font = `11px ${T.font}`
    let s = e.measureText(a).width,
      c = Math.max(o, s) + 16,
      [l, u] = X(t),
      d = _(l + 12, 4, xe - c - 4),
      f = _(u - 40 - 10, 4, Se - 40 - 4)
    ;((e.fillStyle = n(T.dark ? [25, 24, 22] : [251, 250, 247], 0.96)),
      (e.strokeStyle = n(T.inkRGB, 0.16)),
      (e.lineWidth = 1),
      e.beginPath(),
      e.roundRect(d, f, c, 40, 6),
      e.fill(),
      e.stroke(),
      (e.textBaseline = `alphabetic`),
      (e.fillStyle = T.ink),
      (e.font = `600 12px ${T.font}`),
      e.fillText(i, d + 8, f + 17),
      (e.fillStyle = T.ink4),
      (e.font = `11px ${T.font}`),
      e.fillText(a, d + 8, f + 32))
  }
  let ht = () =>
      je.length > 0 ||
      Me.length > 0 ||
      Ne.length > 0 ||
      Pe.length > 0 ||
      Re.length > 0 ||
      Fe.length > 0,
    Z = () => De && !document.hidden && !Ee && !S
  function gt(e) {
    ;((Oe = 0),
      !Ae &&
        Z() &&
        ((Oe = requestAnimationFrame(gt)),
        !(e - ke < 15) &&
          (!S && !Ee && !q && (Te += (Math.min(50, e - ke) / 1e3) * ((2 * Math.PI) / u)),
          (ke = e),
          Ye(e),
          pt(e),
          at(e))))
  }
  function Q() {
    !Oe && !Ae && Z() && ((ke = performance.now()), (Oe = requestAnimationFrame(gt)))
  }
  function $() {
    let e = performance.now()
    ;(Ye(e), pt(e), at(e))
  }
  function _t() {
    ;((F = Math.min(2, window.devicePixelRatio || 1)),
      (N = b.clientWidth),
      (P = b.clientHeight),
      (xe = x.clientWidth),
      (Se = x.clientHeight),
      (b.width = Math.round(N * F)),
      (b.height = Math.round(P * F)),
      (x.width = Math.round(xe * F)),
      (x.height = Math.round(Se * F)),
      C &&
        ((I = C.clientWidth),
        (Ce = C.clientHeight),
        (C.width = Math.round(I * F)),
        (C.height = Math.round(Ce * F))))
    let e = b.getBoundingClientRect(),
      t = x.getBoundingClientRect()
    ;((L = e.left - t.left),
      (R = e.top - t.top),
      et(),
      rt(),
      Ke(),
      (!j || Math.abs(M - _(H * F * 1.15, 360, 900)) > 120) && We())
  }
  let vt = (e, t) => {
      let n = null,
        r = 14
      for (let i of _e) {
        let a = Math.hypot(i.sx - e, i.sy - t)
        a < r && ((r = a), (n = i))
      }
      return n
    },
    yt = (e, t) => O.findIndex((n) => e >= n.x && e <= n.x + n.w && t >= n.y && t <= n.y + n.h),
    bt = (e) => {
      let t = b.getBoundingClientRect()
      return [e.clientX - t.left, e.clientY - t.top]
    },
    xt = null,
    St = (e) => {
      let [t, n] = bt(e)
      if (q) {
        if (q.pan) {
          panX = q.panX + t - q.x
          panY = q.panY + n - q.y
        } else {
          Te = q.theta + ((t - q.x) / Math.max(200, N)) * 3
          tilt = Math.max(-0.3, Math.min(0.3, q.tilt + (n - q.y) * 0.002))
        }
        Z() ? Q() : $()
        return
      }
      let r = yt(t, n),
        i = r >= 0 ? null : vt(t, n)
      ;(r !== A && (A >= 0 && (O[A].t0 = performance.now() - te * 0.5), (A = r)),
        (b.style.cursor = r >= 0 || i ? `pointer` : `grab`),
        i !== G && ((G = i), Z() ? Q() : $()))
    },
    Ct = (e) => {
      if (!e.isPrimary || e.button !== 0) return
      let [t, n] = bt(e)
      ;((xt = { x: t, y: n }),
        yt(t, n) < 0 &&
          ((q = { x: t, y: n, theta: Te, tilt, pan: panMode || e.shiftKey, panX, panY }),
          b.setPointerCapture(e.pointerId)))
    },
    wt = (e) => {
      let [t, n] = bt(e),
        r = xt ? Math.hypot(t - xt.x, n - xt.y) : 99
      if (((q = null), (xt = null), r < 5)) {
        let e = yt(t, n),
          r = e >= 0 ? O[e].cur : vt(t, n)
        ;((K = r ? (K === r.id ? null : r.id) : null), le?.(K && r ? At(r) : null), Z() ? Q() : $())
      }
    },
    Tt = () => {
      ;((A = -1), G && ((G = null), Z() || $()))
    },
    Et = (e) => {
      let t = C.getBoundingClientRect(),
        n = e.clientX - t.left
      return k.findIndex((e) => n >= e.x - 2 && n <= e.x + e.w + 2)
    },
    Dt = (e) => {
      let t = Et(e)
      t !== ye && ((ye = t), (C.style.cursor = t >= 0 ? `pointer` : ``), Z() || $())
    },
    Ot = () => {
      ;((ye = -1), Z() || $())
    },
    kt = (e) => {
      let t = k[Et(e)]
      t && ((K = K === t.p.id ? null : t.p.id), le?.(K ? At(t.p) : null), Z() || $())
    },
    At = (e) => ({
      ...e.node,
      face: D[e.face].key,
      faceName: D[e.face].name,
      groupName: e.groupName
    })
  const cancelPointer = () => {
    q = null
    xt = null
  }
  const wheel = (event) => {
    if (!event.ctrlKey && !event.metaKey) return
    event.preventDefault()
    cameraZoom = _(cameraZoom * Math.exp(-event.deltaY * 0.003), 0.25, 3)
    $()
    b.dispatchEvent(new CustomEvent('spherezoom', { detail: cameraZoom }))
  }
  return (
    b.addEventListener('pointercancel', cancelPointer),
    b.addEventListener('lostpointercapture', cancelPointer),
    b.addEventListener('wheel', wheel, { passive: false }),
    b.addEventListener(`pointermove`, St),
    b.addEventListener(`pointerdown`, Ct),
    b.addEventListener(`pointerup`, wt),
    b.addEventListener(`pointerleave`, Tt),
    (b.style.cursor = `grab`),
    C?.addEventListener(`pointermove`, Dt),
    C?.addEventListener(`pointerleave`, Ot),
    C?.addEventListener(`pointerup`, kt),
    Ve(ce),
    _t(),
    $(),
    Q(),
    {
      setZoom(value) {
        cameraZoom = _(value, 0.25, 3)
        $()
      },
      setPanMode(value) {
        panMode = value
      },
      rotate(dx, dy = 0) {
        Te += dx
        tilt = _(tilt + dy, -0.3, 0.3)
        $()
      },
      reset() {
        cameraZoom = 1
        panX = 0
        panY = 0
        tilt = 0
        Te = -0.4
        $()
      },
      setReduced(value) {
        S = value
        cancelAnimationFrame(Oe)
        Oe = 0
        $()
        Q()
      },
      setVisible(e) {
        ;((De = e), e && Q())
      },
      setPaused(e) {
        ;((Ee = e), e ? Z() || $() : Q())
      },
      select(e) {
        ;((K = e), Z() || $())
      },
      arrive(e, t, n) {
        let r = new Set(),
          i = [],
          a = E.get(e[0] ?? ``) ?? (e[0]?.startsWith(`s:`) ? E.get(e[1] ?? ``) : void 0)
        for (let t of [
          a,
          ...e
            .filter((e) => e.startsWith(`e:`) || e.startsWith(`p:`) || e.startsWith(`c:`))
            .map((e) => E.get(e))
        ])
          t && !r.has(t) && (r.add(t), i.push(t))
        if (!i.length) {
          n?.()
          return
        }
        let o = performance.now()
        if (S || !t || !Z()) {
          n?.()
          for (let e of i) ((e.lit = o + h), lt(e, o))
          for (let e = 1; e < i.length; e++)
            Ne.push({ a: i[e - 1], b: i[e], t0: o, col: Y(i[e].fam) })
          Z() ? Q() : $()
          return
        }
        let s = x.getBoundingClientRect(),
          c = ue?.(),
          l = c ? [c.x - s.left, c.y - s.top] : null
        for (let e of je) (e.done?.(), (e.done = void 0))
        ;(je.push({
          from: [t.x - s.left, t.y - s.top],
          route: i,
          t0: o,
          stage: 0,
          hop: 0,
          hist: [],
          col: Y(i[0].fam),
          to: l,
          done: n
        }),
          Q())
      },
      refreshTheme() {
        ;((T = t()), We(), $())
      },
      resize() {
        ;(_t(), $())
      },
      update(e) {
        ;(Ve(e), $())
      },
      destroy() {
        b.removeEventListener('pointercancel', cancelPointer)
        b.removeEventListener('lostpointercapture', cancelPointer)
        b.removeEventListener('wheel', wheel)
        ;((Ae = !0),
          cancelAnimationFrame(Oe),
          b.removeEventListener(`pointermove`, St),
          b.removeEventListener(`pointerdown`, Ct),
          b.removeEventListener(`pointerup`, wt),
          b.removeEventListener(`pointerleave`, Tt),
          C?.removeEventListener(`pointermove`, Dt),
          C?.removeEventListener(`pointerleave`, Ot),
          C?.removeEventListener(`pointerup`, kt))
      }
    }
  )
}
export { b as createSphere }
