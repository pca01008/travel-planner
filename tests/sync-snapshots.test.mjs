import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdtemp, mkdir, readFile, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import {
  evaluateSyncSchedule,
  fetchPublishedTripRow,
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
  tripStart: '2027-06-20T16:10:00+09:00',
  tripEnd: '2027-06-27T07:55:00+09:00',
  clocks: { home: { timeZone: 'Asia/Seoul' } },
  ledger: { currencies: { base: 'KRW', quote: 'IDR' } },
  days: [{ date: '2027-06-20' }, { date: '2027-06-27' }]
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
});

test('Bali sync starts at Sunday midnight KST and includes the day after the return flight', () => {
  // June 6 is both a Sunday and the start of the daily window.
  for (const [instant, today, reason] of [
    ['2027-06-05T14:59:59.999Z', '2027-06-05', 'not-scheduled-today'],
    ['2027-06-05T15:00:00.000Z', '2027-06-06', 'daily-window'],
    ['2027-06-28T14:59:59.999Z', '2027-06-28', 'daily-window'],
    ['2027-06-28T15:00:00.000Z', '2027-06-29', 'not-scheduled-today'],
    ['2027-07-03T15:00:00.000Z', '2027-07-04', 'weekly-sunday']
  ]) {
    const expected = { today, timeZone: 'Asia/Seoul', reason, due: reason !== 'not-scheduled-today' };
    assert.deepEqual(evaluateSyncSchedule(baliConfig, instant), expected);
    assert.deepEqual(evaluateSyncSchedule({ ...baliConfig, days: [] }, instant), expected);
  }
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

test('snapshot currency stamps cannot reassign legacy amounts to another pair', () => {
  const read = (config, schemaVersion, currencyCodes) => validatePublishedRow({
    trip_id: config.tripId, revision: 1, content: { html: '<p>test</p>', schemaVersion, currencyCodes }
  }, config);
  const usd = usWestConfig.ledger.currencies;
  const idr = baliConfig.ledger.currencies;
  assert.equal(read(usWestConfig, 5).schemaVersion, 5);
  assert.equal(read(usWestConfig, 6, usd).schemaVersion, 6);
  assert.throws(() => read(usWestConfig, 6, idr), /currencyCodes mismatch/);
  assert.throws(() => read(baliConfig, 6, idr), /currencyCodes mismatch/);
  assert.throws(() => read(baliConfig, 7), /currencyCodes mismatch/);
});

test('snapshot rows require an exact trip ID and a nonnegative safe revision', () => {
  const row = { trip_id: usWestConfig.tripId, revision: 0, content: { html: '<p>v0</p>' } };
  for (const trip_id of [undefined, '', null]) {
    assert.throws(() => validatePublishedRow({ ...row, trip_id }, usWestConfig), /does not match/);
  }
  for (const revision of [null, true, '', ' ', '1e2', -1, 1.2, Number.MAX_SAFE_INTEGER + 1]) {
    assert.throws(() => validatePublishedRow({ ...row, revision }, usWestConfig), /invalid revision/);
  }
  assert.equal(validatePublishedRow(row, usWestConfig).revision, 0);
  assert.equal(validatePublishedRow({ ...row, revision: '15' }, usWestConfig).revision, 15);
});

const publicConfig = {
  ...usWestConfig,
  supabase: { url: 'https://fixture.supabase.co', publishableKey: 'fixture' }
};

test('a public snapshot response must contain zero or one document row', async () => {
  const read = rows => fetchPublishedTripRow(publicConfig, {
    fetchImpl: async () => ({ ok: true, json: async () => rows })
  });
  const row = { trip_id: publicConfig.tripId, revision: 12 };
  assert.equal(await read([]), null);
  assert.equal(await read([row]), row);
  for (const rows of [[row, row], [null], [false], [[]], {}]) {
    await assert.rejects(read(rows), /unexpected Supabase response/);
  }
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

async function snapshotFixture(t) {
  const root = await mkdtemp(path.join(tmpdir(), 'westbound-sync-test-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const file = slug => path.join(root, 'src', 'trips', slug, 'snapshot.json');
  const configs = [usWestConfig, baliConfig];
  for (const config of configs) {
    const slug = config.tripId;
    await mkdir(path.join(root, slug));
    await writeFile(path.join(root, slug, 'trip-config.js'), 'window.TRIP_CONFIG = ' + JSON.stringify(config));
    await mkdir(path.dirname(file(slug)), { recursive: true });
    await writeFile(file(slug), JSON.stringify({ tripId: slug, revision: 3 }));
  }
  const row = config => ({
    trip_id: config.tripId, revision: 4,
    content: { html: '<p>new</p>', schemaVersion: config.schemaVersion, currencyCodes: config.ledger.currencies }
  });
  return { options: { root, slugs: configs.map(c => c.tripId), rebuild: false, fetchRow: row }, file, row };
}

test('a later snapshot read or validation failure leaves both files untouched', async t => {
  const { options, file, row } = await snapshotFixture(t);
  const readBoth = () => Promise.all(options.slugs.map(slug => readFile(file(slug), 'utf8')));
  const before = await readBoth();
  for (const [second, error] of [
    [() => { throw new Error('offline'); }, /offline/],
    [config => ({ ...row(config), revision: 2 }), /downgrade/],
    [config => ({ ...row(config), trip_id: 'other' }), /does not match/]
  ]) {
    await assert.rejects(syncTripSnapshots({
      ...options, fetchRow: config => config.tripId === baliConfig.tripId ? second(config) : row(config)
    }), error);
    assert.deepEqual(await readBoth(), before);
  }
  const summary = await syncTripSnapshots(options);
  assert.equal(summary.updatedCount, 2);
  assert.deepEqual((await readBoth()).map(data => JSON.parse(data).revision), [4, 4]);
});

test('dry-run reports both prospective revisions without changing files or the sync timestamp', async t => {
  const { options, file } = await snapshotFixture(t);
  const readBoth = () => Promise.all(options.slugs.map(slug => readFile(file(slug), 'utf8')));
  const before = await readBoth();
  const dry = await syncTripSnapshots({ ...options, dryRun: true });
  assert.equal(dry.updatedCount, 2);
  assert.deepEqual(dry.results.map(({ slug, status, previousRevision, revision }) =>
    [slug, status, previousRevision, revision]), options.slugs.map(slug => [slug, 'would-update', 3, 4]));
  assert.deepEqual(await readBoth(), before);
  await syncTripSnapshots({ ...options, now: '2027-01-11T00:00:00Z' });
  const saved = await readBoth();
  const same = await syncTripSnapshots({ ...options, dryRun: true, now: '2027-01-12T00:00:00Z' });
  assert.equal(same.updatedCount, 0);
  assert.deepEqual(same.results.map(item => item.status), ['unchanged', 'unchanged']);
  assert.deepEqual(await readBoth(), saved);
});

test('snapshot timeout aborts both the initial request and a stalled JSON read without retry', async () => {
  for (const stage of ['headers', 'body']) {
    let calls = 0;
    const fetchImpl = async (_url, {signal}) => {
      calls++;
      const stalled = () => new Promise((_, reject) => {
        signal.addEventListener('abort', () => reject(signal.reason), { once: true });
      });
      return stage === 'headers' ? stalled() : { ok: true, json: stalled };
    };
    await assert.rejects(fetchPublishedTripRow(publicConfig, { fetchImpl, timeoutMs: 5 }), { name: 'AbortError' });
    assert.equal(calls, 1);
  }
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
