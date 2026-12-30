# Local CLI for itinerary, PREP and ledger edits

**Implemented · 2026-12-22.** This plan records the design. See [commands and recovery](OPERATIONS.md#trip-edit) for current usage. The implementation reuses the [local editor login](OPERATIONS.md#ai-itinerary-cli) and [revision-checked save](PROJECT_GUIDE.md#server-schema-and-permissions). No new service, database migration or dependency is required.

## Feasibility

The server saves one document per trip. The CLI can read the published revision, patch one item in memory and publish the complete document in one transaction. The main risks are losing unrelated content, detaching checklist states from their labels, recalculating money and repeating a save after a lost response.

| Area | Target in published content | Meaning of move |
|---|---|---|
| `schedule` | A direct `.timeline-row` in a configured day, keyed by `data-row-id` | Reorder within a day or transfer the intact row to another configured date |
| `prep` | A checklist label keyed by `data-check-id` and its positional `checks[i]` | Reorder the label and its completion state together |
| `ledger` | One `expenses[]` entry keyed by `id` | Change display and CSV order. Date and category changes use `update` |

Local checks on the bundled US West snapshot at revision 76 found 43 distinct event IDs, 25 distinct checklist IDs with 25 flags, and 8 distinct expense IDs. In-memory moves preserved the event markup, checklist associations and expense objects. The existing money functions handled synthetic KRW/USD and KRW/IDR examples. These checks establish feasibility only. Each write must validate the live document independently.

## Command design

Use `npm run trip:edit -- <area> <action> --trip <slug> ...`. Require an explicit trip for the new command. Keep `trip:connect` and `trip:add` compatible, including the latter's append behavior, UUIDs and retry rules.

| Action | Inputs and behavior |
|---|---|
| `list` | Read the published revision, IDs, saved order and identifying fields. Allow date or text filters. Include category IDs and currency codes for ledger edits. |
| `add` | Supply the new fields. Derive a stable, area-specific item ID from the request UUID and reject collisions. |
| `update` | Require `--id`. Preserve omitted fields. Use explicit flags to clear optional values. |
| `move` | Target `--id` with one anchor, `--before <id>` or `--after <id>`. Only cross-day schedule moves use `--to-date` and may omit the anchor. |
| `delete` | Require `--id`. Preview the item and everything removed with it. Apply only a user-authorized deletion. |
| `prep check` / `prep uncheck` | Set the desired state by ID. Repeating the same state makes no write. |

Use `list` to resolve a description. Never mutate by text or index. Clarify ambiguous matches, trip dates or time zones. Reject missing or duplicate IDs, self-anchors, anchors outside the destination and conflicting options. Return concise Korean output or structured `--json` for agents.

Generate one `--request-id` UUID per requested change. Preview first, then repeat the same arguments with `--apply --preview-id <id>`. For a lost response, run `npm run trip:edit -- status --trip <slug> --request-id <uuid>` to check the result without writing.

Example PowerShell session for a proposed deadline change, using an ID selected from the list.

```powershell
npm run trip:edit -- prep list --trip us-west-2027
$requestId = [guid]::NewGuid().ToString()
$edit = @('prep', 'update', '--trip', 'us-west-2027', '--id', '<check-id>',
          '--due', '2027-01-15', '--request-id', $requestId)
npm run trip:edit -- @edit
npm run trip:edit -- @edit --apply --preview-id '<id-from-preview>'
```

## Shared save workflow

1. **Read.** Extract configuration, anonymous reads, lossless JSON handling and authenticated writes from [trip-add.mjs](../scripts/trip-add.mjs). Resolve the [registered trip](../src/trips/registry.mjs), check its ID, schema, currency pair and dates, then read the published document. Never publish defaults, bundled snapshots, generated files or browser drafts. Reject uninitialized or incompatible documents.
2. **Preview by default.** Each area implements a pure patch and a check of the expected result. Return the trip, revision, target, before/after values, order and side effects. Show the rate and both amounts for a conversion. Skip unchanged operations. Derive the preview ID from the trip, revision, request UUID, normalized arguments and proposed changes. Preview needs no editor credential.
3. **Apply once.** Use the Windows editor helper. Check prior attempts before resolving the target, since a successful delete may already have removed it. Reject a UUID reused for a different operation. Route pending or completed attempts to `status`. For a new attempt, re-read and recompute. A changed revision or preview ID requires a fresh preview. Before sending, claim the [local request record](../scripts/trip-add-attempts.mjs) exclusively with operation and result fingerprints and the base revision. Store the receipt when available. Keep credentials, tokens and document bodies out of records and logs.
4. **Publish.** Call `save_trip_document` with the previewed revision, patched content and a Korean `AI ·` note within 120 characters. Send `source: "ai"`, [area counts](../src/app/comparison.js) and `requestId` in the optional summary. Keep the 1 KiB summary and 4 MiB document limits. Retain the four-argument fallback on `PGRST202`. Release the claim only on definite rejection. On `40001`, stop and preview the latest revision.
5. **Verify.** Check the returned version ID, next revision, saved snapshot and note, then read the latest public copy. For moves verify destination and order. For deletes verify absence and preservation of all other IDs. Report the saved version and current state separately if a later edit intervened.
6. **Reconcile uncertain saves.** Extend [publish verification](../scripts/trip-add-publish.mjs) beyond searching HTML for an added row. A repeat of a pending or completed request checks its receipt or the trip's retained version metadata for the UUID. Verify the matching snapshot against the recorded result before reporting success. A missing item alone cannot prove a deletion. If the response was lost and history is ambiguous, expired or lacks the required metadata, return `unverified` (exit 2) with the UUID and do not write again. Preserve existing request records. Recovery depends on local records and the last 50 versions.

## Area-specific changes

### Itinerary

- Extend the [parse5 patcher](../scripts/trip-add-document.mjs) to find existing rows across all days. Patch explicit source ranges, escape input as text and reparse after editing. Preserve untouched HTML byte for byte. Reject ambiguous structures or rich content that a field edit would flatten.
- Require a configured date and nonblank title on add. Support title, remark (`--detail`), time/range, text label, zone and category override. Use [web time rules](../src/app/timetable-core.js) and [editor placement](../src/app/schedule-editor.js) for new entries and changed start times or zones. Preserve manual order for other updates.
- For cross-day moves, retain the ID, clock, zone, photos, links, notes and warnings. Honor an explicit anchor, otherwise use destination-day time placement and append when no position applies. Reject incompatible stay ranges. Deletion removes the row and its attachment references only. Leave storage objects available for version restoration.

### PREP

- Validate one list, one checkbox per label and a matching boolean array. Pair labels and flags by index once, operate by ID, then emit both in the same order. Patch only the affected label ranges and `checks`. Escape text and preserve importance, untouched due dates and unknown attributes. Never persist filters or temporary deadline sorting.
- Follow [checklist behavior](../src/app/checklist.js). Add unchecked items at the end. Require nonblank text. Accept a valid calendar date or `--clear-due`, including deadlines before departure. On a state change remove the item, set its flag and insert before the first remaining incomplete item, or append if none remain. Manual moves retain the flag.

### Ledger

- Reuse [currency policy](../src/app/currency.js) and [ledger calculations](../src/app/ledger-domain.js) in Node. US West stays schema 6 KRW/USD. Bali uses schema 7 KRW/IDR with matching `currencyCodes`. Keep the historical storage keys. Validate amounts and rates without rewriting untouched raw JSON numbers or unknown fields.
- Append expenses with a nonblank name, valid category ID, and a date or `--undated`. Require a complete replacement amount when changing money. `--base` alone leaves quote null, `--quote` alone calculates base at the published rate, and both specify a manual pair. Preserve legacy precision, source and applied rate for all other edits. Never reorder automatically after a date change.
- Follow up with category add/update/delete and rate changes using [ledger settings](../src/app/ledger.js). Protect system categories. Preview the number of affected expenses and reassign them to `deleted` atomically on category deletion. Update the rate timestamp only on apply. Existing expenses retain their amounts.

## Delivery and acceptance

1. **Shared core and discovery.** Register `scripts/trip-edit.mjs` in [package.json](../package.json). Keep parsing and output there, share the transport with `trip:add`, and isolate each area's pure edits from publishing. Start with read-only lists and status. Keep existing CLI tests green. Use fake writers to test stale previews, concurrent requests, rejected saves, lost responses, older servers, pruned history and later edits. An unchanged or uncertain repeat must create zero extra versions.
2. **Ship one area at a time.** Start with itinerary, then PREP, then expenses. Test every action on synthetic schema 6 and 7 documents. Compare untouched HTML and JSON, including unknown fields. Cover duplicate IDs, empty lists, first/last moves, Korean text, overnight times, mixed completion order, invalid deadlines, rounding, manual pairs and changed rates. Add settings after expense parity.
3. **Check the web round trip.** Feed patched fixtures through the existing browser suites. Check daily order and timetable, PREP counts, ledger totals and CSV, AI and area filters, comparison and restore. Confirm an open browser draft stays private. Run `npm test` and the [relevant browser checks](OPERATIONS.md#validation). Rebuild if app sources change. No production writes for testing.
4. **Document supported operations as they ship.** Update [agent rules](../AGENTS.md), [operations](OPERATIONS.md#ai-itinerary-cli), [internals](PROJECT_GUIDE.md) and [user-visible version behavior](USER_GUIDE.md#versions-and-restoration). The initial release deferred photo uploads and batches. The [photo command](OPERATIONS.md#attach-photos) now handles single images and batches within one trip.
