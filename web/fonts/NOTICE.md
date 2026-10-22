# Embedded interface and display fonts

`inter-latin-variable.woff2` is a Latin subset of Inter (optical size and weight
axes), Copyright 2020 The Inter Project Authors. `noto-display-variable.woff2`
is a subset of Noto Sans SC (weight axis), Copyright 2014–2021 Adobe, with
Reserved Font Name “Source”. Both are distributed under SIL OFL 1.1; the complete
copyright and license texts are adjacent to this file and embedded in exported
reports. Neither font is sold separately.

These subsets use the derivative family names “Tianpeng UI” and “Tianpeng Display”.
Original attribution and license records remain inside each font. Source URLs,
versions, original and subset SHA-256 digests, byte sizes and retained Unicode
codepoints are recorded in `sources.json`.

The Latin subset includes ASCII, Latin-1/Extended-A and selected typographic
punctuation. The Chinese subset contains the static Chinese display copy in
`Home.tsx` and the product/team names. It is used only for the homepage headings
and brand; arbitrary report content uses the existing system Chinese fonts.
Unsupported characters fall back normally.

Subsets were produced with Python fontTools `subset.Subsetter`, WOFF2/Brotli,
all OpenType layout features, names and name languages retained. Only the family,
style, unique ID, full name, PostScript and typographic family names were renamed.
The original variable axes are preserved. Normal UI builds read the checked-in
WOFF2 files and require neither Python nor font downloads.

The build embeds these fonts as `data:font/woff2` URLs in the hashed stylesheet.
CSP allows only `data:` for fonts; no font CDN or additional script/image origin
is permitted. The title highlight changes background position only, preserving
glyph metrics; pause, reduced motion and contrast fallbacks remain available.
