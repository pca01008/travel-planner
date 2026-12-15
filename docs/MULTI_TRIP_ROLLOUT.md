# Multi-Trip Rollout Guide (`bali-2027` & Repository Rename)

Step-by-step runbook for registering `bali-2027` in the shared Supabase project and renaming the GitHub repository from `pca01008/us-west-2027-trip` to `pca01008/travel-planner`. See [OPERATIONS.md](OPERATIONS.md) for general setup, testing, and deployment rules.

## Prerequisites

1. In the live US West app, save or discard any unsaved browser drafts before moving its URL to `/us-west-2027/`.
2. Sync the work branch with `origin/main` if needed, push, and verify that the GitHub Actions **Validate** workflow (`validate`, `sql`, `browser`, `pages-build`) passes on the PR.

---

## 1. Register `bali-2027` in Supabase (one-time)

The existing Supabase project (`xuzhcogshnjqtunkbsuo`), `trip-media` Storage bucket, and `trip-db-health` cron job are shared across trips. Do **not** create a new Supabase project or re-run `supabase_setup.sql`.

### 1.1 Run registration SQL

Open **Supabase Dashboard → SQL Editor** for project `xuzhcogshnjqtunkbsuo` and run the following block (same logic as [register_trip.sql](../register_trip.sql), targeting `bali-2027`):

```sql
do $$
declare
  v_trip_id text := 'bali-2027';
  v_editor_email text := 'pca01008@gmail.com';
  v_editor_id uuid;
  v_existing_editor_id uuid;
begin
  if v_trip_id !~ '^[a-z0-9]+(?:-[a-z0-9]+)*$' then
    raise exception 'Invalid trip id: %', v_trip_id;
  end if;

  select id into v_editor_id
  from auth.users
  where lower(email) = lower(v_editor_email)
  limit 1;

  if v_editor_id is null then
    raise exception 'Editor account % was not found in Authentication > Users', v_editor_email;
  end if;

  insert into public.trip_documents (trip_id)
  values (v_trip_id)
  on conflict (trip_id) do nothing;

  insert into public.trip_editors (trip_id, editor_id)
  values (v_trip_id, v_editor_id)
  on conflict (trip_id) do nothing;

  select editor_id into v_existing_editor_id
  from public.trip_editors
  where trip_id = v_trip_id;

  if v_existing_editor_id is distinct from v_editor_id then
    raise exception 'Trip % already belongs to another editor. Ownership was not changed.', v_trip_id;
  end if;
end;
$$;
```

- To assign a different editor for Bali, first create that user under **Authentication → Users** and replace `v_editor_email` above (and `editorEmail` in [src/trips/bali-2027/config.js](../src/trips/bali-2027/config.js), then rebuild).
- `on conflict (trip_id) do nothing` leaves `us-west-2027` untouched.

### 1.2 Verify DB rows

Run this read-only check in **SQL Editor**:

```sql
select d.trip_id, d.revision, d.updated_at, u.email as editor_email
from public.trip_documents d
left join public.trip_editors e on e.trip_id = d.trip_id
left join auth.users u on u.id = e.editor_id
where d.trip_id in ('us-west-2027', 'bali-2027')
order by d.trip_id;
```

Expected result:
- `us-west-2027`: existing `revision` and `updated_at` unchanged.
- `bali-2027`: `revision = 0` (initial empty document; defaults from `bali-2027/trip-config.js` render until the first web save) with the expected `editor_email`.

### 1.3 Optional: connect local AI itinerary CLI for Bali

After `bali-2027` has at least one saved document in the web editor, run in normal PowerShell:

```powershell
npm run trip:connect -- --trip bali-2027
```

---

## 2. Rename the GitHub repository (`travel-planner`)

Rename `pca01008/us-west-2027-trip` to `pca01008/travel-planner` so the GitHub Pages base URL becomes `https://pca01008.github.io/travel-planner/`.

### 2.1 Rename on GitHub (choose one)

- **Option A — GitHub Web UI**:
  1. Open `https://github.com/pca01008/us-west-2027-trip/settings`.
  2. Under **General → Repository name**, change `us-west-2027-trip` to `travel-planner`.
  3. Click **Rename**.
- **Option B — GitHub CLI (normal PowerShell)**:
  ```powershell
  gh repo rename travel-planner --repo pca01008/us-west-2027-trip
  ```

> GitHub redirects repository and Git URLs. The Pages project site moves to the new address. Update bookmarks and reinstall the app shortcuts after deployment. See [GitHub's rename guidance](https://docs.github.com/en/repositories/creating-and-managing-repositories/renaming-a-repository).

### 2.2 Update local Git remote

In normal PowerShell inside the repository (linked worktrees share the parent `.git/config`, so running this once updates all linked worktrees):

```powershell
git remote set-url origin https://github.com/pca01008/travel-planner.git
git remote -v
```

### 2.3 Check GitHub Pages and alerts

1. Open **Settings → Pages** and confirm **Source** remains **GitHub Actions** and the site URL shows `https://pca01008.github.io/travel-planner/`.
2. Merge the validated PR into `main` if needed. Wait for its `main` **Validate** workflow (`deploy` job) to finish, then check the hub at the new Pages address.
3. Optional: update the Gmail CI alert filter described in [OPERATIONS.md](OPERATIONS.md#github-email-classification) from `subject:"pca01008/us-west-2027-trip"` to `subject:"pca01008/travel-planner"`.

---

## 3. Post-deployment verification

1. **Root hub** (`https://pca01008.github.io/travel-planner/`): confirm both **미국 서부 여행** and **발리 여행** cards open their respective apps.
2. **US West** (`.../travel-planner/us-west-2027/`): confirm live itinerary, PREP checks, KRW/USD ledger, photos (`assets/...` and Storage), and version history load unchanged.
3. **Bali** (`.../travel-planner/bali-2027/`):
   - Confirm Ubud Forest & Terracotta palette (light and dark), `BALI / DENPASAR` clock, and `KRW / IDR` (`루피아`) ledger.
   - Sign in, perform a first save, and confirm a schema-7 revision is created and Storage uploads write under `bali-2027/photos/...`.
4. **Mobile PWA installation**:
   - Open `.../travel-planner/us-west-2027/` and reinstall it on the home screen (replacing the old root URL shortcut).
   - Open `.../travel-planner/bali-2027/` and install it separately; verify two distinct app icons, titles, theme colors, and isolated offline caches.
