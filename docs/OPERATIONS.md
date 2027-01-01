# Operations Guide

Source for setup, reuse, testing, deployment, DB health, and troubleshooting. See [usage](USER_GUIDE.md) and [internals](PROJECT_GUIDE.md). Commands run from the repository root unless stated otherwise.

## Contents

- [Ledger schema 6](#ledger-schema-6)
- [Initial setup](#setup)
- [Codex Cloud setup and local handoff (Korean)](CODEX_CLOUD_GUIDE.ko.md)
- [Local CLI setup](#ai-itinerary-cli) and [trip edits](#trip-edit)
- [Updates](#updates)
- [New trips](#new-trip) · [Multi-trip rollout (Bali & repo rename)](MULTI_TRIP_ROLLOUT.md)
- [Validation](#validation)
- [Deployment](#deployment) · [Repository security](#repository-security)
- [DB health](#db-health)
- [Troubleshooting](#troubleshooting)
- [UI concepts](#ui-concepts)
- [Daylight](#daylight-rollout)
- [Backup](#maintenance) · [Snapshot sync](#snapshot-sync)

<a id="ledger-schema-6"></a>

## Ledger schema 6 deployment and recovery

1. Back up current JSON or an old-app offline copy separately. First conversion also retains localStorage `<tripId>_ledger_v5_backup`; browser storage does not replace backup. Default `*_EDITABLE_*.html`, `*_VIEW_ONLY_*.html` and `*_EXPENSES_*.csv` exports remain Git-ignored at any depth and rejected by the Pages artifact check.
2. **Apply server SQL first:** `migrations/20261024_ledger_schema_guard.sql` for existing servers, `supabase_setup.sql` for new ones. RPC retains editor/revision locking and rejects lower-schema saves. No new tables/authorization model.
3. Deploy the updated existing app and minimally compatible Daylight. Daylight remains schema 5 and rejects loading and saving schema-6 shared data; travelers on schema-6 trips use the main app. Shared data may remain old until the new app saves.
4. Check dual amounts, recovery, and old-version restore, then save. Separately verify old open tabs cannot overwrite through full/PREP saves. Distinguish real-server evidence from mocks.
5. Keep network-first PWA updating. No precache/strategy change means no worker-version bump for this change. Server protection must cover old tabs/cache; preserve drafts before refresh.

Recover through version compare/restore in the new app. Old versions convert at their own rate before saving as schema 6. Do not roll back to code unaware of new fields. Retain corrupt/future-schema copies/drafts and use compatible code or sound backups. The localStorage backup can be exported as JSON via developer tools.

Checks: `npm test`, `node scripts/check-ledger-browser.mjs`, `node scripts/check-drafts-browser.mjs`, `node scripts/check-imports-browser.mjs`, `node scripts/check-inputs-browser.mjs`, `npm run test:sql`, `npm run test:browser`. SQL needs disposable local PostgreSQL/`TRIP_SQL_TEST_URL`. `tests/ledger.test.mjs` covers calculations, conversion, corruption and RPC migration parity; `scripts/check-trip-sql.mjs` executes downgrade rejection/converted restoration. See [actual results](archive/2026-10-24-ledger-dual-currency.md).

<a id="setup"></a>

## Initial setup

1. Create/clone repositories in normal PowerShell under the user's account, never in the elevated Windows sandbox.
2. Create a Supabase project and editor Authentication account. Set [Auth access](#repository-security) for existing users only.
3. Set URL, publishable key, trip ID, and editor email in `trip-config.js`; see [reuse](#new-trip).
4. Run all of [supabase_setup.sql](../supabase_setup.sql) in SQL Editor.
5. Match trip ID/email in [register_trip.sql](../register_trip.sql), then run it. Existing IDs preserve data/editor mapping; inspect messages.
6. Verify trip row, editor mapping, bucket, and SQL errors. Empty JSON uses defaults; shared data wins after first save.
7. Complete [validation](#validation)/[deployment](#deployment), checking login/save/photos/versions/cross-browser sync/offline copies.
8. Configure [health](#db-health) separately. Setup SQL/Git push activates neither function nor schedule.

<a id="ai-itinerary-cli"></a>

## Local CLI setup and append-only itinerary command

Run `npm ci` from the checkout to install the pinned CLI dependencies. Run `npm run trip:connect` (default `us-west-2027`) or `npm run trip:connect -- --trip bali-2027` in a regular PowerShell window under the Windows user who will run the agent. Enter the designated web editor's password at the secure prompt. Setup checks login and the trip's editor role before replacing a credential.

```powershell
$requestId = [guid]::NewGuid().ToString()
npm run trip:add -- --date 2027-01-24 --start 18:00 --title '저녁 식사' --request-id $requestId
npm run trip:add -- --date 2027-01-24 --start 18:00 --title '저녁 식사' --request-id $requestId --apply
# For another registered trip (schema 7 supported):
npm run trip:add -- --trip bali-2027 --date 2027-06-23 --start 18:00 --title '저녁 식사' --request-id $requestId
```

Use the example only as a command template. Match a configured local date and clarify the zone when it could change the day. Use `--end` with `--start` for a range, `--label` for a text time, `--zone` for an explicit zone, and `--detail` for a note. Leaving out the time displays **미정**. Preview is anonymous and warns when the target day has a similar event. Run with `--apply` after the user authorizes the addition.

Each request uses one UUID. Reuse the exact UUID and fields to check or retry that request. The receipt includes the saved version number and current revision when known. Exit code 2 means the result could not be verified. Inspect the latest itinerary and [version history](USER_GUIDE.md#versions-and-restoration) before retrying, and keep the UUID if the result is uncertain. If the history has aged out, use the web editor to review the trip before treating it as a new request.

- **Reconnect** when the password changes, authentication expires, or the Windows user or computer changes. Run `npm run trip:connect` again after verifying the web login and editor role.
- **Login throttling** (HTTP 429) calls for a pause before retrying. Keep the stored credential. Complete email confirmation if requested. Contact the administrator for additional verification prompts. Neither password client provides a CAPTCHA or MFA challenge.
- **Network or access errors** require the configured Supabase project's network access. The save must run as the same Windows user who configured the credential. If PowerShell blocks the helper, check the effective execution policy and local checkout before retrying.
- **Remove local access** with `Remove-Item -LiteralPath "$env:LOCALAPPDATA\WestboundTrip\us-west-2027\editor.credential.xml"`. Keep the adjacent `requests` directory to retain retry protection after reconnecting. These records contain a starting revision and timestamp, with the UUID as the filename.

<a id="trip-edit"></a>

## Edit a published trip

Use Node 22+ and the [same editor setup](#ai-itinerary-cli). The trip must already have a saved public document. If revision is zero, the owner must first publish the intended content in the web editor. Local previews and lists read public data anonymously. Apply and status use the connected Windows editor. Applying publishes immediately. Browser drafts stay private.

```powershell
npm run trip:edit -- prep list --trip us-west-2027
$requestId = [guid]::NewGuid().ToString()
$edit = @('prep', 'update', '--id', '<id-from-list>', '--due', '2027-01-15',
          '--trip', 'us-west-2027', '--request-id', $requestId)
npm run trip:edit -- @edit
# After reviewing the authorized change, copy the returned preview ID.
npm run trip:edit -- @edit --apply --preview-id '<preview-id>'
npm run trip:edit -- status --trip us-west-2027 --request-id $requestId
```

Use `npm run trip:edit -- <area> <action> --trip <slug> ...`. For machine output use `npm run --silent trip:edit -- ... --json`. Run `--help` for option names. List before editing. Use the exact ID, never a displayed position. Use one UUID per change. Keep all arguments identical between preview and apply.

| Area | Actions and fields |
|---|---|
| All | `list` shows saved order, IDs and fields. Filter with `--query` or `--date YYYY-MM-DD` (PREP due date, itinerary date or expense date). |
| Schedule, PREP, ledger | `add`, `update --id ID`, `delete --id ID`, `move --id ID --before ID` or `--after ID`. Omitted update fields stay unchanged except for the amount rules below. |
| `schedule` | Add with `--date` and `--title`. Optional `--detail`, `--start HH:MM`, `--end HH:MM`, `--zone`, `--label` instead of clocks, `--kind auto/activity/food/transit/stay/other`. Update with `--clear-detail`, `--clear-time`, `--clear-end` or `--clear-zone` to remove values. A new start retains an existing end unless cleared. Use `move --to-date YYYY-MM-DD` to change days. Without an anchor the new day uses [time order](USER_GUIDE.md#itinerary-and-time-input). Deletion removes the entire card including links and attachment references. |
| `schedule attach-photos` | Use [`--manifest <file.json>`](#attach-photos) for one or more existing rows. The file supplies each target ID and date. |
| `prep` | Add with `--text`. Use `--due YYYY-MM-DD` or update with `--clear-due`. Use `check --id ID` or `uncheck --id ID` for [completion and grouping](USER_GUIDE.md#prep-checklist). |
| `ledger` | Add with `--name`, `--category ID`, `--date` or `--undated`, and amounts. Any amount edit replaces the whole pair. `--base` alone clears the quote, `--quote` alone calculates the base at the saved rate, both flags set manual amounts. [Currency rules](USER_GUIDE.md#ledger) apply. The JSON keys `amountKrw` and `amountUsd` mean base and quote for the displayed pair. |
| `category` | `add --name NAME`, `update --id ID` with name or `--icon`, `delete --id ID`. Deletion transfers affected expenses to the deleted category. System categories are protected. |
| `rate` | `update --value RATE` sets the base price of one quote unit for future conversions. |

A stale preview or confirmed revision conflict requires a new preview with the same request and UUID. An unchanged operation creates no version. A verified receipt reports the saved version and whether the public document advanced. On exit 2, run `status` with the same UUID and check [version history](USER_GUIDE.md#versions-and-restoration). Do not reissue the edit. If the local receipt is missing and version metadata is unavailable or expired, the outcome may remain unknown. Keep the per-trip request directory across reconnects.

For operations outside the CLI, check existing functions and APIs that preserve these safeguards. Check the authorized Windows editor connection before requesting manual login. Use the web editor via `ego-browser` for explicit browser requests or when no safe programmatic option exists.

### Attach photos

Use `schedule attach-photos` for one photo or a batch across several cards. Keep the UTF-8 JSON manifest and its images outside tracked files, e.g. in `work/photos/`. Only select images authorized for public sharing. Run `npm ci` after updating the lockfile to install the pinned Sharp encoder.

1. Run `npm run trip:edit -- schedule list --trip us-west-2027`. Copy each exact row ID and date. For Bali use `bali-2027` throughout.
2. Create `work/photos/photos.json`. Replace the example ID, date and image. Repeat an ID for multiple photos on that card. Use relative paths inside the manifest directory, with `/` for subdirectories.

```json
{
  "trip": "us-west-2027",
  "photos": [
    {
      "id": "row-from-list",
      "date": "2027-01-22",
      "file": "bryce.jpg",
      "caption": "브라이스 캐니언",
      "alt": "주황빛 돌기둥이 층층이 늘어선 협곡"
    }
  ]
}
```

3. Preview, review each target and the `added` flags, then apply the authorized change with the returned preview ID.

```powershell
$requestId = [guid]::NewGuid().ToString()
$batch = @('schedule','attach-photos','--trip','us-west-2027',
           '--manifest','work/photos/photos.json','--request-id',$requestId)
npm run trip:edit -- @batch
npm run trip:edit -- @batch --apply --preview-id '<preview-id>'
# Check a lost or unverified result without uploading again
npm run trip:edit -- status --trip us-west-2027 --request-id $requestId
```

Preview reads local still JPEG, PNG or WebP files (up to 20 MiB and 100 megapixels each). Captions and alt text are required (100 and 160 characters maximum). Preview performs no storage writes. The preview binds the revision, targets, captions, source hashes and converted bytes. Identical full-size WebP content already on the same card is skipped, preserving its caption. A batch with only duplicates creates no version.

Apply uploads metadata-stripped WebP images and thumbnails (longest side 1600 and 480 px, each at most 5 MiB). It checks the stored bytes and re-reads the revision before one versioned document save. Public objects may remain after a failed upload or conflict. For a confirmed pre-save failure, correct the cause and preview the same request again. Existing objects are reused. For an uncertain save, use only `status`. It checks the saved version, published revision and media hashes without needing the local files.

<a id="updates"></a>

## Existing-project updates

- Review SQL/migrations, target project, preserved data, execution results, especially `drop table`, `delete`, `truncate`.
- Apply current setup SQL before deploying to older structures. It preserves content but updates functions/grants/bucket policies.
- For an existing shared schema, run [20270101_trip_permissions.sql](../migrations/20270101_trip_permissions.sql) in the intended project's SQL Editor to reset client privileges. Run the entire transaction. It supports the four- and five-argument save RPCs, preserves rows and policies, and keeps published documents public. No registration or health migration is needed for this change. Verify public reads, editor version access and the next authorized save. Fresh installs already include these permissions.
- For version-management metadata (`revision` and `summary` on `trip_document_versions`, plus optional 5th `p_version_summary` parameter on `save_trip_document`), apply [20261216_version_metadata.sql](../migrations/20261216_version_metadata.sql) in Supabase SQL Editor. The migration is additive and idempotent; until it is applied, the web app and AI CLI automatically fall back to 4-column metadata reads and 4-argument RPC saves.
- For pre-JPEG servers, first apply [20260920_photo_jpeg_fallback.sql](../migrations/20260920_photo_jpeg_fallback.sql): MIME/upload policies change; trips/photos/editor mappings remain.
- Health-table changes need migrations; function changes need deployment. Git push does neither.
- Update owning docs with implementation/configuration changes; link elsewhere and preserve dated observations.

<a id="new-trip"></a>

## Reuse for another trip

This repository publishes multiple trips from one shared `src/` codebase. The root `index.html` serves a trip selector hub, and each registered trip is built to `<slug>/` (`us-west-2027/`, `bali-2027/`, etc.). US West stays on schema 6 (KRW/USD); new trips use schema 7 with configurable currencies; see [currency binding](PROJECT_GUIDE.md#currency-binding).

1. Create `src/trips/<slug>/config.js` (starting from `trip-config.template.js`), `src/trips/<slug>/days.js`, and optional `src/trips/<slug>/assets/`.
2. Add a palette file under `src/styles/palettes/<name>.css` (or reuse an existing palette) and prepare trip icons in `src/trips/<slug>/icons/`. Run `./scripts/generate-icons.ps1 -Slug <slug>` so `icon-512.png` is normalized to standard 8-bit sRGB PNG alongside generated `apple-touch-icon.png` (180px) and `icon-192.png` rather than committing an untouched external raster.
3. Register the trip in `src/trips/registry.mjs` (`slug`, `tripId`, `schemaVersion`, `palette`, `chrome`, `manifest`, `assets`). Keep `manifest.name`, `short_name`, and `appleTitle` short (<= ~6–8 Korean chars or ~12 Latin chars; enforced by `tests/pwa.test.mjs`) to prevent iOS home-screen space stripping. The trip list uses the trip configuration described in [navigation and theme](PROJECT_GUIDE.md#navigation-and-theme).
4. Assign unique `tripId`, `cacheNamespace`, and `exportBaseName`, and run [register_trip.sql](../register_trip.sql) once on the shared Supabase project (or follow [setup](#setup) for a separate project).
5. Run `npm run build` and `npm test` to generate the hub, `<slug>/index.html`, `<slug>/trip-config.js`, `<slug>/manifest.webmanifest`, `<slug>/sw.js`, `<slug>/pwa.js`, `<slug>/icons/`, and `<slug>/assets/`.
6. Complete validation and the checklist below.

| Unique setting | Purpose | Example |
|---|---|---|
| `tripId` | DB identity/photo folder | `japan-spring-2028` |
| `cacheNamespace` | Browser separation | `japan_spring_2028` |
| `exportBaseName` | Download prefix | `Japan_Spring_2028` |

Use lowercase letters/digits/hyphens for `tripId`; reuse can load another trip's document over defaults.

- `tripStart`/`tripEnd`: ISO timestamps with offsets, e.g. `2028-05-01T09:00:00+09:00`.
- `clocks.home`/`destination`: IANA zones such as `Asia/Seoul`, `Europe/Paris` for clocks/offset.
- `prep.items`: initial checklist, unique IDs.
- `ledger.currencies`: base/quote codes, e.g. `{ base: "KRW", quote: "JPY" }` or `{ base: "EUR", quote: "USD" }`. Use a fresh trip ID/cache and schema 7; never change the pair on an existing trip. Amount precision follows each currency.
- `ledger.defaultExchangeRate`: initial base amount per one quote unit, e.g. `10` means 1 JPY = 10 KRW; update the example rate before use.
- `ledger.defaultBudgetKrw`: compatibility-only initial budget; zero unset, no current UI editing.
- `ledger.categories`: retain `misc`/`deleted`.
- `days`: chronological `YYYY-MM-DD`, no fixed day limit.

```js
{
  time: '14:30', zone: 'LOCAL', title: 'Hotel check-in',
  detail: 'Check-in instructions and address', warnings: ['Confirm late check-in'],
  chip: 'HOTEL', map: { name: 'Hotel', url: 'https://www.google.com/maps/...' },
  reference: { label: 'Hotel details', url: 'https://example.com/hotel' },
  tourCosts: { title: 'On-site costs', items: [{ label: 'Admission', amount: 'USD 20' }],
    total: 'Total USD 20', note: 'Pay on site' },
  photos: [{ id: 'hotel-exterior', src: 'assets/hotel.webp', fullUrl: 'assets/hotel.webp',
    alt: 'Hotel exterior', caption: 'Hotel exterior' }]
}
```

Zone/warnings/chip/map/reference/tourCosts/photos are optional. URLs require HTTPS; arbitrary `extraHtml` is unsupported. Default photos use `assets/`; attached photos stage locally and upload on final save.

Shared setup creates public documents, private editors, revision RPC, history, and bucket. Upgrade old projects first, then run configured registration per trip. Unique IDs isolate current data/50 versions/photos. Registration currently assigns one editor per trip and never silently replaces ownership. Multiple editors need explicit key/registration changes.

Before launch check title/dates/route, tab count/order, PREP/day/ledger initial rules, clocks/offset, login/save/restore, photo prefix, `sw.js` `SHELL_PATHS`/`VERSION`, offline reimport, `npm test`/Actions. Keeping US West configuration leaves that trip unchanged. One project can share health checks; another needs fresh SQL/function/token/schedule.

Bali's `짐바란 → 우붓` route is provisional. Update [`routeLabel`](../src/trips/bali-2027/config.js) and rebuild when the trip plan confirms which areas to visit.

### Link previews

Keep `SITE_URL` in [the registry](../src/trips/registry.mjs) set to the public HTTPS project URL with its trailing slash. For a new thumbnail, put a public [800 × 400 JPEG](https://devtalk.kakao.com/t/og-image-og/139618) in `assets/share/` and set `image` (filename only) and `alt` together under `HUB_SHARE`, the trip's `share`, or `slides.share`. Use a fresh filename when replacing an image. Trip previews default to the hub image and manifest text. Slides inherit the trip image unless overridden. Set `title` and `description` to customize the text.

Run `npm run build` and `npm test`. After deployment, check the exact shared URL in [Kakao's URL tool](https://developers.kakao.com/tool/debugger/sharing). If the previous preview persists, use [캐시 초기화](https://developers.kakao.com/docs/ko/tool/common) for that URL and check again.

### Trip slides

The website builds from `src/trips/<slug>/slides.html`. A planning repository merge alone leaves the published deck at its previous revision.

For US West, compare the approved `2027-us-west/결과물/Out-West.html` with `src/trips/us-west-2027/slides.html`. Refresh the reviewed slide data, photos, layout and schedule together. Preserve the website's **여행 목록** link and gallery credits, including the schedule revision and image sources. After deployment, open the changed slides from the hub and verify the actual images and **세부 일정**.

The Bali deck is a static copy of `2027-bali/결과물/Dear-Bali.html` in the planning repository. After editing the original, refresh `src/trips/bali-2027/slides.html` and update `slide-assets/coast.webp` if the cover photo changed.

1. Review the HTML and media for public use. Copy the complete document to `src/trips/<slug>/slides.html`. Keep the `<title>` before embedded media and omit Open Graph tags. The builder adds [link previews](#link-previews). Keep a **여행 목록** link to `../` in the website copy when replacing the deck. Use relative links under the Pages prefix and keep optional media in the adjacent `slide-assets/` directory.
2. In `src/trips/registry.mjs`, set `slides: { assets: [] }` for a self-contained deck or list paths relative to that directory, e.g. `slides: { assets: ['cover.webp', 'images/day1.jpg'] }`. Keep the app's `assets` separate. Remove the entry to retire a deck.
3. For a mini album, add up to three small images to `slide-assets/` and list them back to front in `slides.thumbnails`, e.g. `['night.webp', 'canyon.webp']`. The last image is the cover. No duplicate entry in `slides.assets` is needed. Omit thumbnails to use the trip icon.
4. Run `npm run build` and `npm test`. The build removes retired files from the generated slide paths. Check mode rejects missing, changed or retired outputs. Review the hub, source and generated files together. Check both card links, direct entry, Back, rotation and media under the project prefix.

<a id="validation"></a>

## Local and CI validation

Required baseline: Ubuntu 24.04, Node from `.node-version` (24.22.1), npm from `packageManager` (11.19.1), locked dependencies, pinned Playwright browsers, PostgreSQL 17. The app still supports Node >=22; the validation baseline is separate. Update the version file and packageManager together only after compatibility checks; run `npm ci` after lockfile changes.

```sh
npm ci
npx playwright install --with-deps chromium firefox webkit
# Set TRIP_SQL_TEST_URL to a disposable loopback PostgreSQL 17 instance.
npm run test:ci
```

The full command checks prerequisites before running unit/static/generated, SQL and browser stages. Unit files run serially (`--test-concurrency=1`) to bound subprocess/memory load and avoid competing with the real HTTP deadline probe; assertions and deadline bounds are unchanged. It rejects installed-browser overrides, wrong versions, missing browsers/SQL and incomplete stages. It never builds or repairs committed output. Explicit `--suite=validate|sql|browser` selects a **PARTIAL** check; `--suite=browser --browser-group=engines|chromium-a|chromium-b` selects one parallel CI browser group (`engines` runs the six Firefox/WebKit checks; `chromium-a` and `chromium-b` split the 16 Chromium suites from `scripts/browser-suites.mjs`, preflighting only the engines needed by that group). Local full runs and repeat mode run Firefox/WebKit functional input/dialog/draft/export coverage first, then all 16 Chromium suites, so engine failures stop before the full Chromium pass. Extra-engine runs use explicit `--functional`: all behavior/geometry/font-loading assertions remain, but PNG capture is owned by Chromium. Linux WebKit screenshot font-readiness stalls are tracked in the dated evidence; no visual parity is claimed for that engine. Stability evidence uses two further input/draft passes after a full run (`npm run test:browser:repeat`, three total, no retries); dispatch `repeat_boundaries=true` on a work branch when rechecking it. Repeat passes are not added to every production run. Summaries record source SHA, dirty development state, browser group (when set), environment, stage status and elapsed time in `westbound-ci-*`; CI uploads them even on failure. No database URLs or passwords are printed. The container trusts only its checked-out `$GITHUB_WORKSPACE` for Git ownership checks; this changes Git trust, not Windows repository ownership/ACLs.

The root CI container runs browser commands with `HOME=/root`; Firefox rejects GitHub's `/github/home`, owned by another container user. The exact-path Git trust entry uses the same home. This is container configuration, not a host permission repair.
Browser profiles and diagnostics use container-local `/tmp`, with matching artifact paths. Chromium rendering crashed with profiles on the runner-mounted temp directory; preflight now renders and captures a trivial page before suites.
WebKit input fixtures set themes through real keyboard activation and assert the applied value, checked radio and closed menu. A preserved trace showed pointer application succeeded while its automation acknowledgement stalled. Chromium/Firefox retain pointer-theme coverage; WebKit pointer-theme completion and Linux PNG parity remain limits.

For a fresh local Linux run, first install WSL2 Ubuntu 24.04 and Docker Engine/Desktop integration as user-managed prerequisites. In normal WSL under your account, create a separate Linux filesystem checkout (for example `~/src/us-west-2027-trip`), select the declared Node/npm versions, and run:

```sh
bash scripts/check-linux.sh
```

Install browser system libraries explicitly during user setup (`npx playwright install --with-deps chromium firefox webkit`). The helper rejects `/mnt/*` checkouts, installs locked packages/browser binaries, starts its own randomly named/labeled PostgreSQL container on a random loopback port, waits up to 30 seconds, runs full verification, and removes only that container on success/failure/INT/TERM. Docker/browser system prerequisites may require explicit OS setup. Missing tools stop the run. Forced kill or host shutdown can leave the printed container ID; inspect its `trip.validation` label before removing that exact container. Failure SQL logs remain in the printed temp directory. Never share Windows `node_modules`, Git writes or a personal/production database.

The [currency browser suite](../scripts/check-currency-browser.mjs) covers KRW/IDR, KRW/JPY and EUR/USD. It checks full HTML exports, reopens editable files and exercises the Bali timetable with a simulated clock. The [auth suite](../scripts/check-auth-browser.mjs) uses the locked SDK with a local HTTP fixture to verify shared inactivity and isolated drafts across two trips.

Ordinary Windows checks remain useful development evidence: `npm run build`, `npm test`, `npm run test:browser` (optionally `PWA_BROWSER_CHANNEL=chrome`). They do not satisfy Linux parity. This workstation currently has Ubuntu 26.04 with Node 22 and no Linux npm/PostgreSQL; the strict full command correctly rejects it. See [remaining validation work](VALIDATION_TODO.md) and [dated evidence](archive/2026-10-27-review-follow-up.md).

Without local prerequisites, push the work branch and dispatch Validate there. Required `validate`, `sql`, `browser` jobs use the same declared environment and coordinator subsets. SQL and unit checks run in parallel; `browser` waits for `validate` so expensive checks cannot continue after a prerequisite failure. Ordinary runs (PRs, `main` pushes, and non-repeat or `main` dispatches) run `browser` as a three-entry parallel matrix (`engines`, `chromium-a`, `chromium-b`) with `fail-fast: false`; manual work-branch dispatches with `repeat_boundaries=true` run a single `full` matrix entry followed by two extra input/draft passes. Each matrix leg emits a distinct completion output (`engines`, `chromium_a`, `chromium_b`, or `full`) containing the checked-out commit SHA only after its tests pass. `required` runs `scripts/require-validation.mjs`, which independently derives the expected output keys from `EVENT_NAME`, `REF`, and `REPEAT_BOUNDARIES` and succeeds only when all three jobs succeed and every expected browser output matches `github.sha`. A work-branch run builds/inspects the Pages artifact but never deploys. Use the separate **Gate probe (intentional failure)** workflow for negative checks. It deliberately fails validation, skips SQL/browser, passes the same context env vars to `scripts/require-validation.mjs` as Validate, and must reject the result with its publication sentinel skipped. It has read-only permissions, no deployment job, and no check named `required`. Its expected red result does not indicate an app regression. Validate no longer accepts `gate_probe`; cancellation and invalid/missing/skipped/wrong-SHA results are also covered by executable gate tests.

### GitHub email classification

Gmail label **GitHub/작업 브랜치 CI** classifies failed workflow mail for this repository outside main. Update the `pca01008/travel-planner` repository filter with `subject:"Run failed" -subject:"- main"`. Apply the label only; retain inbox and unread state. Main failures and security/account notices do not match. The separately named Gate probe makes deliberate failures recognizable in Actions and email. Gmail filters are account settings, not deployed repository configuration.

### Source editing and build

Edit `src/` using the [source map](PROJECT_GUIDE.md#source-modules), then run `npm run build`. Commit source and generated outputs (root `index.html` and each `<slug>/` directory) together. `npm run build:check`, `npm run check`, and `npm test` reject stale output. Pages packages the committed output through Jekyll and excludes `src/`; it does not regenerate app sources. No watch server or new dependencies are required. Keep include order unless changing initialization intentionally.

`trip-config.template.js` is the reusable schema-7 template, not a generated trip configuration. Edit `src/styles/` and `src/styles/palettes/` and rebuild.

### Save/permission SQL execution

`npm run test:sql` runs actual setup/registration through [check-trip-sql.mjs](../scripts/check-trip-sql.mjs). It also saves a separate schema-7 KRW/IDR document and checks that a rejected schema-6 write leaves the document and versions unchanged. Requires Node 24, packages, local PostgreSQL 17 with database/role/publication admin privileges. Example:

```sh
docker run --rm --name trip-sql-test -e POSTGRES_PASSWORD=trip-sql-local-only -p 127.0.0.1:55439:5432 -d postgres:17
```

After readiness:

```powershell
$env:TRIP_SQL_TEST_URL='postgresql://postgres:trip-sql-local-only@127.0.0.1:55439/postgres'
npm run test:sql
# Without npm: node --test scripts/check-trip-sql.mjs
docker stop trip-sql-test
```

Only loopback is accepted; app settings/`DATABASE_URL` are ignored. Fresh/upgrade cases run under automatic `public` table/sequence grants and explicit-only grants, creating/dropping random databases. Absent anon/authenticated roles are temporary; existing roles are untouched. Discard the disposable server after forced termination. Never connect/forward production.

The SQL suite checks RLS on all four tables, effective client privileges on tables, columns, functions and the version sequence, and repeated upgrades from excess grants. It verifies that both save signatures work on their respective schema versions. This runs in the Validate workflow against disposable PostgreSQL.

Coverage: control reads/identity sequence confirm grant modes; explicit-only catches missing grants associated with October 30, 2026 changes. Check anonymous/noneditor/other-trip save/history denial, direct document/version/editor write denial, successful revision/content/metadata, conflicts/invalid JSON/UTF-8 4 MiB boundary with preserved history, real two-connection lock contention, 50-version/equal-time ordering/trip isolation, install/upgrade/rerun preservation, path-scoped INSERT and duplicate/overwrite/delete restrictions, bucket size/MIME/public settings.

[Fixtures](../tests/fixtures/trip-sql-bootstrap.sql) minimally emulate auth/Storage. Real JWT, Storage HTTP upload/download/size/MIME enforcement, and Realtime delivery remain outside scope. Test-only read policies ensure overwrite/delete denial is not merely unreadability. Separate from browser mocks/[health SQL](#db-health).

### Browser checks

Isolated local APIs block production. [Fixtures](../scripts/browser-fixtures.mjs) use synthetic trips, `example.test` accounts, generated images. Real phone keyboards/iPhone uploads/Samsung forced darkening need device checks.

Synthetic servers use `injectBrowserFixture()` at the single inert `// @browser-fixture` composition marker. Missing/duplicate markers fail immediately. Fixture deadline options preserve production defaults; no private API is exposed by the normal build.

The paused Daylight artifact and an explicitly supplied pre-marker `VERSIONS_FIXTURE_HTML` use a separate checked archived adapter. Current builds never silently fall back to initialization-line injection.

| Check | Command and coverage |
|---|---|
| Full runner | `node scripts/check-browsers.mjs`; per-suite status/timing/deadline JSON; drafts has a five-minute limit, others three minutes. `--only=inputs,drafts` is explicitly partial; warn at 75% of budget |
| Diagnostics | `node scripts/check-diagnostics-browser.mjs`: injected failures, exit/scenario, multi-tab PNG/errors/traces, partial capture resilience/startup failure/success cleanup |
| Drafts | `node scripts/check-drafts-browser.mjs`: pending input Undo/Redo and reload, undo-to-clean reload on desktop/mobile; first title/detail/caution input before history, reload/checkpoint/pagehide/hidden/sign-out, continuous input after saving; tabs/clones/recover/defer/conflict/preview/logout/timeouts; PREP/deferred retention, reauthentication/duplicate sign-out, resume/reconnect/Realtime input/focus/selection/category fallback; reversed refresh/Realtime responses, duplicate and old revisions, preview/deferred adoption, dirty reconnect, and public-cache ordering |
| Input | `node scripts/check-inputs-browser.mjs`: desktop/mobile IME/noncancelable input/undo/import/export; keyboard open/Tab/Shift+Tab/Escape/Cancel/Apply focus for expense/category/time/photo dialogs, nested settings and replaced triggers; blank/whitespace category names and photo description/alt text, repeated submission/correction/reopen in both themes, invalid-photo document retention, local expense/map errors and viewport bounds; distant-date setup scrolls instantly before real clicks, while app transitions retain the tested motion preference |
| Ledger | `node scripts/check-ledger-browser.mjs`: dual/category totals/rates/rounding/empty/delete/order; invalid rate pointer/Enter/Escape, precision loss, correction/revert/reopen, nested category rendering and unchanged timestamps in desktop/mobile and both themes, budget compatibility/old HTML/full CSV; 44px inputs/actions, spacing/containment/overflow, long names/high amounts, final-row navigation clearance and Modify hit testing at 320/390/1440px in both themes |
| Compatibility | `node scripts/check-ledger-compat-browser.mjs`: future schema, Daylight/schema 6, corrupt drafts/write blocking/original retention |
| Import | `node scripts/check-imports-browser.mjs`: real files, same-ID full/thumbnail replacements, equivalent Storage URLs/embedded bytes, unchanged offline photo round trips, Cancel/Escape during Apply, replacement/reversed comparison reads, session loss, duplicate Apply, DOM/baseline/history/durable-draft retention; 41 rejected inputs including 19 malformed structures, forced render failure/Undo/Redo/retry, date moves/cancel, sanitization/IDs/numbers, v4 content/checks/empty-day repair, changing revision/explicit save. `tests/import-lifecycle.test.mjs` adds deferred file/read/materialization results and errors, sign-out, reconfirmation and retry; `IMPORTS_FIXTURE_HTML` optionally serves earlier generated HTML |
| Versions | `node scripts/check-versions-browser.mjs`: 54 desktop/mobile scenarios covering date moves with unchanged/reordered events, within-day reordering, combined date/title edits, unchanged state, close/Escape, reversed compare/preview selections, sign-out, stale list reopening, interrupted draft persistence, stalled reads with/without transport cancellation, visible errors and retry; `VERSIONS_FIXTURE_HTML` optionally serves an earlier generated HTML for regression proof |
| PREP | `node scripts/check-prep-browser.mjs`: immediate save, auth cancel/failure/retry, list edits/draft protection, desktop/mobile editor geometry, focus-tracked button/keyboard/drag reordering, blank-row validation, per-item deadlines, summary counts and temporary due-date sorting; 24 checkbox/list response-loss cases with/without drafts: timeout before commit, committed timeout/transport/SDK failure, later remote changes, unavailable verification, explicit retry without duplicate versions |
| Auth SDK | `node scripts/check-auth-browser.mjs`: actual SDK login errors/503/noneditor, delayed login Cancel/Esc/replacement purpose, delayed edit-start after peer sign-out, refresh/expiry, cross-tab logout, retained/recovered drafts/save |
| Storage | `node scripts/check-storage-browser.mjs`: open/quota/aborted write/delete, memory/old records, notices/save/export/retry/reload/logout/offline |
| Photos | `node scripts/check-photos-browser.mjs`: conversion/PNG fallback/staging |
| Theme and HTML copies | `node scripts/check-theme-browser.mjs` covers theme storage and device changes. It also compares both trips with downloaded files at 320–1440 px, checks embedded artwork, disabled scripts, timetable, PREP, printing and focus. Screenshots use 0 for app, 1 for working copy and 2 for reader. |
| HTML import round trip | `node scripts/check-imports-browser.mjs` re-exports a working copy offline. It compares the result and rejects readers from both export paths before any server read. |
| Reusable currencies | `node scripts/check-currency-browser.mjs`: synthetic KRW/JPY and EUR/USD entry, precision, draft recovery, CSV, editable/read-only HTML and mismatch write blocking |
| Palette | `node scripts/check-palette-browser.mjs`: mobile/desktop, light/dark, itinerary/PREP/ledger/timetable/print and role aliases; optional `PALETTE_BASELINE_HTML` compares computed styles and exact PNG bytes against a saved HTML source |
| Navigation | `node scripts/check-navigation-browser.mjs`: real Pretendard loading/failure fallback, Seoul/US West date edges, menus/day/timetable/input, draft reopen/theme keyboard/focus, 320–1440px/breakpoints/reduced viewport/zoom simulation |
| PWA | `node scripts/check-pwa-browser.mjs` checks installability, gzip-compressed SW header stripping (`content-encoding`/`content-length`), offline artwork and refresh for US West and Bali. Desktop Chromium is more permissive than Android Chrome; verify actual mobile Chrome installation after PWA, SW, or icon changes |

Navigation supports `TRIP_BROWSER_ENGINE=firefox`/`webkit`, default Chromium; install that browser first and clear with `Remove-Item Env:TRIP_BROWSER_ENGINE`. Firefox uses a touch viewport, not mobile emulation. Paths are printed. Daylight checks belong to the preserved candidate, not the current root suite; use the runner for current counts.

Scripts accept an absolute Playwright module path first. `$env:PWA_BROWSER_CHANNEL='chrome'` uses installed Chrome. PWA/Auth serve the pinned SDK locally with test URL/SRI substitution, requiring no CDN.

Auth tests alter HTTP responses, not auth functions; virtual time checks automatic refresh/token expiry/rejection, TOKEN_REFRESHED/SIGNED_OUT, UI/session state and refreshed request tokens. A separate SDK-only tab tests actual cross-tab delivery. Production accounts/JWT/DB/Realtime are excluded; outbound HTTP/WebSockets blocked.

Input suites also check malformed HTTPS entry/import with unchanged history, named/pressed category icons through keyboard selection/reopening, and network-blocked read-only photo viewer focus, background isolation, scroll locking and focus restoration. Chromium captures these states; Firefox/WebKit run the same functional assertions. Extra engines execute all three existing groups (`navigation`, `dialogs`, `editing`) in separate processes, each limited to 180 seconds with per-group timings. `--group=<name>` is explicitly partial; omitting it runs the complete input suite. No case/assertion is dropped, and full Chromium/CI stage budgets are unchanged.

Optional photo-heavy measurement: `node scripts/profile-editing-browser.mjs <output.json>`. It compares zero/eight synthetic 1600px staged JPEGs at a 390px viewport with Chromium CPU rates 1x/4x. Five samples measure capture, fingerprint, synchronous synthetic input handling, awaited draft durability, history and undo/redo; content/durability checks must pass. It sets no timing gate, contacts no production API and stores no photos. CPU throttling is not physical-device evidence; [October 28 baseline](archive/2026-10-28-review-fixes.md#stage-3--documentation-and-measurement-d1i3) owns observations.

Ledger accepts optional `LEDGER_FIXTURE_HTML` to run the same assertions against an earlier generated app. See the [U2 regression record](archive/2026-10-26-ledger-rate-validation-u2.md) for the dated validation results.

Ledger tests compare real offline UI/downloads to fixed expectations: won/cent rounding, stored totals/CSV, fractional legacy KRW, conversion-total differences. Check BOM/commas/quotes/newlines/Korean and apostrophe escaping for =/+/-/@. Downloads remain in temp `westbound-ledger-*`; opening in Excel is untested.

Storage tests inject API failures, synchronous exceptions, quota, and transaction abort after successful write/delete requests. Independent reads verify rollback; refresh recovers only committed records. No physical-disk filling/device eviction emulation.

Draft virtual-time tests cover 29/30-minute warning/expiry, continue/save/discard, clean/deferred states, auth/resume expiry, signed-out refresh/reauthentication, desktop/mobile recover/delete/defer and preview exit.

Imports use [schema-4 fixture](../tests/fixtures/import-v4.json)/actual file inputs. Twenty-two wrong-trip/online/version/incomplete-copy/broken-JSON/damaged-amount cases plus 19 malformed-structure cases retain UI/IndexedDB/server. Dangerous scripts/events/URLs/srcset are blocked while valid content survives. Mock revisions do not replace DB concurrency.

Photo transport tests in `tests/photos.test.mjs`/draft browser tests stall auth/HEAD/upload/download/body, verify duplicate responses, real timeout/cancel disconnection, no public save, retained drafts, busy cleanup/retry, print URL fallback/cancel preventing download. Limits are shortened only in tests; no production calls.

Actions jobs all use Ubuntu 24.04 and `.node-version` with `npm ci`; SQL uses disposable PostgreSQL 17. Browser CI uses the official `mcr.microsoft.com/playwright:v1.62.1-noble` image with preinstalled Chromium/Firefox/WebKit and system libraries. Node/npm are still selected from the repository declaration. Keep the image version/digest aligned with locked Playwright; preflight rejects missing/unusable binaries. This replaces a measured >20-minute dependency-install stall, not the local WSL setup. Each browser matrix group uploads `browser-summary-<group>` (always) and `browser-diagnostics-<group>` (on failure) with `overwrite: true` and seven-day retention. If one matrix leg fails and needs a retry, prefer **Re-run all jobs** if a partial **Re-run failed jobs** omits prior leg outputs and causes `required` to fail closed. Setup/assertion/deadline/cancellation failures remain distinct; do not add blanket retries. Process groups are terminated on coordinator cancellation; forced runner termination may prevent final capture.

[Diagnostics](../scripts/browser-diagnostics.mjs) saves per-tab PNG, per-context trace ZIP, failure.json before browser close in OS temp `westbound-<check>-diagnostics-*`. JSON includes scenario/error/progress/latest 1, 000 console/page/request/HTTP 4xx/5xx events, including deliberately injected failures. Partial capture errors are recorded without losing others; successful traces are discarded; self-tests use `westbound-diagnostics-self-test-*`.

Open with `npx playwright show-trace "<trace.zip path>"`. DOM/bodies may be sensitive: use synthetic data/new contexts only. Startup failures yield JSON without images/trace. Forced termination/180-second child timeout may prevent capture.

For docs-only changes check paths/links/Pages exclusions and relevant unit/static tests. UI/behavior needs corresponding browser/device checks. Do not present historical counts as current passes.

<a id="palette-maintenance"></a>

### Palette maintenance

Keep the current-site palette unless a replacement is explicitly selected. [Color roles and source location](PROJECT_GUIDE.md#color-palette) define the implementation; [historical A/B/C previews](archive/2026-10-24-color-palettes.md) do not define production colors.

1. Before a visual refactor, save the current generated `index.html` outside the deployed tree. Change role values in `src/styles/palette.css`, run `npm run build`, and review light/dark together. Avoid changing warning/error/category meanings with the brand colors.
2. Run `npm test`, `node scripts/check-palette-browser.mjs`, and `node scripts/check-theme-browser.mjs`. The palette check uses synthetic data and blocks remote traffic; theme checks cover persistence, dialogs and both export types.
3. For a refactor intended to preserve appearance, set `PALETTE_BASELINE_HTML` to the saved source before running the palette check. It requires identical computed styles and screenshot bytes in 24 scenarios. Clear the variable afterward. For an intentional palette or layout change, inspect the saved/current PNGs and record the screens reviewed. Record `baselineCompared` from `results.json` for automated runs. CI captures, geometry, and token assertions run without a baseline by default. Screenshots and results are written to an OS temp `westbound-palette-*` folder, or to `PALETTE_OUTPUT_DIR` when set.
4. Check text contrast (normal text 4.5:1, large text 3:1), focus/selection, warnings, links and totals in both themes. Unit tests derive key contrast pairs from the actual CSS tokens; they are not a complete accessibility audit.
5. Update the project guide if roles/rules change and record the choice and actual checks in `docs/archive/`. Publish application code through the normal deployment procedure. Changing only inline palette values does not add an asset or require a worker-version bump; browser chrome/manifest/icons need their own synchronized update when changed.

On Windows, set `$env:PLAYWRIGHT_BROWSERS_PATH` if the browser cache is outside the sandbox default. Set `$env:PALETTE_BASELINE_HTML='C:/path/before.html'` for the parity run and clear with `Remove-Item Env:PALETTE_BASELINE_HTML`. Preview sources/dated evidence remain under excluded `docs/`.

<a id="deployment"></a>

## Git and deployment

Use one primary shell (PowerShell or WSL) and inspect status/diff before and after. `.gitattributes` enforces LF for text and preserves slide files byte-for-byte. Preserve user edits, stage only intended files, and follow [AGENTS.md](../AGENTS.md) for metadata/permissions.

```sh
git status --short --branch
git diff
npm run build
npm test
git diff --check
```

Commit/push only within authorization. Verify tracking state/intended remote before claiming a push. Save trip content in the app.

Pages publication runs through `required` → `pages-build` → main-push-only `deploy`. Checkout and build use the validated SHA. The artifact check verifies exact bytes for the hub, worker and manifest assets, font licenses, slide files and [link previews](#link-previews). It rejects authoring, test and default local export paths. Workflow concurrency cancels superseded runs and deploy checks that its SHA is still main. Pages source must be `workflow`. Inspect the actual source before activation. Work-branch and manual runs cannot publish. `_config.yml` excludes `docs`, `work`, `src`, scripts, tests, packages, SQL and internal review notes from Pages. Repository access remains. Deploy manifest, PWA scripts, icons and assets with HTML and config. Keep relative install paths. Omit manifest `id` so deployment-specific `start_url` identifies the app. Do not add `id: "./"`. Update names, description and Apple title for another trip.

Recover by reverting the faulty release on a work branch, validating that candidate, then updating main through the same gate; never bypass validation or roll back live trip data. Branch protection capabilities and local Linux/device gaps remain in the dated evidence.

Active settings rechecked October 28: Pages source `workflow`/`built`; main requires strict `required` checks including administrators, with force pushes/deletion disabled. Publish through a PR after required checks and Pages artifact validation pass, then verify the main-push validation/deployment. A successful manual run is candidate evidence; this release's direct push was rejected (`required` expected), so PR checks and an expected-head merge were used without changing protection. [Current release receipt](archive/2026-10-28-review-fixes.md#production-result) records the deployed SHA and remaining local/device limits; [October 27 evidence](archive/2026-10-27-review-follow-up.md#production-result) remains historical.

Bump the trip's `swVersion` for changes to the cache list, strategy or cached icons, images and fonts. Link previews are outside the cache. Retain the bundled font and license when deploying or reusing the app. See [typography](PROJECT_GUIDE.md#typography) for loading and export behavior. SDK updates must synchronize the pinned HTML URL/SRI and worker `SDK_URL`/`SDK_INTEGRITY`. Close old windows for activation after saving edits.

Update `iconVersion` and `swVersion` together when replacing install artwork or fixing SW caching. For raster-master trips like Bali, keep `src/trips/<slug>/icons/icon.svg` and its matching 512px `icon-512.png` together and run `./scripts/generate-icons.ps1 -Slug <slug>` to normalize `icon-512.png` to standard 8-bit sRGB PNG and resize to 180 and 192 pixels. US West uses the polygon SVG directly with `-Slug us-west-2027`. Run `npm run build` and `npm test` afterward, then verify real Android Chrome installation after deployment; see [the December 2026 PWA install record](archive/2026-12-22-chrome-pwa-install-fix.md).

### Repository security

In **Authentication → Sign In / Providers**, turn off **Allow new users to sign up** and anonymous sign-ins. Keep **Confirm email** and the Email provider on. Test both password clients before changing CAPTCHA or MFA requirements.

- `npm run check` and `npm test` run offline credential checks. The scan uses Git's tracked and non-ignored working files, skipping symlinks and common binary assets. It flags Supabase secret keys, personal access tokens and legacy service-role JWTs. Remove any reported private credential and rotate it if exposed. The scan does not cover history.
- `npm run check:security` also reads `GET /auth/v1/settings` once per configured project with its publishable key. It requires public sign-up and anonymous sign-in disabled, email confirmation required and email login enabled. Failed or incomplete checks exit with an error. No user account, administrator credential or trip data is needed.
- The [Supabase security workflow](../.github/workflows/supabase-security.yml) runs that command daily at 08:23 Asia/Seoul once on the default branch. Use **Actions → Supabase security → Run workflow** for a manual check. Review failures there. Check deployed DB grants, administrator MFA, rate limits and notifications separately in Supabase.

Keep GitHub secret scanning, repository push protection, Dependabot alerts and Dependabot security updates enabled. Verify these settings separately when moving or copying the repository. Review security PRs through the normal validation and deployment gates. Secret scanning covers supported credentials and cannot ensure that travel details are safe to publish.

Run `npm audit` with development dependencies included. The trip CLI uses `parse5` for itinerary and PREP edits. Keep the exact dependency and lockfile in sync, then run `npm ci` and `npm test` after upgrades. Version 8.1.1 fixes [GHSA-wp8c-jm64-5g84](https://github.com/advisories/GHSA-wp8c-jm64-5g84).

<a id="db-health"></a>

## DB health setup and operation

These are repository-recorded settings; recheck actual activation in cron-job.org/Supabase. October 5 job ID: `8582896`; [dated evidence](archive/2026-10-05-db-health-verification.md) covers deployment/scheduled execution/email receipt.

Flow: cron-job.org → `trip-db-health` Edge Function → `public.healthcheck`, `id=1`. Pages cannot host the API. Daily schedule: **00:17, 06:17, 12:17, 18:17 Asia/Seoul**. Retry once after one second; each DB read including body has a ten-second limit. Failure returns 503 after about 21 seconds maximum; scheduler timeout 30 seconds.

Responses: `200 {"ok":true}` success; `503 {"ok":false}` read/missing-data/configuration failure; 401 token failure; 405 non-GET. No caching. One nonsensitive row is read without touching itinerary/timestamps/history; this is not an end-to-end write/login/photo check.

### Table and token

Resume project `xuzhcogshnjqtunkbsuo` if paused. Run [20261005_db_healthcheck.sql](../migrations/20261005_db_healthcheck.sql), separately even for new projects. Reruns avoid duplicates; anonymous access grants only `id` reads with RLS/no writes. Common setup need not rerun.

Node 22+ (declared Node 24 baseline for validation):

```powershell
node scripts/prepare-db-health.mjs
```

Public config supplies connection data; a cryptographically random 64-character token is generated:

- `.secrets/db-health.env`: `HEALTHCHECK_TOKEN`, `HEALTHCHECK_PUBLISHABLE_KEY`.
- `.secrets/db-health-cron.env`: `SUPABASE_PROJECT_REF`, matching token, empty `CRON_JOB_API_KEY`.

Both are ignored; reruns preserve existing files/tokens and reject mismatches. Keep tokens/API keys out of chat/source/command arguments.

### Function deployment

Use an authenticated CLI or npx:

```powershell
npx supabase@2.119.0 login
npx supabase@2.119.0 secrets set --env-file .secrets/db-health.env --project-ref xuzhcogshnjqtunkbsuo
npx supabase@2.119.0 functions deploy trip-db-health --project-ref xuzhcogshnjqtunkbsuo --use-api
```

`verify_jwt=false` in `supabase/config.toml` allows scheduler calls without user JWT; the function validates `X-Healthcheck-Token`. It accepts a publishable key, not service-role/secret keys. Deployment provides `SUPABASE_URL`.

```text
https://xuzhcogshnjqtunkbsuo.supabase.co/functions/v1/trip-db-health
```

`--use-api` bundles remotely without Docker. Dashboard needs `index.ts` and `handler.mjs` plus matching JWT/env settings. Authenticated CLI 2.119.0 can apply only the verified migration:

```powershell
npx supabase@2.119.0 db query --linked --project-ref xuzhcogshnjqtunkbsuo --file migrations/20261005_db_healthcheck.sql
```

### cron-job.org registration

Use verified account `pca01008@gmail.com`; notifications go to account email. Place the Settings API key in local `CRON_JOB_API_KEY=`; no account password needed.

Preview without external requests/token output, then apply:

```powershell
node --env-file=.secrets/db-health-cron.env scripts/configure-db-health-cron.mjs
node --env-file=.secrets/db-health-cron.env scripts/configure-db-health-cron.mjs --apply
```

The script verifies endpoint 200/ok, reuses matching title/URL, rejects duplicates/incomplete lists, creates disabled, rereads/verifies, enables, then rechecks timezone/schedule/token/notifications. Inspect Console before retrying uncertain API results.

| Manual setting | Value |
|---|---|
| URL/method | Function URL above / GET |
| Header | `X-Healthcheck-Token` from local health env |
| Timezone/schedule | Asia/Seoul; daily 00:17, 06:17, 12:17, 18:17 |
| Timeout | 30 seconds |
| Redirect success / body storage | Off / off |
| Failure alerts | On, from first failure |
| Recovery / auto-disable alerts | On / on |
| Channel | Account email only |

### Validation and response

```powershell
node --test tests/db-health.test.mjs
node --test tests/*.test.mjs
node scripts/check-project.mjs
deno check supabase/functions/trip-db-health/index.ts
deno run --allow-net=127.0.0.1 scripts/check-db-health-deno.mjs
```

Use npx/pnpm Deno if absent. Local HTTP tests cover auth/query/missing row/DB errors/body timeout/recovery. For SQL permissions install `@electric-sql/pglite@0.5.8` in a separate temporary folder, not app runtime:

```powershell
node scripts/check-db-health-sql.mjs '<temporary folder>/node_modules/@electric-sql/pglite/dist/index.js'
```

Isolated SQL contrasts auto/explicit grants, repeated migration, singleton constraint, RLS/anonymous reads, write/DDL denial, row recovery, preserved trips. No production modifications.

Production checks:

1. Confirm one health row.
2. `node --env-file=.secrets/db-health-cron.env scripts/check-db-health-live.mjs`: valid 200, missing/wrong token 401, POST 405, no cache.
3. Confirm Test Run 200.
4. Test emails using a **separate temporary function/job**, keeping URL/header/schedule fixed and changing only endpoint response failure→success. Editing the job can change recovery/email behavior. Never disrupt production. Disable temporary job/remove function/test env afterward.
5. Observe a real scheduled run. Registration success alone proves neither scheduling nor email receipt.

No published threshold guarantees free-project pause exemption. Four daily calls were proposed from guidance about a few daily user DB requests; paused projects need manual Resume. Repeated failures may disable jobs. This watches responses, not scheduler-wide missed execution; that needs separate monitoring.

Rotate function secrets/scheduler headers together and Test Run. Project/public-key changes also need health env changes. On alerts inspect HTTP/recent success/activation, Resume paused projects, investigate tokens for 401 or DB/row/grants/env for 503, fix/reenable, then verify next scheduled success/recovery email.

- [Project pausing](https://supabase.com/docs/guides/platform/free-project-pausing)
- [Function deployment](https://supabase.com/docs/guides/functions/deploy)
- [Function secrets](https://supabase.com/docs/guides/functions/secrets)
- [cron-job.org API](https://docs.cron-job.org/rest-api.html)
- [Limits/notifications](https://cron-job.org/en/faq/)

<a id="troubleshooting"></a>

## Troubleshooting

| Symptom | Checks |
|---|---|
| UI unchanged after push | Repo/branch → Pages/Actions → close/reopen windows; preserve drafts |
| Old content after defaults change | Shared document wins for same ID; save in app |
| Login failure/repetition | Account/email/project/key → idle expiry → blocked storage → browser/private/file/HTTPS differences |
| Login works, save fails | Trip/editor mapping → RPC/RLS → network/timeout/revision; retain uncertain drafts |
| SQL leaves UI unchanged | Deploy app code for UI changes |
| Photo failure | Original 20MB/compressed 5MB → conversion → MIME/path INSERT → auth/network; HEAD 10s, transfer 60s; retain drafts/retry |
| Changes invisible elsewhere | Actual save → editing/draft/preview deferral → Realtime → fetch after refresh |
| No versions | Editor login, table/policy, prior saves |
| Large offline file | Base64 photos, free space, photo count |
| Wrong theme | [Theme](USER_GUIDE.md#theme): forced darkening/storage limits |
| Health failure | Response procedure above |
| Mobile Chrome cannot install PWA ("이 앱을 설치할 수 없습니다.") | Open a trip subpath (`/us-west-2027/`, `/bali-2027/`), not the root hub → verify SW responses omit `content-encoding`/`content-length` on decompressed bodies and icons are standard sRGB PNGs → unregister stale SWs at `chrome://serviceworker-internals` or clear site data and retry → inspect `chrome://webapks` or USB `chrome://inspect` if it persists |
| All files changed across Windows/WSL | LF/`.gitattributes`; distinguish content/endings, preserve user edits |

<a id="ui-concepts"></a>

## UI concept comparison

Use [online comparison](https://pca01008.github.io/travel-planner/ui-preview/) remotely. Loopback means the viewing device, not another development PC. Open `docs/ui-concepts/index.html` or serve from root:

```sh
node docs/ui-concepts/serve.mjs
```

Open `http://127.0.0.1:4173/docs/ui-concepts/index.html`; Ctrl+C stops. Local-only binding; override `UI_PREVIEW_PORT` (this session used 4174).

- Concepts use sample times/checks/expenses without production changes.
- `node docs/ui-concepts/prepare-data.mjs` extracts display itinerary/zone/icons and pure timetable logic into generated `timetable-core.js`. Do not hand-edit output. No account/API settings/shared fetch.
- A explores PREP navigation, persistent confirmations, grouped settings and all/one-day timetable. Unwired settings are disabled; defaults are snapshots, not live data. This does not approve removing production features/changing save policy.
- PREP scrolls top/focuses heading. Categories use a desktop column/mobile subtitle. Underlined daily/timetable switches differ from compact range controls.
- Accommodation follows sample stay ranges. PREP shows important incomplete items in list order with source navigation/importance editing; fixed accommodation card removed. B/C retain historical state.
- `node docs/ui-concepts/capture.mjs` checks/captures navigation/filter/check; append `a` for A only. A additionally checks settings/ranges/details/Esc/focus/date/other zones/source immutability. Install browsers; set `PLAYWRIGHT_BROWSERS_PATH` for separate cache.
- Sources/captures stay under excluded docs. Regenerate/capture before committing source/output. Online build copies 11 browser files/six images, refers relatively to accommodation assets, excludes API/helpers. `PRODUCT.md` is excluded too.
- See [original review](archive/2026-10-21-ui-concepts.md), [refinement](archive/2026-10-21-daylight-refinement.md), [usability](archive/2026-10-22-daylight-usability.md). Before selection these were not a permanent design system.

```sh
node scripts/build-ui-preview.mjs
```

Online publication follows main Pages success without changing production root/worker.

<a id="color-palettes"></a>

### Current-app color palette previews

Use the same local server and open `http://127.0.0.1:4173/docs/ui-concepts/palettes-2026-10-24/index.html`. Switch framing, section and brightness together, or open a proposal separately. These are isolated mockups; app editing/saving is disconnected and ledger totals are examples. See the [proposal record](archive/2026-10-24-color-palettes.md).

Rebuild snapshots and screenshots from the current local app with `node docs/ui-concepts/palettes-2026-10-24/build.mjs`. Requires the installed Playwright browser; set `PLAYWRIGHT_BROWSERS_PATH` to its cache if needed. The build blocks remote requests/service workers, strips cloud configuration, and checks navigation, theme switching and document overflow at mobile/desktop sizes. It changes only the proposal folder. Preview files remain excluded from Pages under `docs/`.

<a id="daylight-rollout"></a>

## Daylight candidate and rollout

**Further development/rollout paused October 24, 2026.** These procedures apply only to preserved `codex/daylight-implementation`, never the existing-app refinement root.

<a id="daylight-live"></a>

### Parallel app with actual data

Root keeps existing UI; `/daylight/` was previously published for schema-5 parallel checks (for current schema-6 trips, `/daylight/` rejects loading shared documents and travelers must use the main app). See [usage/auth/drafts](USER_GUIDE.md#shared-daylight)/[compatibility](PROJECT_GUIDE.md). Replacing root is a separate decision. Candidate scripts generate/check; main publishes output/legacy compatibility:

- `node scripts/build-daylight-live.mjs`: regenerate `daylight/` after candidate/config/PWA/assets change; never hand-edit. `daylight-live-source` records LF source hash.
- `node scripts/check-daylight-live-browser.mjs`: mock shared saves/importance/stay preservation/concurrent-list conflicts using patched baseline `22ecee3`; CI needs full history. No real writes.
- `node scripts/check-daylight-layout-browser.mjs`: synthetic candidate/output, 320/360/390/520/540/620/621/768/1100/1280/1440px, long Korean/English/large amounts, clipping/overlap/44px targets/input fonts/menu bounds. Mobile Chromium emulation is not real-device/Samsung evidence. Paths print; candidate runner includes it.
- Set `$env:DAYLIGHT_LIVE='1'`, run `node scripts/check-pwa-browser.mjs`, then `Remove-Item Env:DAYLIGHT_LIVE`: `/trip/daylight/` installation/offline/theme/network update.
- Publish full generated directory plus root metadata compatibility. `preserveDaylightMetadata(legacy,candidate)` in `scripts/daylight-legacy-compat.mjs` transfers five functions. Inspect preserved UI/navigation; never overwrite main with candidate root.
- After Pages, verify both addresses read latest same revision without test writes. Both users close/reopen old browser/installed apps online. Rollback retains compatibility/current travel data.
- `node scripts/check-daylight-live-public.mjs` permits only GET/HEAD, checks through login, reports revision/counts without printing/storing document content.

See [live record](archive/2026-10-23-daylight-live.md), [implementation](archive/2026-10-23-daylight-implementation.md), [readiness](archive/2026-10-23-daylight-readiness.md). Root migration needs separate approval. Local regeneration is neither deployment nor candidate CI.

### Equal-condition comparison

[Existing standalone](https://pca01008.github.io/travel-planner/ui-preview/daylight-before.html)/[Daylight standalone](https://pca01008.github.io/travel-planner/ui-preview/daylight-after.html) use full browser width and HTTPS on phones. Titles identify versions. Same origin, independent trip/cache/draft/offline/theme IDs; direct URLs use persistent `standalone` space. Date/theme/check/editing state remains local per version/device.

Examples have no auth/production save/concurrency server. Save downloads a file. To reset, choose Start fresh on [comparison](https://pca01008.github.io/travel-planner/ui-preview/daylight-compare.html), then each New tab link. See [publication](archive/2026-10-23-daylight-standalone.md).

Comparison uses identical itinerary/PREP/three expenses. Shared controls: date/theme/trip phase/daily-or-timetable/390/768/1440px; side-by-side/single/new tab. Internal interactions remain independent; Align screens reapplies common navigation/top. Editing may restrict timetable switching. Start fresh isolates session/version IDs/storage/theme. No production API/SDK/PWA; auth/shared save/conflicts are outside scope. Source commits/fixture hash appear in UI and `ui-preview/daylight-comparison.json`.

`node scripts/build-daylight-comparison.mjs` reads explicit baseline/current candidate root. Baseline changes require a new explicit commit/record. Only common fixture/offline isolation/initial expense injection differs from original app code. Regenerate after source changes, never edit output.

`node scripts/check-daylight-comparison.mjs` optionally takes public HTTPS last; checks equivalent config/totals/check isolation/reset/navigation/exact widths/no outbound requests. Captures: `docs/ui-concepts/previews/daylight-comparison/`. Serve locally and open `/ui-preview/daylight-compare.html`; HTTP/HTTPS is needed for frame access. It also opens standalone tabs to check no frames/titles/hashes/identities/check persistence/theme/navigation/full 390/1440px width. Identify checks by `data-check-id`, not completion-dependent order.

### Single candidate and migration

`node scripts/build-daylight-review.mjs` generates `ui-preview/daylight-candidate.html` using synthetic fixtures, no production accounts/content/SDK/PWA. Source-hash-specific identity/offline mode isolates drafts. Editing saves locally; auth/shared saves/conflicts use `node scripts/check-daylight-browser.mjs`/mock checks. Never hand-edit output.

Publish preview/candidate files separately from root changes; verify file list/Pages/HTTPS and banner commit/hash/fixture version. Source changes require regeneration/retesting. `node scripts/check-daylight-review.mjs` checks output hash/isolation/stays/important-check reload/no outbound requests; append public HTTPS for published verification. Hash LF-normalized source. Candidate CI runs on its branch by PR/manual Validate; preview-only main CI is distinct.

Before migration both users preserve drafts via save/export, close/update old apps, and review old-file import differences. After saving new metadata, never edit via unpatched code. Rollback requires current-data backup/metadata-preserving compatibility, never wholesale old-backup overwrite. Defer if these steps cannot be met.

1. Fix reviewed commit/hash and verify that commit's unit/SQL/browser results, not older CI.
2. Preserve each user's drafts and latest revision/photo-inclusive backup; server backup misses other unsaved work.
3. After production approval, apply main/verify Pages. UI transition requires no SQL/server changes.
4. Both users close old browser/installed windows, reopen online, check menus/settings/latest data/reconnect/offline before new metadata saves.
5. Review old-file diffs before importing; on problems stop edits/prioritize current data in fixes/rollback.

Extra checks: `node --test tests/daylight.test.mjs`, `node scripts/check-daylight-browser.mjs` cover importance/pending/failure/stay edges/duplicates/undo/round trips/generated HTML reopening/five widths. Captures: `docs/ui-concepts/previews/daylight-candidate/`; exported HTML ignored. Candidate runner includes checks. Settings additionally verifies actual open-menu left/right bounds at 320/360/390/620/621/768/1100/1440px and export keyboard/Esc/focus. scrollWidth alone misses left clipping.

Sandbox `ERR_NETWORK_ACCESS_DENIED` on localhost is an environment failure, not automatically an app defect. Retry with approved test permissions/use `PLAYWRIGHT_BROWSERS_PATH`; never arbitrarily alter ACLs.

<a id="maintenance"></a>

## Backup and data management

Follow the [data policy](USER_GUIDE.md#planning-policy) and [directory guide](DIRECTORY_PLAN.md).

Use `work/` for local QA sessions and screenshots, and `work/logs/` for command output. Create these directories as needed. Keep reusable checks in `tests/` or `scripts/` after reviewing them for private inputs and machine-specific paths. Git ignores `work/` and Pages excludes it. Keep credentials in the existing secret store. Preserve useful local evidence separately before cleanup.

- Export important states with photos. Versions retain only 50 saves. Keep editable copies, read-only copies and ledger CSVs outside the repository. All three can contain private edits. Git ignores the default export filenames at any depth and the Pages artifact check rejects them. Renamed copies need manual review.
- Clean Storage only after checking current/all retained version references. UI deletion differs from file deletion.
- Keep passwords/admin keys/tokens out of source; `.secrets/` ignored.
- Preserve three local travel TXT notes/ignore rules. Historical requests are not new tasks; never copy booking details into public docs.
- [October 16 results](archive/2026-10-16-review.md) are history; reproduce new issues on current code with fresh dates/scope.

<a id="snapshot-sync"></a>

### Local snapshot sync

Published Supabase documents (`trip_documents`, including itinerary, PREP checklist, checks, and ledger) can be synced into `src/trips/<slug>/snapshot.json` and bundled into `<slug>/trip-config.js` as `window.TRIP_PUBLISHED_SNAPSHOT` for offline fallback and fast slow-network startup:

```sh
npm run trip:sync -- --dry-run             # Read public rows and preview revisions without writes
npm run trip:sync                          # Sync all registered trips and rebuild if changed
npm run trip:sync -- --trip us-west-2027   # Sync one trip
npm run trip:sync -- --respect-schedule    # Apply per-trip weekly/pre-trip cadence
```

The script reads public `trip_documents` using each trip's configured publishable key. An empty result keeps the current snapshot. Multiple rows, a missing or mismatched trip ID, or a revision outside the nonnegative safe integer range stop the sync. It skips unchanged snapshots, refuses revision downgrades unless `--force` is passed, and validates schema and currencies before rebuilding.

All selected reads and validations finish before the first write. The 15-second timeout per trip includes the response body. If a read fails, fix it and rerun. A disk or build failure can still leave partial output. Check the diff and rebuild after resolving the error.

`.github/workflows/sync-snapshots.yml` runs daily at 04:00 `Asia/Seoul` (`19:00 UTC`) with `--respect-schedule` (plus manual `workflow_dispatch`):
- **Default cadence**: weekly on Sunday in each trip's `clocks.home.timeZone`.
- **Trip window**: daily from 14 days before the trip's first day through 1 day after its last day (inclusive).
- **Publication flow**: when a snapshot changes, the workflow runs `npm test`, opens or refreshes a PR from `chore/sync-trip-snapshots` to `main`, and requests a squash merge after required checks pass. `Validate` runs on the PR under the existing branch protection.
- **GitHub setup**: enable **Allow auto-merge** in repository settings. Set the `SNAPSHOT_SYNC_TOKEN` Actions secret to a fine-grained PAT limited to this repository with Contents and Pull requests write access. The workflow uses it only for pushing the sync branch and managing its PR. Replace the secret before the token expires.

<a id="planning-transition"></a>

### Existing planning files

1. Compare files/app; save file-only confirmed facts and resolve conflicts using current valid information. If app is current, nothing to transfer.
2. Retain itinerary/budget files as candidate routes/dated history/estimates. Mark purpose/date and app ownership of confirmed itinerary/actual expenses. No deletion or continuous duplication needed.
3. Keep new research/booking evidence in trip `planning`; save confirmed facts in app. Files do not auto-sync.

No DB/folder migration needed. Configuration supplies defaults; active-trip changes use app saving, not Git deployment. See [reuse](#new-trip).

## Existing-app refinement validation and deployment

[Plan](LEGACY_UI_REFINEMENT_PLAN.md): branch `codex/legacy-ui-refinement` from deployed `1ff42eb`. [October 24 record](archive/2026-10-24-legacy-ui-refinement.md) owns results/limits. Unit/full browser runners include synthetic navigation tests; captures: `docs/ui-concepts/previews/legacy-refinement-implementation/`. Device keyboards/zoom remain distinct from emulation.

Deploy only reviewed root refinement/tests/docs to main; verify Validate/Pages. Do not merge Daylight wholesale or regenerate its existing public artifacts. No SQL/schema/server changes. Users preserve drafts, close/reopen online, check desktop sidebar/mobile bottom navigation and theme. Record publication/real-data saving separately from local regression results.
