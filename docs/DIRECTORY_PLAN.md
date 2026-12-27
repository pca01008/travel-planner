# Research and website directory guide

## Choose a workspace

| Task | Workspace | Start here |
| --- | --- | --- |
| Plan US West or Bali | `planning/2027-us-west/` or `planning/2027-bali/` | The trip README, then its planning and research files |
| Use a shared trip | [User guide](USER_GUIDE.md#planning-policy) | The published document for the selected trip |
| Change the app | `website/` | [Source map](PROJECT_GUIDE.md#source-modules) and [operations](OPERATIONS.md) |

The two planning repositories are private and independent. Their parent folders stay outside Git. Each trip keeps plans in `계획/`, research in `조사자료/` and selected deliverables in `결과물/`. Only the README indexes in `예약자료/` and `보관/` belong in Git. Back up originals separately. Planning files do not automatically update the website. A new planning folder does not register a trip.

## Website paths

| Editable source | Published output |
| --- | --- |
| [Hub template](../src/hub/index.html) and [trip registry](../src/trips/registry.mjs) | Root `index.html` |
| Shared modules in `src/` and trip files in `src/trips/<slug>/` | `<slug>/index.html`, `<slug>/trip-config.js`, PWA files and assets |

Keep the existing `us-west-2027/` and `bali-2027/` URLs. Run `npm run build` after source edits and commit the generated changes with their source. The [snapshot workflow](OPERATIONS.md#snapshot-sync) manages the bundled offline copy. Keep private planning backups out of it.

## Local work and records

- Follow [maintenance](OPERATIONS.md#maintenance) for local `work/` files, logs and backups.
- Keep dated verification evidence in `docs/archive/`. The [UI preview builder](../scripts/build-ui-preview.mjs) reads `docs/ui-concepts/`.
- Keep the existing Daylight and preview URLs intact. See [deployment](OPERATIONS.md#deployment) and [adding a trip](OPERATIONS.md#new-trip).
