import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdtemp, mkdir, readFile, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import {
  evaluateSyncSchedule,
  validatePublishedRow,
  hasSnapshotChanged,
  syncTripSnapshots
} from '../scripts/sync-trip-snapshots.mjs';

const usWestConfig = {
  tripId: 'us-west-2027',
  schemaVersion: 6,
  tripStart: '2027-01-21T21:00:00+09:00',
  tripEnd: '2027-01-31T05:10:00+09:00',
  clocks: { home: { timeZone: 'Asia/Seoul' } },
  ledger: { currencies: { base: 'KRW', quote: 'USD' } },
  days: [{ date: '2027-01-21' }, { date: '2027-01-31' }]
};

const baliConfig = {
  tripId: 'bali-2027',
  schemaVersion: 7,
  tripStart: '2027-10-02T09:00:00+09:00',
  tripEnd: '2027-10-07T22:00:00+09:00',
  clocks: { home: { timeZone: 'Asia/Seoul' } },
  ledger: { currencies: { base: 'KRW', quote: 'IDR' } },
  days: [{ date: '2027-10-02' }, { date: '2027-10-07' }]
};

test('evaluateSyncSchedule runs weekly on Sunday and daily from 14 days before start through 1 day after end', () => {
  // Outside window: Wednesday in KST -> skip; Sunday 04:00 KST (Saturday 19:00 UTC) -> due
  assert.deepEqual(evaluateSyncSchedule(usWestConfig, '2026-12-16T04:00:00+09:00'), {
    due: false, reason: 'not-scheduled-today', today: '2026-12-16', timeZone: 'Asia/Seoul'
  });
  assert.deepEqual(evaluateSyncSchedule(usWestConfig, '2026-12-19T19:00:00Z'), {
    due: true, reason: 'weekly-sunday', today: '2026-12-20', timeZone: 'Asia/Seoul'
  });

  // Daily window boundaries for US West (2027-01-21 .. 2027-01-31): 2027-01-07 .. 2027-02-01
  assert.equal(evaluateSyncSchedule(usWestConfig, '2027-01-06T12:00:00+09:00').due, false);
  assert.equal(evaluateSyncSchedule(usWestConfig, '2027-01-07T04:00:00+09:00').reason, 'daily-window');
  assert.equal(evaluateSyncSchedule(usWestConfig, '2027-01-25T04:00:00+09:00').reason, 'daily-window');
  assert.equal(evaluateSyncSchedule(usWestConfig, '2027-02-01T04:00:00+09:00').reason, 'daily-window');
  assert.equal(evaluateSyncSchedule(usWestConfig, '2027-02-02T04:00:00+09:00').due, false);

  // Bali window (2027-10-02 .. 2027-10-07): 2027-09-18 .. 2027-10-08
  assert.equal(evaluateSyncSchedule(baliConfig, '2027-09-17T04:00:00+09:00').due, false);
  assert.equal(evaluateSyncSchedule(baliConfig, '2027-09-18T04:00:00+09:00').reason, 'daily-window');
  assert.equal(evaluateSyncSchedule(baliConfig, '2027-10-08T04:00:00+09:00').reason, 'daily-window');
  assert.equal(evaluateSyncSchedule(baliConfig, '2027-10-09T04:00:00+09:00').due, false);
});

test('validatePublishedRow accepts valid schema 6/7 full payloads and rejects mismatches', () => {
  const valid6 = validatePublishedRow({
    trip_id: 'us-west-2027',
    revision: 15,
    updated_at: '2026-12-16T10:00:00Z',
    content: { schemaVersion: 6, html: '<section class="day"></section>', expenses: [{ id: 'e1', amountKrw: 1000 }], checks: [true] }
  }, usWestConfig);
  assert.equal(valid6.revision, 15);
  assert.equal(valid6.content.expenses.length, 1);

  const valid7 = validatePublishedRow({
    trip_id: 'bali-2027',
    revision: 3,
    updated_at: '2026-12-16T10:00:00Z',
    content: { schemaVersion: 7, currencyCodes: { base: 'KRW', quote: 'IDR' }, html: '<section class="day"></section>', expenses: [] }
  }, baliConfig);
  assert.equal(valid7.revision, 3);

  assert.equal(validatePublishedRow({ trip_id: 'us-west-2027', revision: 0, content: {} }, usWestConfig), null);
  assert.throws(() => validatePublishedRow({ trip_id: 'other-trip', revision: 1, content: { html: '<p>x</p>' } }, usWestConfig), /does not match/);
  assert.throws(() => validatePublishedRow({ trip_id: 'us-west-2027', revision: 1, content: { schemaVersion: 9, html: '<p>x</p>' } }, usWestConfig), /unsupported content schemaVersion/);
  assert.throws(() => validatePublishedRow({
    trip_id: 'bali-2027', revision: 1,
    content: { schemaVersion: 7, currencyCodes: { base: 'KRW', quote: 'USD' }, html: '<p>x</p>' }
  }, baliConfig), /currencyCodes mismatch/);
});

test('hasSnapshotChanged ignores syncedAt while detecting revision, timestamp and content changes', () => {
  const base = {
    tripId: 'us-west-2027', revision: 10, updatedAt: '2026-12-16T00:00:00Z', syncedAt: '2026-12-16T01:00:00Z',
    content: { schemaVersion: 6, html: '<main>v10</main>', expenses: [{ id: 'e1', amountKrw: 5000 }], checks: [true] }
  };
  assert.equal(hasSnapshotChanged(base, { ...base, syncedAt: '2026-12-17T01:00:00Z' }), false);
  assert.equal(hasSnapshotChanged(base, { ...base, revision: 11 }), true);
  assert.equal(hasSnapshotChanged(base, { ...base, content: { ...base.content, expenses: [{ id: 'e1', amountKrw: 6000 }] } }), true);
});

test('syncTripSnapshots respects schedule, skips unchanged writes, and blocks downgrades unless forced', async () => {
  const tempRoot = await mkdtemp(path.join(tmpdir(), 'westbound-sync-test-'));
  try {
    await mkdir(path.join(tempRoot, 'us-west-2027'), { recursive: true });
    await writeFile(path.join(tempRoot, 'us-west-2027', 'trip-config.js'), `window.TRIP_CONFIG = ${JSON.stringify(usWestConfig)};\n`);

    let fetchCount = 0;
    const skipped = await syncTripSnapshots({
      root: tempRoot,
      slugs: ['us-west-2027'],
      now: '2026-12-16T04:00:00+09:00',
      respectSchedule: true,
      rebuild: false,
      fetchRow: async () => { fetchCount++; return null; }
    });
    assert.equal(fetchCount, 0);
    assert.equal(skipped.updatedCount, 0);
    assert.equal(skipped.results[0].status, 'skipped-schedule');

    const row12 = {
      trip_id: 'us-west-2027',
      revision: 12,
      updated_at: '2026-12-20T01:00:00Z',
      content: { schemaVersion: 6, html: '<section class="day">Latest 12</section>', expenses: [{ id: 'x1', amountKrw: 12000 }], checks: [true] }
    };
    const first = await syncTripSnapshots({
      root: tempRoot,
      slugs: ['us-west-2027'],
      now: '2026-12-20T04:00:00+09:00',
      respectSchedule: true,
      rebuild: false,
      fetchRow: async () => row12
    });
    assert.equal(first.updatedCount, 1);
    assert.equal(first.results[0].status, 'updated');
    const savedPath = path.join(tempRoot, 'src', 'trips', 'us-west-2027', 'snapshot.json');
    const savedFirst = JSON.parse(await readFile(savedPath, 'utf8'));
    assert.equal(savedFirst.revision, 12);
    assert.equal(savedFirst.syncedAt, '2026-12-19T19:00:00.000Z');

    // Repeating with same content on another day must not rewrite syncedAt.
    const second = await syncTripSnapshots({
      root: tempRoot,
      slugs: ['us-west-2027'],
      now: '2026-12-27T04:00:00+09:00',
      respectSchedule: true,
      rebuild: false,
      fetchRow: async () => row12
    });
    assert.equal(second.updatedCount, 0);
    assert.equal(second.results[0].status, 'unchanged');
    assert.equal(JSON.parse(await readFile(savedPath, 'utf8')).syncedAt, savedFirst.syncedAt);

    // Lower revision must be refused unless forced.
    const row11 = { ...row12, revision: 11 };
    await assert.rejects(syncTripSnapshots({
      root: tempRoot,
      slugs: ['us-west-2027'],
      now: '2027-01-10T04:00:00+09:00',
      respectSchedule: true,
      rebuild: false,
      fetchRow: async () => row11
    }), /refusing to downgrade/);

    const forced = await syncTripSnapshots({
      root: tempRoot,
      slugs: ['us-west-2027'],
      now: '2027-01-10T04:00:00+09:00',
      respectSchedule: true,
      force: true,
      rebuild: false,
      fetchRow: async () => row11
    });
    assert.equal(forced.updatedCount, 1);
    assert.equal(JSON.parse(await readFile(savedPath, 'utf8')).revision, 11);
  } finally {
    await rm(tempRoot, { recursive: true, force: true });
  }
});

test('sync-snapshots GitHub workflow enforces schedule, tests before PR, and never pushes directly to main', async () => {
  const workflow = await readFile(new URL('../.github/workflows/sync-snapshots.yml', import.meta.url), 'utf8');
  assert.match(workflow, /cron:\s*'0 19 \* \* \*'/);
  assert.match(workflow, /workflow_dispatch:/);
  assert.match(workflow, /node scripts\/sync-trip-snapshots\.mjs --respect-schedule/);
  assert.match(workflow, /run:\s*npm test/);
  assert.match(workflow, /gh pr create/);
  assert.doesNotMatch(workflow, /git push[^\n]*\bmain\b/);
});

test('build-app embeds optional snapshot.json safely into trip-config.js without leaking raw script tags', async () => {
  const buildSource = await readFile(new URL('../scripts/build-app.mjs', import.meta.url), 'utf8');
  assert.match(buildSource, /window\.TRIP_PUBLISHED_SNAPSHOT = /);
  assert.match(buildSource, /replace\(\/<\/g, '\\\\u003c'\)/);
});
