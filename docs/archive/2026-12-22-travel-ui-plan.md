# Travel UI implementation plan · 22 December 2026

This record reflects the 16 December baseline. Open the interactive examples locally from a checkout.

The submitted review sheet (`여행-화면-검토표.txt`) accepts **all 15 items** for the shared travel app. V1–V7 and U1–U8 are in scope. No items were marked for revision or deferred. The review baseline was `d841f74` on 2026-12-16. Acceptance records design decisions only. Implementation and deployment were pending at the time of review.

Cross-checked against [the original review](../UI_REVIEW_CROSS_VALIDATION.md) and the same source revision on 2026-12-16. The 15 decisions stand. Follow this plan where the [interactive examples](2026-12-22-version-review.html) show alternative layouts or simulated behavior. The [user guide](../USER_GUIDE.md#versions-and-restoration) describes current behavior.

## Button decisions

**[V1](2026-12-22-version-review.html#V1) · 상단에 바로 표시 + A · 두 버튼**

- Move **버전 관리** (`#versionsBtn`) from **도구** to the top action bar. Keep `mode-only view-only online-only` and the editor check. This is the only list entry, including during preview. Omit the prototype's duplicate **저장 기록** in the banner. Return focus to **버전 관리** on close, including after sign-in.
- Show **미리보기** and **비교** side by side on each older record. Give **비교** primary emphasis. Place **이 버전 복원** inside the comparison and reserve the warning color for **복원하고 공개**.
- To reproduce the selection in the prototype, choose **A · 두 버튼**, then **상단에 바로 표시**. Toggle **미저장 상태로 보기** and open **버전 관리**. Check the toolbar both with and without **변경사항 저장**.

| State | Accepted action | Expected result |
|---|---|---|
| Verified latest record | 공개본 보기 | No redundant restore |
| Older record | 미리보기 or 비교 | Preview is read-only. Comparison uses the latest public state |
| Preview | 종료 or 비교 | Exit restores the working copy. Compare keeps the public baseline |
| Comparison | 목록, 미리보기, 이 버전 복원 | Restore opens confirmation only. Disable it for an identical public copy or an outdated comparison |
| Confirmation | 취소, 복원하고 공개 | Show the exact version and whole-trip effect. Warn about any draft loss. Only the final action publishes a new version |
| Failure | 다시 시도 | Retry the failed read in place. Do not repeat a write automatically |

For implementation, retain the existing access checks and version limit. Give repeated controls version-specific accessible names, visible keyboard focus and at least 44 px touch targets. Preserve filters, scroll position and focus on return. Keep close and cancel reachable at high zoom. Name the final action explicitly and reserve the strongest warning treatment for publication.

## Acceptance checks

Each ID opens a local example. Verify these checks against the implemented app before marking a stage complete.

| ID | Current issue | Accepted behavior and verification |
|---|---|---|
| [V1](2026-12-22-version-review.html#V1) | Version history is inside Tools and each row repeats a combined action | Open history directly from the top bar in one tap. Verify both A buttons on older rows. Opening, comparing and previewing must never publish |
| [V2](2026-12-22-version-review.html#V2) | Comparing a preview with itself can hide real public changes | Label latest public → selected. Show draft loss separately. Compare #124 while previewing it, then test equal content and a concurrent save |
| [V3](2026-12-22-version-review.html#V3) | Each group silently stops at 80 items | Show full and visible counts, grouped by area. Test two groups above 80. Reveal item 84 in one without changing the other’s limit or open state |
| [V4](2026-12-22-version-review.html#V4) | Error and close controls scroll out of sight | Keep the header visible and the list scrollable at 200% zoom. Retry list, preview and comparison reads in place, repeating the exact failed action |
| [V5](2026-12-22-version-review.html#V5) | The list does not distinguish preview from publication | Use text labels for the verified latest record and active preview. Switch previews and check both labels |
| [V6](2026-12-22-version-review.html#V6) | Generic notes make records hard to find | Preserve manual notes and AI markers. Show save-time change counts. Test 전체, 일정, 준비, 가계부 and AI, including a save spanning two areas. Keep unclassified records under 전체 with 요약 없음. Show restore differences separately |
| [V7](2026-12-22-version-review.html#V7) | Seconds and byte sizes compete with titles | Use `VISITOR_TIME_ZONE` for 오늘, 어제, dates and minute-level times. Keep IDs visible. Show seconds, zone and size on demand. Test midnight across zones |
| [U1](2026-12-22-version-review.html#U1) | Sticky tools can cover preview exit | Pin the version and exit together. Scroll and exit without losing drafts or unadded ledger inputs |
| [U2](2026-12-22-version-review.html#U2) | Pending status does not name affected tabs | Show pending areas and counts. A PREP check saves immediately and leaves the ledger draft private until explicit save |
| [U3](2026-12-22-version-review.html#U3) | Expanded actions crowd each event | Keep time and title accessible, move occasional actions under 더보기, preserve undo and redo, separate reset. Test keyboard and touch editing |
| [U4](2026-12-22-version-review.html#U4) | Sticky elements can cover view controls | Account for the measured header height after wrapping. Change days and views while scrolled, including with larger text |
| [U5](2026-12-22-version-review.html#U5) | Deadline counts and sorting take multiple rows | Filter by each of the five statuses or show all. Switch between deadline and list order. Verify that filtering and sorting alone leave the stored order unchanged |
| [U6](2026-12-22-version-review.html#U6) | Two settings controls open the same dialog | Keep the toolbar `#editBtn` as 가계부 설정. Remove `.exchange-rate-settings-btn` and its handler, styles and export selectors. Change the manual rate and confirm previously recorded amounts stay unchanged |
| [U7](2026-12-22-version-review.html#U7) | The long entry form hides added expenses | Below 768 px, collapse after successful Add by default. Keep desktop expanded. With 계속 입력, retain date/category, clear both amounts and name, then focus `#expenseName`. On error keep the form open and focus the invalid field. Append in existing order. Public saving remains explicit |
| [U8](2026-12-22-version-review.html#U8) | Resizing can retain an overview selected at initial load | Follow the width breakpoint until the user chooses a range. Cross it in both directions before and after choosing 1일 or 전체. Preserve the explicit choice and selected date on resize |

**U8 baseline.** [Timetable initialization](../../src/app/timetable.js) already selects one day at widths up to 620 px and all days above that threshold. Keep these initial defaults. Track the media query even before first opening. A range button or a date heading/tab that switches the overview to one day counts as an explicit choice for this session. Preserve `timetableStart` and distinguish user actions from programmatic updates.

## Implementation order

| Stage | Scope | Effort | Exit condition |
|---|---|---|---|
| 1 | V2–V4 | Medium | Accurate comparisons, no hidden omissions, reachable retry. Define the shared version metadata contract before stage 2 |
| 2 | V1, V5, V7 | Medium | Top-bar access and both A buttons work with a pending save. Verify focus, grouping and labels |
| 3 | U1–U4 | Medium | At 360 and 390 px, a wrapped action bar leaves preview exit, navigation and pending changes visible |
| 4 | U5–U8 | Low to medium | Verify PREP, ledger entry and range choices separately |
| 5 | V6 | Medium to high | New save summaries and all five filters work across all writers. Older records remain accessible without loading every version body |

Stages 2 and 5 share a dependency. The toolbar and grouping can use the fallback below, but a verified latest badge needs a reliable version-to-revision link. Stage 5 requires summary support for new writes. Stages 3 and 4 can proceed independently.

## Restore safety (V2–V4)

1. In the [version controller](../../src/app/versions.js), compare a freshly verified public snapshot with the selected version. Bind the selection, public revision and comparison together. Keep the working baseline untouched. Ignore stale reads after close, sign-out or a new selection. A failed public read blocks publication and offers retry.
2. Show draft risk separately. Preserve the [deferred recovery](../../src/app/drafts.js) gate. Require recovery or explicit deletion before proceeding. Dismissal keeps the draft and stops restore. Recheck the working draft and refresh the comparison after recovery before requesting confirmation.
3. Revalidate after confirmation. Pass the compared revision explicitly as `p_expected_revision` on the restore write. A changed revision or SQL `40001` invalidates confirmation. Refresh the differences and require a fresh decision. Bypass the ordinary [draft overwrite prompt](../../src/app/editing.js) for restore conflicts. Never silently rebase or resend.
4. Keep ordinary saves blocked in preview. Give confirmed restores a dedicated path that preserves authentication, write guards, timeout verification and cleanup. Retain preview, working copy, history and unadded inputs on cancellation, failure or conflict. Only verified success should replace the working copy and exit preview automatically. Explicit recovery or sign-out still follows its own flow.
5. Use per-group limits in the shared [diff renderer](../../src/app/ui-helpers.js). Preserve list semantics and test [imports](../../src/app/imports.js) too. The ordinary save-conflict summary remains separate. Use the checklist editor's fixed header and scrollable body pattern for the version list. Preserve space for rows when filters and errors wrap.

## Version metadata (V1, V5, V6)

- Keep document formats, trip IDs, currencies, editor restrictions and the 50-record limit. The [current list query](../../src/app/trip-repository.js) lacks a revision and summary. Row order, timestamps and equal content cannot prove which save produced the public revision.
- **Proposed database change, pending separate rollout.** Add nullable `revision bigint` and `summary jsonb` to `trip_document_versions` through a backward-compatible migration. In the [save transaction](../../supabase_setup.sql), record the next document revision with its version. Support existing four-argument callers and the current receipt. Leave missing metadata null. Extend only editor-readable metadata under existing row policies. Keep `created_by` private.
- Match both trip ID and revision against a fresh public read. Without a verified match, show the public timestamp and omit the latest badge. Support the original metadata query on older deployments. Track `previewVersionId` independently. Clear it on preview exit, discard, sign-out, successful restore or an explicit switch to the public document.
- Store save-time counts separately from the 120-character note. Preserve manual notes, restore labels and [exact CLI receipt matching](../../scripts/trip-add-publish.mjs). Derive counts against the actual public predecessor for normal saves, conflict resolutions, PREP-only updates, restores and CLI additions. Exclude unrelated local drafts. Treat summaries as display-only.
- Map schedule changes to 일정, checklist changes to 준비, and ledger entries, categories and rates to 가계부. A save can match several areas. AI is an independent source filter. Recognize legacy `AI · ` notes under AI as a display convention only. Keep all older rows under 전체 and show 요약 없음 for missing counts. Never infer counts from notes or fetch 50 bodies to classify history.

## Layout and data integrity (U1–U7)

- **U1/U4.** Preserve direct body children for day radios, tabs, editor bar and preview banner. [Radio creation](../../src/app/config.js) and [loading visibility](../../src/styles/theme.css) depend on this structure. Observe visible bar heights with `ResizeObserver`, expose CSS offsets and adjust scroll padding. Recheck [tab alignment and bottom navigation](../../src/app/navigation.js) in portrait, landscape and timetable mode, including hidden tabs and wrapped tools.
- **U2.** Keep draft protection immediate. Cache or debounce pending counts separately from keystrokes. Include imported and offline PREP changes. Transient notices must leave pending areas visible in the toolbar and sidebar. Profile editing latency.
- **U3.** Restore keyboard focus to the originating action or its disclosure after map and reference dialogs close. Keep reset reachable offline. Strip new editing controls using `TRANSIENT_MARKUP_SELECTOR` before saving or exporting.
- **U5.** Hide filtered labels in place without changing checklist order. Suppress group headings while filtered. Retain focus and visible save feedback or retry when a row leaves the filter. Clear filter state and empty notices in `stripChecklistTransient()`. Print and share the full list. Check all six targets at 320 and 360 px.
- **U6/U7.** Preserve the [ledger's append order](../../src/app/ledger.js) and mobile breakpoint. Use a transient button with `role="switch"` and `aria-checked` for 계속 입력. Keep its state outside saved HTML, draft comparisons and required import IDs. Scope [capture and apply](../../src/app/document.js) and both sides of [static export](../../src/app/exports.js) to `.prepday .checklist input[type="checkbox"]`. Verify toggling continuous entry never changes PREP check count, order or values across save, reload, preview and export.

## Verification and documentation

- Update version, auth and draft browser tests for direct toolbar access, **비교**, **복원하고 공개**, focus after authentication, deferred recovery and conflicts before and during the write. Test independent expansions, row-specific retries and delayed responses.
- Update ledger, input, PREP, navigation and import browser tests for the surviving settings action, 767/768 px behavior, disclosures, filtering, sticky offsets and both 620/621 px crossings. Test with and without pending saves, including timetable mode where the edit button is hidden.
- Retain hydration and CSS checks in [project tests](../../tests/project.test.mjs). For the proposed migration, update fresh setup and upgrade scripts together. Verify grants, legacy callers, null metadata, retention and atomic revision mapping in [SQL checks](../../scripts/check-trip-sql.mjs). Test full-length AI notes and duplicate request verification in the CLI suites.
- Update [usage](../USER_GUIDE.md) and [internals](../PROJECT_GUIDE.md) as each change lands. Document any migration, compatibility fallback and rollout in [operations](../OPERATIONS.md#updates). Build and [validate](../OPERATIONS.md#validation) US West (schema 6, KRW/USD) and Bali (schema 7, KRW/IDR) in light and dark themes, offline, with keyboard, zoom, narrow phones and desktop.
