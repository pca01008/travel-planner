# Cross-Validation of `docs/UI_REVIEW_DRAFT.md`

Date: 2026-12-16
Reviewed target: `docs/UI_REVIEW_DRAFT.md` (with prototype `docs/ui-concepts/version-review.html`). The [December 22 plan](archive/2026-12-22-travel-ui-plan.md) and [local examples](archive/2026-12-22-version-review.html) are archived. File and line references below use the original checkout.
Validated against: `src/`, `supabase_setup.sql`, `scripts/trip-add*.mjs`, browser/unit tests, and `docs/{USER,PROJECT,OPERATIONS}_GUIDE.md`.

## 1. Summary

- **Current-state accuracy:** All 15 "Current issue" statements (`V1`–`V7`, `U1`–`U8`) and the code facts in `Implementation boundaries` match the actual codebase (`buildDiff(captureState(), state)`, 80-item diff cap, 50-row metadata query, 120-char `note` limit, `620px` timetable initial breakpoint, etc.).
- **Links and workspace state:** All 11 file/anchor references in `UI_REVIEW_DRAFT.md` resolve to valid targets in the repository. Note that `docs/UI_REVIEW_DRAFT.md` and `docs/ui-concepts/version-review.html` currently exist only in the primary checkout and are not yet committed to the `ui_review_cross_validation` worktree.
- **Blocking findings:** Cross-validation identified **5 high-impact design conflicts / data-corruption traps** and several per-item edge cases that should be resolved before implementation.

---

## 2. Critical Issues to Resolve Before Implementation

### 1. [V6 + V1/V5] Conflict between `note` 120-char limit / AI CLI verification and "keep schemas unchanged"

- **Evidence:**
  - `../supabase_setup.sql#L4-L9`, `#L104-L112`: `trip_documents` has no `latest_version_id`, and `trip_document_versions` has no `revision` or summary/metadata column (`id, trip_id, content, note, content_size, created_by, created_at`).
  - `../supabase_setup.sql#L195`: `save_trip_document()` truncates `p_version_note` with `left(..., 120)`.
  - `../scripts/trip-add-publish.mjs#L13-L18`, `#L39`, `#L59`: `itineraryNote()` budgets the full 120 characters, and both `verifySaved()` and `findSavedRequest()` require exact `version.note === note` equality.
- **Conflict:**
  - **V6:** Packing area tags/counts into `note` violates `UI_REVIEW_DRAFT.md` L67 (*"Do not ... silently truncate notes to fit a summary"*) on long user notes or long AI titles, and risks breaking AI CLI exact-note verification unless CLI and web client share a strict encoding and length budget.
  - **V1/V5:** Without `revision` on `trip_document_versions` (or `latest_version_id` on `trip_documents`), a fresh page load cannot verify which row is the **최신 공개본** ("Verified latest record") without downloading version body content (`timestamp` matching alone is heuristic and fragile).
- **Action needed:** Clarify whether L68 (*"Keep trip identity, permissions, currencies and schemas unchanged"*) forbids only document `schemaVersion 6/7` changes or also forbids backward-compatible Supabase SQL migrations. Adding nullable columns (e.g., `revision bigint`, `summary jsonb`) via a migration would solve both V1/V5 and V6 cleanly without altering `note` or breaking AI receipts. (Note: `../tests/project.test.mjs#L53` asserts the exact `grant select (...)` column list and would need to be updated if SQL columns are added.)

### 2. [U7] Adding a `계속 입력` checkbox inside `<main>` corrupts PREP `checks`

- **Evidence:**
  - `../src/app/document.js#L180-L181`: `captureState()` builds `checks` via `$$('main input[type="checkbox"]')` — not scoped to `.prepday .checklist`.
  - `../src/app/document.js#L212`: `applyState()` restores `state.checks` across `$$('main input[type="checkbox"]')`.
  - `../src/app/exports.js#L113`: `exportStaticHtml()` copies checked states by index across `$$('main input[type="checkbox"]')`.
  - `../src/app/runtime.js#L37` & `../src/app/document.js#L44`, `#L102`: `IMPORT_ALLOWED_MONEY_IDS` controls allowed element IDs inside `.moneyday`; `captureEntryFields()` (`../src/app/document.js#L184-L189`) saves `.value`, not `.checked`.
- **Conflict:** Placing `<input type="checkbox">` inside `.moneyday .add-expense` (as in `ui-concepts/version-review.html#L459`) will append that checkbox into PREP `state.checks` and corrupt checklist serialization/apply/export.
- **Action needed:** Scope `document.js` (`#L181`, `#L212`) and `exports.js` (`#L113`) selectors to `.prepday .checklist input[type="checkbox"]`, and/or implement **계속 입력** using `<button type="button" role="switch" aria-checked="false">` instead of `<input type="checkbox">`.

### 3. [V2] Reusing `persistState()` breaks restore baseline revision, conflict refresh, and deferred-draft warnings

- **Evidence:**
  - `../src/app/versions.js#L64` calls `persistState(restored, {note: '버전 #' + id + ' 복원'})`.
  - `../src/app/editing.js#L106` sends `documentSession.snapshot().publishedRevision` (the working draft's base revision), not the latest published revision fetched for version comparison.
  - `../src/app/editing.js#L127` & `#L58-L78`: on `40001` conflict, `resolveSaveConflict()` shows the normal draft conflict prompt (**내 초안으로 덮어쓰기** / **최신본으로 전환**) instead of refreshing the version comparison dialog and requiring a new restore decision.
  - `../src/app/versions.js#L60`: `hasDraft = isDirty()` returns `false` when `draftWorkflow.isRecoveryDeferred()` is `true` (`PROJECT_GUIDE.md#L293`), which can omit the draft-loss warning for unrecovered browser drafts.
  - `../src/app/versions.js#L63`: `closePreview()` runs *before* `persistState()`, so a failed or conflicting restore exits historical preview prematurely.
- **Action needed:** Pass the comparison-verified `expectedRevision` explicitly for restore saves, route restore `40001` conflicts back into comparison refresh (not `resolveSaveConflict()`), include `draftWorkflow.isRecoveryDeferred()` in the draft-loss warning, and exit preview only after restore succeeds.

### 4. [U1 + U4] Wrapping sticky bars breaks `.hydrating > *` and `body > .day-radio` contracts

- **Evidence:**
  - Current sticky occlusion is real: `../src/styles/refinement.css#L319` (`top: 62px`), `../src/styles/landscape-header.css#L112` (`top: 61px`), and `../src/app/navigation.js#L61` (`scrollIntoView({block:'start'})` with no sticky `scroll-padding-top`).
  - However, grouping `.tabs`, `.editor-bar`, and `#previewBanner` under a wrapper element (as described in `ui-concepts/version-review.html#L209`) breaks:
    - `../src/styles/theme.css#L120` (`.hydrating>.tabs,.hydrating>.editor-bar,.hydrating>.preview-banner,.hydrating>main{display:none}`),
    - `../tests/project.test.mjs#L81` (regex asserting `.hydrating>.tabs,...`),
    - `../src/app/config.js#L43` (`document.querySelectorAll('body>.day-radio')` and `tabs.before(input)`).
- **Action needed:** Prefer keeping `.tabs`, `.editor-bar`, and `#previewBanner` as direct children of `body` while syncing measured heights via `ResizeObserver` into CSS variables (`--tabs-height`, `--editor-bar-height`, `--preview-banner-height`) and `scroll-padding-top`. If a sticky wrapper is introduced instead, update `config.js`, `theme.css`, `exports.js`, and `tests/project.test.mjs` together.

### 5. [V1 / U6 / U7] Scope ambiguities between plan, prototype, and current app

- **U7 desktop vs. mobile collapse:** Collapsible `.expense-entry` CSS currently exists only inside `@media screen and (max-width: 767px)` (`../src/styles/refinement.css#L244`, `#L309-L316`; `USER_GUIDE.md#L107`). `UI_REVIEW_DRAFT.md#L45` does not limit collapse-on-Add to `< 768px`. Decide explicitly whether desktop (`>= 768px`) also becomes collapsible or stays expanded. Also note that `../src/app/ledger.js#L143` appends with `expenses.push()` whereas the prototype (`ui-concepts/version-review.html#L456`) prepends with `unshift()`; keep existing `push()` array order unless intentionally changed.
- **V1 single entry point vs. preview banner:** `UI_REVIEW_DRAFT.md#L11` states *"Keep one entry point"*, but `ui-concepts/version-review.html#L396` places a second **저장 기록** button inside the preview header (and `topics[0]` copy at `#L199` still describes entering from **도구**). In the live app, `#versionsBtn` remains visible in `.editor-bar` during preview, so clarify whether the preview banner should omit a duplicate **저장 기록** button.
- **U6 settings trigger to keep:** On the Ledger tab, `.editor-bar`'s `#editBtn` already switches to **가계부 설정** (`../src/app/navigation.js#L25`, `../src/app/editing.js#L195`). Confirm that U6 keeps `#editBtn` and removes only `.exchange-rate-settings-btn` (`../src/html/ledger-template.html#L18`) rather than adding another button inside `.moneyday`.

---

## 3. Per-Item Verification & Edge Cases

| ID | Current issue verified | Code constraints & edge cases to handle |
|---|---|---|
| **V1** | Yes (`../src/index.html#L36`, `../src/app/versions.js#L73`) | Retain `mode-only view-only online-only` on `#versionsBtn`. Verify 360px wrapping when `#saveBtn` is visible (`../src/styles/ledger.css#L14`) and when `.timetable-active #editBtn { display: none }` (`../src/styles/timetable.css#L11`). Verify focus returns to `#versionsBtn` even when `#authDialog` opens first (`../src/app/dialogs.js#L17-L73`, `../src/app/editing.js#L50`). |
| **V2** | Yes (`../src/app/versions.js#L54`) | See Critical Issue #3. Also handle network failure on the pre-compare / pre-restore published-state read cleanly without publishing. |
| **V3** | Yes (`../src/app/ui-helpers.js#L38`) | `renderDiff()` is shared with `../src/app/imports.js#L4`. Expand per group (prototype `#L511` expands all groups globally via one `rows` variable) and preserve each `<details>` open state. `../scripts/check-versions-browser.mjs#L161` queries `#versionCompareDiff li`. |
| **V4** | Yes (`../src/html/dialogs.html#L3`, `../src/styles/session.css#L3`) | Reuse the existing flex-column scrollable dialog pattern from `.checklist-editor-card` (`../src/styles/theme.css#L177-L185`). Per-row retry must remember which action failed (`preview` vs. `compare`; prototype `#L493` always routes to `diff`). Ensure fixed header + filter bar + error notice do not collapse `.version-list` height at 200% zoom. |
| **V5** | Yes (`../src/app/versions.js#L73`) | Track active `previewVersionId` in session/version state and clear on preview exit, sign-out, discard, and conflict switch. Latest-record verification depends on Critical Issue #1. |
| **V6** | Yes (9 write paths across `editing.js`, `checklist.js`, `versions.js`, `trip-add-publish.mjs`) | Map the 5 diff groups in `../src/app/comparison.js#L24-L43` (`일정`, `체크리스트`, `가계부 내역`, `가계부 카테고리`, `환율`) to the 4 non-All filters (`일정`, `준비`, `가계부`, `AI`). Decide whether pre-V6 records whose `note` starts with `AI · ` match the `AI` filter or stay only under `전체`. |
| **V7** | Yes (`../src/app/versions.js#L73`) | Keep date grouping (`오늘`/`어제`/`M월 D일`) and expanded detail timestamp on the same time zone (prefer browser local `VISITOR_TIME_ZONE` with explicit zone name in `<details>` so it stays accurate during travel). |
| **U1** | Yes (`../src/styles/session.css#L3`, `../src/styles/refinement.css#L319`) | Unadded ledger input preservation across preview enter/exit is already implemented in `../src/app/document-workflow.js#L100-L101`. See Critical Issue #4 for sticky pinning. |
| **U2** | Yes (`../src/app/editing.js#L162`) | `updateDirtyState()` runs on every keystroke (`../src/app/editing.js#L178`); avoid synchronous full `buildDiff()` on each `input` event (debounce/cache to protect typing latency tested by `profile-editing-browser.mjs`). Offline and imported drafts can include `준비` changes in addition to `일정`/`가계부`. Keep pending-area visibility resilient against transient `setStatus()` writes (`../src/app/utilities.js#L23-L27`, including `.sidebar-status`). |
| **U3** | Yes (`../src/app/schedule-editor.js#L237-L240`) | If `[data-media]` triggers move inside a card **더보기** disclosure/menu, ensure `../src/app/dialogs.js#L19-L25` still restores focus cleanly when `#mapDialog` / `#referenceDialog` closes (keep `<details>` open or add fallback). If `#resetBtn` moves into `#toolsMenu`, note that `.tools-choice` is hidden during offline editing because `.authenticated` is absent (`../src/styles/refinement.css#L127`). Include any new edit-only DOM in `TRANSIENT_MARKUP_SELECTOR` (`../src/app/runtime.js#L38`). |
| **U4** | Yes (`../src/styles/refinement.css#L319`, `../src/styles/landscape-header.css#L112`, `../src/app/navigation.js#L61`) | See Critical Issue #4. Reverify `alignPageToTabs()` (`../src/app/navigation.js#L11-L17`) and bottom-nav scroll alignment when `.tabs` / `.editor-bar` wrap or text scales up. |
| **U5** | Yes (`../src/app/checklist.js#L49`, `#L138-L172`) | Filter by hiding `<label>` elements rather than removing DOM nodes (otherwise `checks` index order breaks). Hide `.check-group-label` while a status filter is active. Strip filter attributes/empty notice in `stripChecklistTransient()` (`../src/app/document.js#L4-L12`) and unfilter in print / `exportStaticHtml()` (`../src/app/exports.js#L107`, `../src/styles/theme.css#L242-L244`). Handle focus and `.check-feedback` when toggling an item moves it out of the active filter. Check 6-button layout at 320px/360px with 44px targets. |
| **U6** | Yes (`../src/app/navigation.js#L25`, `../src/html/ledger-template.html#L18`) | See Critical Issue #5. Clean up `.exchange-rate-settings-btn` references in `../src/app/exports.js#L109`, `../scripts/check-ledger-browser.mjs#L147`, and `USER_GUIDE.md#L107`. |
| **U7** | Yes (`../src/app/ledger.js#L13-L26`, `#L134-L147`) | See Critical Issues #2 and #5. On continuous entry, keep date/category, clear both base and quote amounts + name, and focus `#expenseName`. On invalid input, keep form open and focus the invalid field. |
| **U8** | Yes (`../src/app/timetable.js#L4`, `#L165`) | `resize` currently exits early when `!timetableActive || timetableRange !== 'all'`. Track `explicitRange` separately from `matchMedia('(max-width:620px)')` so pre-open resizes and both-direction crossings work while preserving `timetableStart`. Confirm whether clicking a date heading or date tab in All-days (`../src/app/timetable.js#L155`, `#L166`) counts as an explicit `1일` selection (prototype `#L520` sets `s.range = false`). |

---

## 4. Implementation Order & Test/Doc Impact

- **Stage dependency note:** `UI_REVIEW_DRAFT.md#L60` states that Stages 1–4 are independent of V6 metadata design, but **Stage 2 (`V1`/`V5` verified latest record)** and **Stage 5 (`V6` save summaries)** both depend on whether `trip_document_versions` gets a backward-compatible SQL extension. Deciding that before Stage 2 avoids rework.
- **Existing tests requiring synchronized updates:**
  - Browser suites: `scripts/check-versions-browser.mjs`, `scripts/check-auth-browser.mjs`, `scripts/check-drafts-browser.mjs` (`clickToolAction(page, '#versionsBtn')`, `'비교·복원'`, `#versionCompareDiff li`), `scripts/check-ledger-browser.mjs` (`.exchange-rate-settings-btn`, collapse behavior), `scripts/check-inputs-browser.mjs` (direct `[data-media]` clicks), `scripts/check-prep-browser.mjs`, `scripts/check-navigation-browser.mjs`.
  - Unit/static tests: `tests/project.test.mjs` (`#L53` SQL grants, `#L81` `.hydrating>.tabs`, `#L194` `!important <= 6`), `tests/trip-add.test.mjs` (if V6 affects AI notes).
- **Docs & multi-trip checks:** Update `docs/USER_GUIDE.md`, `docs/PROJECT_GUIDE.md`, and (if SQL changes) `docs/OPERATIONS.md` + `migrations/`. Build and verify both `us-west-2027` (schema 6, KRW/USD) and `bali-2027` (schema 7, KRW/IDR).

---

## 5. Open Decisions Before Starting Implementation

1. **V1/V5 + V6 persistence:** Allow a backward-compatible SQL migration adding `revision` and summary metadata to `trip_document_versions`, or require zero SQL changes (defining latest-record fallback and `note` length budget instead)?
2. **U7 collapse scope:** Collapse after successful Add on mobile (`< 768px`) only, or across desktop and mobile?
3. **U6 settings entry:** Keep `.editor-bar` `#editBtn` (**가계부 설정**) and remove only `.exchange-rate-settings-btn`, or move the button into `.moneyday`?
