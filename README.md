# Travel Planner (Multi-Trip)

A single-source shared travel web app publishing multiple independent trips from one repository:
- **US West 2027** (`us-west-2027/`, schema 6, KRW/USD): Las Vegas and Los Angeles, January 21–31, 2027.
- **Bali 2027** (`bali-2027/`, schema 7, KRW/IDR): June 20–27, 2027, including the overnight flight back to Incheon.

The root page (`index.html`) serves a lightweight trip selector hub. Each trip has its own itinerary, PREP checklist, dual-currency ledger, photos, color palette, and standalone PWA installation. Viewers need no login; designated editors can make changes.

Work now focuses on the existing app. Further Daylight development and production migration are on hold. See the [refinement plan](docs/LEGACY_UI_REFINEMENT_PLAN.md) and [implementation and validation record](docs/archive/2026-10-24-legacy-ui-refinement.md).

## Start here

| Task | Open |
| --- | --- |
| Use the app | [Traveler guide](docs/USER_GUIDE.md) · [Ledger and currencies](docs/USER_GUIDE.md#ledger) · [Trip data](docs/USER_GUIDE.md#planning-policy) |
| Change the app | [Source map](docs/PROJECT_GUIDE.md#source-modules) · [Directory guide](docs/DIRECTORY_PLAN.md) |
| Build and publish | [Local setup](#getting-started) · [Validation](docs/OPERATIONS.md#validation) · [Deployment](docs/OPERATIONS.md#deployment) |
| Check Supabase security | [Auth settings and credential checks](docs/OPERATIONS.md#repository-security) · [Permission upgrades](docs/OPERATIONS.md#updates) |
| Review work | [Reference index](#reference-index) · [Dated records](docs/archive/2026-12-19-project-review.md) · [Validation TODO](docs/VALIDATION_TODO.md) |

Edit `src/`. The build generates the hub and trip directories. Use `work/` for local checks and `work/logs/` for logs. See [maintenance](docs/OPERATIONS.md#maintenance).

## Getting started

Travelers use the deployed HTTPS URL. Viewing needs no login; editing requires a designated account. See the [user guide](docs/USER_GUIDE.md).

For development, Node.js 24 matches unit-test CI; the package minimum is Node.js 22.

```sh
npm ci
npm run build
npm test
```

Browser checks:

```sh
npx playwright install chromium
npm run test:browser
```

See [validation procedures](docs/OPERATIONS.md#validation) for coverage and individual commands. Local `index.html` can preview the screen; PWA installation/service workers require HTTPS or localhost.

## Setup and deployment

Follow [initial setup](docs/OPERATIONS.md#setup), [server updates](docs/OPERATIONS.md#updates), or [new-trip reuse](docs/OPERATIONS.md#new-trip). Validated `main` commits publish through GitHub Actions; see [deployment](docs/OPERATIONS.md#deployment). `docs/` is excluded from Pages builds.

Save current trip changes in the app. Editing configuration defaults does not replace an existing shared itinerary. Keep confirmed plans, PREP, and actual expenses in the app; research, alternatives, and booking evidence belong in `planning`. See the [data policy](docs/USER_GUIDE.md#planning-policy).

Public keys belong in browser configuration. Never commit passwords, service-role keys, or invocation tokens.

## Architecture and storage

```text
App code: local files → GitHub → GitHub Pages → browser
Trip data: browser ↔ Supabase Database / Auth / Storage / Realtime
Unsaved drafts: IndexedDB in the current browser
```

- `src/` owns editable shared app code, hub template, per-trip palettes, and per-trip configurations. `npm run build` generates the root hub `index.html` and each trip directory (`us-west-2027/`, `bali-2027/`, etc.); commit both source and output. See the [source map](docs/PROJECT_GUIDE.md#source-modules).
- The Supabase document for the same `tripId` takes precedence over defaults.
- Git push deploys code; saving in the app updates trip data.
- SQL, Edge Functions, and external scheduled jobs require separate application or deployment.

## Main files

| File or directory | Purpose |
|---|---|
| `src/`, `scripts/build-app.mjs` | Editable shared app modules, trip registry (`src/trips/registry.mjs`), palettes, hub template, deterministic multi-trip build |
| `index.html` | Generated root trip-selector hub |
| `<slug>/index.html`, `<slug>/trip-config.js` | Generated standalone trip app and trip configuration (`us-west-2027/`, `bali-2027/`) |
| `<slug>/pwa.js`, `<slug>/sw.js`, `<slug>/manifest.webmanifest`, `<slug>/icons/` | Generated per-trip PWA installation and directory-scoped offline cache |
| `trip-config.template.js` | Schema-7 new-trip configuration template |
| `supabase_setup.sql`, `register_trip.sql` | Shared server schema and per-trip editor registration |
| `migrations/`, `supabase/` | DB changes and health function |
| `assets/`, `<slug>/assets/` | Shared UI font (`PretendardVariable-1.3.9.woff2`) and per-trip static photos/maps |
| `scripts/`, `tests/`, `.github/workflows/validate.yml` | Automated validation |
| `test.html`, `test2.html` | Header previews during and after US West travel |

## Reference index

| Task | Reference |
|---|---|
| Itinerary, timetable, PREP, ledger, draft recovery, installation, exports | [User guide](docs/USER_GUIDE.md) |
| Trip selector mini albums and presentations | [Viewing slides](docs/USER_GUIDE.md#screens-and-navigation) · [Updating slides](docs/OPERATIONS.md#trip-slides) · [Original proposal](docs/TRIP_PLAN_SLIDES.md) |
| HTML export UI and offline verification | [Implementation checklist](docs/HTML_EXPORT_UI_PARITY_PLAN.md) |
| Architecture, data, saving, permissions, SQL, source map, palette, typography | [Project guide](docs/PROJECT_GUIDE.md) · [Source map](docs/PROJECT_GUIDE.md#source-modules) · [Color roles](docs/PROJECT_GUIDE.md#color-palette) · [Typography](docs/PROJECT_GUIDE.md#typography) |
| Setup, new trips, testing, deployment, snapshot sync, DB checks | [Operations guide](docs/OPERATIONS.md) · [New trips](docs/OPERATIONS.md#new-trip) · [Multi-trip rollout](docs/MULTI_TRIP_ROLLOUT.md) · [Validation](docs/OPERATIONS.md#validation) · [Snapshot sync](docs/OPERATIONS.md#snapshot-sync) |
| Edit itinerary, PREP and ledger locally | [CLI setup](docs/OPERATIONS.md#ai-itinerary-cli) · [Commands and recovery](docs/OPERATIONS.md#trip-edit) · [Implementation plan](docs/TRIP_EDIT_CLI_PLAN.md) |
| Latest functionality, UI and test review | [2026-12-19 findings, fixes and regression checks](docs/archive/2026-12-19-project-review.md) |
| Remaining manual and environment validation items | [Validation TODO](docs/VALIDATION_TODO.md) |
| Separate research from website files | [Directory guide](docs/DIRECTORY_PLAN.md) |
| Codex Cloud setup, local handoff, and PR review | [Cloud workflow guide (Korean)](docs/CODEX_CLOUD_GUIDE.ko.md) |
| Agent rules | [AGENTS.md](AGENTS.md) |

<details>
<summary>Historical plans, earlier audits, and paused Daylight records</summary>

| Topic | Reference |
|---|---|
| December 22 travel UI decisions | [Plan](docs/archive/2026-12-22-travel-ui-plan.md) · [Interactive examples (open locally)](docs/archive/2026-12-22-version-review.html) · [Original review](docs/UI_REVIEW_CROSS_VALIDATION.md) |
| Parallel browser checks | [Plan](docs/BROWSER_CI_PARALLEL_PLAN.md) · [December 20 rollout](docs/archive/2026-12-20-browser-ci-parallel.md) |
| December 12 audit and fixes | [2026-12-12 project review](docs/archive/2026-12-12-project-review.md) |
| December 4 audit and fixes | [2026-12-04 project review](docs/archive/2026-12-04-project-review.md) |
| November 14 audit and fixes | [Project review](docs/archive/2026-11-14-project-review.md) · [Checkpoint](docs/archive/2026-11-14-review-checkpoint.md) |
| November 6 audit and fixes | [Project review](docs/archive/2026-11-06-project-review.md) · [Fixes and verification](docs/archive/2026-11-06-review-fixes.md) · [Checkpoint](docs/archive/2026-11-06-review-checkpoint.md) |
| October 28 audit and fixes | [Project review](docs/archive/2026-10-28-project-review.md) · [Fixes and verification](docs/archive/2026-10-28-review-fixes.md) · [Checkpoint](docs/archive/2026-10-28-review-checkpoint.md) |
| Earlier October audits | [2026-10-26 review](docs/archive/2026-10-26-project-review.md) · [2026-10-25 review](docs/archive/2026-10-25-comprehensive-review.md) · [2026-10-19 test review](docs/archive/2026-10-19-test-review.md) · [2026-10-18 handoff](docs/archive/2026-10-18-review-handoff.md) · [2026-10-16 review](docs/archive/2026-10-16-review.md) |
| Completed modularization and refactor plans | [Extraction plan](docs/MODULARIZATION_PLAN.md) · [Ownership refactor plan](docs/MODULARIZATION_REVIEW_PLAN.md) · [Implementation record](docs/archive/2026-10-26-modularization-implementation.md) |
| Deployed dual-currency ledger & typography | [Ledger plan](docs/LEDGER_DUAL_CURRENCY_PLAN.md) · [Implementation record](docs/archive/2026-10-24-ledger-dual-currency.md) · [Pretendard checks](docs/archive/2026-10-24-pretendard.md) |
| Historical DB health verification | [2026-10-05 verification](docs/archive/2026-10-05-db-health-verification.md) |
| UI concept & palette comparisons | [Online comparison](https://pca01008.github.io/travel-planner/ui-preview/) · [Local source](docs/ui-concepts/index.html) · [Review](docs/archive/2026-10-21-ui-concepts.md) · [Run and publish](docs/OPERATIONS.md#ui-concepts) · [Palette comparison](docs/ui-concepts/palettes-2026-10-24/index.html) · [Preview record](docs/archive/2026-10-24-color-palettes.md) |
| Paused Daylight candidate history | [Implementation plan](docs/DAYLIGHT_IMPLEMENTATION_PLAN.md) · [Candidate record](docs/archive/2026-10-23-daylight-implementation.md) · [Latest handoff](docs/archive/2026-10-22-daylight-handoff.md) · [Refined prototype](docs/ui-concepts/a.html) · [First refinement](docs/archive/2026-10-21-daylight-refinement.md) · [Usability changes](docs/archive/2026-10-22-daylight-usability.md) |
| Daylight previews and paused schema-5 links | [Side-by-side](https://pca01008.github.io/travel-planner/ui-preview/daylight-compare.html) ([record](docs/archive/2026-10-23-daylight-comparison.md)) · [Before](https://pca01008.github.io/travel-planner/ui-preview/daylight-before.html) · [After](https://pca01008.github.io/travel-planner/ui-preview/daylight-after.html) ([record](docs/archive/2026-10-23-daylight-standalone.md)) · [Main app](https://pca01008.github.io/travel-planner/us-west-2027/) · [Daylight (schema 5 only, paused)](https://pca01008.github.io/travel-planner/daylight/) ([compatibility note](docs/USER_GUIDE.md#shared-daylight)) · [Readiness](docs/archive/2026-10-23-daylight-readiness.md) ([rollout](docs/OPERATIONS.md#daylight-rollout)) |

</details>

The user guide owns usage, the project guide owns implementation details, and the operations guide owns procedures. Archived records describe observations on their stated dates; they do not certify the current production state.
