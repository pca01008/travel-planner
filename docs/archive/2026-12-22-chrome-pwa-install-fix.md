# Mobile Chrome PWA install fix · 2026-12-22

## Symptom

Android Chrome offered only a browser shortcut (`설치: 이 앱을 설치할 수 없습니다.`) on deployed trip subpaths (`/us-west-2027/`, `/bali-2027/`), while Samsung Internet, iOS Safari, and `/daylight/` installed normally.

## Findings and fixes

1. **Corrupted `networkFirst` headers on gzip responses (PR #28, commit `92eaefb`)**
   - GitHub Pages serves text/HTML/JSON with `Content-Encoding: gzip` and compressed `Content-Length`.
   - `src/pwa/sw.template.js` reconstructed `new Response(await response.arrayBuffer(), { status, statusText, headers: response.headers })`, copying stale `content-encoding: gzip` and compressed `content-length` onto decompressed bytes and caching the corrupted response.
   - Because `sw.js` called `self.clients.claim()` on activation, mobile Chrome's installability fetch hit the corrupted cached `manifest.webmanifest` and fell back to a shortcut.
   - Fix: strip `content-encoding` and `content-length` from cloned headers before constructing synthetic `Response` objects; bump `swVersion` (`us-west-2027` `v7`, `bali-2027` `v4`); add gzip regression tests in `tests/pwa.test.mjs` and `scripts/check-pwa-browser.mjs`.
   - Physical Android Chrome verification: `us-west-2027` installed cleanly after deploy.
2. **Home-screen label normalization (PR #29, commit `5452535`)**
   - Shortened `manifest.name`, `short_name`, and `appleTitle` to `미국 서부 2027` and `발리 신혼여행` to avoid iOS SpringBoard stripping spaces from overly wide labels and to align Android/iOS names.
3. **Bali-only residual install failure (PR #30, commit `d477907`)**
   - Unlike `us-west-2027` and `daylight`, `src/trips/bali-2027/icons/icon-512.png` was an untouched external raster (no `sRGB`/`gAMA`/`pHYs` chunks, 7 split `IDAT` chunks, PNG filter `2`) because `scripts/generate-icons.ps1` only resized 180px and 192px.
   - Fix: losslessly re-encoded `icon-512.png` to standard 8-bit RGBA sRGB single-`IDAT` PNG (0 pixel diffs) and bumped `bali-2027` `iconVersion` (`ubud2`) and `swVersion` (`v5`).
   - Physical Android Chrome verification: `bali-2027` installed cleanly after deploy. (Without USB `chrome://inspect` logs from the device, PNG format normalization and fresh cache/icon URL invalidation were eliminated together.)

## Prevention guardrails

- `scripts/generate-icons.ps1` now normalizes `icon-512.png` alongside 180px/192px outputs for raster-master trips.
- `tests/pwa.test.mjs` enforces 8-bit RGB/RGBA `sRGB` single-`IDAT` PNG structure for all registered trip icons and compact home-screen label widths (`<= 16` weighted units).
- `docs/PROJECT_GUIDE.md`, `docs/OPERATIONS.md`, and `docs/USER_GUIDE.md` document the SW header invariant, icon/name rules, real-device mobile Chrome check, and troubleshooting steps.
