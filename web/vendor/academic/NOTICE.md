Tardfyou / academic — liquid glass interaction

Source repository: https://github.com/Tardfyou/academic
Source commit: 2aa6c68441ee8f6025e83693447d68f0d75ca631
Files: studio/lens.js, studio/lens.css, studio/motion.js, studio/motion.css
Retrieved: 2026-10-21

The liquid-rim perimeter geometry, Gaussian meniscus, spring integration, pressure
feedback and local reflection are adapted from the user's specified academic site.
The source repository does not declare a standalone license for this code. This
migration was explicitly requested by the user; no MIT license is assigned here.

Adaptations: React lifecycle cleanup, paused/hidden/coarse-pointer gating, theme
selectors, bounded inward deformation and local component targets. Foreground
content and hit boxes do not move. The separate bitmap/Snell refraction filter is
not included; the report retains its existing CSP and offline behavior.

`sliding-glass.js` additionally migrates the sliding navigation capsule from `studio/motion.js`: retargetable position/shape springs (430/33), strain (300/24), pressure (420/27), conserved area and trailing reflection. Adapted to buttons and ARIA selection state with explicit listener/observer cleanup. Small native inputs use glass wrappers; their text and hit areas remain fixed.
