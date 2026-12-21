# Remove 시간 설정 from 더보기

**Status** — Implemented and verified locally. See the [user guide](USER_GUIDE.md#itinerary-and-time-input) for current behavior.

People usually edit an event by tapping its time. Remove the duplicate **시간 설정** button from each event's **더보기** panel. Keep the time dialog, the new-event flow and all other panel controls unchanged.

## Implementation

1. Preserve keyboard access before removing the button. The time cell (`.timeline-row > .time`) currently handles clicks on a `div`. In edit mode, give it button semantics, a visible focus indicator and an accessible name that includes the displayed time. Let Tab reach it and Enter or Space open the same dialog as a tap. Focus the cell before opening so the dialog can return focus to it.
2. In [schedule-editor.js](../src/app/schedule-editor.js), remove the `[data-media="time"]` button from `decorateScheduleRows()` and its branch from `bindScheduleControls()`. Keep the direct time click handler, `openScheduleTimeDialog()`, `addTimeRow()` and the existing **더보기** summary.
3. Apply the same behavior to new and restored rows. Clear edit-only attributes when leaving edit mode via the [edit-mode callback](../src/app/startup.js) and when capturing or exporting HTML via `stripScheduleFieldEditing()`. Preserve the time text and time zone.
4. In the [user guide](USER_GUIDE.md), remove time from the list of **더보기** tools and replace “Set time” with instructions to select the displayed time, including **미정**.

## Verification

Use [the input browser tests](../scripts/check-inputs-browser.mjs) to target the row's time cell with **더보기** closed. Replace the old button selectors in the dialog, text-label and row movement tests. Keep the focus assertions.

- [x] On mobile and desktop, **더보기** has no **시간 설정** button. Category, notes, links, photos, maps and cautions still work.
- [x] Tap, click, Enter and Space open the correct event for exact times, ranges and **미정**. Cancel and Escape leave the event unchanged and restore focus.
- [x] Apply a change from 17:00 to 09:30. The same row moves into view in time order and its time cell regains focus. One undo restores both time and position.
- [x] Adding an event still focuses its title. View mode keeps times inactive. Entering and leaving edit mode alone produces no unsaved changes.
- [x] Run `npm run build`, `npm test` and `node scripts/check-browsers.mjs --only=inputs`. Review generated output alongside the source changes.
