# UI Improvement Proposals & Decision Drafts

Date: 2026-12-10 (Asia/Seoul)
Status: **Implemented — Draft B (Balanced Travel Shell) + Header D-Day, skipping PREP important badge** (`src/` updated, `index.html` and `trip-config.js` rebuilt, verified against all unit and Chromium browser suites).

### Final User Decisions Applied (2026-12-10)
1. **Overall direction:** Draft B — slim header, `232px` unified desktop sidebar, consolidated `⋯ 도구` dropdown menu, 12px+ type floor & normalized weights, category-colored daily timeline + ergonomic edit mode, PREP progress & grouping, upgraded ledger & timetable, mobile bottom-sheet dialogs.
2. **Mobile Ledger entry:** Draft B — collapsible `새 경비 추가하기` panel on `< 768px` (auto-expands on unsubmitted input), always expanded on `>= 768px`.
3. **Expense row actions:** Draft B — inline 44×44px row actions (`↑`, `↓`, `수정`, `삭제`) with `>= 4px` gaps.
4. **PREP `중요` badge (`data-check-important` UI):** Skipped per user choice (passive schema-6 pass-through preserved). Integrated `origin/main` PR #7 (refined desktop/mobile checklist editor with drag/keyboard reorder) and PR #8 (per-item `data-check-due` deadlines, `지남/임박/여유/미정/완료` summary bar, and temporary `마감 임박순` due-date sorting) directly into the Draft B PREP panel.
5. **Additional requirement:** Prominent D-Day (`#tripProgress`) kept in `<header>` on both mobile and desktop (with pre/post-trip empty track hidden, progress track shown during active travel, and D-day mirrored in desktop sidebar).

### Verification Summary (2026-12-10)
- `node scripts/build-app.mjs --check`: Passed (generated `index.html` and `trip-config.js` current).
- `node scripts/check-project.mjs`: Passed (`11일, 36개 일정, 12개 체크 항목`).
- Full unit suite (`tests/*.test.mjs`, 22 files including `tests/checklist.test.mjs`): **219 / 219 passed**.
- Chromium browser suites (`scripts/check-browsers.mjs`, all 16 suites verified across Draft B + checklist deadline integration): **16 / 16 passed** (desktop & mobile, light & dark, print & exports).

Scope: Comprehensive UI/UX review of the current US West 2027 web app (`src/index.html`, `src/html/*`, `src/styles/*`, `src/app/*`) following the October 24–25 refinement and December 4 project review. All proposals stay proportional to the two-traveler scope in [AGENTS.md](../AGENTS.md), preserve the approved navy/coral palette (`src/styles/palette.css`), Pretendard Variable typography, `schemaVersion 6` (KRW/USD), single-file build (`npm run build`), offline/print exports, and existing accessibility and data-integrity contracts.

Interactive comparison draft: [Local standalone prototype](ui-proposals-2026-12/index.html) (works offline in any browser).

---

## 1. Executive Summary

The app's data integrity, revision-checked saving, offline recovery, dual-currency ledger math, and keyboard/dialog accessibility are already strong. The remaining friction is **visual hierarchy, vertical space efficiency, micro-text legibility, toolbar density, and desktop/mobile shell balance**.

### Key pain points observed in current `src/`

1. **Mobile above-the-fold crowding (~650px before first schedule item):** `<header>` stacks six separate blocks (`hero-kicker`, title, two stacked `.hero-meta-card` rows, two-column `.world-clocks` + wrapped `.time-gap`, and `.trip-progress` with an empty 0% bar pre-trip plus a peeking coral circle), followed by sticky `.tabs`, sticky `.editor-bar`, `.schedule-view-switch`, and `.day-head`. On a 390×844 phone, less than one itinerary card fits in the initial viewport; on Ledger, users scroll ~1,000px past the header and always-expanded form before seeing their first expense.
2. **Double-sticky toolbar clipping & utility clutter:** On `<= 680px`, `.tabs` (`top: 0`) and `.editor-bar` (`top: 58px`) pin ~115px of top chrome while rare maintenance controls (`편집본 불러오기`, `내보내기`, `버전 관리`) compete with `편집 시작` and clip `#status` off the right edge. `.schedule-view-switch` consumes a third full horizontal row.
3. **Under-utilized desktop sidebar (`176px`):** At `>= 1024px`, `.bottom-nav` moves to a fixed `176px` left rail holding only three buttons (`일정`, `준비`, `가계부`), leaving ~750px of blank rail space while the full-width navy hero still spans the top of the page.
4. **Widespread sub-12px micro-text and weight inflation:** Over 25 functional UI labels are `8px`–`11px` (`8px` clock labels/time zones, `9px` clock dates/tab weekdays/photo captions, `10px` tour cost items/status/expense badges, `11px` warnings/map links/toolbar buttons), while most text uses `font-weight: 800–950`, flattening visual hierarchy and reducing outdoor mobile legibility.
5. **View-specific usability gaps:**
   - **Itinerary:** Daily view hides category colors (all dots are coral) and `.chip` tags; photo captions cover photo bottoms at `9px`; non-zoomable map captures look identical to zoomable photos; mobile edit mode relies on magic `padding-top: 64px` / `left: 98px` absolute positioning; `.time` is not clickable in edit mode; no bottom `+ 일정 추가` button.
   - **PREP:** Flat list with no completion count/progress bar, no divider between remaining and completed items, mixed English heading (`Departure checklist`), and unused schema-6 `data-check-important` support.
   - **Ledger:** Non-interactive `.exchange-rate` box has no quick `설정` button; category summary lacks share/count cues; always-open form dominates mobile view; view-mode rows show 4 permanent 44×44 bordered buttons per item; inline `자동 계산` breaks numeric alignment; long titles truncate beside dates; `#addExpense` uses a brittle `margin-top: 25px`.
   - **Timetable:** Desktop All-Days squeezes 11 columns (~90px wide, ~4–5 Korean characters visible); container width jumps (`860px` ↔ `1240px`) on view switch; raw `America/Los_Angeles` IANA string is exposed; 1-Day view duplicates date selection (`.tabs` + `.tt-nav`); no "today" highlight or current-time indicator line during travel.
6. **CSS layer drift:** 11 style files override the same selectors up to 6 times with 13 distinct border-radius values (`7px`–`22px`), and `src/styles/refinement.css` lines 56–77 sit outside `@layer refinement`.

---

## 2. Three Direction Drafts (For Decision)

Choose a full direction below, or use Section 4's modular matrix to mix and match individual proposals (`UIP-1`–`UIP-9`).

| Dimension | Current App | **Draft A: Refined Classic** (Low-risk polish) | **Draft B: Balanced Travel Shell** *(Recommended)* | **Draft C: Compact Field Mode** (Content-first) |
|---|---|---|---|---|
| **Core philosophy** | Existing refined legacy shell | Keep exact layout structure; fix typography, spacing, noise, and micro-UX | Unify desktop sidebar, slim mobile header, consolidate rare tools into `⋯ 도구`, optimize both planning & travel | Maximize visible schedule/expense content on screen; ultra-compact header & desktop 2-col itinerary |
| **Desktop shell (`>= 1024px`)** | Bare `176px` left nav + full `~310px` navy hero banner | Same `176px` nav + slimmer `~190px` navy hero (no kicker/disc/empty bar) | **`236px` Unified Trip Sidebar** (title, dates, D-day, nav + badges, live clocks, theme/tools) + slim contextual page header | **`236px` Unified Sidebar** + 2-column Daily Itinerary (timeline left, day summary / stay / map card right) |
| **Mobile header (`390px`)** | `~380–410px` (6 stacked blocks) | `~210px` (compact 2-row navy header, no kicker/disc) | **`~156px`** on Itinerary, slim **`~64px`** compact bar on PREP/Ledger | **`~96px`** single-band navy strip + inline 1-line dual clocks on every tab |
| **Top toolbar & view switch** | Sticky `.tabs` + sticky `.editor-bar` (7–9 btns) + separate view-switch row | Keep `.editor-bar`, remove clipping, move `일별/시간표` inline with day head | Primary action + conditional Save + **`⋯ 도구` dropdown** (`불러오기/내보내기/버전/로그아웃`) + inline view switch | Same consolidated `⋯ 도구` + floating bottom-right primary edit/add affordance on mobile |
| **Ledger mobile entry** | Always expanded (`~340px`) above list | Always expanded, cleaner 2-col spacing & aligned button | **Collapsible `+ 경비 추가` card on mobile** (always open on desktop) | Slide-up **bottom-sheet entry** on mobile, always open on desktop |
| **Expense row actions** | 4 bordered buttons always visible | Compact icon buttons (`↑↓`, edit, delete) with cleaner spacing | Compact ghost actions in view mode; full reorder/delete emphasis on hover/focus/edit | Single **`⋯` row menu** in view mode; dedicated `순서·편집` toggle for batch reordering |
| **Implementation effort** | Baseline | **Small** (mostly CSS + minor HTML) | **Medium** (CSS + moderate HTML/JS wiring) | **Medium–Large** (layout refactor + responsive card slots) |
| **Learning curve for 2 users** | None | **Zero** — feels immediately familiar, just much cleaner | **Very low** — cleaner mental model with zero lost features | **Low–Medium** — noticeable layout shift on desktop/mobile |

```mermaid
flowchart LR
    Current["Current App<br/>~390px mobile header<br/>3 stacked bars · 8-11px text"]
    A["Draft A: Refined Classic<br/>Same shell · 12px+ type<br/>Slim hero · Clean cards"]
    B["Draft B: Balanced Shell (Rec.)<br/>Unified desktop sidebar<br/>Tool menu · Mobile-first height"]
    C["Draft C: Compact Field Mode<br/>Ultra-slim 96px mobile header<br/>2-col desktop day + stay card"]

    Current --> A
    A --> B
    B --> C
```

---

## 3. Detailed Improvement Catalog (`UIP-1` to `UIP-9`)

### UIP-1 (P1) — Header Compaction & First-Fold Recovery
- **Current source:** `src/index.html:26`, `src/styles/ledger.css:3-6,12-15`, `src/styles/features.css:3-4`, `src/styles/refinement.css:36-45`, `src/app/trip-clock.js:5-28`.
- **Issues:**
  - `hero-kicker` (`WESTBOUND · 2027`, `10px`), decorative coral `header:after` disc peeking behind `.trip-progress`, and zero-offset `#ff976f` progress glow add noise without utility.
  - Pre-trip `.trip-progress-track` sits at `0%` width for months while consuming ~70px height.
  - `.hero-meta` stacks into two full-width rows on `<= 520px`; `.world-clocks` wraps `.time-gap` onto a third row on `<= 620px`.
- **Proposal:**
  1. Remove `hero-kicker`, `header:after` disc, and colored progress glow (`--header-progress-glow`).
  2. Merge dates & route into one concise subtitle line (`2027.01.21–01.31 · Las Vegas → LA`) with a compact `D-42` pill badge; render the horizontal progress track **only during active travel** (`now >= TRIP_START && now <= TRIP_END`).
  3. Compress `.world-clocks` into a single horizontal strip (`서울 12:11` · `미국 서부 19:11` · `-17시간`) with `tabular-nums` and `>= 12px` labels.
  4. *(Draft B/C)* On mobile PREP and Ledger tabs, collapse header to a slim 1-row context bar (Title + D-day + Theme button, clocks hidden or expandable) so checklist items and ledger totals appear immediately at the top.
- **Expected impact:** Reclaims **180–250px** vertically on mobile, bringing 2–3 schedule events or 6+ PREP items above the fold.

### UIP-2 (P1) — Unified Desktop Sidebar (`>= 1024px`)
- **Current source:** `src/styles/refinement.css:14-21`, `src/index.html:29-33`.
- **Issues:** At `>= 1024px`, `.bottom-nav` reserves `176px` on the left for just three buttons, leaving ~80% of the rail empty while the top navy hero repeats global context above the main column.
- **Proposal (Draft B/C):**
  1. Expand left rail to `236px` (`--paper` surface with `--line` divider, or subtle dark-navy brand rail option) containing:
     - **Top:** Trip title (`미국 서부 여행`), date range (`2027.01.21–01.31`), and `D-42` / progress status pill.
     - **Primary Nav:** `일정` (11일), `준비` (live `완료/전체` count badge), `가계부` (live KRW total or count subtle meta).
     - **Live Clocks widget:** Compact stacked `서울` / `LA·라스베이거스` clocks + `-17h` offset pill.
     - **Footer:** Theme button (Concept B popover opening upward/right), `⋯ 도구` menu (`불러오기`, `내보내기`, `버전 관리`), and conditional `로그아웃`.
  2. On desktop, replace the `~310px` full-width navy header with a slim contextual top bar (`56–64px`) aligned with content width (`max-width: 960px`), eliminating visual duplication.
  3. Preserve `html[data-artifact-type="readonly"]` and `@media print` zero-sidebar rules unchanged.

### UIP-3 (P1) — Consolidate Top Toolbars & `⋯ 도구` Menu
- **Current source:** `src/index.html:28,34`, `src/html/timetable.html:1`, `src/styles/modern.css:105-149,342-366`, `src/styles/timetable.css:5-11`.
- **Issues:**
  - Three separate bars stack above `<main>`: `.tabs`, `.editor-bar` (up to 9 buttons + `#status`), and `.schedule-view-switch`.
  - Mobile `.editor-bar` pins at `top: 58px` right beneath sticky `.tabs` (`top: 0`), clipping `#status` and secondary buttons off the right edge with no scroll cue.
  - Rare utilities (`편집본 불러오기`, `내보내기`, `버전 관리`) occupy permanent top-level real estate.
- **Proposal:**
  1. Group infrequent management actions (`편집본 불러오기`, `내보내기`, `버전 관리`, and `로그아웃` when authenticated) into a single **`⋯ 도구`** dropdown button using the exact accessible popover pattern already built for `#themeMenu` (Esc/outside-click close, focus return, `aria-expanded`, `44×44px` trigger).
  2. Keep only high-frequency contextual actions visible at top level: primary button (`편집 시작` / `목록 편집` / `가계부 설정`), `변경사항 저장` (when dirty), edit-mode actions (`실행 취소`, `다시 실행`, `일정 추가`, `초기화`), and a concise status badge.
  3. Move `일별 일정 | 시간표` segmented switch inline inside the schedule sub-header row (opposite the primary edit action or date header) so it no longer takes a standalone 56px strip.
  4. On mobile, make **only `.tabs`** sticky while scrolling Itinerary (let the clean action bar sit naturally at the top of the panel, or keep a single compact sticky bar in editing mode only), eliminating double-sticky occlusion.

### UIP-4 (P1) — Typography Scale, Contrast & Weight Discipline
- **Current source:** `src/styles/modern.css`, `src/styles/features.css`, `src/styles/ledger.css`, `src/styles/timetable.css`, `docs/archive/2026-10-24-legacy-ui-design-check.json`.
- **Issues:**
  - Functional UI texts drop to `8px` (`.world-clock small`, `.time small`, staged badge), `9px` (`.world-clock span`, `.tabs label span`, `.day-head h2 span`, `figcaption`, `.tour-costs small`), `10px` (`.tour-costs li`, `.editor-bar .chip`, `.expense-action`, `.tt-event small`), and `11px` (`.schedule-warning`, `.schedule-map a`, `.editor-bar button`).
  - Overuse of `font-weight: 800–950` reduces contrast between titles, labels, and body copy.
- **Proposal:**
  1. Define a consistent Pretendard Variable type scale in `src/styles/palette.css` (or `foundation.css`):
     - `--text-xs: 12px` *(hard floor for all readable captions, dates, badges, helper copy, photo captions, tour cost lines)*
     - `--text-sm: 13px` *(buttons, nav labels, secondary metadata, warnings, map links)*
     - `--text-base: 14.5px` *(card notes, checklist items, expense descriptions)*
     - `--text-md: 16px` *(event titles, inputs — prevents iOS auto-zoom)*
     - `--text-lg: 18–20px` *(section/day headings, clocks)*
     - `--text-xl: 24–30px` *(app title, ledger total amounts)*
  2. Normalize weights: `400` body/notes, `500` metadata/descriptions, `600` labels/buttons/tabs, `700` headings/titles/key figures.
  3. Apply `font-variant-numeric: tabular-nums` uniformly to clocks, `.time`, `.tabs`, `.expense-date`, `.ledger-amount`, `.tour-costs li b`, and `.tt-axis`.

### UIP-5 (P1) — Daily Itinerary: Visual Rhythm, Category Cues & Edit Ergonomics
- **Current source:** `src/styles/features.css:7-11`, `src/styles/modern.css:151-221,368-394`, `src/styles/ledger.css:19-22`, `src/app/schedule-editor.js`.
- **Issues:**
  - Every timeline dot is uniform coral, hiding the semantic categories already computed by `timetableKind()` (`관광`, `식사`, `이동`, `숙소·휴식`, `기타`).
  - Multiple nested rounded-bordered boxes (panel → day-head → h2 box → card → tour-costs / warning / map / photo).
  - `figcaption` overlays photo bottoms at `9px`; static `.map-capture` looks identical to zoomable photos.
  - Mobile edit mode positions `.row-actions` at `left: 98px` over `.card` with `padding-top: 64px` (`ledger.css:22`), and `.time` is not clickable to edit time.
- **Proposal:**
  1. **Category-colored timeline markers:** Apply `.tt-kind-*` color token to each `.timeline-row .dot` and an optional subtle `12px` category pill beside the title (connecting Daily View and Timetable visually using existing `timetableKind()`).
  2. **Lighter card framing:** Remove redundant inner border/shadow nesting; unify radii (`--radius-sm: 8px`, `--radius-md: 12px`, `--radius-lg: 16px`); keep `.day-head` on a single horizontal row down to `360px` (`1/21 (목) · DAY 1` badge + subtitle).
  3. **Cleaner media & maps:** Render `figcaption` below the thumbnail (`12px`, `--muted`) instead of covering the image; add a small zoom badge on clickable photos and a distinct muted frame + `위치 미리보기` label on `.map-capture` (so users don't futilely tap non-zoomable maps).
  4. **Upgraded tour-cost & warning blocks:** Increase `.schedule-warning` and `.tour-costs li` to `13px`, tighten key-value alignment (`tabular-nums`), and make `.schedule-map` look unmistakably like a tactile map action pill.
  5. **Ergonomic editing mode:**
     - Make `.time` a clickable button in edit mode that opens `#scheduleTimeDialog` directly (with hover/edit affordance).
     - Move `.row-actions` (`↑`, `↓`, `×`) into a clean flex row inside `.card` header so mobile/desktop never need magic `padding-top: 64px` / `padding-right: 132px` offsets.
     - Add a full-width subtle dashed **`+ 이 날짜에 일정 추가`** button at the bottom of each day panel during editing mode (triggering existing `addTimeRow()`).

### UIP-6 (P2) — PREP Checklist: Progress, Grouping & Priority Visibility
- **Current source:** `src/app/config.js:39`, `src/app/checklist.js`, `src/styles/modern.css:222-251`, `src/styles/theme.css:116-134`.
- **Issues:**
  - No visible progress counter or progress bar (`0/12` vs `10/12`).
  - Completed items remain visually mixed into the same flat card stack with only strikethrough.
  - `Departure checklist` English label sits under Korean `출발 전 체크리스트`.
  - Schema 6 already preserves `data-check-important="true"` (`PROJECT_GUIDE.md:199`), yet the UI neither displays nor toggles it.
- **Proposal:**
  1. Add a **PREP summary strip** inside `.prepday`: `4 / 12 완료` + slim horizontal progress bar + direct **`목록 편집`** button right in the panel header.
  2. Replace uppercase `Departure checklist` with clear Korean section headers: **남은 준비 (8)** and a subtle muted **완료됨 (4)** divider before the first checked item (purely visual/render grouping — `patchCheck` already sorts unchecked items before checked items!).
  3. *(Optional, zero schema change)* Surface `data-check-important="true"` as a subtle coral **`중요`** badge on critical items, with a star/important checkbox in `#checklistDialog` (preserving full Daylight metadata compatibility).
  4. Streamline `#checklistDialog`: use compact single-line auto-sizing inputs (instead of 2-row `<textarea>` for every item) and inline move/delete buttons to reduce modal scrolling.

### UIP-7 (P1) — Ledger: Faster Mobile Lookup, Inline Settings Link & Calm Expense Rows
- **Current source:** `src/html/ledger-template.html`, `src/styles/ledger.css:7-14`, `src/styles/refinement.css:46-77`, `src/app/ledger.js`.
- **Issues:**
  - Always-open `.expense-entry` (~340px on mobile) + `.exchange-rate` box push the expense list >1,000px down on phones.
  - `.exchange-rate` displays `1 USD = 1450 KRW` in an input-like pill with no way to tap to edit it.
  - `.category-summary` shows raw sums with no spending share or item count.
  - Every expense row permanently shows 4 full 44×44 bordered buttons even in view mode; inline `자동 계산` breaks numeric alignment; long item names truncate beside the date.
  - `.expense-entry #addExpense { margin-top: 25px }` breaks vertical alignment when validation/auto-calc hints appear.
- **Proposal:**
  1. **Compact Totals + Integrated Rate Bar:** Remove decorative quarter-circle cutouts on `.money-total` cards for cleaner alignment (`tabular-nums`), and place a slim **1-line exchange rate strip** directly underneath (`적용 환율 1 USD = 1,450 KRW · 수정 2026.08.20` + direct **`설정`** button calling `openLedgerSettings()`).
  2. **Responsive Entry Form:** Keep `.expense-entry` **always open on desktop** (`>= 768px`, aligned cleanly with CSS grid `align-items: end` / dedicated hint row — removing `margin-top: 25px`). On **mobile (`< 768px`)**, collapse it behind a prominent **`+ 경비 추가`** button/card toggle (Draft B) or bottom sheet (Draft C) so totals, category breakdown, and recent expenses appear on the first screen.
  3. **Category Share Breakdown:** Show category icon + name + item count (`3건`), share `%`, right-aligned KRW/USD amounts, and a thin proportional bar sorted or ordered cleanly — instant spending overview without re-introducing removed budget/filter UI.
  4. **Redesigned Expense Rows:**
     - **Left column:** Bold **Expense Name** on line 1 (full width, 2-line clamp instead of premature truncation), muted metadata line 2 (`2027.01.22 · 🍽️ 식비`).
     - **Right column:** Clean 2-line right-aligned amount stack — bold primary `₩50,750` on top, teal `$35.00` underneath, with a subtle `자동` micro-pill (11–12px, `aria-label="수동 환율로 자동 계산"`) instead of inline sentence text.
     - **Row actions:** Replace 4 heavy bordered boxes in view mode with either lightweight icon controls (Draft A/B) or a clean **`⋯` action menu / `순서 편집` mode** (Draft C) while maintaining `44×44px` touch targets and keyboard focus return (`restoreExpenseFocus`).

### UIP-8 (P2) — Timetable: Live "Now" Context & Readable Columns
- **Current source:** `src/html/timetable.html`, `src/styles/timetable.css`, `src/app/timetable.js`.
- **Issues:**
  - Desktop All-Days squeezes 11 columns (~90px wide, 4–5 chars per title); container jumps from `860px` to `1240px` when switching views.
  - Raw `America/Los_Angeles` IANA string shown in `.tt-heading p`.
  - 1-Day view displays both `.tabs` and `.tt-nav` date selectors simultaneously.
  - No visual indicator for "today" or "current local time" during the trip.
- **Proposal:**
  1. Add a **"Today" column tint** and horizontal coral **"현재 시각" indicator line** (computed from `DESTINATION_TIME_ZONE`, refreshed with `worldTimer`) when current date falls within trip dates.
  2. Replace `미국 서부 시간축 · America/Los_Angeles · 보기 전용` with `현지 시간(미국 서부) · 보기 전용`.
  3. On Desktop All-Days, enforce a readable minimum column width (`minmax(128px, 1fr)`) with smooth horizontal scroll + sticky time axis (matching mobile's proven readability) and subtle scroll-edge fade cues, OR add a quick `3일` / `전체` range chip.
  4. Hide redundant `.tt-nav` dropdown when `.tabs` is already visible in 1-Day mode (keep only compact `‹ / ›` arrows beside the day title, synced to `.tabs`), and stabilize `.schedule-view-switch` alignment so toggling doesn't shift the buttons horizontally.

### UIP-9 (P2) — Mobile Bottom Sheets, Visible Feedback & CSS Architecture Hygiene
- **Current source:** `src/html/dialogs.html`, `src/styles/session.css`, `src/styles/refinement.css:56-77`, `src/styles.css`.
- **Issues:**
  - Mobile modals float centered with tight edges; `#status` is invisible when mobile `.editor-bar` scrolls.
  - `refinement.css` lines 56–77 sit outside `@layer refinement`; 13 distinct border-radii (`7px`–`22px`) and duplicated shadow rules exist across 11 files.
- **Proposal:**
  1. Convert mobile dialogs (`<= 520px`) into clean **bottom sheets** (anchored at bottom, `border-radius: 20px 20px 0 0`, drag-handle cue, sticky action footer with `env(safe-area-inset-bottom)`).
  2. Show transient status feedback (saved, error, offline warning) via a clean **floating status pill / toast** just above `.bottom-nav` on mobile (or top-right on desktop) backed by the existing `#status` node (`role="status"`).
  3. Move unlayered rules in `refinement.css:56-77` properly inside `@layer refinement`, add shared design tokens (`--radius-sm/md/lg`, `--space-*`, `--text-*`, `--shadow-card`), and preserve single `<style>` / `!important <= 6` constraints verified by `tests/project.test.mjs`.

---

## 4. Modular Decision Matrix (Pick & Mix)

If you prefer adopting improvements in stages rather than all at once, every proposal maps cleanly to an implementation phase:

| Phase | Included IDs | User-visible outcome | Touched areas | Regression test focus |
|---|---|---|---|---|
| **Stage 1 · Quick Wins (Typography & Visual Calm)** | `UIP-1` (slim header), `UIP-4` (type scale), `UIP-9` (token hygiene) | Immediate readability boost, 45% shorter mobile header, cleaner hierarchy in light & dark modes | `src/styles/*`, `src/index.html`, `src/app/trip-clock.js` | `palette`, `theme`, `navigation`, `pwa`, unit contrast tests |
| **Stage 2 · Navigation & Chrome Simplification** | `UIP-2` (desktop sidebar), `UIP-3` (`⋯ 도구` menu + inline view switch) | No more 3-row toolbar stack or mobile sticky clipping; desktop sidebar feels intentional | `src/index.html`, `src/html/timetable.html`, `src/styles/*`, `src/app/navigation.js`, `src/app/dialogs.js` | `navigation`, `versions`, `imports`, `auth`, `exports` (offline & readonly) |
| **Stage 3 · Daily Itinerary, PREP & Ledger Polish** | `UIP-5`, `UIP-6`, `UIP-7` | Category-colored timeline, clickable edit times, PREP progress/grouping, fast mobile ledger lookup & category share bars | `src/html/*`, `src/styles/*`, `src/app/schedule-editor.js`, `src/app/checklist.js`, `src/app/ledger.js` | `inputs`, `prep`, `ledger`, `currency`, `photos`, `drafts` |
| **Stage 4 · Timetable & Mobile Sheet Polish** | `UIP-8`, `UIP-9` (mobile bottom sheets + visible status pill) | Live "now" indicator on timetable, readable All-Days columns, thumb-friendly mobile sheets | `src/html/timetable.html`, `src/styles/timetable.css`, `src/styles/session.css`, `src/app/timetable.js` | `navigation`, `theme`, `inputs`, `versions` |

---

## 5. Non-Goals & Preserved Guardrails

To keep complexity proportional for two travelers ([AGENTS.md](../AGENTS.md)):
- **No color palette change:** Keep approved navy (`#172b4d`), coral (`#a93f35` / `#e2604f`), and teal (`#235e68`) roles in `src/styles/palette.css`.
- **No schema or SQL changes:** Stay on `schemaVersion 6` (KRW/USD) for US West 2027; preserve `data-check-important`, `data-stay-checkout`, and `budgetKrw` compatibility fields untouched.
- **No budgets or expense filters re-added:** Respect the 2026-10-24 decision to keep Ledger focused and simple.
- **No frameworks, bundlers, or new runtime dependencies:** Keep deterministic `scripts/build-app.mjs` single-file HTML output and offline/print self-containment.
- **Full automated verification gate:** Any approved stage must pass `npm run build`, `npm test`, `npm run test:browser` (all 16 Chromium suites + Firefox/WebKit checks), and preserve `320px`–`1440px` overflow-free layout in both Light and Dark themes.

---

## 6. Decisions Needed Before Implementation

1. **Overall direction:** **Draft A** (minimal-change polish), **Draft B** *(recommended — balanced sidebar + slim mobile header + `⋯ 도구` menu)*, **Draft C** (maximum content density + 2-column desktop itinerary), or a custom combination from Section 4?
2. **Mobile Ledger entry form:** Keep always expanded (Draft A), collapsible `+ 경비 추가` card (Draft B), or bottom-sheet modal (Draft C)?
3. **Expense row actions in view mode:** Keep subtle inline buttons (Draft A/B) or tuck behind a per-row `⋯` menu / edit toggle (Draft C)?
4. **PREP `중요` badge (`data-check-important`):** Surface as an optional priority tag in PREP & checklist editor (zero schema change), or keep PREP items uniform?
5. **Rollout cadence:** Implement all selected items in one cohesive branch, or ship Stage 1 → Stage 2 → Stage 3/4 incrementally?
