# Project Guide

For readers familiar with basic HTML who are learning JavaScript, SQL, and Supabase. The current US West app writes `schemaVersion 6` (KRW/USD); older saved documents normalize in memory without automatic public saves. New trips use `schemaVersion 7` to bind configurable currency pairs. [Usage](USER_GUIDE.md) and [operations](OPERATIONS.md) are maintained separately.

## Contents

- [Architecture](#architecture)
- [Files and runtime](#files)
- [Startup and cache](#cache)
- [State and rendering](#state)
- [Saving, conflicts, and drafts](#saving)
- [Ledger and timetable](#ledger-timetable)
- [Photos and maps](#media)
- [Offline files and imports](#offline)
- [Supabase and SQL basics](#sql-basics)
- [Server schema and permissions](#schema)
- [Public data and backup](#security-backup)
- [Glossary](#glossary)
- [References](#references)

<a id="architecture"></a>

## Architecture

Think of the app as a shared electronic travel noticeboard.

| Technology | Analogy | Responsibility |
|---|---|---|
| GitHub repository | Blueprint archive | HTML, configuration, SQL, documentation |
| GitHub Pages | Noticeboard installer | Publishes static HTML/CSS/JavaScript |
| `index.html` | Frame, buttons, mechanisms | UI and browser behavior |
| `trip-config.js` | Trip information cards | Title, dates, zones, defaults, connection settings |
| Supabase Database | Current and previous notebooks | Current document and latest 50 versions |
| Supabase Auth | Editor access check | Account/password authentication |
| Supabase Storage | Photo archive | Compressed images and thumbnails |
| Supabase Realtime | Change announcement | Notifies browsers of new saves |
| SQL | Construction instructions | Tables, functions, permissions, policies, bucket |
| IndexedDB | Visitor's large local copy | Public cache and unsaved drafts per trip |
| localStorage | Small sticky note | Last activity and theme preferences |

HTML alone displays the interface; Supabase provides shared current data and controlled editing.

```mermaid
flowchart LR
    Code[App code and defaults] --> Pages[GitHub Pages]
    Pages --> Browser[User browser]
    Browser <--> DB[(Supabase Database)]
    Browser <--> Auth[Supabase Auth]
    Browser <--> Storage[Supabase Storage]
    DB --> Realtime[Realtime]
    Realtime --> Browser
    Cron[cron-job.org] --> Health[trip-db-health]
    Health --> DB
```

Pages serves files; browser JavaScript renders and manages data; Supabase handles persistence, login, and authorization. Git history and trip versions are independent: restoring either does not restore the other.

<a id="files"></a>

## Files and runtime

- `index.html`: generated root trip-selector hub (`src/hub/index.html`) linking to each trip directory without registering a root service worker.
- `<slug>/index.html`: generated standalone HTML/CSS/dialogs and `tripAppV4` per trip (`us-west-2027/`, `bali-2027/`); edit shared source modules in `src/`. An immediately invoked function limits variable collisions.
- `<slug>/trip-config.js`: generated from `src/trips/<slug>/config.js` (settings), `src/trips/<slug>/days.js` (initial itinerary), and optional `src/trips/<slug>/snapshot.json` (synced full published document exposed as `window.TRIP_PUBLISHED_SNAPSHOT`). `days` generates date tabs and itinerary.
- `src/trips/registry.mjs`: single source of truth listing all built trips (`slug`, `tripId`, `schemaVersion`, `palette`, `chrome`, `manifest`, `assets`).
- `trip-config.template.js`: [new-trip starting point](OPERATIONS.md#new-trip).
- `supabase_setup.sql`, `register_trip.sql`: shared schema and per-trip registration; they do not run when visiting the app.
- `assets/`, `<slug>/assets/`: root holds the bundled UI font (`PretendardVariable-1.3.9.woff2`) and license; `build-app.mjs` copies the font and each trip's static photos/maps into `<slug>/assets/` so each trip's service worker can cache them within its own scope. User uploads belong to Storage.
- `test.html`, `test2.html`: iframe previews using `us-west-2027/index.html?previewDate=...` during/after travel; ordinary URLs use current time.
- `<slug>/manifest.webmanifest`, `<slug>/pwa.js`, `<slug>/sw.js`, `<slug>/icons/`: generated per-trip PWA installation and directory-scoped static caching.
- `supabase/functions/trip-db-health/`: separately deployed [health function](OPERATIONS.md#db-health).
- `scripts/check-trip-sql.mjs`, `tests/fixtures/trip-sql-*.sql`: isolated PostgreSQL execution of saves, permissions, concurrency, and upgrades; see [coverage](OPERATIONS.md#validation).
- `scripts/browser-diagnostics.mjs`, `scripts/browser-fixtures.mjs`: shared diagnostics and synthetic browser fixtures.
- Browser fixture APIs replace one inert composition comment only in synthetic test servers; production exposes no test API.
- `.gitattributes`: LF normalization. `.git/` is version-control metadata and must not be edited directly.
- Local `reference.html` and `.agents/skills/`: design references, not deployment requirements.

`tripId`, `schemaVersion`, and `cacheNamespace` also populate HTML identity attributes. `data-offline` distinguishes online originals from working copies. Online `offlineEmbeddedState` is JSON `null`; export embeds actual state.

<a id="source-modules"></a>

Validation uses `scripts/check-ci.mjs` for strict environment checks, child-process lifecycle, stage results and full/partial labels. The Validate workflow aggregates three subsets before inspecting a same-SHA Jekyll artifact; only a main push may deploy. Procedures live in [Operations](OPERATIONS.md#validation).

### Editable source map

| Source | Responsibility |
|---|---|
| `src/index.html`, `src/html/*.html` | Shell and coherent dialog, ledger-template and timetable groups; includes preserve generated bytes |
| `src/theme.js` | First-paint theme and theme controls |
| `src/styles.css`, `src/styles/*.css`, `src/styles/palettes/*.css` | Ordered cascade layers; per-trip palette files (`us-west.css`, `bali.css`) own light/dark color roles |
| `src/views.js` | Shared controls and reader startup in `#tripViews` |
| `src/app.js` | Full app startup in `#tripAppV4` for online and working copies |
| `src/app/config.js`, `runtime.js` | Configuration/scaffold and immutable environment/identity; no feature state |
| `src/app/currency.js`, `ledger-domain.js` | Complete pure factories: immutable currency policy, exact arithmetic/input calculation and legacy normalization |
| `src/app/ledger.js`, `categories.js` | Private ledger data/form buffers, display, labels, editing and delegated controls; category normalization helpers |
| `src/app/timetable-core.js` | Complete pure factory for time parsing, masked clock editing, classification and interval layout |
| `src/app/timetable.js`, `trip-clock.js`, `navigation.js`, `schedule-editor.js` | Trip times, views and navigation |
| `src/app/document.js` | DOM capture/normalization/apply, sanitization, legacy repair and input/focus preservation; normalization receives an explicit fallback |
| `src/app/document-session.js` | Private baseline/revision/remote candidate, dirty/preview, write blocking and history transitions |
| `src/app/draft-storage.js` | Private IndexedDB transaction/ownership/checkpoint protocol, verified deletion, memory fallback and public cache migration |
| `src/app/drafts.js` | Private draft scheduling/deferred recovery; guards call storage synchronously before awaiting durability |
| `src/app/document-workflow.js` | Published baseline/cache, hydration/refresh and page lifecycle coordination |
| `src/app/editing.js` | Private save/auth action state, state/history UI, full-save and editing/logout policy |
| `src/app/dialogs.js`, `session.js` | Private dialog/focus/choice state and editor identity/activity state; explicit initialization and disposal |
| `src/app/trip-repository.js` | Raw published reads, revision RPC, version transport and owned Realtime cleanup; callers retain workflow policy |
| `src/app/checklist-view.js`, `checklist.js` | Shared PREP display, deadlines and filters. Only the full app binds check changes, queue and editor. |
| `src/app/comparison.js` | Plain-summary comparison; document adapter owns DOM-to-summary projection |
| `src/app/photo-resources.js` | Local photo identities across immutable Storage paths, URLs and embedded bytes |
| `src/app/imports.js`, `versions.js` | Separate private import and version request/selection/cache lifecycles; preview/apply route through document actions |
| `src/app/photo-service.js`, `photos.js` | Encoding/hash/immutable transport and private photo/map selection/rendering, respectively |
| `src/app/exports.js` | Complete editable/read-only artifact pipeline with explicit operation/photo collaborators |
| `src/app/startup.js` | Explicit construction, callback wiring, binding and ordered initialization |
| `src/app/utilities.js`, `ui-helpers.js` | Small shared helpers and status/storage-warning UI |
| `src/trips/registry.mjs`, `src/trips/<slug>/*` | Multi-trip registry, per-trip settings, default itineraries, static photos and icons |
| `src/hub/index.html`, `src/pwa/*` | Root trip-selector hub template and shared PWA/service-worker templates |
| `src/trips/<slug>/slides.html`, `slide-assets/` | Optional deck with Open Graph tags inserted after the title. All other bytes and declared media are preserved. |

Sources have explicit include order, not browser ES-module loading. Factories own migrated state and receive explicit collaborators; startup connects cyclic workflows with callbacks. Feature listeners bind once to stable roots and resolve current nodes after document replacement. Unit tests load complete factory files through `tests/helpers/factories.mjs`. `scripts/build-app.mjs` reads `src/trips/registry.mjs`, expands root-relative `@include` lines and allowlisted trip template tokens under `src/`, normalizes LF, and writes committed root `index.html` plus each `<slug>/` directory (`index.html`, `trip-config.js`, `manifest.webmanifest`, `sw.js`, `pwa.js`, `icons/`, `assets/`). It rejects path escapes and cycles; `--check` rejects stale outputs without rewriting them. No runtime requests, bundler dependencies or extra runtime stylesheets are introduced. Exports remain self-contained. Search/edit `src/`; inspect generated output only for deployment/debugging.

Domain calculations receive explicit currency/category/date inputs. The document adapter retains the DOM-based saved format; it does not maintain a parallel live document. Session snapshots are copied, and named transitions distinguish publication, recovered baselines, PREP reconciliation and preview. Storage reports committed/verified outcomes; workflow code decides recovery and discard. The repository preserves SDK errors/status/signals and never decides retries. Full saves and PREP patches retain separate policies; uncertain writes are verified once rather than automatically resent. Version requests retain their own cancellation/generation guard, separate from the editing operation handle used by photos/exports.

Editor entry uses a generation invalidated by Cancel, replacement requests and sign-out. Authentication captures its purpose; awaited login/session/recovery/document reads must still belong to the current entry before continuing. Cancel stops the requested action even if the SDK completes authentication. Sign-out invalidates entry synchronously before asynchronous cleanup.

Map entry and document sanitization share HTTPS URL parsing with a required hostname; valid original queries/fragments remain unchanged. Category icon buttons expose one `aria-pressed` selection with short names, updating in place to retain keyboard focus. Read-only exports include a standalone photo modal with focus confinement, restored background inert/ARIA state, scroll locking, history-synced back dismissal and trigger-focus return; it needs no network runtime.

### Typography

The existing app uses self-hosted [Pretendard](https://github.com/orioncactus/pretendard) Variable 1.3.9 (`assets/PretendardVariable-1.3.9.woff2`, 2,057,688 bytes), licensed under [SIL OFL 1.1](../assets/OFL-Pretendard.txt). `--font-ui` supplies the shared family and system fallbacks; controls inherit it, and the time editor uses tabular digits. Preload and `font-display:swap` keep text visible while loading. Icons and colors are independent of the font.

Worker v4+ precaches the font as a static asset and buffers full `networkFirst` bodies inside the four-second deadline so interrupted downloads fall back to the cached copy while cache quota errors still return valid online responses. Whenever a service worker reconstructs a `Response` from a decompressed body (`arrayBuffer()`/`text()`), it must strip `content-encoding` and `content-length` from cloned headers; otherwise gzip-compressed CDNs like GitHub Pages poison cached manifests/HTML and break mobile Chrome PWA installation. Install icons (`180`, `192`, `512` PNG) stay normalized to 8-bit sRGB single-`IDAT` PNGs with `iconVersion` query busting, and home-screen labels stay compact (weighted width <= 16; CJK/Hangul = 2, ASCII = 1) to prevent iOS SpringBoard space stripping. Editable/read-only HTML exports embed the font as a data URL and remove its relative preload; re-exporting embedded copies needs no font request. If the font cannot be fetched within eight seconds, export keeps the content and uses the system fallback. Canceling export still cancels the download. Daylight and historical UI previews retain their existing typography.

<a id="color-palette"></a>

Ledger entry values use 16px type and labels 13px, preserving 44px controls at 320px and above. Rate and expense-edit values also use 16px.

### Color palette

The US West site's navy/coral palette (`src/styles/palettes/us-west.css`) is the approved baseline (2026-10-25), and Bali uses Ubud Forest & Terracotta (`src/styles/palettes/bali.css`). Each trip's palette file is the source of truth for its UI color roles. The build embeds its `PALETTE START` / `PALETTE END` block inside `@layer theme` in `<slug>/index.html` and injects `data-theme-color-light` / `data-theme-color-dark` for browser chrome; editable/read-only HTML exports include the trip's palette and light `theme-color` automatically, with no extra stylesheet fetch or runtime asset.

| Role | Tokens | Use |
|---|---|---|
| Canvas and surfaces | `--canvas`, `--paper`, `--surface`, `--surface-alt`, `--surface-hover`, `--surface-selected` | Page, cards, groups and selection |
| Text and borders | `--ink`, `--heading-ink`, `--muted`, `--placeholder`, `--line`, `--line-strong` | Reading hierarchy and boundaries |
| Actions | `--accent`, `--accent-hover`, `--on-accent`, `--solid`, `--on-solid`, `--focus` | Coral actions, navy controls and keyboard focus |
| Timeline markers | `--timeline-accent`, `--timeline-accent-hover` | Schedule dots and legacy coral treatments |
| Header | `--header-*`, `--canvas-glow-*` | Composed navy header, clocks, progress and page glow |
| Ledger amount pairs | `--ledger-base`, `--ledger-quote` | Base amount followed by the teal quote amount in parentheses; expense rows and category totals |
| Ledger totals | `--total-*` | Composed navy total card, labels and breakdown divider |
| Status and links | `--red`, `--danger-*`, `--on-danger`, `--warning-*`, `--link-*`, `--link`, `--edit-bg`, `--overlay` | Errors, warnings, checklist deadline bars/tints, navigation and editing feedback |
| Timetable categories | `--activity-*`, `--food-*`, `--transit-*`, `--stay-*`, `--other-*` | Each category's line, background and text |

Light defaults are followed by screen-only dark overrides in the same block. Printing uses light colors. Header and total-card colors deliberately stay composed in both themes; do not invert them automatically. Legacy `--cream`, `--navy` and `--blue` names alias `--canvas`, `--heading-ink` and `--timeline-accent`; use the role names for new code. `--accent` and `--timeline-accent` intentionally differ: readable action red versus brighter timeline coral.

Change role values in `src/styles/palettes/<trip>.css` rather than adding a competing root block, a production palette JSON, or per-component theme overrides. Historical component layers still contain fallback/one-off literals; their overridden values are not the current core palette. New reusable colors belong in each palette block; preserve one-off photographic overlays unless their treatment is in scope. Platform chrome (`chrome` in `src/trips/registry.mjs`, generated `manifest.webmanifest`, and `src/trips/<slug>/icons/`) updates alongside each trip's palette.

Theme choice remains a per-browser brightness preference, excluded from trip documents, drafts and versions. No palette selector or data migration is introduced. [Operations](OPERATIONS.md#palette-maintenance) owns change/review steps; [the dated record](archive/2026-10-25-current-palette.md) owns verification evidence.

### CSS rule ownership

`foundation.css` declares the font and layer order. `src/styles.css` preserves source order; rules were not flattened or relocated during ownership refactoring.

| Layer/file | Existing responsibility |
|---|---|
| `base`, `itinerary`, `timeline` | Foundation controls/panels, initial day/PREP layout, schedule rails/cards |
| `session` | Authentication and shared dialog structure |
| `modern` | Header, navigation and card appearance from the earlier refinement |
| `features` | Editor/PREP/media/import/version/export controls |
| `ledger`, `timetable` | Their respective views/forms and responsive geometry |
| `theme` | Palette include and light/dark component treatments |
| `refinement` | Final navigation, spacing, touch targets, focus/error and responsive adjustments |

For a component edit, inspect its feature layer, then matching `theme`/`refinement` overrides and media rules. Account for specificity and `!important`; do not remove apparent duplicates or reorder layers as incidental cleanup. Palette roles remain the color source of truth. Exact computed-style/screenshot parity is the preservation gate described in Operations.

<a id="cache"></a>

## Startup and cache

`hydrate()` builds defaults, starts the live Supabase read immediately, and inspects local fallback copies (IndexedDB public cache and optional bundled `window.TRIP_PUBLISHED_SNAPSHOT`, picking the higher revision with IndexedDB winning ties). If an online read takes longer than `localPreviewMs` (1.2s) and a valid local copy exists, `hydrate()` displays that local copy immediately (`저장된 일정 표시 중 · 최신본 확인 중`) and reconciles cleanly when the server responds (adopting newer revisions or deferring them if editing started). Fast online reads adopt the shared document directly, write the IndexedDB public cache, subscribe to Realtime (reconciling once on subscribe/resubscribe), and check authentication. Failed or offline reads fall back to the newer of IndexedDB public cache and bundled snapshot (persisting bundled snapshots into IndexedDB, unless a newer refresh already succeeded), then configuration defaults. Each public-cache write compares revisions in one read/write transaction. The first valid cached record wins equal revisions, including revision zero for unversioned legacy data. A newer record stays available in the writing tab if its transaction fails. Once durable, it is available to new tabs.

`selectInitialTab()` uses the device's `VISITOR_TIME_ZONE` date and stops overriding navigation after user selection. Both world clocks and trip progress refresh every minute and on return to the foreground (`visibilitychange`).

IndexedDB holds public state, per-tab drafts, staged photos, baseline state/revision. localStorage holds the last activity time and deployment-specific theme. Online activity and sign-out use the same storage key and BroadcastChannel for a normalized Supabase URL and editor email on this origin. Offline or unconfigured copies fall back to the trip namespace. Drafts, public caches and themes remain trip-specific. Theme is excluded from trip documents/versions. Browser storage is neither shared between devices nor permanent backup.

The PWA fetches static UI/configuration network-first with cache fallback on failure or after four seconds. Shared reads have an independent eight-second timeout. The service worker excludes Supabase Auth, database, and photo Storage traffic. Installation does not cache all photos.

Editor entry, refresh, and Realtime share one adoption rule: remote revisions must exceed the published baseline and cannot precede the newest pending candidate. Duplicate notifications leave history and cache untouched. Starting a refresh or receiving a newer Realtime update invalidates earlier refresh results and errors. Editing, drafts, previews, and checklist saves defer application while retaining only the newest remote candidate; a later refresh can adopt that candidate after deferral ends. Historical preview remains independent of the published revision and cache. Lost notifications do not undo successful database writes.

<a id="state"></a>

## State and rendering

### Navigation and theme

The build reads the trip list title, date range, and route from each trip configuration and sorts by `tripStart`. The shared trip header uses a relative link to the parent directory so the list works under the Pages project path. Standalone files show a mode label in its place.

The builder adds static Open Graph tags to the hub, planners and slides. Each page has its own absolute URL. The [preview settings](OPERATIONS.md#link-previews) use public registry data. The Pages check verifies shared JPEGs in `assets/share/` separately from the offline shell. Downloaded HTML omits these tags.

An optional registry `slides` entry makes the trip details and mini album sibling links to `./<slug>/` and `./<slug>/slides.html`. The hub loads only the album thumbnails or falls back to the trip icon. The presentation loads on navigation. The builder and Pages checker share the slide file list, including thumbnails. These files stay outside the app, offline shell and exports. See [updating slides](OPERATIONS.md#trip-slides).

The registry's `headerArt` enables `src/styles/landscape-header.css` for US West (`canyon`) and Bali (`ubud`). Each palette defines the cover, shading and crop. Register the cover under the trip's `assets` for offline use. The trip list, app and manifest share the trip's versioned icons. Exports inline the palette cover and versioned `--header-mark` as data URLs. Failed requests remove the corresponding rule and use a plain header or omit the mark. See the [Ubud review](archive/2026-12-15-ubud-header.md).

One `.bottom-nav` outside `main` selects existing day radios without duplicating itinerary DOM. `lastScheduleDay` remembers only this run's itinerary date and does not override initial-screen logic. `timetableActive` preserves view choice; PREP/ledger hide the timetable, dates, and view controls. Leaving itinerary sections calls `pauseScheduleEditing()` to checkpoint pending input and exit `body.editing` while retaining drafts and undo history (`beginEditing()` preserves history when current state still matches `history[historyIndex]`), so PREP/ledger controls stay immediately usable. Clock/shared-state refreshes do not reset navigation. `applyStatePreservingInputs` retains unadded expense input and auto-expands the mobile collapsible entry form when unsubmitted input exists.

The final `@layer refinement` CSS layer defines the slim header (retaining prominent D-day status), 12px+ type floor, mobile bottom-sheet dialogs, consolidated `#toolsToggle`/`#toolsMenu` popover, fixed navigation/safe-area spacing, ledger controls, and theme menu. All `refinement.css` rules stay inside `@layer refinement`. A `ResizeObserver` in `navigation.js` measures visible sticky bar heights (`.tabs`, `.editor-bar`, `#previewBanner`) into `--tabs-height`, `--editor-bar-height`, `--preview-banner-height`, and `--sticky-top-offset` (`scroll-padding-top`) while keeping `.day-radio`, `.tabs`, `.editor-bar`, and `#previewBanner` as direct `body` children. The same `.bottom-nav` becomes a 232px left sidebar at screen widths of 1024px or more (with `.sidebar-brand`, live `.nav-badge` counts, `.sidebar-pending` unsaved indicator, and `.sidebar-footer`); body padding reserves its space. Smaller screens keep bottom navigation. Both HTML exports reserve the same screen space for navigation. Print removes it. Expense entry starts collapsed on mobile (`< 768px`), collapses after Add unless the transient `role="switch"` (`계속 입력`) toggle is active, uses two columns at 1100px or below and three on wider screens, retaining navy/coral and theme tokens. Transient presentation nodes (`.prep-progress`, `.check-group-label`, `.checklist-filter-empty`, `.schedule-kind-badge`, `.schedule-more`, `.day-add-row-btn`, `.expense-repeat-row`) are included in `TRANSIENT_MARKUP_SELECTOR` so saved `schemaVersion 6`/`7` snapshots remain canonical; checkbox capture/apply/export queries scope strictly to `.prepday .checklist input[type="checkbox"]`.

`#toolsToggle` / `#toolsMenu` follows the same accessible popover pattern as `#themeToggle` / `#themeMenu` (Esc, outside click, focusout closing); `#versionsBtn` sits directly on `.editor-bar`. `dialogs.js` falls back to `#toolsToggle` when closing a dialog launched from inside `#toolsMenu` and to `.schedule-more > summary` if a schedule-card disclosure closed before dialog dismissal. `dialogs.js` also synchronizes `openDialogStack` with same-URL `history.pushState` / `popstate` entries (`__tripDialog`) so browser or mobile back dismisses the top dialog via `closeTopDialog()` without leaving the app, holding `history.scrollRestoration = 'manual'` while dialog entries are active so `history.go()` unwinding does not revert programmatic scrolling (such as chronological schedule-row scrolling), and skipping `history.go()` during `dispose()`.

Independent `tripThemeBootstrap` synchronizes `aria-expanded`, native radios, and effective-brightness icon. Selection/Esc restores button focus; outside click/focusin does not steal it. Storage-failure messages remain outside the menu. Theme is not part of state/drafts/versions.

### Daylight metadata compatibility

Further Daylight development/rollout is paused. Preserve `daylight/`, the candidate branch, and historical reviews; this branch's root remains the existing app.

Schema 6 uses `data-check-important="true"` on PREP labels (omitted means false) and `data-stay-checkout="YYYY-MM-DD"` on original `.timeline-row` elements. The latter identifies accommodation and checkout. Start comes from the panel's configured date; real dates/trip bounds are validated. Stay selection uses a half-open interval excluding checkout.

`checklistItems`, `patchChecklist`, and `checklistShape` carry importance through checkbox saves and list merges. Importance-only changes count as list conflicts/version differences. `sanitizeMarkup` removes invalid elements/values; `buildDiff` describes importance and checkout changes. The existing app has no dedicated controls for these attributes. See [candidate history](archive/2026-10-23-daylight-implementation.md) for Daylight-only views/settings.

Unpatched old apps may erase metadata. Parallel-use compatibility updates five functions: `checklistItems`, `checklistShape`, `patchChecklist`, `stateSummary`, `buildDiff`, preserving existing UI. Import/restore comparisons show both attributes. Reopen old windows to load the patch.

`daylight/` is generated from the preserved candidate's `index.html`, never from the current legacy root. It shares tripId, Supabase, editor, and photo bucket, but adds `_daylight` to cacheNamespace. Draft/theme/public cache are separate; default same-origin Supabase authentication is shared. Copied PWA/icons/default photos isolate worker scope and installation identity under `/daylight/`. That parallel-app generation introduced no schema/RPC/permission changes. See [operations](OPERATIONS.md#daylight-live) and the schema-6 write restrictions below.

### Stored object

Supabase stores a complete state object as JSON, rather than HTML alone:

```json
{
  "schemaVersion": 6,
  "html": "<section class=\"day prepday\">...</section>",
  "expenses": [{
    "id": "expense-example", "name": "Airport taxi",
    "amountKrw": 50750, "amountUsd": 35,
    "amountSource": "usd", "appliedExchangeRate": 1450,
    "date": "2027-01-25", "categoryId": "transport"
  }],
  "categories": [{ "id": "flight", "name": "Flights", "icon": "✈️" }],
  "exchangeRate": 1450,
  "exchangeRateUpdated": "2026-08-20",
  "budgetKrw": 0,
  "checks": [true, false, true]
}
```

Itinerary/checklist markup is already complex DOM. Saving `<main>` as a string preserves flexible cards, text, dates, and photos with less implementation work than separate tables, but requires `schemaVersion`/`normalizeState()` compatibility when markup changes. Ledger arrays make arithmetic and category aggregation reliable. The separate `checks` array preserves live checkbox properties that `innerHTML` alone may miss.

View-mode checks call `requireEditor('checklist')`; canceled authentication restores the original checkbox. Authenticated saves patch stable IDs onto the latest document using revision checks, excluding other drafts. An outstanding PREP editor read cannot open the dialog after logout, cancellation, or a newer editor request. Offline checks remain local. [Usage](USER_GUIDE.md) is authoritative.

`commitChecklistPatch` verifies ambiguous writes with one bounded public read: checkboxes match stable ID/value; list edits match ordered IDs/text/importance/due date, allowing subsequent completion changes. Verified snapshots retain newer remote content and completion flags. Unverified outcomes retain confirmed local state/list inputs with an uncertain-result message, never automatically resending. Explicit retries skip an unchanged patch. Unrelated drafts/history remain private; differing remote content stays pending under the existing conflict baseline.

Checklist items optionally persist `data-check-due="YYYY-MM-DD"` on `.prepday .checklist label` (omitted when unset; validated to real calendar dates in `sanitizeMarkup()`). `refreshChecklistDeadlines()` renders transient `.prep-progress`, `.check-group-label` (default unfiltered order only), interactive `.checklist-summary-bar` filter buttons (`data-check-filter` for `all`/`overdue`/`soon`/`ok`/`tbd`/`done`, hiding non-matching rows with `data-filter-hidden="true"` without altering DOM order, `checks` indices, or dirty state), `.checklist-filter-empty`, `.check-due` badges, `data-due-status` (`overdue`, `soon` within 7 days in `HOME_TIME_ZONE`, `ok`, `tbd`, `done`), and optional temporary CSS flex `order` sorting (`마감 임박순`). `captureState()` and `sanitizeMarkup()` strip transient deadline/filter markup and attributes so saved snapshots remain canonical; both exports restore view settings separately and print every item. `stateSummary()` and `buildDiff()` include due-date changes.

<a id="currency-binding"></a>

### Currency binding for new trips

`ledger.currencies = { base: "KRW", quote: "JPY" }` selects two distinct ISO currency codes. `defaultExchangeRate` is base units per **one** quote unit. `src/app/currency.js` supplies symbols, Korean labels and ISO minor-unit precision; `ledger.js` uses that precision for exact conversions, validation and totals. Inputs, settings, CSV, diffs and both HTML exports use the same policy.

Schema 6 remains KRW/USD with its existing state shape and draft keys. New trips use schema 7 and store `currencyCodes: {base, quote}` in every snapshot, draft, version and offline file. Historical field names `amountKrw`/`amountUsd`, source values `krw`/`usd`, and DOM IDs remain storage slots for base/quote, not instructions to reinterpret old money. An unstamped pre-7 document means KRW/USD only; missing schema-7 codes or a mismatched pair stops reads/writes before applying data. Use a fresh trip ID/cache for a new pair. No conversion of existing production data or new SQL is required; the existing RPC schema-downgrade guard protects schema-7 trips from old clients.

Snapshot sync, build and app reads reject a pre-7 document labeled with another currency pair, even if its label matches the new trip. `budgetKrw` is still unused compatibility metadata. Existing Daylight remains unchanged and is not a supported client for schema-7 trips.

### State functions and import protection

Working-copy import checks both version declarations before migration or a public read. The embedded version may be older than the HTML wrapper. It defaults to the wrapper version when absent and cannot exceed it. From schema 6, working copies require an expense array, a nonempty category list and one boolean per PREP label. Check types before migration and verify the count against the sanitized markup.

`captureState()` clones `<main>`, strips `TRANSIENT_MARKUP_SELECTOR` editor-only tools, empties generated ledger lists/summaries, and collects HTML, expenses, categories, rates, budget, and checks.

`applyState()` clears the unsubmitted ledger amount buffer unless submission is pending (`entryPending()`), restores HTML/data, redecorates dates/checklists/rows, recalculates ledger output, applies checks, and restores editability for the current mode. `applyStatePreservingInputs()` (used for remote refreshes, checklist patches, saves, and Undo/Redo) retains all unadded `.add-expense` fields, buffer values, and caret focus. Historical preview saves unadded entry fields before entering preview, clears them during preview, and restores them on exit.

`normalizeState()` fills missing defaults and converts old representations. `sanitizeMarkup()`, `captureState()`, and `stripTransient()` share `TRANSIENT_MARKUP_SELECTOR` (including `.schedule-map-delete`, `.note-delete`, `.tour-costs-actions`, `.reference-link-actions`, and legacy `.check-delete`/`.check-actions`). Imports pass through `sanitizeMarkup()` to strip executable scripts, iframes, event handlers, and disallowed URLs (including whitespace). Image `src`/`data-full-url` are validated and `srcset` removed. Missing/duplicate event/check/photo IDs are repaired before comparison, preserving unique IDs and using deterministic generated IDs so comparison/apply identify the same items.

<a id="saving"></a>

## Saving, conflicts, and drafts

`requireEditor()` checks the session; Supabase Auth verifies passwords. Server UUID mapping/RLS makes the final authorization decision. `persistState()` saves full itinerary/ledger state; `commitChecklistPatch()` applies only stable-ID checklist changes to the latest document. The repository sends the same revision-checked RPC for both workflows:

```javascript
client.rpc('save_trip_document', {
  p_trip_id: TRIP_ID,
  p_content: normalizedState,
  p_expected_revision: baseRevision,
  p_version_note: note,
  p_version_summary: summary // optional { source, areas }; falls back to 4-arg RPC on pre-migration DBs
})
```

The [local itinerary CLI](OPERATIONS.md#ai-itinerary-cli) uses this same [Supabase save contract](#server-schema-and-permissions). It selects the target trip via `--trip <slug>` (default `us-west-2027`), loads the trusted local `<slug>/trip-config.js` for routing, and validates the live schema-6 or schema-7 document (including matching `currencyCodes` for schema 7). The parser finds the closing tag of the requested top-level day and inserts one stable `ai-<request-id>` row by source offset. It preserves the rest of the HTML and JSON. The Windows helper verifies the editor via `is_trip_editor`, stores the password using DPAPI per `tripId`, and sends a short-lived token through a private process pipe. The CLI verifies the published row and version note after the RPC. It retries a definite revision conflict once and uses retained history and a local per-request record to keep uncertain saves from being repeated.

[`trip:edit`](OPERATIONS.md#trip-edit) shares the transport and editor helper. The [HTML editor](../scripts/trip-edit-html.mjs) patches source ranges, moves whole rows and keeps each checklist flag aligned with its label. The [ledger editor](../scripts/trip-edit-ledger.mjs) uses the app's currency and money factories, preserving untouched raw numbers. Preview hashes bind a normalized operation to one trip revision and result. A conflict requires another preview.

The [publisher](../scripts/trip-edit-publish.mjs) claims a per-trip UUID before sending and stores a separate receipt. Version summaries include the UUID and operation, note and content fingerprints alongside the AI area counts. Recovery checks the receipt or matching version metadata and the saved snapshot, then reads the latest document. Old servers support direct receipt verification but may lack evidence for a lost response. Unknown outcomes keep the local claim.

The [photo CLI](../scripts/trip-edit-photos.mjs) converts [manifest entries](OPERATIONS.md#attach-photos) with Sharp and uses the app's immutable storage service with the Windows editor session. The HTML editor appends figures at source offsets. Photo IDs include the request UUID and manifest index. The saved proof records the photo count so recovery can verify both image sizes from the saved version. Public object uploads and the revision-checked document RPC are separate operations.

Baseline state/revision must describe the same moment, including recovered drafts. Legacy drafts without a baseline do not adopt a newer revision merely because checklist saving succeeded; remote changes require conflict review.

After photo preparation, document saving has a 12-second timeout followed by a latest-document read to verify uncertain results. [Photo limits](#media) are independent; 12 seconds is not the whole operation limit. Unverified saves retain the draft without automatic retry. Exceptions clear busy state. Applying a successful save preserves the next expense input/focus.

`refreshPublishedState()` and Realtime also use `applyStatePreservingInputs()`: retain unadded name, raw KRW/USD strings, provenance, date/category, focus/selection; deleted categories retain the new available fallback. This protects inputs during rendering but does not persist unadded values to documents/IndexedDB.

Dismissed recovery sets a deferred draft. New editing requires recovery or explicit deletion; background writes do not overwrite it. Per-tab drafts and Web Locks protect other tabs. Without Web Locks, another page's draft is not automatically claimed.

Text input updates dirty state and starts draft persistence immediately; only undo snapshots wait for the 400ms debounce. Undo/redo first cancels that timer and records any unrecorded current state, preserving the latest text for Redo without duplicate snapshots. A new edit after Undo replaces the redo branch. Lifecycle/sign-out boundaries compare current content with the saved baseline. Once storage ownership/recovery is initialized, `writeDraftRecord()` synchronously checkpoints the record in localStorage before awaiting IndexedDB. Matching checkpoints are removed after commit; recovery claims abandoned checkpoints with the same Web Locks as IndexedDB drafts, preferring the newer record. The page retains its ownership lock through storage failures/retries. Active or duplicated tabs cannot claim another live page's draft. Failed initialization or storage quota/denial can still prevent persistence; navigation protection and the storage warning remain necessary.

`openDraftDatabase()` does not cache failures, allowing retry. `writeDraftRecord()` waits for transaction completion and retains the newest in-memory draft on failure. Same-tab recovery prefers memory; reload can recover a checkpoint even when the IndexedDB write was interrupted. `clearDraftRecord()` clears memory/deferred flags only after verified IndexedDB deletion and checkpoint removal; generation checks protect newer writes. Explicit discard/latest-state switching first requires successful deletion. Storage warnings are excluded from exports. Shared saving can succeed independently; failed IndexedDB writes cannot complete offline saving. See [validation](OPERATIONS.md#validation).

The document controller retains the highest waiting revision during edits, preview, recovery, checklist changes and saves. On a clean exit it applies that revision with pending entry fields preserved, resets history and updates the public cache. A slower save response cannot clear a newer candidate.

Both HTML exports start with pristine dialog templates captured before interaction. Keep runtime dialog content out of serialized copies, including hidden nodes and attributes.

Deferred drafts may have `pendingDraft=false` because they are not applied. Checklist workflows query `draftWorkflow.isRecoveryDeferred()` before cleanup to retain the record/baseline.

`handleExternalSignOut()` saves the draft, defers recovery, and restores the last saved state, including under duplicate notifications. After reauthentication, `runPurpose()` runs recovery before itinerary/ledger/settings/import/save entry; dismissing recovery cancels that action.

Versions load metadata (`id`, `note`, `content_size`, `created_at`, plus optional `revision` and `summary` with automatic 4-column fallback on unmigrated servers) alongside the live public document, loading version content on demand. `verifiedLatestId()` marks a row as `최신 공개본` only when its `revision` matches the freshly read public revision. Preview preserves the original draft and unsubmitted ledger entry before entry; autosave/pagehide/refresh during preview retain original work, and editing/normal saves remain blocked. Comparisons always diff the freshly fetched public snapshot against the selected version; `renderDiff()` renders collapsible `<details class="diff-group">` lists with independent 80-item per-group expansion while keeping `<ul><li>` semantics. Restore uses a dedicated `publishRestore()` path that passes the compared public revision explicitly, bypasses ordinary draft conflict resolution (refreshing the comparison on revision mismatch instead of offering overwrite), enforces deferred-draft recovery first, requires **복원하고 공개** confirmation, and leaves preview only after verified success. Undo holds up to 100 in-memory states; the server retains 50 versions. `editing.js` also maintains a debounced/cached unsaved-area summary (`#pendingSummary` and `.sidebar-pending`) separate from transient `#status` messages.

An input event captures the document once for dirty checking and immediate draft persistence. Structural itinerary and media actions commit any pending history before mutating the DOM, then record the result. Inline itinerary fields expose named multiline textboxes while editing. Snapshot and export serialization remove those editor-only attributes so reading mode retains native semantics.

The session caches the normalized fingerprint of its private baseline and current undo entry. Baseline changes, history navigation, and history reconciliation invalidate those keys.

`buildDiff()` matches events by stable ID and compares day index, content (including detail notes, reference links and legacy `.tour-costs` blocks) and flattened order. Across-day moves show the configured old date → new date even when overall order is unchanged. Versions, imports and save conflicts compare the relative order of surviving schedule, PREP, expense and category IDs separately from additions and deletions.

Photo summaries compare full-image and thumbnail resources separately from IDs, captions, alt text and order. Decoded embedded bytes use synchronous SHA-256 to match immutable Storage filenames without network reads. Public Storage URL query/fragment changes are ignored. Asset and legacy-path exports record their source plus embedded digest; the source remains equivalent only while the bytes match. Replaced bytes invalidate that link. Old asset-only exports without this link may show an image change because their original bytes cannot be inferred locally. See the [F5 verification record](archive/2026-10-26-photo-comparison.md).

Version list/content reads share one interaction request identity and AbortController. Close, comparison dismissal, a newer selection/open, and sign-out invalidate pending work. Check identity, session and dialog visibility after content loading and draft persistence before opening comparisons or applying previews. Reads race cancellation with an eight-second deadline, even if transport ignores abort; only current results enter the five-item content cache. Loading/errors appear inside the fixed-header version dialog with inline retry controls (`#retryVersionListBtn` for list reads, `[data-version-retry]` repeating the exact failed preview or compare action). Dates group by `VISITOR_TIME_ZONE` with exact timestamp/time zone/byte size tucked inside a `<details>` element.

Idle warning occurs at 29 minutes; at 30, `scheduleSessionTimers()` or expiry in `getEditorSession()` calls `logoutPreservingDraft()`, reusing external-sign-out preservation. `recoverOnlineDraft()` checks authentication/expiry before prompting; signed-out refresh shows public state until reauthentication. Explicit Discard and sign out still deletes. `scope: 'local'` applies manual/automatic sign-out to this browser session and synchronizes its tabs.

<a id="ledger-timetable"></a>

## Ledger and timetable

Clock and timetable controllers reuse `Intl.DateTimeFormat` instances per zone. They compute offsets and zone labels for each timestamp or itinerary date so daylight changes remain visible.

Imported expenses normalize impossible dates to blank. ID repair reserves normalized IDs and assigns deterministic unused IDs to duplicates without changing expense amounts.

`amountKrw`/`amountUsd` are fixed amounts (base/quote in schema 7; see [currency binding](#currency-binding)). New base-only entries (`amountSource=krw`) store `amountUsd: null` and `appliedExchangeRate: null`; earlier saved schema-6 `krw` entries with numeric auto-calculated `amountUsd` and positive `appliedExchangeRate` remain accepted and preserved until their amounts are edited. Quote-entered expenses (`amountSource=usd`) auto-calculate `amountKrw` and store the positive calculation rate; `both` means manual entry for both currencies with `appliedExchangeRate: null`. Old `amount`/`currency` are not written. Lists, totals (`summarizeLedgerTotals` classifies `usd`/`both` as quote-paid and `krw` as base-only, hiding quote amounts on `krw` rows and totals while preserving stored values), CSV, and comparisons use these fields.

`decimalParts`/`roundRatio` use BigInt rational arithmetic and positive half-up rounding. They check safe currency minor units (KRW integers/USD cents in the current trip) and JSON Number round-trip precision. New input validation is separate from legacy reading: original decimal precision survives; only automatically calculated amounts round to their minor unit. Corrupt new amounts (such as `amountUsd: null` on `usd`/`both` or a non-null rate on base-only entries) throw errors instead of becoming zero or being recomputed at today's rate.

Each schema-5-or-earlier document, draft baseline, or version converts using its own `exchangeRate`; invalid rates use the configured default with a notice. Normalized schema 6 never reconverts. Reads do not save publicly; baselines normalize consistently. Original JSON is backed up once to localStorage `<tripId>_ledger_v5_backup`; failure is reported and old server versions remain unchanged.

`expenseInput`/`expenseEditInput` track raw strings alongside explicit `krwAuto` mode so active manual editing or clearing never overwrites the focused field back to a calculated value. Clearing base input while a valid quote is entered shows a fallback preview and an inline `[data-auto-krw]` control, and submitting blank base input saves the calculated base amount. Editor `original`/`touched` preserves amounts/rates for name-only changes. Comparing the original snapshot with latest entries prevents stale overwrite. Authentication waiting prevents duplicate Add; validation/calculation reruns immediately before insertion.

`assertSupportedSchema` rejects future formats before normalization. Compatibility errors reading shared documents/drafts set `documentWriteBlock`, blocking shared/PREP saves and draft write/delete. Daylight remains schema 5 and rejects loading and writing schema-6 shared data with a refresh notice. RPC locks the document/checks revision before rejecting lower-schema writes. Follow [deployment order](OPERATIONS.md#ledger-schema-6).

The expense array stores ID, name, both amounts, source, rate, date and category in display order. Rendering groups items by category once per refresh and uses the array index for move controls. Total spending sums all stored base amounts and breaks them down into base-only (`krw`) plus quote-paid (`usd`/`both`) payments. Category deletion moves entries to `deleted`. CSV includes unsaved data/current array order and escapes formula-like prefixes.

Ledger entry inputs/selects have a 44px minimum height. Row actions use at least 44×44px with 4px gaps across desktop/mobile; large amounts wrap above actions on narrow screens.

`budgetKrw`/`defaultBudgetKrw` remain compatibility-only fields; UI neither uses nor changes them, and `compareSummaries()` intentionally omits `budgetKrw` so removed-feature diffs do not surface in imports or version history. Schema 6 expands document JSON without new tables. HTML normalization replaces old ledger markup with current `moneyTemplateHtml`, preventing removed budgets/filters from returning after loading documents/drafts/versions/files. Filter variables/events/render paths are removed while expenses, budget values, importance/stay metadata, and order remain.

Timetable is a read-only projection. `timetable-core.js` provides `scheduleInsertIndex()` and `normalizeScheduleZone()` so `schedule-editor.js` inserts new exact-time events (and repositions edited events when start time or effective time zone changes) chronologically within their time-zone block without disturbing untimed labels or other zones, preserving trigger/title focus and scrolling the row into the safe viewport below sticky bars (`syncStickyOffsets()`) and above mobile bottom navigation. `timetable.js` tracks `matchMedia('(max-width:620px)')` from startup so narrow/wide resizes update the default 1-day/all-days view (preserving `timetableStart`) until an explicit user range selection (`[data-tt-range]`, `[data-tt-open-day]`, or clicking a day tab from overview). Start-only events have no inferred end; explicit intervals scale by duration, overlaps use columns, overnight spans continue. Unspecified/all-day/other-zone events are separate. Manual categories override keywords and survive state/version/offline round trips. See [usage](USER_GUIDE.md).

## Dialog focus

`showDialog()` records the trigger before showing a modal. Only the top dialog accepts focus. `#authDialog` stacks above all other dialogs (`z-index: 1450`) so re-authentication remains visible over open settings/editors. The stack applies `inert` to sibling regions and restores their previous attributes on close. Tab stays in the top dialog and Escape closes it. Non-composing Enter submits single-line inputs in `.add-expense`, `#expenseDialog`, `#categoryDialog`, `#mapDialog`, `#referenceDialog`, `#photoEditDialog`, `#scheduleTimeDialog`, `#settingsExchangeRate`, and `#noticeInput`. A child returns focus to its parent. Trigger selectors resolve replacement expense/category/time/photo/reference controls after rendering. The mutation observer handles closes, including simultaneous closes on sign-out. Schedule creation releases the dialog and its inert background before adding editable content so its focused title accepts typing in WebKit. Export cloning restores original inert attributes and hides dialogs.

Rate edits apply on Apply and close, Enter or Escape. Blur only validates. An untouched input follows live updates. Once typing starts, compare against the last displayed rate and recheck the shared value before overwriting. Reverting or retyping the starting value preserves the current rate, timestamp and history. Parsing rejects precision loss on a JSON number round trip.

Expense changes and category actions check the current target and pending shared changes. Category deletion also checks the affected IDs. Stale expense edits and category deletions show an alert in the active dialog because the background status is inert. Reopening clears the alert.

Expense and category edit/delete buttons include the item name in their accessible label. Category name, edited expense name, map and reference link inputs use local `role="alert"` errors with `aria-describedby` and `aria-invalid`. Invalid submission focuses the first invalid field; input and reopening clear stale errors through `setFieldError()`. `#checklistDialog` uses auto-sizing single-row textareas with header count/close and footer add/save controls, tracks focus on the moved row across button/keyboard/desktop-handle reordering, advances/adds on non-composing `Enter` (`Ctrl`/`Cmd+Enter` saves), and marks blank rows with `aria-invalid` until edited.

<a id="media"></a>

## Photos and maps

Attached photos use Storage; repository accommodation/map assets use Pages. Browser compression avoids transferring multi-megabyte phone originals to every viewer:

1. Select an event's photos; reject originals above 20MB each.
2. Decode and resize to at most 1600px on the long edge. Release the bitmap after drawing, including canvas setup failures. Verify WebP output or fall back to JPEG with white behind transparency.
3. Create at most 480px thumbnails likewise; reject compressed files above 5MB.
4. Convert both images to data URLs and stage them in the draft. Check cancellation after each encode and conversion. Create the gallery when the first photo attaches.
5. Final confirmed Save hashes the compressed bytes and uploads to hash paths, then replaces staged items with Storage paths/public URLs in the saved version.

Discarding before upload leaves no server objects. Upload UI provides progress/cancel; public data stays unchanged until save succeeds. Failed/canceled uploads can leave already uploaded objects; retry reuses hashes.

`withPhotoRequest()` limits HEAD existence checks to 10 seconds and uploads/export downloads to 60 seconds, including response bodies, per request rather than whole batches. `operationController` cancels pending/parallel work. Timeout/cancel/network errors are not absence. HEAD 400/404 proceeds to upload, accommodating [Storage's missing-object 400 behavior](https://github.com/supabase/storage/issues/323); actual permission/path errors surface in upload responses. Failure clears busy state and retains UI/IndexedDB photo drafts.

The pinned SDK's upload does not pass cancellation, so authenticated session/public-key requests directly POST to the same Storage endpoint, retaining MIME, one-year cache, `x-upsert: false`, and INSERT policy. Authentication waiting counts toward timeout; late authentication after cancellation sends nothing. No automatic retry.

Unreadable upload replies report the HTTP status and leave the draft intact. The exporter rejects empty downloads and checks the PNG, JPEG or WebP signature for generic MIME types before embedding. A saved file clears `data-staged` so the pending-upload badge no longer covers its photos. Import prepares embedded bytes for upload again.

There is no fixed photo-count limit; more photos consume more Storage, export size, and memory.

```text
us-west-2027/photos/<compressed-image-hash>.webp
us-west-2027/thumbs/<compressed-image-hash>.webp
```

JPEG uses `.jpg`/`image/jpeg`. Old PNG drafts convert to supported formats on save; WebP/JPEG drafts avoid needless recompression. Identical compressed bytes share hashes/URLs; existence checks reduce duplicate upload. Changed bytes create new URLs. New uploads request one-year caching. Thumbnails load lazily; full images load on viewer entry.

Removing a photo deletes its document reference, not its Storage object, because retained versions may use it. Manual cleanup must confirm absence from current state and every retained version.

Maps store only place name and HTTPS URL; external navigation needs internet. Static accommodation photos/map captures are WebP in `assets/`, deployed with HTML without Storage upload. Map captures are non-clickable location aids; separate Google Maps links provide directions. Capture filenames are hashed; `assets/airbnb.webp` is fixed. Follow [cache updates](OPERATIONS.md#deployment) for changes.

<a id="offline"></a>

## Offline files and imports

Offline working copies embed configuration, state JSON, and photos, remove Supabase, and set `data-offline="true"`. Existing local cache is applied. Saving persists the dirty local draft first, downloads a new working copy, and marks the offline draft clean only after export succeeds.

Both exports retain theme controls without the author's choice and store the selected panel, last day, timetable mode, explicit range and PREP filter/sort in `data-export-view`. These settings never enter the trip schema or comparisons. Print CSS reveals the daily panels and full checklist. Print events restore focus and page position.

The reader keeps rendered ledger values, disabled checks, timetable details and photo viewer. The only scripts are the theme bootstrap, theme controls, shared views and JSON display settings. It drops configuration, editing controls, draft IDs and the working-copy payload, including on re-export. Without JavaScript, all panels display sequentially. Photo download failures retain online URLs.

Imports validate trip ID, offline marker, supported positive-integer file/data versions, nonempty HTML, and usable panel/control structure in a detached document before comparison. Each configured day, PREP, and ledger must occur once with the correct classes; required checklist, row, and photo elements must exist. The ledger UI is rebuilt from the current template. Pre-v5 exports may omit unused days; restore empty day shells without adding default events. Legacy data without a version uses the file version.

Sanitized differences cover itinerary, PREP, ledger, categories, and rates against latest public state. Recheck immediately before apply; changed revisions require recomparison. Adopt the compared baseline only after rendering succeeds. Unexpected application failures restore the original DOM nodes, ledger, and expense input buffer; the applying flag always clears. Rejection leaves history and stored drafts unchanged. Application creates only a draft; final save converts/uploads photos and publishes.

`migratePublishedState()` preserves old content/checks/IDs and supplies stable legacy IDs when absent. Invalid files are rejected before changing current UI/drafts.

Imports retain a request identity and capture the selected comparison before applying. File reads, public reads, photo materialization, errors, and cleanup check that identity and the active editor session after awaiting. Cancel/Escape, another selection, and session invalidation clear it immediately, including before sign-out waits for draft persistence. Apply is disabled and guarded during an operation; revision changes still require reconfirmation. Stale work cannot change the draft, selection, controls, or status.

See the [F2 implementation and regression record](archive/2026-10-26-import-structure-f2.md) for the structure/rollback checks.

<a id="sql-basics"></a>

## Supabase and SQL basics

Supabase is the managed backend; no separate Node/Python/PHP application server serves the UI.

| Component | Role |
|---|---|
| Database | PostgreSQL stores current/history rows; document content is `jsonb` |
| Auth | Accounts, passwords, sessions; passwords stay outside HTML |
| Storage | WebP/JPEG files in buckets; documents retain paths |
| Realtime | Database change events delivered to browsers |
| API / `@supabase/supabase-js` | Web calls exposed as JavaScript methods |
| Edge Functions | Separately deployed server code; `trip-db-health` checks a token and reads the health row |

SQL defines, queries, and changes stored data/rules. For example:

```sql
create table example (
  id bigint primary key,
  name text not null
);
```

A database resembles a workbook, a table a sheet, a row a record, and a column a property, with stricter types, relationships, authorization, and concurrency.

Common types: `text` strings; `uuid` unique account identifiers; `bigint` large integers; `jsonb` structured JSON; `timestamptz` timezone-aware timestamps. A primary key uniquely identifies a row (`trip_documents.trip_id`); a foreign key links a row elsewhere (versions to documents).

Functions combine database operations; `save_trip_document()` atomically authorizes, adds history, replaces current content, and prunes to 50 versions. Triggers run on events, such as setting `updated_at` before update. RLS (Row Level Security) checks per-row access; policies specify allowed access. UI button visibility cannot secure direct API calls.

Current policies permit public latest-document reads, editor-only history/uploads, and no direct current-document writes. `auth.uid()` supplies the authenticated UUID; private `trip_editors` maps it to a trip. Email alone grants nothing. RPC invokes database functions by name/arguments. `security definer` runs with the function owner's privileges, so the function must recheck caller UUID; ordinary direct UPDATE is revoked.

<a id="schema"></a>

## Server schema and permissions

[supabase_setup.sql](../supabase_setup.sql) defines shared structure; [register_trip.sql](../register_trip.sql) registers trips. Follow [setup order](OPERATIONS.md#setup). SQL Editor Run executes against that remote PostgreSQL project; it does not run local HTML or redeploy Pages.

Create the configured editor email under Authentication Users before registration. Registration resolves its UUID from `auth.users`; missing accounts raise an error without creating a trip.

### Current document and editors

| `public.trip_documents` column | Meaning |
|---|---|
| `trip_id` | Primary key; current trip `us-west-2027` |
| `content` | Complete state JSON |
| `revision` | Increasing concurrency token |
| `updated_at` | Last save timestamp |

There is one current row per trip. Private `public.trip_editors` maps trip ID to Auth UUID; ordinary visitors cannot query it, and public documents do not expose the editor UUID. `set_trip_document_updated_at()` runs before update to use server `now()`.

Registration follows setup. An existing trip ID preserves content and editor mapping and stops with a message; ownership changes require explicit administrative SQL.

Current-document RLS permits `SELECT` to `anon` and `authenticated` with `using (true)`. Setup clears inherited project defaults on the trip tables before granting read access. Neither client role needs direct access to the version identity sequence, the timestamp trigger function or the editor mapping. Only `authenticated` can call the editor check and save RPCs through the app. See [existing-project updates](OPERATIONS.md#updates).

### Versions

| `public.trip_document_versions` column | Meaning |
|---|---|
| `id` | Generated version ID |
| `trip_id` | Parent trip |
| `content` | Full saved JSON |
| `note` | Save note, at most 120 characters |
| `content_size` | Serialized UTF-8 byte size |
| `revision` | Nullable public document revision recorded at save time |
| `summary` | Nullable JSON object (`<= 1024` UTF-8 bytes) with `{ source, areas }` for version filters |
| `created_by` | Saving user's UUID (private; excluded from column `SELECT` grant) |
| `created_at` | Save time |

An index speeds newest-first lookup (plus a `(trip_id, revision)` index). Anonymous privileges are revoked; authenticated column-level `SELECT` omits `created_by` and still requires an RLS editor match. Public viewers see current content but not history.

### Save function

`save_trip_document(p_trip_id, p_content, p_expected_revision, p_version_note, p_version_summary default null)`:

1. Checks the caller in `trip_editors`.
2. Validates JSON shape, the 4 MiB content limit, and optional summary object shape (`<= 1024` bytes).
3. Locks the trip row and reads revision.
4. Rejects a mismatching expected revision.
5. Increments revision and inserts state/note/size/revision/summary into history.
6. Replaces current content and updates revision.
7. Keeps the newest 50 versions.
8. Returns new version ID, revision, and timestamp as JSON.

Only `authenticated` receives execution; `public`/`anon` are revoked. The schema downgrade guard described above also applies.

### Photo bucket and policies

`trip-media` is public, permits at most 5MB per stored file, and allows `image/webp`/`image/jpeg`. Selected originals may be 20MB because upload uses compressed output. See [JPEG migration](OPERATIONS.md#updates).

Known public URLs are readable; absence of an anonymous listing policy prevents bucket enumeration. INSERT requires authentication, bucket `trip-media`, a first path component matching a registered trip, and the caller's editor mapping for that trip. Thus `us-west-2027/photos/...` is writable only by that trip's editor. Policies are shared across trips. UPDATE/DELETE are absent; new hashes preserve old photo references.

### Realtime and SQL reruns

Setup creates `supabase_realtime` publication if absent and adds `trip_documents` if needed, enabling UPDATE subscriptions.

Scripts largely support reruns through `if not exists`, `create or replace`, policy replacement, conflict handling, and publication checks. Normal reruns do not reset current itineraries but may change functions, permissions, and bucket configuration. Missing accounts, insufficient privileges, or changed service structure can still fail; inspect results.

Pushing SQL only updates a repository text file. No automatic SQL deployment exists; apply through SQL Editor or a separately configured CLI workflow.

<a id="security-backup"></a>

## Public data and backup

Project URL, publishable key, and editor email in `trip-config.js` are public browser configuration. The key is not a password; authentication, RLS, Storage policies, and function grants enforce access: anonymous current-read only, no direct update, authenticated RPC plus UUID checks, editor-only versions/uploads.

Never put editor passwords, secret/service-role keys, database passwords, or private API keys in HTML/configuration, Git, or public chat. Service-role keys can bypass RLS. Public email does not confer editing rights; the authenticated UUID must match private `trip_editors`.

Current itinerary/photo URLs are public. Keep passport numbers, full booking references, private phone numbers, and payment data out of them. Git backs up code/docs; Supabase retains only the latest 50 trip versions. Photos remain in Storage. Export photo-inclusive offline copies for portable milestone backups. Browser cache is not permanent backup.

<a id="glossary"></a>

## Glossary

| Term | Meaning |
|---|---|
| HTML / CSS / JavaScript | Page structure / appearance and layout / browser behavior |
| DOM / `contenteditable` | Browser object tree / direct-editing attribute |
| JSON / schema | Object/array exchange format / structure rules |
| Database / PostgreSQL / SQL | Structured data store / Supabase database engine / database language |
| Table / row / column | Record collection / one record / one property |
| Primary key / foreign key | Unique row identifier / link to another row |
| `jsonb` / UUID | PostgreSQL JSON type / unique identifier |
| Function / trigger / RPC | Stored operation / event-driven operation / remote function call |
| Auth / session / authorization | Login service / retained login / permission decision |
| RLS / policy | Per-row database access enforcement / its concrete rule |
| `anon` / `authenticated` | Signed-out / signed-in Supabase roles |
| Storage / bucket | File service / file collection |
| Realtime / publication | Change delivery / PostgreSQL change-export configuration |
| API / CDN | Program request interface / distributed file-delivery network |
| Cache / IndexedDB / localStorage | Temporary copy / asynchronous structured browser storage / small string storage |
| WebP / hash / Base64 | Compressed image format / content digest / binary-to-text encoding |
| Git / commit / push | File history / saved change set / upload commits to a remote |
| GitHub Pages / static site | GitHub file hosting / site serving prepared files |
| Supabase / backend / frontend | Managed backend / persistence and access services / browser UI and code |

<a id="references"></a>

## References

This guide describes repository code. Consult official documentation for service details:

- [Supabase architecture](https://supabase.com/docs/guides/getting-started/architecture)
- [Database](https://supabase.com/docs/guides/database/overview)
- [Auth](https://supabase.com/docs/guides/auth) and [Auth architecture](https://supabase.com/docs/guides/auth/architecture)
- [Row Level Security](https://supabase.com/docs/guides/database/postgres/row-level-security)
- [Data security and public keys](https://supabase.com/docs/guides/database/secure-data)
- [Storage access control](https://supabase.com/docs/guides/storage/security/access-control)
- [Realtime](https://supabase.com/docs/guides/realtime/getting_started)
- [About GitHub Pages](https://docs.github.com/en/pages/getting-started-with-github-pages/what-is-github-pages)
- [GitHub Pages getting started](https://docs.github.com/en/pages/getting-started-with-github-pages)
