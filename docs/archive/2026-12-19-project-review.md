# Travel Planner review · 2026-12-19

## Implementation follow-up · 2026-12-19

All 13 findings have fixes. The original observations below describe `5c577a8`. The links with line numbers refer to that revision.

| Items | Commits | Regression checks |
|---|---|---|
| F1–F3 | `8b07acb`, `5d544e2`, `6dbd269` | Full export bytes and editable reopen, pending and live rate choices, Bali local and foreign times |
| F4 | `5d26ec1`, `69be26e` | Newest revision after cancel, unchanged save and preview exit, dirty or busy guards |
| F5–F6 | `e6f40c1`, `3725235` | Cancel, logout, repeat entry, default and undated entries, CSV |
| F7, U3 | `f3f2574` | Minute and foreground updates, focus, collapsed details, midnight split and trip count |
| F8–F9 | `2f6a318`, `4ebc4d4`, `9d17ac6` | Worker cache failures, shared SDK activity, independent drafts, idle expiry |
| U1–U2, U4 | `3fa4866`, `8f58b0a`, `4c3d5f1` | Toolbar hit tests, keyboard ordering and stable filters, 320 px dialogs and preview exit |

Local checks passed on Windows with 265 automated tests and targeted Chromium runs for currency, PREP, ledger, drafts, auth, navigation and versions. The SQL regression in `9d17ac6` requires PostgreSQL 17. Use the PR validation run for SQL and Linux browser results. See [validation](../OPERATIONS.md#validation).

## Original review

> **Cross-check (2026-12-19, `5c577a8`):** All 13 findings (F1–F9, U1–U4), links, counts, and `Intl` / test observations verified against the codebase. See [Cross-check notes](#cross-check-notes-2026-12-19) below for implementation traps and sibling paths to cover before fixing.

**Start with the files travelers share, the rate used for the next expense, and the Bali timetable.** All three failed with ordinary app controls and local test data. The existing 262 automated tests passed. The findings below are open at the reviewed revision.

| Priority | Findings | Recommended order |
|---|---|---|
| P1 | F1–F3 | Remove unintended data from downloads, honor the chosen rate, restore local events to the grid |
| P2 | F4–F9, U1–U3 | Reconcile shared changes, protect entry state, keep time and offline access reliable, fix navigation |
| P3 | U4 | Make version history easier to read and leave on a small screen |

P1 affects shared content, recorded amounts or a core trip view. P2 affects a particular workflow or failure condition. P3 covers presentation and interaction polish. F8 and F9 are isolated simulations. The other 11 findings were observed in the local browser. The test plan at the end maps each finding to an existing suite.

## P1 · Fix first

### F1 · Downloaded HTML retains content outside the selected trip state

| Local reproduction | What remained in the downloaded file |
|---|---|
| Open a synthetic photo, close it, remove the photo and export **인쇄·공유용 사본**. Also try a second editor removing it while the first tab is open. | The schedule had zero photo figures. The hidden `#photoViewerImage` still held the removed photo's URL and alt text. With an embedded PNG, the complete image bytes remained in the file. |
| In **목록 편집**, type a unique phrase, press Alt+Down to reorder, cancel, then export **오프라인 작업본**. | The canceled phrase was absent from the saved JSON and present in a hidden textarea. The same phrase was absent from the print/share copy. |
| Compare an older version, exit preview, then export an editable copy. | The file retained the old version note and comparison text in hidden dialogs. |

The [page clone](../../src/app/dialogs.js#L224-L231) hides live dialogs. The [editable](../../src/app/exports.js#L57-L71) and [print/share](../../src/app/exports.js#L111-L137) paths serialize parts of that DOM. A recipient can recover the extra content even when the visible itinerary looks correct.

**Fix and verify.** Clear the viewer source and alt text in both clones. Start editable dialogs from empty templates or reset their dynamic children, values and busy state. Keep the controls needed to reopen them. Search the entire downloaded HTML for unique removed bytes, labels and canceled text, then reopen both files and verify retained photos, editing and import. Use a photo absent from configuration defaults.

### F2 · “최신 환율 사용” keeps the old rate when a draft exists

1. Start at KRW 1,450 per USD. Add a USD 10 expense without publishing. Open **가계부 설정** and type 1,600.
2. Deliver another editor's revision at 1,500. Apply and choose **최신 환율 사용** in the conflict dialog.
3. The dialog correctly named 1,500. The rate bar still showed 1,450. A new USD 10 entry calculated **₩14,500** instead of **₩15,000**.

[The conflict handler](../../src/app/ledger.js#L280-L294) reads the pending rate, then [reverts to the local rate](../../src/app/ledger.js#L222-L223). Apply the selected remote rate and its timestamp to the working ledger. Preserve the original expense at ₩14,500, the private draft and the pending revision guard. Check Cancel, remote and overwrite with both clean and dirty tabs. No choice should publish automatically.

### F3 · Bali's six-day timetable has no events on its time axis

Open the [Bali defaults](../../src/trips/bali-2027/days.js), then **일정 → 시간표 → 전체**. All 12 events appeared under **별도**. Day one labeled the 15:30 arrival and 18:00 check-in **다른 시간대**. The browser returned `GMT+8` for `Asia/Makassar`. The [renderer](../../src/app/timetable.js#L22-L50) compares literal strings, while the [editor's normalization](../../src/app/timetable-core.js#L84-L104) recognizes `WITA`.

Use the same local-zone rule for rendering and insertion. Expect **10 timed WITA events and 2 separate KST events**, including two timed events on October 2. Verify one-day and all-days views and preserve the original labels in details and exports.

## P2 · Shared state, entries and time

### F4 · Canceling a clean PREP editor leaves an incoming revision waiting

Open **목록 편집** on revision 12, make no edits, deliver a renamed item at revision 13 and press Esc. The old name remained, with revision 13 pending and a message promising comparison on save. There was nothing to save. Discarding a dirty ledger also left revision 11 waiting behind revision 10 in a separate run.

[Incoming updates](../../src/app/document-workflow.js#L33-L44) are correctly held during editing. [Closing PREP](../../src/app/checklist.js#L324-L330) and [discarding](../../src/app/editing.js#L33-L35) do not consume the waiting update. Recheck the newest pending revision once safe. Preserve unadded inputs and hold updates while a draft, preview, operation or checklist write still needs protection. Test two successive remote changes, then cancel without changing tabs or reconnecting. The newest name should appear with zero writes.

### F5 · Manual sign-out leaves unadded expense details visible

With no dirty draft, type a description and USD 12, leave the entry unadded, then choose **도구 → 로그아웃**. The signed-out screen still contained the description, 12 and 18,300 at the test rate of 1,525. [Manual logout](../../src/app/editing.js#L33) can finish without reapplying the document. The [ledger guide](../USER_GUIDE.md#ledger) promises clearing on sign-out.

Reset the form and its calculation buffer together after completed logout. Cover clean logout, save-and-logout and peer sign-out. Cancel must retain the entry. Reopening a collapsed form must not reveal the previous user's values.

### F6 · Clearing a date has different results on Add and Edit

Clear the date on a new Bali expense and add IDR 100,000. The amount converted correctly to ₩9,000 at 0.09, but the draft silently received the device date, 2026-12-19. Clearing the same date in **수정** produced an empty date. [Rendering and Add](../../src/app/ledger.js#L145-L157) both replace blanks with today. [Edit](../../src/app/ledger.js#L179-L189) keeps them.

Default a fresh entry to today once. Preserve an intentional blank through validation, rerender, Add, edit, CSV and reload. Include a control case where the traveler never touches the date.

### F7 · The timetable's current-time marker stops moving

Open one day during travel. Advance the fixture's destination clock from 15:05 to 15:10 and invoke the registered minute tick. The header showed 15:10. The line still read **현재 15:05** at the same position. The [clock](../../src/app/trip-clock.js#L67-L70) updates the header and [PREP](../../src/app/startup.js#L306), while the [marker](../../src/app/timetable.js#L114-L120) is built during timetable rendering.

Update the visible marker and today's column on the minute tick and resume. Verify rollover at destination midnight, the overview and a day without a visible marker. Keep scroll, focus and open details stable.

### F8 · Cache access errors can block a healthy network request

**Worker simulation.** Run the [worker fixture](../../tests/pwa.test.mjs#L13-L52) for each trip with a successful network stub. Reject `caches.open()` after installation. Navigation, configuration and font requests rejected with **zero fetches**. Rejecting only `cache.match()` blocked the font. Rejecting only `cache.put()` still returned fresh responses.

Both [fetch paths](../../src/pwa/sw.template.js#L32-L58) open storage before network recovery. Treat failed cache reads as misses and allow a bounded network attempt. Keep the existing offline fallback and cache scope. Test the three failures independently plus simultaneous network and storage failure.

### F9 · One trip's inactivity timer can end the other trip's active session

**Controller simulation.** Use the two configured namespaces and one mock auth session. Visit Bali, switch to US West, interact at minute 29 and reopen Bali at minute 31. Bali read 31 idle minutes while US West read two. [Session startup](../../src/app/session.js#L30-L49) invoked expiry and sent one local sign-out. Real SDK propagation across these two apps remains unverified.

The [activity key and channel](../../src/app/runtime.js#L7-L15) follow the trip namespace, while the trips share authentication. Scope idle activity to the shared sign-in. Keep drafts, public caches and theme choices separate. Verify active use in either trip prevents premature logout, then test the 29-minute warning and 30-minute expiry after both become idle.

## UI and accessibility

| ID | Reproduction and evidence | Change and acceptance check |
|---|---|---|
| U1 · P2 | At 1280×820, switch **가계부 → 일정** using the sidebar, then Tab through the controls. **편집 시작**, **버전 관리** and **도구** received focus at y=8–48 behind the date strip ending at y≈61. Their centers hit date tabs 2, 3 and 4. | Adjust the [section scroll target](../../src/app/navigation.js#L93-L104) for the [desktop toolbar](../../src/styles/refinement.css#L112-L121). Reveal a covered control on keyboard focus. Each focused button's center should hit that button. Preserve normal sticky date scrolling. |
| U2 · P2 | Give PREP items 1–3 no date, tomorrow and today. **마감 임박순** showed 3, 2, 1. Tab from sort landed on item 1. Separately, focusing **전체** and running the minute tick moved focus to the page body. | [Sorting uses CSS order and refresh recreates filters](../../src/app/checklist.js#L148-L178). Match keyboard order to visible order without changing stored IDs or checkbox associations. Update counts in place. Verify focus after a tick and after a filtered item disappears. |
| U3 · P2 | Add a 23:20–01:30 transit event before an empty day. The second day showed the continuation alongside **0개 일정** and **등록된 이동 없음**. | [The grid includes continuations](../../src/app/timetable.js#L47-L52), while [counts and the footer](../../src/app/timetable.js#L103-L126) use starting events. Show a separate carry-over count and the remaining 90 minutes. Count the original event once across the trip. |
| U4 · P3 | With a timestamp fallback for the latest public version, 320×568 split **닫기** into two lines and showed `08:0:0 GMT+9`. At 360 px the label fit. Exiting preview at 320 px returned focus to the body. | Reserve space for the [close button](../../src/styles/refinement.css#L321-L325), pad [exact time parts](../../src/app/versions.js#L40-L46) and restore focus to **버전 관리** on [preview exit](../../src/app/document-workflow.js#L164). Check 320 px, large text and a timestamp containing single-digit minutes and seconds. |

## Regression plan

Extend the existing suites. Start with one failing assertion per P1 before changing the implementation.

| Order | Coverage gap | Smallest useful addition |
|---|---|---|
| 1 · F1 | Visible panels and successful downloads cannot establish what the file contains. | In [photos](../../scripts/check-photos-browser.mjs), [imports](../../scripts/check-imports-browser.mjs) and [versions](../../scripts/check-versions-browser.mjs), inspect the full serialized files with unique synthetic markers, then reopen them. |
| 2 · F2, F4–F6 | Clean and dirty tabs take different reconciliation paths. | Add a pending remote rate to [ledger](../../scripts/check-ledger-browser.mjs), clean cancel to [PREP](../../scripts/check-prep-browser.mjs), and clean manual logout to [drafts](../../scripts/check-drafts-browser.mjs). Assert the next calculated amount, revision, input buffer and write count. |
| 3 · F3, F7, U3 | [Timetable tests](../../tests/timetable.test.mjs#L160-L167) exercise WITA insertion. The rendered grid needs its own assertions. | Use a six-day Bali fixture in [inputs](../../scripts/check-inputs-browser.mjs). Count visible timed and loose events, advance the clock, then run the overnight case. |
| 4 · U1, U2, U4 | Measuring bar heights alone misses obscured focus. | In [navigation](../../scripts/check-navigation-browser.mjs#L113-L122), PREP and versions, press Tab and Shift+Tab, compare focused IDs with visible order, and hit-test centers after scrolling settles. |
| 5 · F8, F9 | [PWA](../../scripts/check-pwa-browser.mjs#L41-L64) tests multiple paths in fresh contexts. [The fixture](../../scripts/browser-fixtures.mjs#L4-L12) supplies a common schema-6 identity. | Inject worker failures in unit tests. Add one shared-context [auth](../../scripts/check-auth-browser.mjs) case with distinct trip IDs and a shared mock SDK session. Check that a private draft never appears in the other trip. |

**Additional coverage to schedule.** [Currency browser checks](../../scripts/check-currency-browser.mjs#L22-L36) use KRW/JPY and EUR/USD. Add the deployed KRW/IDR pair through entry, CSV and editable reimport. Extend the [schema-6 SQL checks](../../scripts/check-trip-sql.mjs#L313-L347) with a separate schema-7 trip, a successful round trip and a rejected downgrade. Assert the rejected change leaves the revision and version count untouched. Keep the US West schema-6 fixtures intact.

## Evidence and limits

- Reviewed local `main` at `5c577a8defa643d16c1319ef2cdf930d408c4bc2` on Windows, Node 24.22.1 and npm 11.19.1. The working tree contained prior documentation and local files. The scope was the trip hub and both active trips. Daylight remains paused.
- The first `npm test` could not load two CLI test files because the installed dependencies lacked locked `parse5@8.0.1`. After replenishing dependencies without changing the manifests, **262 passed, 0 failed, 0 skipped**. Generated outputs and project checks passed. This was a local setup issue.
- Used ego-browser with the generated pages served on loopback, synthetic accounts, expenses, revisions and photos, the Bali default day definitions and a controlled clock. Widths sampled ranged from 320 to 1280 CSS pixels. The US fixture compared the public rate against an older version, warned about draft loss and restored the unadded USD field after preview. No publication RPC was sent.
- SQL execution needs a disposable PostgreSQL 17 instance. No test URL was configured. The full Ubuntu CI run, Playwright matrix, installed devices, live Supabase and production deployment were outside this verification. Use the [validation procedure](../OPERATIONS.md#validation) and [device checklist](../VALIDATION_TODO.md) for release evidence.

## Cross-check notes (2026-12-19)

Cross-checked at `5c577a8defa643d16c1319ef2cdf930d408c4bc2`. All 13 items are confirmed; no false positives. Address the traps and sibling paths below during implementation:

| Item | Trap / sibling path | Required precaution |
|---|---|---|
| **U2** | `captureState()` ([document.js](../../src/app/document.js#L182)), `applyState()` ([document.js](../../src/app/document.js#L213)), `checklistItems()` ([checklist.js](../../src/app/checklist.js#L67)) and `exportStaticHtml()` ([exports.js](../../src/app/exports.js#L135-L136)) index `state.checks` by `.prepday .checklist label` DOM order. | Reordering `<label>` nodes for **마감 임박순** will persist the temporary sort and corrupt `checks` unless canonical order is preserved on capture/export without changing `fingerprint(captureState())`. Update filter button counts/attributes in place instead of replacing `countsEl.innerHTML` ([checklist.js](../../src/app/checklist.js#L156)). |
| **F1** | Beyond `#photoViewer`, `#checklistDialog` and version dialogs, `exportOfflineHtml` also clones `#importDiff`/`#importSummary`, `#noticeDialog` text/actions, `#timetableDetailTitle`/`Meta`/`Timing` ([exports.js](../../src/app/exports.js#L64) only clears `#timetableDetailContent`), `#settingsCategoryList`, `#categoryIconPicker`, dialog errors and `#authError`. | Centralize dialog sanitization in `clonePageForExport()` (or a shared export sanitizer) so both offline and print/share clones strip `#photoViewerImage` (`src`/`alt`) and reset all dynamic dialog children, values and alerts. |
| **F2** | Clean tabs already update `exchangeRate` live via `receivePublishedState()` (leaving `pendingRemoteState === null`), while dirty tabs defer it. | On `choice === 'remote'`, apply `pendingRemoteState.state.exchangeRate` and `exchangeRateUpdated` with `renderLedger()` + `finishMutation()` only when `pendingRemoteState` exists; keep clean tabs clean. |
| **F3** | `startup.js` ([L270-L289](../../src/app/startup.js#L270-L289)) omits `normalizeScheduleZone` from `createTimetableController`, and `readScheduleTime()` ([timetable.js](../../src/app/timetable.js#L35)) does not recognize `WITA`, `WIB`, `WIT`, or `JST` in inline text outside `<small>`. | Pass `normalizeScheduleZone` into the timetable controller and extend the inline zone suffix regex to cover all `LOCAL_ZONE_ALIASES` abbreviations. |
| **F4** | `pendingRemoteState` is also left unconsumed on clean exit from `closePreview()` ([document-workflow.js](../../src/app/document-workflow.js#L164)), clean `requestFinishEditing()` ([editing.js](../../src/app/editing.js#L183)), `pauseScheduleEditing()` ([editing.js](../../src/app/editing.js#L199)), `requestManualLogout()` discard ([editing.js](../../src/app/editing.js#L33)), no-op `saveChecklistEditor()` ([checklist.js](../../src/app/checklist.js#L402)) and `recoverOnlineDraft()` discard ([drafts.js](../../src/app/drafts.js#L68-L78)). | Extract a single helper that drains `pendingRemoteState` via `applyStatePreservingInputs()` only when all edit/draft/preview/checklist/busy/deferred-recovery guards are clear, and call it from every guard-exit path. |
| **F5** | Save-and-logout in `requestManualLogout()` ([editing.js](../../src/app/editing.js#L33)) and `showInactivityWarning()` ([editing.js](../../src/app/editing.js#L9)) calls `persistState()` → `applyStatePreservingInputs()`, leaving unadded inputs visible after sign-out. | Add a `clearExpenseEntry()` helper that resets fields, `expenseInput`, `expenseEntryExpanded` and `expenseRepeatEntry`, and run it after completed logout (never on Cancel). |
| **F6** | `renderLedger()` runs on remote syncs and row edits, and interacts with `applyStatePreservingInputs()`'s `restorePendingEntry()`. | Track one-time date initialization so an explicit blank survives rerenders, validation and repeat-entry submits without being overwritten by `todayLocal()`. |
| **F7** | Re-running full `renderTimetable()` on the 1-minute tick would destroy keyboard focus and `.tt-loose <details>` state. | Update `.tt-now-line` position/label and `.is-today` classes in place on minute ticks and `visibilitychange`. |
| **F8** | Modifying `src/pwa/sw.template.js` fetch/cache behavior requires bumping `swVersion` per [sw.template.js](../../src/pwa/sw.template.js#L1). | Bump `swVersion` for both trips in [registry.mjs](../../src/trips/registry.mjs#L24) (`us-west-2027` `v5`→`v6`, `bali-2027` `v2`→`v3`) and run `npm run build`. |
| **F9** | Both active trips share `supabase.url` and `editorEmail`; [check-drafts-browser.mjs](../../scripts/check-drafts-browser.mjs#L84) reads `SESSION_ACTIVITY_KEY` dynamically. | Derive `SESSION_ACTIVITY_KEY` and `SESSION_CHANNEL_NAME` from shared auth identity (`supabase.url` + normalized `editorEmail`, with `cacheNamespace` fallback offline) and update [PROJECT_GUIDE.md](../PROJECT_GUIDE.md) accordingly. |
| **U1** | On desktop (`>= 681px`), `.editor-bar` is `position: relative` (`--editor-bar-height: 0px`), so scrolling `#scheduleViewSwitch` to `--sticky-top-offset` places `.editor-bar` behind `.tabs`. | Target `.editor-bar` (or `#previewBanner` while previewing) on desktop section switches when `.editor-bar` is not sticky, in addition to revealing obscured controls on keyboard focus. |
| **U3** | All-days overview footer ([timetable.js](../../src/app/timetable.js#L88)) also renders `0개` alongside `시간 1 · 별도 0` for continuation-only days. | Align both One-day and All-days summaries and define Day 1 vs. Day 2 transit duration split consistently without double-counting the event. |
| **U4** | `closePreview()` is also invoked by `#editBtn` ([editing.js](../../src/app/editing.js#L285)), logout and discard; `.version-compare-head` ([refinement.css](../../src/styles/refinement.css#L348)) shares `.version-head`'s flex layout (`session.css#L3`) without `flex:none; white-space:nowrap` on `#versionCompareClose`. | Restore focus to `#versionsBtn` only when exiting via `#closePreviewBtn` (or when focus was inside `#previewBanner`), protect both `#closeVersionsBtn` and `#versionCompareClose` from wrapping, and zero-pad `formatExactTime()` (and defensively `formatHeadlineTime()`). |
