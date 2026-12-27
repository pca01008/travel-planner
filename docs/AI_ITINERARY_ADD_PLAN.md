# Add an itinerary event from a local AI agent

**Status — implemented and locally verified, 2026-12-04.** Windows build, all 215 tests, and the browser version suite passed. The synthetic browser check covered the daily view, timetable, AI note, version preview, comparison with the preceding version, and the ordinary web save note. Windows PowerShell also verified the DPAPI round trip, credential replacement, and the missing-credential response using synthetic data. The first owner-authorized production itinerary write is pending.

## Outcome

An owner can say “1월 24일 오후 6시에 저녁 식사 추가해 줘.” On this Windows PC, the agent translates that request into one dated event, saves it through the website's existing Supabase function, verifies it, and reports the new version number. On the website, the editor can open **버전 관리** and find **AI · 1월 24일 18:00 저녁 식사 추가**. The first release covers adding one event per request. The existing web editor handles subsequent edits, moves and deletions.

## Existing contracts to reuse

| Contract | Implementation reference |
|---|---|
| Trip `us-west-2027` uses schema 6 and KRW/USD. Match a calendar date against `days[].date` and use its one-based `.dayN` panel. Some travel days contain both KST and PST events. | [Trip settings](../src/trips/us-west-2027/config.js) · [Trip dates](../src/trips/us-west-2027/days.js) · [Day rendering](../src/app/config.js) |
| One row in `trip_documents` holds the entire published document. `content.html` includes the schedule. Expenses, rates, checks and other fields travel in the same save. The website adds a `.timeline-row` at the end of the selected day. | [Document adapter](../src/app/document.js) · [Schedule editor](../src/app/schedule-editor.js) |
| `save_trip_document` checks the authenticated editor and expected revision, updates the document and writes a version in one transaction. It returns `version_id`, `revision` and `updated_at`. The server retains the latest 50 versions and caps the note at 120 characters. | [RPC and authorization](../supabase_setup.sql) · [Client calls](../src/app/trip-repository.js) |
| The version list displays the note, ID and save time. **미리보기** opens that snapshot. **비교** compares the selected snapshot with the current screen. The database records the editor account as `created_by`. The `AI ·` note is the visible label. | [Version UI](../src/app/versions.js) · [User guide](USER_GUIDE.md) |

## Command the agent will use

Entry point: `npm run trip:add -- …`. From the repository root, a preview and its corresponding save would look like this. Both commands use the same example request ID. Generate a fresh UUID for each new user instruction and keep it for retries of that instruction.

```powershell
npm run trip:add -- --date 2027-01-24 --start 18:00 --title '저녁 식사' --request-id 9c59e6ad-5769-4b63-ae58-465ed1f1a2f8
npm run trip:add -- --date 2027-01-24 --start 18:00 --title '저녁 식사' --request-id 9c59e6ad-5769-4b63-ae58-465ed1f1a2f8 --apply
```

- Default to a read-only preview. `--apply` publishes when the user has asked to add the event. A complete, unambiguous request can go from preview to save in one agent turn.
- Require a configured trip date and a nonblank title. Accept optional `--detail`, `--start`, `--end`, `--label` and `--zone`. Use the web editor's time rules, including `미정`, text labels, overnight ranges and `24:00` as an end time. Reject conflicting label/clock arguments. Use the requested local date and clock time. Preserve an explicit zone. Clarify when a missing day or time zone could place the event on a different day.
- Append to the selected day's existing order, including when it already contains a `미정` entry. Render title, detail, label and zone as text. The CLI selects the trip from the local app configuration. It accepts no custom server, SQL or document payload.
- A verified save should produce a short receipt, e.g. `1월 24일 18:00 저녁 식사 추가 · 버전 #<version_id>`. Keep the document revision and request ID available for retries. The number shown after `버전 #` is the server's `version_id`.

## Implementation sequence

1. **Add a local entry point.** Register `trip:add` in [package.json](../package.json) and implement `scripts/trip-add.mjs`. Factor out the document edit so it can run against a fixture. Load only the trusted local trip configuration using the existing [configuration loader pattern](../scripts/check-project.mjs). Use its trip ID, dates, public Supabase URL and publishable key. Read live content from `trip_documents` for every attempt. Configuration events are defaults and must never become a fallback write payload.
2. **Prepare a one-row change.** Validate date, time and input before contacting the writer. Read `content,revision` for this trip. Stop with an actionable message for a missing/uninitialized document, unsupported schema, or missing/ambiguous day panel. Use an HTML fragment parser with source locations, such as `parse5`, to find the target top-level panel's explicit closing tag. Escape text and insert only the new row at that offset. Follow the web row structure, including `.time`, `.rail`, `.card > h3`, `.remark`, and the optional time range and zone markup. Set `data-row-id` to `ai-<request-id>`. Copy every other JSON field verbatim and preserve the original HTML on either side of the insertion. If adding the parser, pin it and update the lockfile. Confirm parity with the [time rules](../src/app/timetable-core.js) and [parser source location option](https://parse5.js.org/interfaces/parse5.ParserOptions.html).
3. **Connect the existing editor on Windows.** Provide a user-run `npm run trip:connect` setup command. Prompt locally for the designated editor password using secure input and store a Windows DPAPI-protected credential under `%LOCALAPPDATA%\WestboundTrip\us-west-2027\`, outside the checkout. Verify sign-in and `is_trip_editor` before reporting setup success or replacing a working credential. For `--apply`, use a small local helper to obtain an editor session against the configured project. Keep the password and tokens out of shell arguments, transcripts, terminal output, Git and CI. Give the command only the short-lived access token through a private process channel. Use the public key for anonymous previews. Missing credentials, a different Windows identity, expired authentication or denied network access should produce distinct recovery messages. Never fall back to an admin key. Windows credential decryption is tied to the user and PC that created it. [Microsoft credential storage](https://learn.microsoft.com/en-us/powershell/module/microsoft.powershell.utility/export-clixml?view=powershell-7.5#example-3-encrypt-an-exported-credential-object-on-windows) · [Supabase password sign-in](https://supabase.com/docs/reference/javascript/auth-signinwithpassword)
4. **Publish and verify.** Call `save_trip_document` with `p_trip_id`, the patched `p_content`, the revision just read as `p_expected_revision`, and a Korean `p_version_note` in the example format. Keep the `AI ·` prefix and date/time when shortening a long title to the server limit. On success, re-read the published document and verify that exactly one matching row exists on the requested day with the expected values. Look up the returned version ID for the same trip and verify its note. A later revision is valid if the event still matches. If a later edit changed or removed the event, report the saved version and the observed current state separately.
5. **Handle retries without duplicate saves.** Before any write, search the entire latest document for the stable row ID. One exact match means the request is already applied. A mismatched, moved or duplicated ID requires review. On a definite revision conflict (`40001`), fetch the latest document, check the ID again, rebuild the insertion and retry once. If the conflict repeats, report it. After a timeout or lost response, reconcile by reading first. If the result is uncertain, return the request ID and an unverified outcome. Reconcile against retained versions if needed before another write. Avoid creating a second row or restoring an event someone subsequently removed. A different request ID with similar event details may be intentional; flag it in preview so the agent can resolve an ambiguous repeat request.
6. **Document the shipped workflow.** Add a short agent instruction to the repository [AGENTS.md](../AGENTS.md) so future sessions discover the CLI, retain request IDs across retries and report verified results. Record connection, re-connection, removal of the local credential and troubleshooting in [Operations](OPERATIONS.md). Describe visible AI notes and comparisons in the [User Guide](USER_GUIDE.md). Link from the [Project Guide](PROJECT_GUIDE.md) to the shared save contract. Update this plan's status using the checks actually completed. The local CLI requires no production SQL, new editor account, RLS policy, Edge Function or Pages deployment.

## Verification and acceptance

| Check | Passing result |
|---|---|
| Patch a synthetic schema-6 document | Exactly one row appears on the intended day. Removing the inserted substring reproduces the original HTML byte for byte. All other JSON fields, including unknown fields, ledger entries, PREP state, photos and Daylight metadata, compare equal. Cover empty/populated days and Korean text containing `<`, `&` and quotes. |
| Validate input and target | Single time, range, overnight, text label, explicit zone and `미정` render like web-created events. Invalid clocks, unknown dates, unsupported documents and ambiguous panel structure cause zero writes. |
| Simulate roles and concurrency | Preview makes zero write calls. Missing or invalid credentials and non-editor sessions cannot save. Two different requests racing retain both additions. Replaying the same request, a response lost after commit, a reused ID with different fields and a subsequent deletion each follow the retry rules. |
| Exercise the web UI against a mock backend | The daily view and timetable display the saved event. **버전 관리** shows one `AI · …` note; preview shows that event. With the new version on screen, compare the immediately preceding version to inspect the addition. An ordinary web save still produces its usual note. |
| Run repository checks | Add focused cases under `tests/` and the relevant browser suite. Run `npm test` and the affected browser checks. Build with `npm run build` and include generated output if a shared `src/` module changes. Use existing loopback SQL checks if the RPC assumptions need exercising. Keep CI on synthetic data. |
| Verify the first real request | After local acceptance and credential setup, use an actual event the owner wants published. Record the returned version ID, note and read-back result. If live access is unavailable, mark production verification pending. |

## What the owner does

| When | Owner action |
|---|---|
| Before implementation | No setup is required. The next session can implement and test with fixtures. If you already know that your normal website editor login fails, resolve account access before the first live save. Keep the password out of chat. |
| Once the CLI is ready | In normal PowerShell under the Windows user who will run the local agent, open this checkout and run `npm run trip:connect`. Enter the editor password in the local prompt. Setup should confirm the trip and editor permission without writing an itinerary version. |
| First live use | Ask for one real event with a date, time or `미정`, and title. Include the time zone for an ambiguous flight or transit entry. If the sandbox prompts for access to the editor context or Supabase network, approve the specific trip command if intended. |
| After the first save | Optional visual check: sign into the website, open **버전 관리**, match the `AI · …` note and `#` number to the agent's receipt, then use **미리보기**. The agent performs the DB read-back on every save. |
| Later | Routine additions only require a natural-language request. Reconnect after changing the editor password or moving to a new PC/Windows account. To stop future local use, follow the credential removal instructions shipped with the CLI. |

## First production verification

Use the [local connection instructions](OPERATIONS.md#ai-itinerary-cli). Verify the first real itinerary addition by recording the returned version ID, note, and published read-back. Release validation uses synthetic data.
