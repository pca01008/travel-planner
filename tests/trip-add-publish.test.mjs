import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mkdtemp, readFile, rm, rmdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createRequestAttempts } from '../scripts/trip-add-attempts.mjs';
import { createTripApi } from '../scripts/trip-add.mjs';
import { itineraryNote, publishItinerary } from '../scripts/trip-add-publish.mjs';

const settings = { origin: 'https://supabase.example.test', tripId: 'fixture-trip', publicKey: 'fixture-key' };
const event = {
  date: '2027-01-24', dayIndex: 0, time: '18:00', range: false, title: '저녁 식사', detail: '예약 메모',
  zone: 'PST', requestId: '9c59e6ad-5769-4b63-ae58-465ed1f1a2f8'
};
const original = {schemaVersion: 6, html: '<section class="panel day day1"></section>', checks: [true], expenses: [{id: 'expense'}]};
const timestamp = '2026-12-04T08:00:00.000Z';

function fixture({ later, note, unavailable = false } = {}) {
  let document = {content: original, revision: 8}, saved;
  const writes = [];
  const fetcher = async (url, options) => {
    assert.equal(options.headers.apikey, settings.publicKey);
    if (url.pathname.endsWith('/trip_documents')) {
      assert.equal(url.searchParams.get('trip_id'), 'eq.fixture-trip');
      assert.equal(options.method, 'GET');
      assert.equal(options.headers.Authorization, undefined);
      return Response.json([document]);
    }
    assert.equal(options.headers.Authorization, 'Bearer synthetic-session');
    if (url.pathname.endsWith('/save_trip_document')) {
      assert.equal(options.method, 'POST');
      const body = JSON.parse(options.body);
      writes.push(body);
      saved = {id: 41, note: note ?? body.p_version_note, content: body.p_content};
      document = {content: body.p_content, revision: 9};
      if (later) document = {content: later(body.p_content), revision: 10};
      return Response.json({version_id: saved.id, revision: 9, updated_at: timestamp});
    }
    assert.equal(url.pathname, '/rest/v1/trip_document_versions');
    assert.equal(url.searchParams.get('trip_id'), 'eq.fixture-trip');
    if (url.searchParams.has('content->>html')) {
      assert.equal(url.searchParams.get('content->>html'), 'like.*ai-' + event.requestId + '*');
      assert.equal(url.searchParams.get('order'), 'id.asc');
      return Response.json(saved ? [{id: saved.id}] : []);
    }
    if (url.searchParams.get('id') === 'lt.41') return Response.json([{id: 40}]);
    assert.equal(url.searchParams.get('id'), 'eq.41');
    return Response.json(unavailable ? [] : [saved]);
  };
  return {
    readPublished: createTripApi(settings, {fetcher}).readPublished,
    openWriter: async () => createTripApi(settings, {fetcher, accessToken: 'synthetic-session'}),
    writes, attempts: fakeAttempts()
  };
}

test('saves through the scoped RPC and checks the returned version and published row', async () => {
  const backend = fixture();
  const result = await publishItinerary({event, ...backend});
  assert.deepEqual(result, {
    status: 'saved', versionId: 41, versionVerified: true, savedRevision: 9, updatedAt: timestamp,
    current: 'exact', currentRevision: 9
  });
  const [write] = backend.writes;
  assert.equal(backend.writes.length, 1);
  assert.equal(write.p_trip_id, 'fixture-trip');
  assert.equal(write.p_expected_revision, 8);
  assert.equal(write.p_version_note, 'AI · 1월 24일 18:00 저녁 식사 추가');
  assert.deepEqual(write.p_version_summary, { source: 'ai', areas: { schedule: 1 } });
  assert.match(write.p_content.html, /저녁 식사/);
  assert.deepEqual({...write.p_content, html: original.html}, original);
  const replay = await publishItinerary({event, ...backend});
  assert.equal(replay.status, 'already-saved');
  assert.equal(replay.versionId, 41);
  assert.equal(backend.writes.length, 1);
});

test('a later revision may preserve, change or remove the row independently of the saved version', async () => {
  for (const [later, current] of [
    [content => ({...content, checks: [false]}), 'exact'],
    [content => ({...content, html: content.html.replace('저녁 식사', '수정된 제목')}), 'mismatch'],
    [() => original, 'missing']
  ]) {
    const result = await publishItinerary({event, ...fixture({later})});
    assert.equal(result.status, 'saved');
    assert.equal(result.current, current);
    assert.equal(result.currentRevision, 10);
    assert.equal(result.savedRevision, 9);
  }
});

test('does not claim success for a missing version or note mismatch', async () => {
  for (const options of [{unavailable: true}, {note: '일반 편집'}]) {
    const result = await publishItinerary({event, ...fixture(options)});
    assert.equal(result.status, 'unverified');
    assert.equal(result.versionId, 41);
    assert.equal(result.current, 'exact');
  }
});

test('a failed editor session and an invalid day prevent all writes', async () => {
  const backend = fixture();
  await assert.rejects(publishItinerary({
    event, ...backend, openWriter: async () => { throw new Error('권한 없음'); }
  }), /권한 없음/);
  await assert.rejects(publishItinerary({
    event: {...event, dayIndex: 1}, ...backend, openWriter: assert.fail
  }), /일정 영역/);
  assert.equal(backend.writes.length, 0);
  assert.throws(() => createTripApi(settings).save({}, 8, 'note'), /편집자 세션/);
});

test('keeps the AI prefix and time while shortening the note by Unicode code point', () => {
  const note = itineraryNote({...event, title: '✈️'.repeat(120) + '\n목적지'});
  assert.match(note, /^AI · 1월 24일 18:00 .+… 추가$/u);
  assert.equal(Array.from(note).length, 120);
  assert.equal(itineraryNote({...event, title: '저녁\n식사'}), 'AI · 1월 24일 18:00 저녁 식사 추가');
});

function fakeAttempts() {
  const attempted = new Set();
  return {
    async claim(id) {
      if (attempted.has(id)) return false;
      attempted.add(id);
      return true;
    },
    async release(id) { attempted.delete(id); }
  };
}

function concurrentBackend() {
  let document = {content: original, revision: 8};
  let behavior;
  let previousRetained = true;
  const versions = [];
  const writes = [];
  const writer = {
    async save(content, revision, note) {
      writes.push({content, revision, note});
      const commit = () => {
        if (revision !== document.revision) throw Object.assign(new Error('conflict'), {code: '40001'});
        const id = 41 + versions.length;
        versions.push({id, note, content, created_at: timestamp});
        document = {content, revision: document.revision + 1};
        return {version_id: id, revision: document.revision, updated_at: timestamp};
      };
      return behavior ? behavior(commit) : commit();
    },
    async readVersion(id) { return versions.find(row => row.id === id); },
    async findVersions(id) { return versions.filter(row => row.content.html.includes('ai-' + id)); },
    async hasEarlierVersion(id) { return previousRetained || versions.some(row => row.id < id); }
  };
  const config = {readPublished: async () => document, openWriter: async () => writer, attempts: fakeAttempts()};
  return {
    config, writes, versions,
    current: () => document,
    behave(fn) { behavior = fn; },
    remove() { document = {content: original, revision: document.revision + 1}; },
    pruneEarlier() { previousRetained = false; }
  };
}

test('two distinct requests racing retry one revision conflict and preserve both rows', async () => {
  const backend = concurrentBackend();
  const second = {...event, title: '다른 일정', requestId: 'c69e30cf-3c40-42bc-a3a8-8962a39c7c19'};
  const results = await Promise.all([
    publishItinerary({event, ...backend.config}),
    publishItinerary({event: second, ...backend.config})
  ]);
  assert.ok(results.every(result => result.status === 'saved'));
  assert.equal(backend.writes.length, 3);
  assert.equal(backend.versions.length, 2);
  assert.match(backend.current().content.html, /저녁 식사/);
  assert.match(backend.current().content.html, /다른 일정/);
});

test('two overlapping attempts with the same ID create at most one new version', async () => {
  const backend = concurrentBackend();
  let started, finish;
  const gate = new Promise(resolve => { finish = resolve; });
  const observed = new Promise(resolve => { started = resolve; });
  backend.behave(async commit => { started(); await gate; return commit(); });
  const first = publishItinerary({event, ...backend.config});
  await observed;
  assert.equal((await publishItinerary({event, ...backend.config})).status, 'unverified');
  finish();
  assert.equal((await first).status, 'saved');
  assert.equal(backend.writes.length, 1);
});

test('reconciles a lost success response and never restores a subsequently deleted request', async () => {
  const backend = concurrentBackend();
  backend.behave(commit => { commit(); throw new Error('lost response'); });
  const lost = await publishItinerary({event, ...backend.config});
  assert.equal(lost.status, 'already-saved');
  assert.equal(lost.versionId, 41);
  assert.equal(lost.current, 'exact');
  const replay = await publishItinerary({event, ...backend.config});
  assert.equal(replay.versionId, 41);
  await assert.rejects(publishItinerary({event: {...event, title: '다른 입력'}, ...backend.config}), /위치나 내용/);
  backend.remove();
  const deleted = await publishItinerary({event, ...backend.config, attempts: fakeAttempts()});
  assert.equal(deleted.status, 'already-saved');
  assert.equal(deleted.current, 'missing');
  assert.equal(deleted.versionId, 41);
  const reused = await publishItinerary({event: {...event, title: '다른 입력'}, ...backend.config});
  assert.equal(reused.status, 'unverified');
  assert.equal(backend.writes.length, 1);
});

test('an ambiguous transport failure or pruned history blocks an unsafe subsequent write', async () => {
  const backend = concurrentBackend();
  backend.behave(() => { throw new Error('lost request'); });
  assert.equal((await publishItinerary({event, ...backend.config})).status, 'unverified');
  backend.behave(undefined);
  assert.equal((await publishItinerary({event, ...backend.config})).status, 'unverified');
  assert.equal(backend.writes.length, 1);

  const retained = concurrentBackend();
  await publishItinerary({event, ...retained.config});
  retained.pruneEarlier();
  assert.equal((await publishItinerary({event, ...retained.config})).status, 'unverified');
  retained.versions.length = 0;
  retained.remove();
  assert.equal((await publishItinerary({event, ...retained.config})).status, 'unverified');
  assert.equal(retained.writes.length, 1);
});

test('a repeated revision conflict stops after two attempts and allows an explicit retry', async () => {
  const backend = concurrentBackend();
  backend.behave(() => { throw Object.assign(new Error('serialization failure'), {code: '40001'}); });
  await assert.rejects(publishItinerary({event, ...backend.config}), /계속 변경/);
  assert.equal(backend.writes.length, 2);
  backend.behave(undefined);
  assert.equal((await publishItinerary({event, ...backend.config})).status, 'saved');
});

test('claim survives a fresh process store and is exclusive for each request ID', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'westbound-trip-request-test-'));
  try {
    const first = createRequestAttempts(settings.tripId, directory);
    const second = createRequestAttempts(settings.tripId, directory);
    const acquired = await Promise.all([first.claim(event.requestId, 8), second.claim(event.requestId, 8)]);
    assert.equal(acquired.filter(Boolean).length, 1);
    const log = join(directory, 'WestboundTrip', settings.tripId, 'requests', event.requestId + '.json');
    assert.deepEqual(Object.keys(JSON.parse(await readFile(log, 'utf8'))), ['revision', 'startedAt']);
    assert.equal(await createRequestAttempts(settings.tripId, directory).claim(event.requestId, 9), false);
    await first.release(event.requestId);
    assert.equal(await second.claim(event.requestId, 9), true);
  } finally {
    await rm(join(directory, 'WestboundTrip', settings.tripId, 'requests', event.requestId + '.json'), {force: true});
    for (const path of [join(directory, 'WestboundTrip', settings.tripId, 'requests'),
      join(directory, 'WestboundTrip', settings.tripId), join(directory, 'WestboundTrip'), directory]) {
      await rmdir(path);
    }
  }
});

test('preserves unknown JSONB numeric values that a JavaScript number cannot represent', async () => {
  const stored = '{"content":{"schemaVersion":6,"html":"<section></section>","unknown":[9007199254740993,1.2300,1e999]},"revision":8}';
  let sent;
  const api = createTripApi(settings, {
    accessToken: 'synthetic-session',
    fetcher: async (_url, options) => {
      if (options.method === 'GET') return new Response('[' + stored + ']');
      sent = options.body;
      return Response.json({version_id: 41, revision: 9, updated_at: timestamp});
    }
  });
  const { content, revision } = await api.readPublished();
  await api.save({...content, html: '<section>updated</section>'}, revision, 'fixture');
  assert.match(sent, /"unknown":\[9007199254740993,1\.2300,1e999\]/);
});
