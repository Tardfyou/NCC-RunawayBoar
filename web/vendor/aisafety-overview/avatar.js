/*! AISafetyHot avatar-CU4CMlWf.js; see NOTICE.md. */
function e(e) {
  let t = e.replace(/^(X |公众号 )?@?/, ``),
    n = 2166136261
  for (let e = 0; e < t.length; e++) n = Math.imul(n ^ t.charCodeAt(e), 16777619)
  let r = (n >>> 0) % 360
  return { h1: r, h2: (r + 40 + ((n >>> 9) % 80)) % 360, letter: [...t][0]?.toUpperCase() ?? `·` }
}
export { e as t }
