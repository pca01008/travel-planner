# Parallel browser CI rollout verification · 2026-12-20

Implementation of [BROWSER_CI_PARALLEL_PLAN.md](../BROWSER_CI_PARALLEL_PLAN.md) shipped via PR #24 (`5b8cab2bd6c3423a0072b95a3bc28d267ef77ae9`). All 22 browser checks (6 Firefox/WebKit engine pairs + 16 Chromium suites) run concurrently across three matrix groups (`engines`, `chromium-a`, `chromium-b`) on ordinary runs and require per-group verified commit-SHA outputs before `pages-build` and `deploy`.

## Candidate and production runs

| Run | Event / mode | Commit SHA | Browser wall | Total elapsed | Browser runner time | Slowest suite | Coverage / result |
| --- | --- | --- | ---: | ---: | ---: | --- | --- |
| [50582208018](https://github.com/pca01008/travel-planner/actions/runs/50582208018) | PR #24 (ordinary) | `3524fd6` (merge `9fbc0ab`) | 5m 43s | 7m 11s (`deploy` skipped) | 16m 17s | `drafts` (188.6s) | 22/22 unique, passed |
| [50582216288](https://github.com/pca01008/travel-planner/actions/runs/50582216288) | Work-branch dispatch (ordinary) | `3524fd6` | 5m 48s | 7m 11s (`deploy` skipped) | 16m 07s | `drafts` (186.9s) | 22/22 unique, passed |
| [50582887987](https://github.com/pca01008/travel-planner/actions/runs/50582887987) | Work-branch dispatch (`repeat_boundaries=true`) | `3524fd6` | 27m 25s (`full`) | 28m 32s (`deploy` skipped) | 27m 25s | — | 6 engines + 16 Chromium + 2× `inputs,drafts` (3 total passes), `Validation gate passed (full)` |
| [50582233283](https://github.com/pca01008/travel-planner/actions/runs/50582233283) | Gate probe (intentional failure) | `3524fd6` | skipped | 22s | — | — | `probe-required` rejected failed/skipped `needs`; `probe-pages-build` skipped |
| [50585703845](https://github.com/pca01008/travel-planner/actions/runs/50585703845) (attempt 1) | PR #24 after `origin/main` sync | `bac4af3` (merge `f6efbda`) | 6m 16s | 7m 00s | — | — | Transient `prep` status-text flake in `chromium-b`; `engines` & `chromium-a` finished (`fail-fast: false`), diagnostics uploaded, `required` rejected and blocked Pages |
| [50585703845](https://github.com/pca01008/travel-planner/actions/runs/50585703845) (attempt 2) | PR #24 re-run all jobs | `bac4af3` | 7m 31s | 9m 04s (`deploy` skipped) | 20m 40s | — | Passed with `upload-artifact@v4` `overwrite: true` (no 409 conflict) |
| [50587234992](https://github.com/pca01008/travel-planner/actions/runs/50587234992) | First `main` push + Pages deploy | `5b8cab2` | 6m 35s | **8m 10s** (through `deploy`) | 16m 41s | `drafts` (188.9s) | 22/22 unique, passed; `deploy` succeeded (10s) |

## Per-group breakdown on ordinary runs

| Run | `engines` (queue / setup / test / total) | `chromium-a` (queue / setup / test / total) | `chromium-b` (queue / setup / test / total) |
| --- | --- | --- | --- |
| PR #24 (`50582208018`) | 2s / 40s / 4m 08s / 4m 53s | 2s / 32s / 5m 08s / 5m 43s | 2s / 32s / 5m 06s / 5m 41s |
| Work dispatch (`50582216288`) | 2s / 35s / 4m 03s / 4m 43s | 2s / 36s / 5m 07s / 5m 48s | 2s / 31s / 5m 02s / 5m 36s |
| First `main` push (`50587234992`) | 2s / 39s / 3m 41s / 4m 24s | 3s / 33s / 5m 05s / 5m 43s | 3s / 43s / 5m 46s / 6m 34s |

- All ordinary runs stayed within the 6–8 minute browser target (5m 43s–7m 31s) and reduced first-job-to-deploy time on `main` from ~17 minutes (`4c6520b`) to **8m 10s** (`5b8cab2`).
- Each group preflighted only its required engine(s) (`firefox,webkit` for `engines`; `chromium` for `chromium-a` and `chromium-b`; all three for `full`) and recorded `browserGroup`, clean tree (`dirty: false`), and matching commit SHA in `browser-summary-<group>/westbound-ci-browser/summary.json`.
- Note: `repeat_boundaries=true` on `full` ran in 27m 25s against `timeout-minutes: 30`; keep `timeout-minutes: 30` (or increase it if suites grow further).

## Post-deployment verification

- **GitHub Pages deployment:** `environment: github-pages`, `build_type: workflow`, `status: built`, `sha: 5b8cab2bd6c3423a0072b95a3bc28d267ef77ae9`, URL `https://pca01008.github.io/travel-planner/`.
- **Live HTTP & byte parity checks:** Verified HTTP 200 and exact byte equality with committed files for `/`, `/us-west-2027/` (`index.html`, `trip-config.js`, `manifest.webmanifest`, `sw.js`), and `/bali-2027/` (`index.html`, `trip-config.js`, `manifest.webmanifest`, `sw.js`). Excluded authoring paths (`/docs/BROWSER_CI_PARALLEL_PLAN.md`, `/src/index.html`, `/scripts/browser-suites.mjs`) returned HTTP 404.
- **Live browser smoke check (`ego-browser`):**
  - Hub (`/`): rendered `Travel Planner` with links `./us-west-2027/` and `./bali-2027/`.
  - US West (`/us-west-2027/`): hydrated cleanly (`hydrating: false`, `schemaVersion: 6`, 11 tabs, 43 hydrated rows, 25 checklist items).
  - Bali (`/bali-2027/`): hydrated cleanly (`hydrating: false`, `schemaVersion: 7`, 6 tabs, 12 rows, 6 checklist items).
- **Local checks:** `npm test` passed 267/267 tests on Windows (Node 24.22.1, npm 11.19.1) before and after syncing `origin/main`.
