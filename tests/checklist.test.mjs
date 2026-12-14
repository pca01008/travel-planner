import assert from 'node:assert/strict';
import test from 'node:test';
import { loadFactory } from './helpers/factories.mjs';

const api = loadFactory('checklist', {
  $: () => null,
  $$: () => [],
  HOME_TIME_ZONE: 'Asia/Seoul',
  OFFLINE_MODE: false,
  SCHEMA_VERSION: 6,
  TRIP_ID: 'us-west-2027',
  body: { classList: { contains: () => false } },
  clone: structuredClone,
  escapeHtml: value => String(value ?? '')
});

test('마감 기한 분류는 7일 임박 기준과 완료·미정·유효성 규칙을 따른다', () => {
  assert.equal(api.CHECKLIST_SOON_DAYS, 7);
  const today = '2026-12-10';

  const overdue = api.classifyChecklistDue('2026-12-08', false, today);
  assert.equal(overdue.status, 'overdue');
  assert.equal(overdue.primary, '▲ 2일 지남');
  assert.equal(overdue.secondary, '12/8 마감');

  const dday = api.classifyChecklistDue('2026-12-10', false, today);
  assert.equal(dday.status, 'soon');
  assert.equal(dday.primary, 'D-DAY');
  assert.equal(dday.secondary, '12/10 마감');

  const boundarySoon = api.classifyChecklistDue('2026-12-17', false, today);
  assert.equal(boundarySoon.status, 'soon');
  assert.equal(boundarySoon.primary, 'D-7');
  assert.equal(boundarySoon.secondary, '12/17 마감');

  const boundaryOk = api.classifyChecklistDue('2026-12-18', false, today);
  assert.equal(boundaryOk.status, 'ok');
  assert.equal(boundaryOk.primary, 'D-8');
  assert.equal(boundaryOk.secondary, '12/18');

  for (const invalid of ['', null, undefined, '2026-02-30', '2026-13-01', 'invalid']) {
    const tbd = api.classifyChecklistDue(invalid, false, today);
    assert.equal(tbd.status, 'tbd');
    assert.equal(tbd.due, '');
    assert.equal(tbd.secondary, '기한 미정');
  }

  const doneWithDue = api.classifyChecklistDue('2026-12-01', true, today);
  assert.equal(doneWithDue.status, 'done');
  assert.equal(doneWithDue.primary, '');
  assert.equal(doneWithDue.secondary, '12/1');

  const doneWithoutDue = api.classifyChecklistDue('', true, today);
  assert.equal(doneWithoutDue.status, 'done');
  assert.equal(doneWithoutDue.secondary, '미정');

  const farFuture = api.classifyChecklistDue('2028-01-15', false, today);
  assert.equal(farFuture.status, 'ok');
  assert.equal(farFuture.secondary, '2028.1.15');
});

test('상단 요약 집계와 마감 임박순 임시 정렬은 원본 배열을 변경하지 않고 안정적으로 동작한다', () => {
  const today = '2026-12-10';
  const items = [
    { id: 'tbd-1', due: '', checked: false },
    { id: 'ok-2', due: '2027-01-10', checked: false },
    { id: 'done-1', due: '2026-12-05', checked: true },
    { id: 'soon-2', due: '2026-12-17', checked: false },
    { id: 'overdue-1', due: '2026-12-09', checked: false },
    { id: 'tbd-2', due: '', checked: false },
    { id: 'overdue-2', due: '2026-12-05', checked: false },
    { id: 'soon-1', due: '2026-12-10', checked: false },
    { id: 'ok-1', due: '2026-12-18', checked: false },
    { id: 'done-2', due: '', checked: true }
  ];
  const snapshot = structuredClone(items);

  assert.deepEqual({ ...api.summarizeChecklistItems(items, today) }, {
    overdue: 2,
    soon: 2,
    ok: 2,
    tbd: 2,
    done: 2
  });

  const sortedIds = api.sortChecklistEntries(items, today).map(entry => entry.item.id);
  assert.deepEqual(sortedIds, [
    'overdue-2',
    'overdue-1',
    'soon-1',
    'soon-2',
    'ok-1',
    'ok-2',
    'tbd-1',
    'tbd-2',
    'done-1',
    'done-2'
  ]);
  assert.deepEqual(items, snapshot);
});

test('checklistShape는 마감 기한 변경을 감지하고 잘못된 날짜를 정규화한다', () => {
  const base = [{ id: 'a', text: '여권', important: false, due: '' }];
  const dated = [{ id: 'a', text: '여권', important: false, due: '2026-12-20' }];
  const invalid = [{ id: 'a', text: '여권', important: false, due: '2026-02-30' }];

  assert.notEqual(api.checklistShape(base), api.checklistShape(dated));
  assert.equal(api.checklistShape(base), api.checklistShape(invalid));
});
