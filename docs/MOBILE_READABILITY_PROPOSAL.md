# Mobile Korean readability proposal

**Status** — Design draft for the existing trip app, November 18, 2026. The priority is reading Korean on a phone during travel. Desktop planning keeps its current layout. The ranked changes below await an implementation decision.

[Open the six-screen comparison](archive/2026-11-18-mobile-readability.html). Each example pairs the current app and its draft at 390 CSS px. Select a screen and theme. On a phone, switch between Current and Draft.

## First three priorities

| Rank | Task | Proposed change | What the traveler gains |
|---|---|---|---|
| 1 | Read the next itinerary event | In mobile viewing mode, put the time above the title inside the card. Set title-to-description spacing to 4px. Increase time from 11 to 14px and tour-cost rows from 10 to 13px. | In the day-two example, prose width grows from 243 to 320px. The luggage warning has room for larger type. The full day panel grows from 1,305 to 1,709px, about 31% more scrolling. |
| 2 | Check a long PREP item | Use 16px medium-weight text with a 24px line height. Align the checkbox with the first line and keep the whole row tappable. | Wrapped lines have a clear starting point. Users can read the same item at 16px in viewing and editing. |
| 3 | Identify an expense | Place the date on its own 13px line above the 16px expense name. Let the name wrap across the row. Keep the category, both amounts, currency notation and actions visible. | The sample airport shuttle name includes the baggage supplement in full at 320, 390 and 430px. A long entry occupies an extra line. |

### Type settings

Use the existing local [Pretendard Variable](PROJECT_GUIDE.md#typography), navy/coral palette and light/dark surface colors. Let Korean phrases wrap at spaces, with an emergency break for a token wider than its container. Keep native tracking for prose and tabular numerals for comparable times and amounts.

| Role | Current → draft size | Draft weight | Tracking | Line height |
|---|---|---|---|---|
| Event title | 15 → 17px | 700 | −0.015em | 1.4 |
| Event description | 14 → 16px | 400 | Normal | 1.55 |
| Event warning | 11 → 14px | 550 | Normal | 1.55 |
| PREP item | 13 → 16px | 500 | Normal | 1.5 |
| Expense name | 12 → 16px | 650 | −0.01em | 1.45 |

## Next three priorities

### 4. Select a date and recognize the day

The sticky date strip is the entry point for every daily itinerary. In the current mobile view the date is 12px, its weekday/day number is 9px, and the day heading stacks at 390px. Set the two tab lines to 15 and 12px. Put the date badge beside the 16px itinerary subtitle and allow a long subtitle to wrap. Anchor the editor toolbar to the rendered date-strip height so that larger type keeps both rows usable.

In the day-two sample the heading shrinks from 105 to 74px while the tab target grows from 46 to 48px. Retain horizontal scrolling, selected-day centering and arrow-key navigation. [Compare date selection](archive/2026-11-18-mobile-readability.html#dates).

### 5. Find a pickup time in the one-day timetable

On day two, six entries without a precise time open above the timed grid. The first timed event starts 301px below the top of that grid viewport. Start the separate list collapsed when it contains at least three entries, the day also has timed events, and none of the separate entries is in another time zone. Show the count on a 44px-tall expandable row. Keep all-loose days, short lists and days with a foreign-zone entry expanded. A manual expansion should hold while the traveler reads that day.

In the draft the 05:30 event starts 164px below the same edge. Timed event labels grow from 9 to 12px and titles from 12 to 14px. The six separate entries take one tap to reveal. Keep the timing scale, overlap lanes, dashed start-only events and full event details. [Compare the timetable](archive/2026-11-18-mobile-readability.html#timing).

### 6. Compare two local dates in the world clocks

The region label and calendar date currently use 8 and 9px. Use the trip's short Korean region labels at 12px, the local dates at 14px and the times at 22px (currently 19px). Align each region, date and time on the same left edge, retaining two columns and the computed time difference. The example adds 15px of height. At noon in Korea on Friday, the US West clock still reads 19:00 on Thursday. [Compare world clocks](archive/2026-11-18-mobile-readability.html#clock).

## Review evidence and implementation checks

The [dated visual comparison](archive/2026-11-18-mobile-readability.html) uses local Chromium, the current generated app at `d24de70`, bundled trip defaults, and synthetic expenses in an isolated offline session. Measurements above use the 390px light theme. The six mobile samples had no page-level horizontal overflow at 320, 390 or 430px. Both themes were captured at 390px. A 1440px desktop reference was inspected in the first round.

In the second-round preview, keyboard arrows changed and restored the selected date, and the pinned toolbar cleared the date strip. Enter expanded the separate timetable list, selecting an entry opened its detail, and Escape closed it. The foreign-zone and all-loose samples opened expanded. The clock pair used the same instant in both versions.

Before release, check the chosen changes on iOS and Android with large text and at 200% zoom. Include a long mixed-script subtitle, an overnight time range, overlapping events, editor actions, a checked PREP row and a long dual-currency expense. Confirm timetable disclosure state across a same-day redraw and focus return after closing details. Update [traveler instructions](USER_GUIDE.md) when the selected behavior ships.
