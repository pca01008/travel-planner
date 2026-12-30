// Syncs public trip_documents rows from Supabase into src/trips/<slug>/snapshot.json
// and rebuilds generated trip-config.js outputs when data changes.
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';
import vm from 'node:vm';
import { TRIPS, findTrip } from '../src/trips/registry.mjs';
import { build, validateSnapshotCurrency } from './build-app.mjs';

const defaultRoot = path.resolve(import.meta.dirname, '..');
const DAY_MS = 24 * 60 * 60 * 1000;
const DAILY_LEAD_DAYS = 14;
const DAILY_TRAIL_DAYS = 1;
const WEEKLY_SYNC_DAY = 0; // Sunday in trip home time zone.
const DEFAULT_FETCH_TIMEOUT_MS = 15000;

function datePartsInTimeZone(date, timeZone) {
  const formatter = new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit'
  });
  const parts = Object.fromEntries(
    formatter.formatToParts(date).filter(part => part.type !== 'literal').map(part => [part.type, part.value])
  );
  return `${parts.year}-${parts.month}-${parts.day}`;
}

function parseUtcDate(isoDate) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(isoDate || ''))) {
    throw new Error(`Invalid YYYY-MM-DD date: ${isoDate}`);
  }
  const [year, month, day] = isoDate.split('-').map(Number);
  return Date.UTC(year, month - 1, day);
}

/**
 * Determines whether a trip snapshot sync is due on `now`:
 * - Daily from 14 days before the first trip day through 1 day after the last trip day (inclusive).
 * - Weekly (Sunday in the trip's home time zone) outside that window.
 */
export function evaluateSyncSchedule(config, now = new Date()) {
  const timeZone = config?.clocks?.home?.timeZone || 'Asia/Seoul';
  const todayKey = datePartsInTimeZone(now instanceof Date ? now : new Date(now), timeZone);
  const todayUtc = parseUtcDate(todayKey);
  const firstDate = config?.days?.[0]?.date || datePartsInTimeZone(new Date(config.tripStart), timeZone);
  const lastDate = config?.days?.at(-1)?.date || datePartsInTimeZone(new Date(config.tripEnd), timeZone);
  const dailyStart = parseUtcDate(firstDate) - DAILY_LEAD_DAYS * DAY_MS;
  const dailyEnd = parseUtcDate(lastDate) + DAILY_TRAIL_DAYS * DAY_MS;

  if (todayUtc >= dailyStart && todayUtc <= dailyEnd) {
    return { due: true, reason: 'daily-window', today: todayKey, timeZone };
  }
  const weekday = new Date(todayUtc).getUTCDay();
  if (weekday === WEEKLY_SYNC_DAY) {
    return { due: true, reason: 'weekly-sunday', today: todayKey, timeZone };
  }
  return { due: false, reason: 'not-scheduled-today', today: todayKey, timeZone };
}

export async function loadTripConfig(slug, root = defaultRoot) {
  const trip = findTrip(slug);
  const configPath = path.join(root, trip.slug, 'trip-config.js');
  const source = await readFile(configPath, 'utf8');
  const context = { window: {} };
  vm.runInNewContext(source, context, { filename: configPath, timeout: 1000 });
  const config = context.window.TRIP_CONFIG;
  if (!config || config.tripId !== trip.tripId) {
    throw new Error(`${trip.slug}/trip-config.js: missing or mismatched TRIP_CONFIG.`);
  }
  return { trip, config };
}

export function validatePublishedRow(row, config) {
  if (row == null) return null;
  if (row.trip_id !== config.tripId) {
    throw new Error(`Fetched trip_id (${row.trip_id}) does not match ${config.tripId}.`);
  }
  const revision = typeof row.revision === 'string' && /^\d+$/.test(row.revision)
    ? Number(row.revision) : row.revision;
  if (!Number.isSafeInteger(revision) || revision < 0) {
    throw new Error(`${config.tripId}: invalid revision (${row.revision}).`);
  }
  const content = row.content;
  if (!content || typeof content !== 'object' || typeof content.html !== 'string' || !content.html.trim()) {
    return null;
  }
  const maxSchema = Number(config.schemaVersion);
  const contentSchema = Number(content.schemaVersion ?? 0);
  if (!Number.isInteger(contentSchema) || contentSchema < 0 || contentSchema > maxSchema) {
    throw new Error(`${config.tripId}: unsupported content schemaVersion (${content.schemaVersion}) for app schema ${maxSchema}.`);
  }
  validateSnapshotCurrency(content, config, maxSchema, config.tripId);
  return {
    tripId: config.tripId,
    schemaVersion: contentSchema || maxSchema,
    revision,
    updatedAt: String(row.updated_at || ''),
    content
  };
}

export function hasSnapshotChanged(existing, next) {
  if (!existing || !next) return Boolean(next);
  if (existing.tripId !== next.tripId) return true;
  if (Number(existing.revision) !== Number(next.revision)) return true;
  if (String(existing.updatedAt || '') !== String(next.updatedAt || '')) return true;
  return JSON.stringify(existing.content) !== JSON.stringify(next.content);
}

export async function fetchPublishedTripRow(config, { timeoutMs = DEFAULT_FETCH_TIMEOUT_MS, fetchImpl = fetch } = {}) {
  const origin = new URL(config.supabase?.url || '').origin;
  const publicKey = config.supabase?.publishableKey || '';
  if (!/^https:\/\/[a-z0-9-]+\.supabase\.co$/i.test(origin) || !publicKey) {
    throw new Error(`${config.tripId}: invalid Supabase public configuration.`);
  }
  const endpoint = `${origin}/rest/v1/trip_documents?select=trip_id,content,revision,updated_at&trip_id=eq.${encodeURIComponent(config.tripId)}`;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetchImpl(endpoint, {
      headers: {
        apikey: publicKey,
        Authorization: `Bearer ${publicKey}`,
        Accept: 'application/json'
      },
      signal: controller.signal
    });
    if (!response.ok) {
      throw new Error(`${config.tripId}: Supabase read failed with HTTP ${response.status}.`);
    }
    const rows = await response.json();
    if (!Array.isArray(rows) || rows.length > 1 ||
        rows.some(row => !row || typeof row !== 'object' || Array.isArray(row))) {
      throw new Error(`${config.tripId}: unexpected Supabase response format.`);
    }
    return rows[0] ?? null;
  } finally {
    clearTimeout(timer);
  }
}

async function readExistingSnapshot(snapshotPath) {
  try {
    return JSON.parse(await readFile(snapshotPath, 'utf8'));
  } catch (error) {
    if (error.code === 'ENOENT') return null;
    throw error;
  }
}

export async function syncTripSnapshots({
  root = defaultRoot,
  slugs = TRIPS.map(trip => trip.slug),
  now = new Date(),
  respectSchedule = false,
  force = false,
  dryRun = false,
  rebuild = true,
  fetchRow = fetchPublishedTripRow
} = {}) {
  const syncedAt = (now instanceof Date ? now : new Date(now)).toISOString();
  const results = [];
  const changes = [];

  for (const slug of slugs) {
    const { config } = await loadTripConfig(slug, root);
    const schedule = evaluateSyncSchedule(config, now);
    if (respectSchedule && !schedule.due) {
      results.push({ slug, status: 'skipped-schedule', schedule });
      continue;
    }

    const row = await fetchRow(config);
    const validated = validatePublishedRow(row, config);
    const snapshotPath = path.join(root, 'src', 'trips', slug, 'snapshot.json');
    const existing = await readExistingSnapshot(snapshotPath);

    if (!validated) {
      results.push({ slug, status: 'empty-remote', revision: existing?.revision ?? null, schedule });
      continue;
    }

    if (existing && Number.isFinite(Number(existing.revision)) && validated.revision < Number(existing.revision) && !force) {
      throw new Error(`${slug}: refusing to downgrade snapshot revision ${existing.revision} -> ${validated.revision} (pass --force to override).`);
    }

    if (!hasSnapshotChanged(existing, validated)) {
      results.push({ slug, status: 'unchanged', revision: validated.revision, schedule });
      continue;
    }

    const payload = {
      tripId: validated.tripId,
      schemaVersion: validated.schemaVersion,
      revision: validated.revision,
      updatedAt: validated.updatedAt,
      syncedAt,
      content: validated.content
    };

    changes.push({ snapshotPath, text: JSON.stringify(payload, null, 2) + '\n' });
    results.push({
      slug,
      status: dryRun ? 'would-update' : 'updated',
      previousRevision: existing?.revision ?? null,
      revision: validated.revision,
      schedule
    });
  }

  // Finish every remote read and validation before touching either local snapshot.
  if (!dryRun && changes.length) {
    for (const { snapshotPath, text } of changes) {
      await mkdir(path.dirname(snapshotPath), { recursive: true });
      await writeFile(snapshotPath, text, 'utf8');
    }
    if (rebuild) await build({ check: false });
  }

  return { updatedCount: changes.length, results };
}

function parseCliArgs(args) {
  const { values } = parseArgs({
    args,
    options: {
      trip: { type: 'string' },
      'respect-schedule': { type: 'boolean', default: false },
      force: { type: 'boolean', default: false },
      'dry-run': { type: 'boolean', default: false },
      'no-build': { type: 'boolean', default: false },
      now: { type: 'string' }
    },
    allowPositionals: false
  });
  const now = values.now ? new Date(values.now) : new Date();
  if (!Number.isFinite(now.getTime())) throw new Error(`Invalid --now timestamp: ${values.now}`);
  return {
    slugs: values.trip ? [values.trip] : TRIPS.map(trip => trip.slug),
    respectSchedule: values['respect-schedule'],
    force: values.force,
    dryRun: values['dry-run'],
    rebuild: !values['no-build'],
    now
  };
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  const options = parseCliArgs(process.argv.slice(2));
  const summary = await syncTripSnapshots(options);
  for (const item of summary.results) {
    if (item.status === 'skipped-schedule') {
      console.log(`${item.slug}: skipped (${item.schedule.reason}, ${item.schedule.today} ${item.schedule.timeZone})`);
    } else if (item.status === 'updated' || item.status === 'would-update') {
      console.log(`${item.slug}: ${item.status} (revision ${item.previousRevision ?? 'none'} -> ${item.revision}, ${item.schedule.reason})`);
    } else if (item.status === 'unchanged') {
      console.log(`${item.slug}: unchanged (revision ${item.revision}, ${item.schedule.reason})`);
    } else {
      console.log(`${item.slug}: no published remote document yet`);
    }
  }
}
