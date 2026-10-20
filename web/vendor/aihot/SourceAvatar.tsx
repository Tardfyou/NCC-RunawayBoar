// AIHOT SourceAvatar (MIT): keep the offline initial and name-derived color path.
function sourceInitial(name: string): string {
  const s = name.replace(/^[^\p{L}\p{N}]+/u, '')
  return (s[0] ?? 'A').toUpperCase()
}
export function SourceAvatar({ name, size = 18 }: { name: string; size?: number }) {
  let h = 0
  for (const ch of name) h = (h * 31 + ch.charCodeAt(0)) % 360
  return (
    <span
      aria-hidden="true"
      className="source-avatar"
      style={{
        width: size,
        height: size,
        fontSize: Math.max(9, Math.round(size * 0.5)),
        background: `oklch(0.6 0.07 ${h})`
      }}
    >
      {sourceInitial(name)}
    </span>
  )
}
