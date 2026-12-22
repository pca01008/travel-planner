import assert from 'node:assert/strict';
import { parseFragment } from 'parse5';
import { inspectItinerary, prepareItinerary } from '../scripts/trip-add-document.mjs';
import { test } from 'node:test';
import { createTripApi, loadTripConfiguration, parseRequest, validatePublished } from '../scripts/trip-add.mjs';

const dates = ['2027-01-23', '2027-01-24'];
const id = '9c59e6ad-5769-4b63-ae58-465ed1f1a2f8';
const args = ['--date', dates[1], '--title', '저녁 식사', '--request-id', id];
const published = { content: { schemaVersion: 6, html: '<section class="day2"></section>' }, revision: 3 };

test('reads only command settings from trusted trip configuration', async () => {
  const settings = await loadTripConfiguration();
  assert.equal(settings.tripId, 'us-west-2027');
  assert.equal(settings.schemaVersion, 6);
  assert.ok(settings.dates.includes('2027-01-24'));
  assert.equal(Object.hasOwn(settings, 'days'), false);

  const bali = await loadTripConfiguration('bali-2027');
  assert.equal(bali.tripId, 'bali-2027');
  assert.equal(bali.schemaVersion, 7);
  assert.deepEqual(bali.currencies, { base: 'KRW', quote: 'IDR' });
  assert.deepEqual(bali.dates, [
    '2027-06-20', '2027-06-21', '2027-06-22', '2027-06-23',
    '2027-06-24', '2027-06-25', '2027-06-26', '2027-06-27'
  ]);
  assert.equal(Object.hasOwn(bali, 'days'), false);
});

test('validates the requested day, title, request ID and web time rules before reads', () => {
  assert.deepEqual(parseRequest(args, dates), {
    date: dates[1], dayIndex: 1, title: '저녁 식사', requestId: id,
    apply: false, detail: '', zone: '', time: '미정', range: false
  });
  for (const [extra, time, range] of [
    [['--start', '8:05'], '08:05', false],
    [['--start', '18:00', '--end', '24:00'], '18:00~24:00', true],
    [['--start', '23:30', '--end', '01:00'], '23:30~01:00', true],
    [['--label', '식사 후'], '식사 후', false]
  ]) {
    const parsed = parseRequest([...args, ...extra, '--zone', 'PST'], dates);
    assert.equal(parsed.time, time);
    assert.equal(parsed.range, range);
    assert.equal(parsed.zone, 'PST');
  }
  for (const extra of [
    ['--title', ' '], ['--date', '2027-01-22'], ['--request-id', 'wrong'],
    ['--start', '24:00'], ['--start', '12:60'], ['--end', '18:00'],
    ['--start', '18:00', '--end', '24:01'], ['--start', '18:00', '--end', '18:00'],
    ['--start', '18:00', '--label', '미정'], ['--server', 'https://example.test']
  ]) assert.throws(() => parseRequest([...args, ...extra], dates));
});

test('reads the configured published document with anonymous GET and rejects unavailable state', async () => {
  const api = createTripApi({ origin: 'https://supabase.example.test', publicKey: 'fixture-key', tripId: 'fixture-trip' }, {
    fetcher: async (url, options) => {
      assert.equal(url.pathname, '/rest/v1/trip_documents');
      assert.equal(url.searchParams.get('trip_id'), 'eq.fixture-trip');
      assert.equal(url.searchParams.get('select'), 'content,revision,updated_at');
      assert.equal(options.method, 'GET');
      assert.deepEqual(options.headers, { apikey: 'fixture-key' });
      return Response.json([published]);
    }
  });
  assert.deepEqual(await api.readPublished(), published);
  assert.throws(() => validatePublished(null), /먼저 일정을 저장/);
  assert.throws(() => validatePublished({ ...published, content: { ...published.content, schemaVersion: 5 } }), /스키마 6/);
  const schema7 = { content: { schemaVersion: 7, currencyCodes: { base: 'KRW', quote: 'IDR' }, html: '<section class="day1"></section>' }, revision: 2 };
  assert.deepEqual(validatePublished(schema7, 7, { base: 'KRW', quote: 'IDR' }), schema7);
  assert.throws(() => validatePublished(schema7, 7, { base: 'KRW', quote: 'JPY' }), /통화 설정/);
  assert.throws(() => validatePublished(published, 7, { base: 'KRW', quote: 'IDR' }), /스키마 7/);
});

const panel = (day, rows = '') => '<section class="panel day day' + day + '"><div class="day-head"></div>' + rows + '</section>';
const initial = '<div class="timeline-row" data-row-id="existing"><div class="time">미정</div>' +
  '<article class="card"><h3>기존 일정</h3><div class="remark"></div></article></div>';

test('inserts one byte-preserving row at the end of the intended schema-6 panel', () => {
  const content = {
    schemaVersion: 6,
    html: '✈️\r\n' + panel(1) + '<!-- </section> -->' + panel(2, initial) +
      '<section class="panel day moneyday"><img src="/photo.jpg"></section>',
    expenses: [{amount: 5}], checks: [false, true], exchangeRate: 1450,
    photos: [{ id: 'photo' }], daylight: { theme: 'light' }, unknown: { nested: [1, 'a'] }
  };
  const event = parseRequest([...args, '--title', '저녁 <식사> & "인용"', '--detail', "맛집 & '예약'", '--start', '23:00', '--end', '01:00', '--zone', 'PST <&>'], dates);
  for (const dayIndex of [0, 1]) {
    const input = { ...event, dayIndex, date: dates[dayIndex] };
    const position = inspectItinerary(content, input).offset;
    const result = prepareItinerary(content, input);
    assert.equal(result.state, 'missing');
    assert.equal(inspectItinerary(result.content, input).state, 'exact');
    const addedLength = result.content.html.length - content.html.length;
    assert.ok(result.content.html.slice(position, position + addedLength).startsWith('<div class="timeline-row"'));
    assert.equal(result.content.html.slice(0, position) + result.content.html.slice(position + addedLength), content.html);
    assert.deepEqual({ ...result.content, html: content.html }, content);
    const doc = parseFragment(result.content.html);
    const selected = doc.childNodes.filter(node => node.tagName === 'section')[dayIndex];
    assert.equal(selected.childNodes.at(-1).attrs.find(attr => attr.name === 'data-row-id').value, 'ai-' + id);
    assert.equal(selected.childNodes.filter(node => node.attrs?.some(attr => attr.value === 'timeline-row')).length, dayIndex + 1);
    assert.match(result.content.html, /23:00<span class="schedule-time-end">~01:00<\/span><small>PST &lt;&amp;&gt;<\/small>/);
    assert.match(result.content.html, /저녁 &lt;식사&gt; &amp; &quot;인용&quot;/);
  }
});

test('rejects missing, ambiguous and implicitly closed day panels', () => {
  const event = parseRequest(args, dates);
  for (const html of [
    panel(1), panel(2) + panel(2), '<div>' + panel(2) + '</div>',
    panel(2).replace('</section>', ''), panel(2, '<div>open'),
    panel(2).replace('day2', 'day2 day1')
  ]) assert.throws(() => prepareItinerary({ schemaVersion: 6, html }, event), /일정 영역/);
});

test('checks the stable ID across the fragment and warns about a similar event with a new ID', () => {
  const event = parseRequest(args, dates);
  const once = prepareItinerary({ schemaVersion: 6, html: panel(1) + panel(2, initial) }, event).content;
  assert.deepEqual(prepareItinerary(once, event), { state: 'exact' });
  assert.equal(prepareItinerary(once, { ...event, title: '다른 제목' }).state, 'mismatch');
  assert.equal(prepareItinerary({ ...once, html: once.html + '<span data-row-id="ai-' + id + '"></span>' }, event).state, 'mismatch');
  assert.equal(prepareItinerary(once, { ...event, dayIndex: 0 }).state, 'mismatch');
  assert.equal(prepareItinerary(once, { ...event, requestId: '12b30f8a-7942-440a-8feb-6fcf9ce221e8' }).similar, true);
  const label = parseRequest([...args, '--label', '식사 후 <선택>'], dates);
  const result = prepareItinerary({ schemaVersion: 6, html: panel(2) }, label);
  assert.equal(inspectItinerary(result.content, label).state, 'exact');
  assert.match(result.content.html, />식사 후 &lt;선택&gt;<\/div>/);
});
