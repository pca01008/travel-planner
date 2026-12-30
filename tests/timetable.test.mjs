import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { loadFactory } from './helpers/factories.mjs';

const context = loadFactory('timetable');
const { parseTimetableTime: parse, layoutTimetableEvents: layout, timetableWindow: windowRange } = context;
const plain = value => JSON.parse(JSON.stringify(value));
const { scheduleTimeValue: timeValue, scheduleClockMask: clockMask, scheduleClockValue: clockValue, editScheduleClock: editClock, scheduleInsertIndex } = context;

test('분류를 선택하지 않은 기존·새 일정은 제목에 따라 자동 분류한다', () => {
  assert.equal(context.timetableKind('새 일정'), 'other');
  assert.equal(context.timetableKind('점심 식사'), 'food');
  assert.equal(context.timetableKind('공항 이동'), 'transit');
  assert.equal(context.timetableKind('게티 센터', '관람'), 'activity');
});

test('수동 분류는 제목·태그보다 우선하며 자동으로 되돌리면 현재 제목을 따른다', () => {
  for (const manual of ['activity', 'food', 'transit', 'stay', 'other']) {
    assert.equal(context.timetableKind('공항 이동', '숙소', manual), manual);
    assert.equal(context.timetableKind('점심 식사', '', manual), manual, '제목을 수정해도 수동 선택은 유지');
  }
  assert.equal(context.timetableKind('점심 식사', '', 'auto'), 'food');
  for (const invalid of [undefined, '', 'invalid', '__proto__', 'constructor']) {
    assert.equal(context.scheduleKindMode(invalid), 'auto');
    assert.equal(context.timetableKind('공항 이동', '', invalid), 'transit');
  }
});

test('숫자를 한 자리씩 입력하면 콜론을 건너뛰고 네 자리만 채운다', () => {
  let state = { value: clockMask(''), caret: 0 };
  const expected = ['0_:__', '09:__', '09:3_', '09:30'];
  [...'0930'].forEach((digit, index) => {
    state = editClock(state.value, state.caret, state.caret, 'insertText', digit);
    assert.equal(state.value, expected[index]);
    assert.equal(state.caret, [1, 3, 4, 5][index]);
  });
  assert.equal(editClock(state.value, 5, 5, 'insertText', '9').value, '09:30');
  assert.equal(timeValue({ start: clockValue(state.value) }).time, '09:30');
});

test('기존 시각의 숫자 덮어쓰기·선택 영역 교체·삭제에서도 콜론은 고정된다', () => {
  assert.equal(editClock('09:30', 0, 0, 'insertText', '1').value, '19:30');
  assert.equal(editClock('09:30', 3, 5, 'insertText', '45').value, '09:45');
  assert.equal(editClock('09:30', 3, 3, 'deleteContentBackward').value, '0_:30');
  assert.equal(editClock('09:30', 2, 2, 'deleteContentForward').value, '09:_0');
  assert.equal(clockValue(editClock('09:30', 0, 5, 'deleteContentBackward').value), '');
  assert.equal(editClock('09:30', 0, 5, 'insertText', '2130').value, '21:30');
  assert.equal(editClock('09:30', 0, 5, 'insertText', '22:45').value, '22:45');
  assert.equal(editClock('09:30', 0, 5, 'insertText', 'oops').value, '09:30');
  assert.equal(editClock('09:30', 0, 5, 'insertText', '12345').value, '09:30');
});

test('흐린 예시는 실제 값이 아니며 네 자리를 모두 채우기 전에는 저장하지 않는다', () => {
  assert.equal(clockValue(clockMask('')), '');
  assert.equal(timeValue({ start: clockValue('__:__'), end: clockValue('__:__') }).time, '미정');
  for (const value of ['0_:__', '09:__', '09:3_', '0_:30']) assert.equal(timeValue({ start: clockValue(value) }).field, 'start');
  assert.equal(timeValue({ start: '09:00', end: clockValue('11:3_') }).field, 'end');
  assert.equal(timeValue({ start: clockValue('23:00'), end: clockValue('01:30') }).overnight, true);
});

test('시간 설정은 종료를 선택적으로 입력하고 미정 표기를 유지한다', () => {
  assert.deepEqual(plain(timeValue({ start: '9:05' })), { time: '09:05', overnight: false });
  assert.deepEqual(plain(timeValue({ start: '09:00', end: '11:30' })), { time: '09:00~11:30', overnight: false });
  assert.equal(timeValue({}).time, '미정');
  assert.equal(timeValue({ mode: 'label', label: ' 오후 ' }).time, '오후');
  assert.equal(timeValue({ mode: 'label', label: '' }).time, '미정');
  assert.equal(timeValue({ mode: 'label', label: '일몰 무렵' }).time, '일몰 무렵');
});

test('시간 설정은 잘못된 시각과 종료만 입력한 경우를 거부한다', () => {
  assert.equal(timeValue({ end: '11:00' }).field, 'start');
  for (const start of ['24:00', '12:60', '오후', '9', '09:00~10:00']) assert.equal(timeValue({ start }).field, 'start', start);
  for (const end of ['09:00', '24:01', '25:00', '10', '10:00~11:00']) assert.equal(timeValue({ start: '09:00', end }).field, 'end', end);
});

test('다음 날 종료와 자정 표기는 시간표 파서로 손실 없이 전달된다', () => {
  for (const end of ['01:30', '00:00', '24:00']) {
    const value = timeValue({ start: '23:00', end });
    assert.equal(value.overnight, true);
    assert.ok(parse(value.time).end >= 1440);
  }
  assert.equal(parse(timeValue({ start: '00:00', end: '24:00' }).time).end, 1440);
});

test('시작 시각만 있는 일정에 종료 시각을 만들어 넣지 않는다', () => {
  assert.deepEqual(plain(parse('05:30')), { start: 330, end: null });
  assert.deepEqual(plain(parse('9:05')), { start: 545, end: null });
  for (const time of ['미정', '오전', '점심', '오후', '종일', '일몰', '', '24:00', '09:65', '99:00', '09:00 예정', '09:00~미정']) {
    assert.equal(parse(time), null, time);
  }
});

test('명시된 시간 구간과 자정을 넘기는 일정을 구분한다', () => {
  for (const time of ['09:00~11:30', '09:00 - 11:30', '09:00–11:30', '09:00부터 11:30까지']) {
    assert.deepEqual(plain(parse(time)), { start: 540, end: 690 });
  }
  assert.deepEqual(plain(parse('23:00~01:30')), { start: 1380, end: 1530 });
  assert.deepEqual(plain(parse('22:00~24:00')), { start: 1320, end: 1440 });
  assert.equal(parse('09:00~09:00'), null);
  assert.equal(parse('09:00~24:10'), null);
});

test('겹치는 일정은 다른 열에, 맞닿는 일정은 같은 열에 배치한다', () => {
  const input = [{ id: 'a', start: 540, end: 720 }, { id: 'b', start: 600, end: 660 }, { id: 'c', start: 720, end: 780 }];
  const snapshot = JSON.stringify(input);
  const result = layout(input);
  assert.notEqual(result[0].lane, result[1].lane);
  assert.equal(result[0].lanes, 2);
  assert.equal(result[0].conflict, true);
  assert.equal(result[2].lanes, 1);
  assert.equal(result[2].conflict, false);
  assert.equal(JSON.stringify(input), snapshot, '보기 계산은 원본을 바꾸지 않아야 합니다.');
});

test('가까운 시작 시각도 읽을 수 있게 분리하되 실제 충돌로 단정하지 않는다', () => {
  const result = layout([{ start: 330, end: null }, { start: 360, end: null }, { start: 600, end: null }]);
  assert.notEqual(result[0].lane, result[1].lane);
  assert.ok(result.every(item => item.end === null && !item.conflict));
  assert.equal(result[2].lanes, 1);
  assert.equal(layout([]).length, 0);
});

test('압축한 시간축에서도 가까운 일정이 가려지지 않고 종료 시각은 보존된다', () => {
  const input = [{ start: 600, end: null }, { start: 630, end: null }, { start: 720, end: 780 }];
  const original = JSON.stringify(input);
  const compact = layout(input, { pixelsPerHour: 20, minHeight: 20 });
  assert.notEqual(compact[0].lane, compact[1].lane);
  assert.equal(compact[2].lanes, 1);
  assert.equal(compact[0].end, null);
  assert.equal(compact[2].end, 780);
  assert.equal(JSON.stringify(input), original);
});

test('시각이 있는 일정은 같은 시간대의 원래 시간 위치에 삽입한다', () => {
  const timedDay = [{ time: '10:00', zone: '' }, { time: '14:00', zone: '' }, { time: '18:00', zone: '' }];
  assert.equal(scheduleInsertIndex(timedDay, { time: '09:00', zone: '' }), 0);
  assert.equal(scheduleInsertIndex(timedDay, { time: '09:00~10:30', zone: '' }), 0);
  assert.equal(scheduleInsertIndex(timedDay, { time: '12:00', zone: '' }), 1);
  assert.equal(scheduleInsertIndex(timedDay, { time: '14:00', zone: '' }), 2, '같은 시작 시각은 기존 항목 뒤에 둔다');
  assert.equal(scheduleInsertIndex(timedDay, { time: '20:00', zone: '' }), 3);
  assert.equal(scheduleInsertIndex(timedDay, { time: '미정', zone: '' }), null);
  assert.equal(scheduleInsertIndex(timedDay, { time: '오전', zone: '' }), null);
  assert.equal(scheduleInsertIndex([], { time: '09:00', zone: '' }), null);
  assert.equal(scheduleInsertIndex([{ time: '미정', zone: '' }], { time: '09:00', zone: '' }), null);

  const usWestDay1 = [
    { time: '21:00', zone: 'KST' },
    { time: '15:10', zone: 'PST' },
    { time: '17:00', zone: '' },
    { time: '19:00', zone: '' }
  ];
  const usWestLocal = { localZones: ['America/Los_Angeles', 'PST'] };
  assert.equal(scheduleInsertIndex(usWestDay1, { time: '09:30~12:00', zone: '' }, usWestLocal), 1);
  assert.equal(scheduleInsertIndex(usWestDay1, { time: '16:00', zone: '' }, usWestLocal), 2);
  assert.equal(scheduleInsertIndex(usWestDay1, { time: '20:00', zone: '' }, usWestLocal), 4);
  assert.equal(scheduleInsertIndex(usWestDay1, { time: '18:00', zone: 'KST' }, usWestLocal), 0);
  assert.equal(scheduleInsertIndex(usWestDay1, { time: '22:00', zone: 'KST' }, usWestLocal), 1);

  const baliLocal = { localZones: ['Asia/Makassar', 'GMT+8'] };
  const baliDay1 = [{ time: '09:00', zone: 'KST' }, { time: '15:30', zone: 'WITA' }, { time: '18:00', zone: 'WITA' }];
  assert.equal(scheduleInsertIndex(baliDay1, { time: '14:00', zone: '' }, baliLocal), 1);
  assert.equal(scheduleInsertIndex(baliDay1, { time: '16:00', zone: '' }, baliLocal), 2);
  const baliDay2 = [{ time: '09:30', zone: 'WITA' }, { time: '15:00', zone: 'WITA' }];
  assert.equal(scheduleInsertIndex(baliDay2, { time: '09:00', zone: '' }, baliLocal), 0);
  const baliDay6 = [{ time: '12:00', zone: 'WITA' }, { time: '22:00', zone: 'KST' }];
  assert.equal(scheduleInsertIndex(baliDay6, { time: '15:00', zone: '' }, baliLocal), 1);

  const mixedLabels = [{ time: '05:30', zone: '' }, { time: '06:00', zone: '' }, { time: '오전', zone: '' }, { time: '밤', zone: '' }];
  assert.equal(scheduleInsertIndex(mixedLabels, { time: '05:45', zone: '' }), 1);
  assert.equal(scheduleInsertIndex(mixedLabels, { time: '22:00', zone: '' }), 4);
});

test('일정 추가·시간 변경 시 원래 시간대로 이동하고 포커스·스크롤을 맞춘다', async () => {
  const makeNode = (tag, { cls = '', id = '' } = {}) => {
    const node = {
      tagName: tag.toUpperCase(),
      id,
      className: cls,
      classList: {
        items: new Set(cls.split(/\s+/).filter(Boolean)),
        contains(name) { return this.items.has(name); },
        add(name) { this.items.add(name); },
        [Symbol.iterator]() { return this.items[Symbol.iterator](); }
      },
      dataset: {},
      children: [],
      parentElement: null,
      isConnected: true,
      hidden: false,
      value: '',
      textContent: '',
      _innerHTML: '',
      attrs: {},
      top: 0,
      height: 120,
      setAttribute(k, v) { this.attrs[k] = v; },
      removeAttribute(k) { delete this.attrs[k]; },
      matches() { return true; },
      contains(target) { return target === this || this.children.some(child => child.contains?.(target)); },
      focus(opts) { focusLog.push({ node: this, opts }); doc.activeElement = this; },
      select() {},
      getBoundingClientRect() { return { top: this.top - win.scrollY, bottom: this.top + this.height - win.scrollY, height: this.height }; },
      appendChild(child) {
        if (child.parentElement) child.parentElement.children = child.parentElement.children.filter(item => item !== child);
        child.parentElement = this;
        this.children.push(child);
        return child;
      },
      before(child) {
        if (child.parentElement) child.parentElement.children = child.parentElement.children.filter(item => item !== child);
        child.parentElement = this.parentElement;
        const siblings = this.parentElement.children;
        siblings.splice(siblings.indexOf(this), 0, child);
      },
      querySelector(sel) {
        if (sel === ':scope > .day-add-row-btn') return this.children.find(c => c.className === 'day-add-row-btn') || null;
        if (sel === '.time') return this.children.find(c => c.className === 'time') || null;
        if (sel === '.card') return this.children.find(c => c.className === 'card') || null;
        if (sel === 'h3') return this.querySelector('.card')?.children.find(c => c.tagName === 'H3') || null;
        if (sel === '.day-head h2') return null;
        return null;
      },
      querySelectorAll(sel) {
        if (sel === ':scope > .timeline-row') return this.children.filter(c => c.className === 'timeline-row');
        if (sel === 'small') return this.children.filter(c => c.tagName === 'SMALL');
        return [];
      }
    };
    Object.defineProperty(node, 'innerHTML', {
      get() { return node._innerHTML; },
      set(val) {
        node._innerHTML = val;
        if (val.includes('class="time"')) {
          const timeEl = makeNode('div', { cls: 'time' });
          const cardEl = makeNode('article', { cls: 'card' });
          const h3 = makeNode('h3');
          cardEl.appendChild(h3);
          node.children = [];
          node.appendChild(timeEl);
          node.appendChild(cardEl);
        }
      }
    });
    return node;
  };
  const makeRow = (id, time, top) => {
    const row = makeNode('div', { cls: 'timeline-row' });
    row.dataset.rowId = id;
    row.top = top;
    row.innerHTML = '<div class="time"></div><article class="card"><h3></h3></article>';
    row.querySelector('.time').textContent = time;
    return row;
  };
  const panel = makeNode('section', { cls: 'panel day day5' });
  const row12 = makeRow('r1', '12:00', 300);
  const row18 = makeRow('r2', '18:00', 1400);
  const addBtn = makeNode('button', { cls: 'day-add-row-btn' });
  panel.appendChild(row12);
  panel.appendChild(row18);
  panel.appendChild(addBtn);

  const elements = new Map();
  for (const id of ['scheduleTimeDialog', 'scheduleTimeTitle', 'scheduleTimeContext', 'scheduleTimeSave', 'scheduleTimeMode', 'scheduleTimeStart', 'scheduleTimeEnd', 'scheduleTimeLabel', 'scheduleTimeZone', 'scheduleTimeExact', 'scheduleTimeLabelField', 'scheduleTimeError', 'scheduleTimePreview']) {
    const el = makeNode('input', { id });
    el.nextElementSibling = { innerHTML: '' };
    el.placeholder = '09:00';
    elements.set('#' + id, el);
  }
  const bottomNav = makeNode('nav', { cls: 'bottom-nav' });
  bottomNav.top = 780;
  bottomNav.height = 64;
  elements.set('.bottom-nav', bottomNav);

  const body = makeNode('body', { cls: 'editing' });
  const scrollCalls = [], focusLog = [], focusSelectCalls = [];
  let historyCount = 0;
  const win = {
    innerHeight: 844,
    scrollY: 1300,
    scrollTo({ top, behavior }) { scrollCalls.push({ top, behavior }); win.scrollY = top; }
  };
  const doc = {
    activeElement: null,
    documentElement: { scrollHeight: 2000 },
    createElement: tag => {
      const el = makeNode(tag);
      el.top = 260;
      return el;
    }
  };
  const editor = loadFactory('scheduleEditor', {
    $: sel => elements.get(sel) || null,
    $$: () => [],
    DESTINATION_TIME_ZONE: 'America/Los_Angeles',
    TIMETABLE_KINDS: { other: '기타' },
    TRIP_DAYS: [{ date: '2027-01-21' }, { date: '2027-01-22' }, { date: '2027-01-23' }, { date: '2027-01-24' }, { date: '2027-01-25' }],
    body,
    checkpointPendingHistory: () => {},
    closeDialog: () => {},
    configDateParts: () => ({}),
    decorateButtonIcons: () => {},
    editScheduleClock: context.editScheduleClock,
    escapeHtml: value => String(value),
    focusAndSelect: (el, opts) => { focusSelectCalls.push({ el, opts }); doc.activeElement = el; },
    formatDateTab: () => '',
    hashText: () => 'h',
    iconSvg: () => '',
    isOperationBusy: () => false,
    isValidHttpsUrl: () => true,
    mapPlaceName: () => '',
    normalizeScheduleZone: context.normalizeScheduleZone,
    openMapDialog: () => {},
    parseTimetableTime: context.parseTimetableTime,
    prefersReducedMotion: () => false,
    readScheduleTime: row => ({ time: row?.querySelector('.time')?.textContent || '미정', zone: '' }),
    recordHistory: () => { historyCount++; },
    resetInactivityTimer: () => {},
    scheduleClockMask: context.scheduleClockMask,
    scheduleClockValue: context.scheduleClockValue,
    scheduleInsertIndex: context.scheduleInsertIndex,
    scheduleKindMode: context.scheduleKindMode,
    scheduleTimeValue: context.scheduleTimeValue,
    selectActiveScheduleRow: () => {},
    setFieldError: () => {},
    showDialog: () => {},
    syncStickyOffsets: () => 100,
    timetableClock: m => String(Math.floor(m / 60)).padStart(2, '0') + ':' + String(m % 60).padStart(2, '0'),
    timetableKind: context.timetableKind,
    timetableZoneName: () => 'PST',
    uid: () => 'new-row-1'
  }, { window: win, document: doc, queueMicrotask });

  // 1) Adding 09:00 while scrolled at 18:00 inserts at index 0, focuses h3 without browser scroll, and smoothly scrolls up.
  editor.openScheduleTimeDialog(null, panel);
  elements.get('#scheduleTimeMode').value = 'exact';
  elements.get('#scheduleTimeStart').value = '09:00';
  elements.get('#scheduleTimeEnd').value = '';
  editor.saveScheduleTime();
  await Promise.resolve();

  const rowsAfterAdd = panel.querySelectorAll(':scope > .timeline-row');
  assert.deepEqual(rowsAfterAdd.map(r => r.querySelector('.time').textContent), ['09:00', '12:00', '18:00']);
  assert.equal(focusSelectCalls.length, 1);
  assert.equal(focusSelectCalls[0].el, rowsAfterAdd[0].querySelector('h3'));
  assert.deepEqual(plain(focusSelectCalls[0].opts), { preventScroll: true });
  assert.equal(scrollCalls.length, 1);
  assert.equal(scrollCalls[0].behavior, 'smooth');
  assert.ok(scrollCalls[0].top < 1300, 'Should scroll up toward the 09:00 row');
  assert.equal(historyCount, 1);

  // 2) Editing existing 18:00 row to 10:00 moves it between 09:00 and 12:00 and scrolls to it.
  win.scrollY = 1200;
  row18.top = 340;
  editor.openScheduleTimeDialog(row18, panel);
  elements.get('#scheduleTimeStart').value = '10:00';
  editor.saveScheduleTime();
  assert.deepEqual(panel.querySelectorAll(':scope > .timeline-row').map(r => r.querySelector('.time').textContent), ['09:00', '10:00', '12:00']);
  assert.equal(scrollCalls.length, 2);
  assert.ok(scrollCalls[1].top < 1200, 'Should scroll up toward the moved 10:00 row');

  // 3) Changing only end time (12:00 -> 12:00~14:00) keeps position and does not scroll.
  const scrollCountBefore = scrollCalls.length;
  editor.openScheduleTimeDialog(row12, panel);
  elements.get('#scheduleTimeStart').value = '12:00';
  elements.get('#scheduleTimeEnd').value = '14:00';
  editor.saveScheduleTime();
  assert.deepEqual(panel.querySelectorAll(':scope > .timeline-row').map(r => r.dataset.rowId), ['new-row-1', 'r2', 'r1']);
  assert.equal(scrollCalls.length, scrollCountBefore, 'Same start time should not trigger move or scroll');

  // 4) Adding an unspecified label appends before the bottom add button.
  editor.openScheduleTimeDialog(null, panel);
  elements.get('#scheduleTimeMode').value = 'label';
  elements.get('#scheduleTimeLabel').value = '미정';
  editor.saveScheduleTime();
  await Promise.resolve();
  assert.equal(panel.children.at(-1), addBtn, 'Add button remains last in the panel');
  assert.equal(panel.querySelectorAll(':scope > .timeline-row').at(-1).querySelector('.time').textContent, '미정');
});

test('여행 시작·마지막·짧은 여행에서도 표시 범위가 벗어나지 않는다', () => {
  assert.deepEqual(plain(windowRange(11, -1, '1')), { start: 0, count: 1, end: 1 });
  assert.deepEqual(plain(windowRange(11, 11, '1')), { start: 10, count: 1, end: 11 });
  assert.deepEqual(plain(windowRange(1, 1, '1')), { start: 0, count: 1, end: 1 });
  assert.deepEqual(plain(windowRange(2, 1, 'all')), { start: 0, count: 2, end: 2 });
  assert.deepEqual(plain(windowRange(11, 7, 'all')), { start: 0, count: 11, end: 11 });
  assert.deepEqual(plain(windowRange(11, 10, '1')), { start: 10, count: 1, end: 11 });
});

test('reused timetable formatters still select the zone abbreviation for each date', () => {
  let created = 0;
  const countedIntl = { DateTimeFormat: class extends Intl.DateTimeFormat {
    constructor(...args) { super(...args); created++; }
  }};
  const table = loadFactory('timetableController', { DESTINATION_TIME_ZONE:'America/Los_Angeles' },
    { Intl: countedIntl, window: { matchMedia: () => ({matches:false}) } });
  assert.equal(table.timetableZoneName('2027-01-21'),'PST');
  assert.equal(table.timetableZoneName('2027-06-21'),'PDT');
  assert.equal(table.timetableZoneName('2027-12-21'),'PST');
  assert.equal(created,1);
  const clocks = loadFactory('clocks', {
    $:()=>({}), HOME_TIME_ZONE:'Asia/Seoul', DESTINATION_TIME_ZONE:'America/Los_Angeles',
    configEscape:String, PREVIEW_NOW:Date.parse('2027-01-21T15:00:00Z')
  }, { Intl: countedIntl });
  clocks.updateWorldClocks();
  const firstTick = created;
  clocks.updateWorldClocks();
  assert.equal(created,firstTick);
});

test('world clocks track daylight gaps and repeated local hours without a page reload', () => {
  let now;
  const fields = {};
  const $ = id => fields[id] ??= {};
  const destination = 'America/Los_Angeles';
  const clocks = loadFactory('clocks', {
    $, DESTINATION_TIME_ZONE: destination, HOME_TIME_ZONE:'Asia/Seoul',
    DESTINATION_REFERENCE_LABEL:'LA', HOME_REFERENCE_LABEL:'한국', configEscape:String
  }, { Date: class extends Date { static now() { return now; } } });
  for (const [instant, local, offset, gap] of [
    ['2027-03-14T09:59:59.999Z','01:59',-480,17],
    ['2027-03-14T10:00:00.000Z','03:00',-420,16],
    ['2027-11-07T08:30:00.000Z','01:30',-420,16],
    ['2027-11-07T09:30:00.000Z','01:30',-480,17]
  ]) {
    now = Date.parse(instant);
    clocks.updateWorldClocks();
    assert.equal($('#destinationClock').textContent, local);
    assert.equal(clocks.timeZoneOffsetMinutes(now, destination), offset);
    assert.ok($('#timeGap').innerHTML.includes(gap+'시간 느림'));
  }
});

test('world clocks preserve fractional offsets, midnight and matching time zones', () => {
  for (const [zone, local, offset, gap] of [
    ['Asia/Kathmandu','20:45',345,'3시간 15분 느림'],
    ['Australia/Adelaide','01:30',630,'1시간 30분 빠름'],
    ['Asia/Seoul','00:00',540,'시차 없음']
  ]) {
    const fields = {};
    const $ = id => fields[id] ??= {};
    const now = Date.parse('2027-01-21T15:00:00Z');
    const clocks = loadFactory('clocks', {
      $, PREVIEW_NOW:now, DESTINATION_TIME_ZONE:zone, HOME_TIME_ZONE:'Asia/Seoul',
      DESTINATION_REFERENCE_LABEL:zone, HOME_REFERENCE_LABEL:'한국', configEscape:String
    });
    clocks.updateWorldClocks();
    assert.equal($('#homeClock').textContent,'00:00');
    assert.equal($('#destinationClock').textContent,local);
    assert.equal(clocks.timeZoneOffsetMinutes(now,zone),offset);
    assert.ok($('#timeGap').innerHTML.includes(gap));
  }
});

test('initial tabs follow visitor midnight and retain the last scheduled day across gaps', () => {
  const days = [{ date: '2027-01-21' }, { date: '2027-01-23' }];
  for (const [instant, visitor, expected] of [
    ['2027-01-21T07:59:59Z', 'America/Los_Angeles', 'prep'],
    ['2027-01-21T07:59:59Z', 'Asia/Seoul', 'd1'],
    ['2027-01-21T08:00:00Z', 'America/Los_Angeles', 'd1'],
    ['2027-01-22T08:00:00Z', 'America/Los_Angeles', 'd1'],
    ['2027-01-24T07:59:59Z', 'America/Los_Angeles', 'd2'],
    ['2027-01-24T08:00:00Z', 'America/Los_Angeles', 'money']
  ]) {
    const tabs = { prep:{}, d1:{}, d2:{}, money:{} }, remembered = [];
    const clocks = loadFactory('clocks', {
      TRIP_DAYS: days, TRIP_FIRST_DATE: days[0].date, TRIP_LAST_DATE: days.at(-1).date,
      VISITOR_TIME_ZONE: visitor, HOME_TIME_ZONE: 'Asia/Seoul', PREVIEW_NOW: Date.parse(instant),
      rememberScheduleDay: id => remembered.push(id)
    }, { document: { getElementById: id => tabs[id] } });
    clocks.selectInitialTab();
    assert.deepEqual(Object.keys(tabs).filter(id => tabs[id].checked), [expected]);
    assert.deepEqual(remembered, expected.startsWith('d') ? [expected] : []);
  }
});

test('여행 진행률은 분 단위 타이머로 출발·도착 경계를 새로고침 없이 반영한다', () => {
  const start = Date.parse('2027-01-21T21:00:00+09:00');
  const end = Date.parse('2027-01-31T05:10:00+09:00');
  let now = start - 1000;
  const timers = [];
  const makeEl = () => ({ textContent: '', innerHTML: '', dataset: {}, style: {}, attrs: {}, setAttribute(k, v) { this.attrs[k] = v; } });
  const elements = new Map();
  const $ = selector => { if (!elements.has(selector)) elements.set(selector, makeEl()); return elements.get(selector); };
  const FakeDate = class extends Date {
    constructor(...args) { super(...(args.length ? args : [now])); }
    static now() { return now; }
    static parse = Date.parse;
    static UTC = Date.UTC;
  };
  const clocks = loadFactory('clocks', {
    $, CONFIG: { progress: { before: '인천 출발까지', during: '여행 중', after: '귀국 완료' } },
    DESTINATION_REFERENCE_LABEL: '미국 서부', DESTINATION_TIME_ZONE: 'America/Los_Angeles',
    HOME_REFERENCE_LABEL: '한국', HOME_TIME_ZONE: 'Asia/Seoul', PREVIEW_NOW: NaN,
    TRIP_DAYS: [{ date: '2027-01-21' }, { date: '2027-01-31' }],
    TRIP_END: end, TRIP_FIRST_DATE: '2027-01-21', TRIP_LAST_DATE: '2027-01-31',
    TRIP_START: start, VISITOR_TIME_ZONE: 'America/Los_Angeles',
    configEscape: value => value, rememberScheduleDay: () => {}
  }, {
    Date: FakeDate,
    Intl,
    setInterval: (fn, ms) => { timers.push({ fn, ms }); return timers.length; },
    clearInterval: () => {}
  });
  now = Date.parse('2027-01-20T14:59:59Z');
  clocks.updateTripProgress();
  assert.equal($('#tripProgressLabel').textContent, 'D-1');
  now += 1000;
  clocks.updateTripProgress();
  assert.equal($('#tripProgressLabel').textContent, 'D-DAY');
  now = start - 1000;
  clocks.updateTripProgress();
  assert.equal($('#tripProgressLabel').textContent, 'D-DAY');
  assert.equal($('#tripProgressMeta').textContent, '인천 출발까지');
  clocks.startTripClocks();
  assert.equal(timers.length, 1);
  assert.equal(timers[0].ms, 60_000);
  now = start + 60_000;
  timers[0].fn();
  assert.equal($('#tripProgressLabel').textContent, '0% 진행');
  assert.equal($('#tripProgressMeta').textContent, '여행 중');
  now = end + 60_000;
  timers[0].fn();
  assert.equal($('#tripProgressLabel').textContent, '여행 종료 D-DAY');
  assert.equal($('#tripProgressMeta').textContent, '귀국 완료');
  clocks.disposeTripClocks();
});
