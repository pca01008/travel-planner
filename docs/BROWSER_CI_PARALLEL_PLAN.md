# Run browser checks in three parallel GitHub Actions jobs

**Proposed on 2026-12-20.** Target 6–8 minutes for browser checks and 8–10 minutes from the first job starting to Pages deployment. These are estimates. Every existing check must still pass before publication.

## Baseline and proposed split

On `main` at `4c6520b`, browser validation took 15 minutes. The first job through deployment took about 17 minutes. The table sums individual test durations from two serial runs. It excludes runner queues, setup and artifact uploads. With three runners available, the slowest group determines the wait.

| Group | Tests in the proposed group | [Dec 19](https://github.com/pca01008/travel-planner/actions/runs/50479339117/job/155757972168) | [Dec 15](https://github.com/pca01008/travel-planner/actions/runs/49324546285/job/151777267145) |
| --- | --- | ---: | ---: |
| `engines` | Firefox and WebKit, each running `navigation`, `dialogs`, `editing` | 4m 01s | 5m 55s |
| `chromium-a` | `diagnostics`, `drafts`, `storage`, `versions`, `auth`, `photos` | 5m 10s | 6m 28s |
| `chromium-b` | `inputs`, `imports`, `ledger`, `currency`, `ledger-compat`, `prep`, `theme`, `palette`, `navigation`, `pwa` | 5m 11s | 6m 18s |

The long draft suite accounts for most of the difference in suite counts. Each runner repeats setup. Track total runner time separately from elapsed time, especially when a failed engine check would previously have stopped Chromium from starting.

## Implementation checklist

### 1. Define and verify coverage

- [x] Keep the ordered Chromium suite list (with A/B assignment), the six engine/group pairs, and canonical group/output identifiers in one side-effect-free shared module used by [the Chromium runner](../scripts/check-browsers.mjs), [the extra-engine runner](../scripts/check-browser-engines.mjs), [the CI coordinator](../scripts/check-ci.mjs), and [the gate](../scripts/require-validation.mjs). Derive both groups and the full run from that module.
- [x] Add a `--browser-group` option (`engines`, `chromium-a`, `chromium-b`) only for `--suite=browser`. Run [the existing six engine checks](../scripts/check-browser-engines.mjs) for `engines` (writing per-pair timings to `westbound-browser-timing-*/results.json`). Use the existing `--only` selector for each Chromium group. Reject empty, repeated (including identical duplicate flags in both `check-ci.mjs` and `check-browsers.mjs`), and unknown selections. Preflight only the engines required by the selected group (`firefox`/`webkit` for `engines`, `chromium` for `chromium-a`/`chromium-b`, all three for full) and record `browserGroup` in `summary.json` and step summaries. Keep the default local full run and existing partial commands working.
- [x] In [coordinator tests](../tests/check-ci.test.mjs), compare the combined Chromium groups with the files matching `scripts/check-*-browser.mjs`. Require every suite exactly once and all six engine/group pairs. Check that the workflow schedules all three groups. Exercise omitted, duplicate and repeated-flag selections.

### 2. Run the groups concurrently

- [x] In [Validate](../.github/workflows/validate.yml), keep the `browser` job ID and `timeout-minutes: 30`, and use a three-entry matrix after `validate` succeeds. Give each group a separate runner at the same commit with the pinned Playwright image, preflight checks, process cancellation and existing suite deadlines.
- [x] Set `fail-fast: false` so failures in other groups remain visible. Require success from every group. Upload a summary for each group even on failure and diagnostics on failure. Suffix both artifact names with the group ID, set `overwrite: true` so job re-runs do not fail with `409 Conflict` under `upload-artifact@v4`, and retain them for seven days. [Artifact naming rules](https://github.com/actions/upload-artifact/blob/v4/README.md#not-uploading-to-the-same-artifact)
- [x] For manual work-branch runs (`github.event_name == 'workflow_dispatch' && github.ref != 'refs/heads/main' && inputs.repeat_boundaries == true`), select a single `full` matrix entry. Run the existing full browser sequence (`--suite=browser` without `--browser-group`) followed by [two extra input/draft passes](../scripts/check-boundaries.mjs) once. Use the three parallel groups for ordinary runs, including PRs, `main` pushes, and manual dispatches on `main`.

### 3. Require proof before deployment

- [x] Emit a distinct completion output per group (`engines`, `chromium_a`, `chromium_b`, `full`) with the checked-out commit SHA only after its expected tests pass (verifying `HOME=/root git rev-parse HEAD` against the clean, passed `summary.json` commit and group). In repeat mode, emit the `full` output only after both extra passes succeed. [GitHub matrix outputs](https://docs.github.com/en/actions/reference/workflows-and-actions/workflow-syntax#jobsjob_idoutputs)
- [x] Keep the `required` check and its `validate`, `sql` and `browser` dependencies. Extend [the gate](../scripts/require-validation.mjs) to check the exact expected outputs against the workflow SHA and reject unexpected non-empty outputs or invalid input values. Select the expected set from `EVENT_NAME`, `REF` and `REPEAT_BOUNDARIES` independently of the reported results (matching the exact workflow condition). A failed, cancelled, skipped, missing or wrong-commit result must block Pages. Pass the same context environment variables in [the intentional failure probe](../.github/workflows/gate-probe.yml) so the probe exercises failed/skipped `needs` rejection rather than missing-env failure.
- [x] Extend [deployment tests](../tests/deployment-gate.test.mjs) with both success paths, each rejection case (including a green matrix with one missing output, wrong SHA, unexpected output, and `main` dispatch with `repeat_boundaries=true`), and static workflow assertions for `fail-fast: false`, proof-step ordering, artifact naming and context env forwarding. Confirm the [intentional failure probe](../.github/workflows/gate-probe.yml) still rejects publication. Keep Pages deployment restricted to the validated current `main` push.

## Verification and rollout

1. Run `npm test` on a work branch. Check the full and grouped commands against the [validation environment](OPERATIONS.md#validation). Update that guide with the implemented options, artifact names, parallel vs. serial behavior, and troubleshooting steps (including using **Re-run all jobs** if a partial matrix re-run omits prior leg outputs).
2. Dispatch Validate on the work branch. Check that the three jobs overlap, all 22 checks appear exactly once, all summaries reference the same SHA, the Pages artifact passes inspection and deployment stays skipped. Run the manual repeat mode separately and verify three total input/draft passes.
3. Compare two ordinary runs on the same candidate SHA. Record queue time, first browser start to last browser finish, setup time per group, total runner time and the slowest suite. If the target is missed, check runner availability and rebalance by measured duration before changing any test.
4. After the PR passes, follow the [deployment procedure](OPERATIONS.md#deployment). Measure end-to-end time on the first `main` push. Record the run links, SHAs, coverage and timings in a dated verification note under `docs/archive/`.

**Rollback.** If coverage is incomplete, the gate accepts an invalid result or parallel runs become unreliable, stop rollout. Revert the workflow, group selection and gate changes together, then verify the original serial run on a work branch before resuming publication.
