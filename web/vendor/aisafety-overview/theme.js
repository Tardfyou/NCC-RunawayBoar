/*! Theme conversion and family palette adapted from AISafetyHot deployed shared-C2FHxK-C.js. See NOTICE.md. */
var hr = {
  dark: {
    attack: [224, 128, 95],
    agent: [232, 160, 98],
    defense: [98, 194, 162],
    alignment: [165, 152, 232],
    eval: [114, 170, 220],
    incident: [220, 174, 85],
    governance: [220, 128, 168],
    tools: [162, 200, 110],
    opinion: [189, 184, 174],
    ainews: [133, 129, 122],
    company: [232, 230, 225]
  },
  light: {
    attack: [181, 74, 44],
    agent: [180, 98, 31],
    defense: [154, 111, 57],
    alignment: [90, 75, 176],
    eval: [44, 103, 155],
    incident: [147, 100, 12],
    governance: [163, 61, 110],
    tools: [161, 123, 68],
    opinion: [107, 103, 95],
    ainews: [141, 138, 132],
    company: [20, 20, 18]
  }
}
const _r = (e, t) => `rgba(${e[0]},${e[1]},${e[2]},${t})`
const Q = typeof document > `u` ? null : document.createElement(`canvas`).getContext(`2d`)
function $(e, t) {
  if (!Q || !e) return t
  ;((Q.fillStyle = `#000`), (Q.fillStyle = e))
  let n = String(Q.fillStyle)
  if (n.startsWith(`#`))
    return [parseInt(n.slice(1, 3), 16), parseInt(n.slice(3, 5), 16), parseInt(n.slice(5, 7), 16)]
  let r = n.match(/[\d.]+/g)
  return r && r.length >= 3 ? [Number(r[0]), Number(r[1]), Number(r[2])] : t
}
function vr() {
  let e = getComputedStyle(document.documentElement),
    t = (t) => e.getPropertyValue(t).trim(),
    n = $(getComputedStyle(document.body).backgroundColor, [245, 244, 240]),
    r = n[0] * 0.3 + n[1] * 0.59 + n[2] * 0.11 < 110,
    i = t(`--ink`) || (r ? `#e8e6e1` : `#141412`),
    a = t(`--hot`) || (r ? `#d97c6a` : `#a33a2b`),
    o = t(`--ink-3`) || i,
    s = t(`--ink-4`) || i
  return {
    dark: r,
    bg: _r(n, 1),
    ink: i,
    ink2: t(`--ink-2`) || i,
    ink3: o,
    ink4: s,
    hot: a,
    inkRGB: $(i, [20, 20, 18]),
    ink3RGB: $(o, [85, 84, 79]),
    ink4RGB: $(s, [99, 98, 93]),
    hotRGB: $(a, [163, 58, 43]),
    font: getComputedStyle(document.body).fontFamily || `system-ui, sans-serif`,
    fam: hr[r ? `dark` : `light`]
  }
}
export { vr as readTheme, _r as rgba }
