# User Guide

This guide owns traveler procedures. See [operations](OPERATIONS.md) for server setup and tests, and the [project guide](PROJECT_GUIDE.md) for internals. Control names below describe the app's Korean labels in English.

<a id="planning-policy"></a>

## Trip data policy

The shared document saved in the app is the source of truth for an active trip's confirmed information.

| Information | Where to maintain it |
|---|---|
| Confirmed itinerary, times, places | App itinerary |
| Packing, tasks, completion | App PREP |
| Actual expenses | App ledger |
| Candidate routes, accommodation, attractions, estimated costs | Trip folder in `planning` |
| Booking confirmations, references, decision/change reasons | Trip folder in `planning` |

Edit and save confirmed plans in the app. Keep supporting evidence in `planning`; avoid duplicate full itineraries or actual-spending records. For example, update accommodation and itinerary in the app, then retain the new confirmation and change reason in `planning`.

The app is publicly readable. Keep original confirmations and personal information in `planning`; enter only shareable travel/check-in information. See [planning transition](OPERATIONS.md#planning-transition) for existing files.

## Screens and navigation

Choose a trip on the [trip list](https://pca01008.github.io/travel-planner/). Trips show dates and routes and appear earliest departure first. Use **여행 목록** at the top of either trip to return to the list.

On a card with a mini album, tap the trip details or **일정 보기** to open the planner. Tap the photos or **슬라이드** to view the presentation in the same tab. Slides show a snapshot and do not update when the itinerary changes. Use **여행 목록** to return from the slides. On other cards, tap anywhere to open the planner.

**Dear Bali** currently shows the cover only. Use **일정 보기** on the Bali card for the daily itinerary.

To share a trip in KakaoTalk, copy the link for the page you want to show. The trip list, planners and slides each have a separate preview. The title and image stay the same when you edit the itinerary.

The header and app icon identify each trip. Bali shows sunrise over Ubud's rice terraces, and US West shows a canyon sunset. If an installed shortcut keeps its old icon, save any drafts and close the app. Review the icon update in Chrome or add the shortcut again from that trip's page.

Section and Edit controls retain focus after pointer activation, including Safari/WebKit. Focus stays in the active dialog and returns to the opening control when it closes. Pressing the browser or mobile back button closes the active dialog (one level at a time for stacked dialogs) without leaving the app.

These instructions describe this branch's existing-app refinement. See the [implementation record](archive/2026-10-24-legacy-ui-refinement.md) for publication status and validation limits. Further Daylight development and production migration are paused.

<a id="shared-daylight"></a>

Use the [US West app](https://pca01008.github.io/travel-planner/us-west-2027/) for the US West trip (schema 6) and the [Bali app](https://pca01008.github.io/travel-planner/bali-2027/) for Bali (schema 7). Separate trips have isolated data, versions, photos, drafts, theme preferences, and PWA installations, while sharing same-browser authentication when signed in (so signing out of one affects the other). Paused [Daylight](https://pca01008.github.io/travel-planner/daylight/) remains pinned to schema 5 and rejects loading or editing schema-6 shared documents (showing only a refresh notice). `ui-preview` examples do not connect to actual data.

Viewing requires no login. Editing requires a designated Supabase editor account. If you reach the login limit or the server is unavailable, wait before trying again. Check your password only for a password error. Follow the email confirmation prompt or contact the administrator if additional verification is required. Failed login attempts preserve drafts.

- Choose itinerary, PREP, or ledger in the fixed left sidebar on desktop (1024px and wider — including trip summary, D-day, live section counts, and status), or bottom navigation on smaller screens.
- The initial screen follows the device date. It opens PREP before travel, the day's itinerary during travel and the ledger afterward. A gap in the dates opens the most recent scheduled day. The countdown uses the home time zone.
- Date selection and daily itinerary/timetable controls appear only in itinerary. Selected day/view survive menu changes in the current session. Opening itinerary before/after travel initially selects day one. Date tabs support arrows, Home, and End.
- Navigation preserves edits and expense inputs. Clock/shared-document updates preserve the selected menu/day.
- The header shows the trip title, D-day status, travel dates and route, and Seoul and destination clocks with an automatic offset.
- **버전 관리** sits directly on the action bar in online view mode (authenticated editors), while **편집본 불러오기**, **내보내기**, and **로그아웃** (when signed in) are grouped in the **도구** dropdown. Closing a dialog launched from **도구** returns focus to **도구**; closing **버전 관리** returns focus to **버전 관리**. While unsaved changes exist, a persistent summary badge shows affected areas and counts (`미저장 · 일정 N건 · 가계부 M건`) in the action bar and desktop sidebar. On narrow phones (`<= 520px`), dialogs open as bottom sheets.

## Editing, drafts, and sign-out

Start editing enables itinerary edits. Switching to PREP or ledger automatically exits itinerary editing while keeping any unsaved draft and undo history, so checklist toggling, **목록 편집**, **가계부 설정**, and **변경사항 저장** remain immediately available. Finishing with changes offers Save and exit, Continue editing, or Discard changes. Reset restores the last saved state.

- Itinerary/ledger edits remain in tab-specific browser drafts until explicitly saved publicly. Text edits are protected immediately, including before undo history updates. Recovery is offered after refresh/tab closure when signed in; otherwise start editing and sign in first. Esc defers recovery and keeps the draft; Delete draft removes it. Deferred drafts must be recovered/deleted before new editing. Other tabs' drafts are not overwritten/deleted. Undoing all changes removes the recovery draft.
- Undo restores the latest text even if you immediately delete an event or caution. New edits after Undo replace the redo branch.
- In editing mode, assistive technology can identify the day summary, event title, place or note, detail note, and caution as text fields.
- Cross-tab sign-out or expired authentication preserves this tab's draft and shows the last saved state. Sign in and recover/delete the draft before editing/importing. Dismissing recovery retains the draft without starting new work.
- Authentication persists after editing. Manual/automatic sign-out affects the current browser session and synchronizes across its tabs. Activity in either trip resets the shared timer. A warning appears after 29 idle minutes and sign-out follows at 30. Drafts remain recoverable unless Discard and sign out is explicitly selected.
- Cancel/Esc cancels the requested editor action, including a pending login. A successful delayed login may retain authentication; start the action again explicitly. Sign-out invalidates pending editor entry before a delayed document response can apply.
- After photo upload, a shared-document save without a response within 12 seconds is canceled and the latest document is fetched. Verified saves complete; otherwise the draft remains. Check connectivity and retry, resolving conflicts when needed.

When you leave editing, preview or the checklist editor without changes, the newest waiting shared version appears automatically. If you have a draft, compare it with the latest document before reapplying. Drafts are not backups across devices. Save important changes or export an offline working copy.

Draft-storage failure means recent edits may exist only in the current tab. Save to the server or export before refreshing/closing. Editing again retries storage after the issue is resolved; refresh recovers only the last successfully stored draft. Draft-deletion failure prevents discard and discard/sign-out from completing: check storage and retry. Server saving may succeed while old local-draft cleanup fails. Offline saves do not report success when browser storage or file export fails or is canceled; the local draft and Save remain available to retry, and Export can still retain the current content in a file.

## PREP checklist

- A progress header shows completed/total counts, completion percentage, and remaining items; in default order, group headers distinguish **완료됨** and **남은 준비** items while preserving completion order.
- A summary strip below the progress header provides six interactive filter buttons (`전체`, `지남`, `임박`, `여유`, `미정`, `완료`) alongside the **마감 임박순** toggle for temporary deadline-priority sorting. Tab and Shift+Tab follow the visible deadline order. Filtering and sorting never change the saved order or dirty the document; group headers hide while filtered or sorted, and toggling an item that leaves the active filter retains keyboard focus and save feedback. Both HTML copies include every item and keep the selected filter and sort order. Printing shows the full list.
- Each item shows a left status bar and due label calculated against the trip's home time zone: overdue (red bar and tint), due within 7 days including D-DAY (amber bar and tint), comfortable (green bar), unset (`기한 미정`, muted), and completed (muted, line-through).
- Toggle completion in view mode. Authentication precedes immediate public saving. Completed items move into the completed group; unchecked items move to the top of the incomplete group. Rejected saves restore the original state and offer Retry.
- Edit list adds/edits/deletes items, sets or clears (`미정`) per-item due dates, and reorders with up/down buttons, `Alt+Up`/`Down`, or desktop drag handles. Pressing `Enter` (outside IME composition) moves to the next item or adds one at the end, `Ctrl`/`Cmd+Enter` saves, and blank items are highlighted and focused on save. Dialog Save updates the server immediately. New items start incomplete; Close/Cancel/Esc discards list edits. Checklist saves do not publish other itinerary/ledger drafts.
- Offline completion/list edits save in the current browser. Import the working copy and save online to publish them.
- Checklist saving remains available with deferred draft recovery. The deferred draft remains recoverable after refresh.
- After a timeout or lost response, the app checks the latest document. Verified changes show Saved; otherwise Save result needs checking keeps the last confirmed checkbox or entered list edits. Reconnect and Retry; an already reflected operation creates no extra version. Other drafts remain private.

## Itinerary and time input

- Events form a timeline of times, lines, category-colored markers, and cards with a view-mode category badge. Editing keeps primary reorder/delete controls at the top of each card, adds an **이 날짜에 일정 추가** button at the bottom of each day, and groups occasional per-event tools (category override, multiline detail notes **상세 메모**, cautions, HTTPS reference links **참고 링크**, photos, and HTTPS map links) inside a collapsible **더보기** disclosure per card. **초기화** remains visually separated on the action bar (including offline). Legacy on-site cost boxes (`.tour-costs`) remain readable in view mode and expose **메모로 변환** and **삭제** actions while editing so they can be converted into editable multiline notes or removed. Photo captions render below each image, and non-zoomable map captures display a **위치 미리보기** cue.
- After adding an event time, events with an exact clock time are inserted in chronological order for their time zone (textual labels and unspecified times append to the bottom), the viewport scrolls to keep the new row clear of sticky bars, and focus moves to the new title. Changing an existing event's start time or time zone to an exact clock time similarly repositions and scrolls to it, while manual up/down controls still let you customize order; undo reverses both the time change and move in one step. Type into title, location/note, detail note, and caution fields without deleting placeholders. Placeholders are not saved. Viewing shows Untitled for an empty title, preserves line breaks in memos and detail notes, and hides empty notes/cautions. Existing text remains. Textual time labels, reference link names, and photo captions are selected on opening their editor for replacement.
- In edit mode, tap the displayed time (including **미정**) to change it, or focus it with Tab and press Enter or Space. Closing the dialog returns focus to the time on the same event. Choose **이 날짜에 일정 추가** to create a new event.
- Enter four digits for the start and optional end times over the faded `09:00`. The colon is skipped. All four digits are required because the example is not a value. Leave the end blank for a start time only, or leave both blank for an unspecified time. Typing overwrites selected digits. Deleting restores placeholders. Textual mode supports morning, afternoon, unspecified, etc. Time-zone labels such as KST remain separate and apply to both ends. End before start means next day. Cancel leaves the event unchanged. Applied edits support undo/redo.
- Event category defaults to Auto using title/secondary tags. Manually select sightseeing, food, transport, accommodation/rest, or other to override category/color. Manual selection survives title changes; Auto reclassifies the current title. Categories survive saving, recovery, undo/redo, and offline copies, and appear in version/import comparisons.

## Timetable

- Timetable is a read-only date-by-time view of the loaded itinerary. Desktop (`> 620px`) defaults to All days and narrower screens (`<= 620px`) default to One day; resizing across 620px updates the default automatically (preserving the active day) until you explicitly pick All days/One day or select a day from overview. Date navigation in One day synchronizes the selected date tab, daily list, and editing destination; choosing a date tab while in All days opens that day in One day. Selecting an event opens its original description, cautions, photos, and maps.
- All days shows every date column and a fixed left time axis with readable horizontally scrollable columns across desktop and mobile. Names/times remain visible. Unspecified, all-day, and other-zone events appear above with sample names/counts. During active travel, today's column is highlighted and a live local-time line (**현재 HH:MM**) marks the current destination time. Select events for details or date headings for One day.
- Dashed cards have start-only times; no duration is inferred. Only explicit ranges such as `09:00~11:00` scale with duration. Overlaps appear side by side. Overnight ranges count once in the trip total. The next day lists continuations under **전날부터**. Each day includes only its share of timed local travel.
- Morning, unspecified, all-day, and non-destination-zone events such as KST stay above the grid with original labels. Automatic title/tag categories refresh on opening: sightseeing green, food orange, transport blue, accommodation/rest purple, other gray. Generic titles or bare place names may remain Other. One day summarizes registered check-in/stays and transport; missing transport duration is unspecified.
- Timetable/date navigation changes neither trip data nor drafts. Edit in daily itinerary. Both HTML copies support the timetable. Printing uses the daily layout.

## Photos and maps

The [photo CLI](OPERATIONS.md#attach-photos) can add pictures to multiple events in one shared version. The connected Windows editor can preview and publish without signing in through the browser. Browser drafts remain private.

- Maps and reference links store a label and a valid HTTPS URL with a hostname. Missing names or invalid links show an error beside the input and focus the field. Valid queries, fragments and short links are retained; malformed imported links are disabled. Reference links can be added, edited (**수정**), or deleted (**삭제**) in editing mode. Links remain visible offline; opening them needs internet.
- Photo count is unlimited. New photos stay in drafts until final save. Uploads use WebP at up to 1600px full size/480px thumbnails, with JPEG fallback if WebP encoding is unsupported. Compressed files must be at most 5MB; thumbnails load lazily. Select original files up to 20MB each.
- Photo description and alt text cannot be blank. Apply shows errors beside each invalid field and focuses the first; correcting a field clears its error.
- Existence checks time out after 10 seconds; uploads/export downloads after 60 seconds per request. Cancel operation aborts requests and stops adding photos still being prepared. Already attached photos stay in the draft. Offline export fails if required photos cannot download; print/share falls back to their online URLs.
- Document deletion does not immediately delete stored photo files, allowing earlier-version restoration.
- Print/share photo viewers support Enter/Space, confined Tab/Shift+Tab, Esc/Close/backdrop click, browser back, and focus return. While open, the background is inactive and scrolling is locked, including offline. Live photo viewers also close on backdrop click or browser/mobile back and use a 44×44px close button.

## Ledger

Both trips total spending in whole Korean won (KRW). The second currency depends on the trip. The manual rate is the number of won for **one** unit of that currency.

| Trip | Second currency | Accepted input | Example at an illustrative rate |
| --- | --- | --- | --- |
| US West | US dollars (USD) | Up to two decimals | USD 10.25 at 1,450 gives ₩14,863 |
| Bali | Indonesian rupiah (IDR) | Whole rupiah | IDR 100,050 at 0.09 gives ₩9,005 |

### Add an expense

1. Use **새 경비 추가하기** if the entry card is collapsed on a narrow screen. Choose a category, enter a description and check the date. Clear today's date for an undated payment. The date stays blank until you choose one.
2. Enter a positive amount in either currency or both. Thousands separators are accepted. A KRW-only entry leaves the second currency blank. Enter both to keep the exact amounts you paid.
3. For automatic conversion, enter USD or IDR with KRW blank. The result rounds to whole won and can be zero. Typing KRW switches to manual entry. If you clear KRW, the hint previews the calculated value. Leave it blank when adding or press **자동 계산** to fill it. Clearing the second currency removes an automatic KRW value and keeps a manual one.
4. Choose **경비 추가** or press Enter after finishing text composition. Sign in if asked. **계속 입력** keeps the date and category and returns focus to the description. Otherwise, the form collapses after adding on screens narrower than 768px. Save changes to share the entry.

Unsubmitted input survives app refreshes, saving, reconnection, Undo/Redo and preview exit. The form reopens if it contains input. Check the replacement category if yours disappears. Draft protection starts when you add the expense. Discard, reset and sign-out clear unsubmitted input.

### Edit and review

- Open **가계부 설정** to manage rates and categories. Choose **적용 후 닫기** or press Enter or Escape to check and apply the rate. Fix invalid input or choose **환율 되돌리기**. Returning to the starting value leaves shared changes intact. If the rate changes during confirmation, review the latest value before overwriting.
- New rates update automatic previews. Added amounts keep their original rate when you edit only the date, description or category. Changing amounts uses the current rate. If the expense changes while editing or confirming deletion, review the latest entry before trying again.
- Use the arrows to reorder expenses. Focus follows the row, switches direction at the ends and moves to the nearest entry or entry form after deletion. Deletion requires confirmation.
- Deleting a category moves its expenses to **삭제된 카테고리**. Review the list if the affected expenses change during confirmation. The rename dialog keeps your input if the category changes again.
- The spending card separates KRW-only payments from payments in USD or IDR. A payment entered in both currencies counts once. Category summaries show counts, shares and totals. Parentheses show the second currency, with **포함** for a mixed category.

### CSV and older payments

CSV includes all entries in screen order, including unsaved changes. Columns are date, description, category, KRW, USD or IDR, calculated currency and applied rate. KRW-only entries leave the last three blank. Manual pairs leave the last two blank. An empty ledger exports headers only.

Older KRW payments in US West may retain a calculated USD amount. They count as KRW payments, and CSV preserves the stored USD amount. One-time conversion uses the document rate or a default if the rate is missing or invalid. The initial notice explains differences. Older fractional KRW amounts keep their precision until you edit the amounts, so displayed totals can differ from CSV sums. If a currency mismatch appears, restore the original trip configuration before editing.

## Versions and restoration

Up to 50 saved versions retain notes and optional area metadata. Open **버전 관리** from the action bar; metadata loads first (grouped by visitor-local dates with minute-level timestamps, exact timestamp/time zone/size under an expandable details toggle, filter buttons for `전체`/`일정`/`준비`/`가계부`/`AI`, and a verified **최신 공개본** badge when the server revision matches), and selected version content loads on demand. Older rows offer **미리보기** and **비교**; the verified latest row offers **공개본 보기**.

- **Preview** shows the selected historical copy in read-only mode with a banner (**비교** for older versions, **종료** to return), blocking editing and normal saving while retaining your original draft and unsubmitted ledger entry.
- **Compare** always diffs the freshly fetched latest public document against the selected version, grouping changes into collapsible sections (80 items initially per group with independent **더보기** expansion). Identical versions disable restore; unsaved or deferred drafts display a warning banner (deferred drafts must be recovered or deleted before restoring).
- **Restore** requires explicit **복원하고 공개** confirmation, saves the selected version as a new latest version, and exits preview only after verified success. If someone saves a newer revision in the meantime, the comparison refreshes against the latest public document so you can review and confirm again instead of silently overwriting.

Find published CLI edits to the itinerary, PREP or ledger in **버전 관리** using the **AI** filter or the `AI ·` note. Match **#** to the receipt, then inspect **미리보기**, **공개본 보기** or **비교**. CLI changes publish immediately and leave your browser drafts private. Review any newer version before saving your draft. See [local editing](OPERATIONS.md#trip-edit).

Version, import and save-conflict comparisons show an event's old date → new date when it moves between days. They also report changes to the relative order of events, PREP items, expenses and categories, even when other entries were added or removed.

Photo replacements appear as an image change even when the ID and description stay the same. Unchanged photos embedded by the current offline exporter compare equal to their online originals.

Closing version management or signing out cancels pending loads; selecting another version supersedes the previous selection. Failed or timed-out list or row loads stay inside the version dialog with an inline **다시 시도** button that repeats the exact failed action (`미리보기` vs `비교`). Returning from comparison to the list preserves your active filter, scroll position, and focus.

Undo is temporary editing history; versions are server history. Restore saves the selected past content as a new version.

## Offline working copies and print/share copies

- Choose **오프라인 작업본** to keep editing or **인쇄·공유용 사본** to share a read-only snapshot. Both files include the trip's layout, header artwork, date tabs, timetable, photos, PREP and ledger. The file type replaces the trip-list link.
- Open either HTML file in a browser with JavaScript enabled. It starts on the exported section and remembers the selected day, schedule view, explicit timetable range and PREP filters. The clocks and deadlines use the current time. The trip data stays local. Export again to pick up a new app version or updated trip.
- Print either file from the browser or use **인쇄** in the reader. Printing includes every PREP item, each day and the ledger, even from a filtered list or timetable.
- Offline copies embed photos and support editing without internet. Above 100MB, a warning precedes download.
- Saving offline downloads a new working copy. Online Import edited copy compares against the latest public document. Applying creates a draft; separate Save publishes it.
- If applying would replace an unsaved draft, the comparison shows a warning. Choose Export draft to download an offline working copy, then select the import file again.
- Cancel or Escape stops a pending import. Selecting another file or signing out also cancels it; delayed results cannot replace your draft or reopen an error. Apply is unavailable while its read is running.
- Wrong-trip, incomplete, corrupt and unsupported files leave the current draft intact. If the file is damaged, download another working copy from the original. Older copies retain the itinerary and checks. If shared data changes during comparison, review the updated differences before applying.
- Read-only files let you navigate, filter, sort and view details. Editing, checking off items, CSV, import and server access are unavailable. Photos that could not be embedded, external maps and reference links need internet. Without JavaScript the reader shows all sections in order.
- The existing app preserves Daylight importance flags/stay ranges during save/import but has no dedicated editor for them. Comparisons show missing metadata in old files/versions.

## Installation and offline use

Install from HTTPS for the configured name/icon and standalone mode in supported browsers. Open a specific trip page (such as `/us-west-2027/` or `/bali-2027/`) rather than the root hub before installing so each trip installs as its own separate home-screen app.

The configured home-screen names are **미국 서부 2027** and **발리 신혼여행**. Your device may truncate long labels.

- Android Chrome: menu → Add to Home screen → Install; names vary by version.
- iPhone Safari: Share → Add to Home Screen; enable Open as Web App if offered.
- Prefer one browser per trip; installing the same trip in both Chrome and Samsung Internet separates drafts, logins, theme choices, and offline caches. If an updated app name or icon does not refresh on the home screen, remove the installed app and add it again.
- First open online and wait for the page/latest shared document. Installation alone does not retain all photos offline.
- Static UI/configuration uses network first, falling back to cache on failure/after four seconds. Shared reads time out after eight seconds; if a network read is slow, the newest locally stored copy (browser cache or bundled local snapshot) displays after a brief wait while continuing to check the server, and offline fallback uses that same newest local copy before falling back to clearly identified defaults.
- The service worker excludes Supabase authentication, itinerary API, and photo Storage. Login, server saves, external maps, and uploaded photos need internet. Export an offline copy for reliable photo retention.
- Normal reconnection synchronizes. If startup could not load the SDK, reopen/refresh after reconnecting.
- Browser cleanup can remove caches; they are not permanent backups.

## Theme

Open Theme at the header's right and select Light (default), Dark, or Device setting without login. Device setting follows live `prefers-color-scheme` changes.

- Selection applies immediately and closes the menu. Reclick, outside click, or Esc also closes it. Keyboard selection/Esc returns focus to Theme; Tab leaving the menu keeps its new focus.
- Preferences use browser localStorage key `westbound:theme:<path>` per deployment directory. Chrome/Samsung Internet do not share them. They are excluded from trip data, drafts, shared saves, and versions.
- Blocked/full storage leaves a notice outside the menu and applies the choice only this session. Site-data deletion restores the default.
- Embedded bootstrap/CSS supports offline use. Both exports retain the trip’s theme controls and scope. Each reader chooses their own theme. `file://` persistence depends on browser local-file storage support.
- Printing always uses light colors.
- Samsung Internet forced dark mode may transform site colors. Light mode declares `color-scheme: only light` but cannot disable/reliably detect browser transformation. If colors differ, disable forced web-content darkening under Samsung Internet webpage/scroll and dark-mode settings, then reopen. Names vary by browser version.

Reopen online after deployment to update. Closing all app windows and reopening also activates waiting service workers. Avoid forced refresh with unsaved edits.

## Troubleshooting

See [troubleshooting](OPERATIONS.md#troubleshooting) for saving, upload, and refresh issues. If save status is uncertain, retain the draft and follow the screen message.
