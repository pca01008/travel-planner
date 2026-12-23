# Match exported HTML to the trip app

**Implemented · 2026-12-23.** Both downloads use the original responsive UI in a single HTML file. Use the app's viewing mode as the reference. Keep the two existing export choices and file names. Apply this change to newly generated files for US West and Bali.

## What should match

At the same viewport, effective theme, clock time, data and selected view, match the header, typography, spacing, navigation, cards and interactions. The file contains the UI version and trip data captured at export. Clocks and relative dates continue to update locally.

| Surface | Working copy (`_EDITABLE_`) | Read-only copy (`_VIEW_ONLY_`) |
|---|---|---|
| Screen | Original viewing and editing UI | Original viewing UI |
| Navigation | Date tabs, bottom navigation or sidebar, daily list, timetable and details | Same |
| PREP and ledger | Existing local edits, checkboxes, filters, sorting and CSV | Filters and sorting work. Checks, exchange rate and expenses are fixed. Omit entry, settings and CSV controls. |
| Saving | Save downloads a new working copy. Online import still requires comparison and a separate save. | No edits, draft recovery, saving or import eligibility |
| Print or PDF | All PREP items, every day and the ledger, in order | Same |

Keep differences local to the actions each file supports. Replace the unavailable trip-list link with a noninteractive **오프라인 작업본** or **읽기 전용** label in the same header slot. Remove the extra banner row. Keep the action bar's layout and status area. Show **인쇄** and the creation date there in the reader. Keep the working copy's import reminder available in its save feedback. Neither file offers login, server saves, version management or installation.

## Previous behavior

- [Export code](../src/app/exports.js) already cloned the app and embeds its CSS, fonts and photos. The working copy booted the app offline. The reader removed navigation, timetable, theme and scripts, then `appendReadonlyRuntime()` activated every panel and handled photos.
- [Landscape styles](../src/styles/landscape-header.css) excluded both exports from cover and icon rules. [Layout styles](../src/styles/refinement.css) also removed navigation space from the reader. Restoring HTML alone would leave missing artwork and overlapping content.

## Implementation order

### 1. Share the shell and assets

- [x] In `exports.js`, keep [pristine dialog cloning](../src/app/dialogs.js). Capture the document, rendered view and selected section/day before awaiting photo or font downloads. Preserve list/timetable mode, explicit range and PREP filter/sort as file-only view settings outside the saved schema. Validate them on open and fall back to the app's normal initial selection.
- [x] In the cloned stylesheet, inline the palette's `--header-cover` and the versioned `icon-192.png` as data URLs alongside Pretendard. Use one CSS variable per image and reuse embedded bytes on re-export. The current artwork adds about 143 KiB for US West and 271 KiB for Bali after Base64 encoding. If a fetch fails, clear its broken URL, use the existing plain header or system font and report the fallback.
- [x] Replace the blanket `:not([data-artifact-type])` artwork exclusions with asset availability checks. Reuse the original crop, shading and breakpoints. Remove the reader's zero-padding overrides on screen. Keep the header label and action bar in the existing layout so sticky tabs and cards stay aligned.
- [x] Keep [theme controls and bootstrap](../src/theme.js) in both files. Clear the author's selection, including the rendered toggle state. Allow light, dark and system preferences on the reader's device. Retain light print colors and session-only operation when storage is blocked.

### 2. Reuse viewing code without granting edit access

- [x] Use the existing `@include` build in [src/index.html](../src/index.html) and [src/app.js](../src/app.js) to package shared viewing functions once in an inline script. Call them from normal startup and a small reader initializer. Keep the full `#tripAppV4` startup in the app and working copy only. Avoid a second copy of the layout or navigation logic.
- [x] Share [navigation](../src/app/navigation.js), [timetable](../src/app/timetable.js), [clocks](../src/app/trip-clock.js) and dialog focus/history handling. Separate calls to `#editBtn` and `#addTimeBtn` from panel selection. Keep the timetable detail and photo dialogs when pruning editor dialogs. Recompute sticky offsets, active tabs and sidebar spacing on open and resize.
- [x] In the reader, keep the rendered ledger rows, totals, rate and category badges. Serialize checkbox and rate values explicitly. Split PREP display, filtering and sorting from mutation handlers in [checklist.js](../src/app/checklist.js). Preserve or regenerate progress, groups and schedule badges removed by `stripTransient()`. Keep [saved document cleanup](../src/app/document.js) unchanged.
- [x] In the reader, allow only the theme and viewing scripts plus escaped display metadata for dates, locale, clocks and view settings. Remove editor forms, session data, full configuration, draft content outside the selected snapshot, `#offlineEmbeddedState` and any working-copy ID. Clear `data-offline="true"` even when exporting from a working copy. Keep [import checks](../src/app/imports.js) intact. Never load the SDK or register a service worker in either file.
- [x] Preserve working-copy hydration, isolated drafts, photo identity, cancel handling and the 100 MB warning. Required photo failure still stops working-copy export. The reader retains its online photo fallback with a warning. External maps and reference links still require connectivity.

### 3. Separate printing from screen navigation

- [x] Use `@media print` for both export types. Reveal `main` through CSS even in timetable mode. Leave the live timetable intact. Override inactive-day and PREP filter visibility for print, hide navigation, tools and dialogs, and remove reserved spacing. Avoid duplicate timetable content. Leave online printing unchanged.
- [x] Restore the prior day, range, filter, scroll and focus after printing or canceling. Keep the reader's static content legible if scripts cannot run by enabling single-panel display only after successful initialization.

## Acceptance checks

- [x] Use synthetic data for US West (schema 6, KRW/USD) and Bali (schema 7, KRW/IDR). Open real downloads via `file://` with network blocked. Compare app, working copy and reader screenshots at 390 and 1440 px in light and dark mode with a fixed clock. Compare shared regions directly, including header crop and content positions. Check wrapping at 320 px and transitions at 620/621, 810/811 and 1023/1024 px.
- [x] Exercise date navigation by touch and keyboard, timetable details, nested photo viewing, Back/Escape, focus return, PREP filters and ledger values. Print from a filtered PREP list and from the timetable. Each item must appear exactly once in print, with the previous screen restored afterward.
- [x] Reopen and re-export a working copy offline, then import it into the matching test trip. Verify no spurious data or photo differences. Reject both direct and re-exported readers as imports. Confirm no write actions, private dialog values or draft reads in the reader, and no external requests for fully embedded copies. Test asset failures and cancellation separately.
- [x] Replace old removal assertions in `tests/project.test.mjs`, `tests/theme.test.mjs` and the theme/navigation browser suites. Update input, currency and ledger checks to select the target panel before inspecting it. Run `npm run build`, `npm test`, `npm run test:browser` and `npm run test:browser:smoke` during implementation.
- [x] Update the [user guide](USER_GUIDE.md#offline-working-copies-and-printshare-copies), [project guide](PROJECT_GUIDE.md) and [validation instructions](OPERATIONS.md#validation) with verified behavior. Existing downloads keep their original UI and need a fresh export to adopt the change.
