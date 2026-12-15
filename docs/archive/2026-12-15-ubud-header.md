# Bali header review · 2026-12-15

Selected proposal A, Ubud Morning. The heading and route sit on the shaded left edge. The phone crop keeps the sun and terraces visible. The palm and terrace mark identifies Bali in the trip list, header and installer.

- Reviewed a local Bali preview at 320, 390, 768, 1024, 1366 and 1920 CSS pixels, including dark mode at 390 and 1024. Checked the date tabs, two clocks and return link.
- `npm test` passed all 234 tests. Chromium navigation, theme and palette checks passed with the standard fixtures. The palette run covered 24 scenarios with `baselineCompared: false`.
- The PWA check passed for both trips, including offline cover and icon decoding after clearing the HTTP cache. Physical device installation and deployment were outside this review.
