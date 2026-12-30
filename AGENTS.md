# Agent Instructions

## Windows Codex sandbox and Git permissions

- Never run `git init` or `git clone` inside the elevated Windows sandbox. Have the user create repositories in normal PowerShell under their own account. Preserve Git metadata.
- `.git` is read-only under `workspace-write`. Request `require_escalated` from the outset for Git commands that write repository metadata (e.g. `add`, `commit`, `fetch`, `checkout`); use existing approvals where applicable. Keep read-only Git commands sandboxed.
- `safe.directory` only bypasses Git's ownership trust check; it does not repair Windows ownership or ACLs. Distinguish normal `.git` write denial from sandbox setup failures before attempting repairs.
- Keep the repository and its `.git` directory owned by the interactive Windows user who owns this workspace. Do not change ownership to `CodexSandboxOffline` or another sandbox/service account.
- Do not recursively modify repository permissions or ownership. In particular, do not use recursive `takeown`, `icacls`, or broad ACL resets on the workspace.
- Preserve the existing ACLs on `.git` unless a user explicitly authorizes a targeted repair.
- If a command fails before PowerShell, `cmd`, `git`, or `rg` starts with an error such as `helper_unknown_error: setup refresh had errors`, inspect the latest `%USERPROFILE%\.codex\.sandbox\*.log` file before changing project files.
- If the log contains `deny ACE failed`, `SetNamedSecurityInfoW failed`, `Access denied`, or Windows error `5`, inspect the exact path named in the log. The issue is likely a Windows ownership/ACL problem on that path, often the repository's `.git` directory.
- Do not attempt to repair ownership from the sandboxed agent session if it lacks ownership privileges. Ask the user to run a targeted ownership repair in an elevated PowerShell window, then retry the command.
- After any permission repair, verify that the affected directory is owned by the user's normal Windows account, restart Codex if needed, and rerun the original command.

## Git verification

- Before reporting that work was committed or pushed, verify all of the following:
  - `git status --short --branch` shows no uncommitted changes.
  - `git log -1 --oneline --decorate` identifies the expected commit.
  - `git branch -vv` shows the local branch tracking the expected remote branch with no `ahead` or `behind` indicator.
  - `git remote -v` identifies the intended remote repository.
- Never claim that a push succeeded based only on a local commit. Confirm the remote tracking state.

## Trip data edits

For user-authorized trip data changes, follow this order.

1. Use [`trip:edit`](docs/OPERATIONS.md#trip-edit) for itinerary, PREP and ledger changes, including [`schedule attach-photos`](docs/OPERATIONS.md#attach-photos) for one or many photos. Resolve the trip and IDs with `list`. Clarify ambiguous targets, dates or time zones.
2. If a CLI operation is missing, check existing application functions and APIs. Reuse the connected Windows editor and the same preview, revision, recovery and verification safeguards. Never bypass authorization or expose credentials.
3. Use the web editor via `ego-browser` when the user requests it or no safe programmatic option covers the task. Check existing authorized connections before requesting manual login.

Preview each change with a fresh UUID. Apply the same arguments and preview ID. On uncertain saves use `status` with that UUID. Never repeat via another command or the browser. Report the version ID and publish verification. Keep [`trip:add`](docs/OPERATIONS.md#ai-itinerary-cli) requests on their original workflow.

## User-facing copy

- Keep interface copy concise. Remove redundant explanations of obvious controls and developer or setup details.
- Retain information users need to make decisions, understand consequences, or recover from errors; state it briefly and plainly.
- Prefer short labels or actionable messages over lengthy help text.

## Documentation maintenance

- Write new and revised documentation in concise English to reduce token usage; explain work to the user in Korean.
- Before finishing a change, update affected docs in the same task; compare them with the final implementation, not the initial plan.
- Keep one source per topic: `README.md` for overview/navigation, `docs/USER_GUIDE.md` for user behavior, `docs/PROJECT_GUIDE.md` for internals, `docs/OPERATIONS.md` for setup, reuse, testing, deployment, and troubleshooting. Link instead of duplicating details.
- Check docs when changing UI, save/draft behavior, configuration, schema, permissions, dependencies, tests, or deployment. Preserve dated evidence in `docs/archive/`; never present old results as current verification.
- When moving or deleting docs, update links, test file paths, and Pages exclusions in `_config.yml`. Run relevant checks and report doc updates, or briefly explain why none were needed.

## Proportional design

- This app is intended for two users. Keep complexity and maintenance effort proportional to their actual needs.
- Prefer simple solutions using existing patterns and dependencies. Add abstractions, infrastructure, or scalability features only when they solve a concrete current problem.
- Avoid speculative work for hypothetical future growth. Preserve security, data integrity, and reliability.

## Generated app sources

- Search and edit `src/`, not generated root `index.html` or `<slug>/` outputs (`index.html`, `trip-config.js`, `manifest.webmanifest`, `sw.js`, `pwa.js`, `icons/`, `assets/`). The source map is in `docs/PROJECT_GUIDE.md#source-modules`.
- Run `npm run build` after source edits and commit source plus output. `npm test` rejects stale generated files.
- Keep `us-west-2027` on schema 6/KRW/USD. Use a fresh `slug`/`tripId`/`cacheNamespace` and schema 7 for another currency pair; never relabel existing expenses.
