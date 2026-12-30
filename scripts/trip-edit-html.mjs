import {parseFragment} from 'parse5';
import {isDeepStrictEqual} from 'node:util';
import {attribute, elements, escapeText, hasClass, renderRow, renderTime, text} from './trip-add-document.mjs';
import {timeCore} from './trip-add.mjs';
import {anchorIndex, reorder, requireValue, target, validDate, validateIds} from './trip-edit-items.mjs';

const matches = name => node => hasClass(node, name);
const tag = name => node => node.tagName === name;
const children = node => node.childNodes.filter(child => child.tagName);
const structure = condition => requireValue(condition, '공유본의 HTML 구조가 모호합니다. 웹 편집기에서 확인해 주세요.');
function one(nodes, predicate) {
  const found = nodes.filter(predicate);
  structure(found.length === 1);
  return found[0];
}

function bounds(node) {
  const loc = node.sourceCodeLocation;
  structure(loc?.startTag && loc.endTag && node.namespaceURI === 'http://www.w3.org/1999/xhtml');
  return loc;
}

function source(html, node) {
  const loc = bounds(node);
  return html.slice(loc.startOffset, loc.endOffset);
}

// Apply edits from right to left so source offsets always refer to the original string.
function spliceHtml(html, changes, base = 0) {
  let limit = html.length + base;
  for (const [start, end, value] of changes.sort((a,b) => b[0] - a[0] || b[1] - a[1])) {
    structure(start >= base && start <= end && end <= limit);
    html = html.slice(0, start - base) + value + html.slice(end - base);
    limit = start;
  }
  return html;
}

function attrChange(node, key, value) {
  const loc = bounds(node);
  const old = loc.attrs?.[key];
  const attr = value ? key + '="' + escapeText(value) + '"' : '';
  const offset = loc.startTag.endOffset - 1;
  return old ? [old.startOffset, old.endOffset, attr] : [offset, offset, ' ' + attr];
}

function fieldChange(node, value, allowed = ['br']) {
  const loc = bounds(node);
  structure(node.childNodes.every(child => child.nodeName === '#text' || allowed.includes(child.tagName)));
  return [loc.startTag.endOffset, loc.endTag.startOffset, value];
}

function panel(root, name) {
  const node = one([...elements(root)], matches(name));
  structure(node.parentNode === root && tag('section')(node) && hasClass(node, 'panel') && hasClass(node, 'day'));
  structure(attribute(node, 'class').split(/\s+/).filter(v => /^(day\d+|prepday|moneyday)$/.test(v)).length === 1);
  bounds(node);
  return node;
}

function parse(html) {
  return parseFragment(html, {sourceCodeLocationInfo: true, onParseError(error) {
    if (error.code === 'duplicate-attribute') structure(false);
  }});
}

function plain(node) {
  return node.childNodes.map(child => tag('br')(child) ? '\n' : text(child)).join('');
}

function readTime(node) {
  const zones = children(node).filter(tag('small'));
  structure(zones.length <= 1);
  let value = node.childNodes.filter(child => !tag('small')(child)).map(text).join('').replace(/\s+/g,' ').trim();
  const suffix = value.match(/\s*(KST|JST|WITA|WIB|WIT|PST|PDT|MST|MDT|EST|EDT|UTC|GMT(?:[+-]\d{1,2}(?::\d{2})?)?)$/i);
  const zone = (zones.length && text(zones[0]).trim()) || suffix?.[1].toUpperCase() || '';
  if (suffix) value = value.slice(0, suffix.index).trim();
  return {time: value || '미정', zone};
}

function eventRow(node, date, position) {
  bounds(node);
  const card = one(children(node), matches('card'));
  const clock = one(children(node), matches('time'));
  const heading = one(children(card), tag('h3'));
  const remark = one(children(card), matches('remark'));
  const extras = [...elements(card)];
  const item = {
    id: attribute(node, 'data-row-id'), date, position, ...readTime(clock),
    title: plain(heading), detail: plain(remark), kind: attribute(node, 'data-schedule-kind') || 'auto',
    checkout: attribute(node, 'data-stay-checkout') || '',
    attachments: {
      photos: extras.filter(matches('schedule-photo')).length, links: extras.filter(tag('a')).length,
      notes: extras.filter(matches('schedule-note')).length, warnings: extras.filter(matches('schedule-warning')).length,
      costs: extras.filter(matches('tour-costs')).length
    }
  };
  return {node, clock, heading, remark, item};
}

function schedule(html, settings) {
  const root = parse(html);
  const days = settings.dates.map((date, i) => {
    const node = panel(root, 'day' + (i + 1));
    const rows = children(node).filter(matches('timeline-row')).map((row, j) => eventRow(row, date, j + 1));
    return {date, node, rows};
  });
  const rows = days.flatMap(day => day.rows);
  const all = [...elements(root)];
  structure(all.filter(matches('timeline-row')).length === rows.length &&
    all.filter(n => attribute(n, 'data-row-id') !== undefined).length === rows.length);
  validateIds(rows.map(row => row.item));
  return {root, days, rows};
}

function checklist(content) {
  const root = parse(content.html);
  const prep = panel(root, 'prepday');
  const list = one([...elements(prep)], matches('checklist'));
  structure(list.parentNode === prep);
  bounds(list);
  const labels = children(list).filter(tag('label'));
  const all = [...elements(list)];
  structure(all.filter(tag('label')).length === labels.length && all.filter(tag('input')).length === labels.length);
  requireValue(Array.isArray(content.checks) && content.checks.length === labels.length &&
    content.checks.every(flag => typeof flag === 'boolean'), '준비 항목과 체크 상태가 일치하지 않습니다.');
  const rows = labels.map((node, i) => {
    bounds(node);
    const input = one(children(node), tag('input'));
    const span = one(children(node), tag('span'));
    structure(attribute(input, 'type') === 'checkbox' && children(node).length === 2);
    const item = {
      id: attribute(node, 'data-check-id'), position: i + 1, text: plain(span),
      due: attribute(node, 'data-check-due') || '', important: attribute(node, 'data-check-important') === 'true',
      checked: content.checks[i]
    };
    return {node, span, item};
  });
  validateIds(rows.map(row => row.item));
  return {node: list, rows};
}

export function htmlItems(content, area, settings) {
  const data = area === 'schedule' ? schedule(content.html, settings) : checklist(content);
  return data.rows.map(row => row.item);
}

function replaceRow(html, previous, markup, destination, remaining, to, inPlace) {
  const changes = [];
  if (previous) {
    const loc = bounds(previous.node);
    changes.push([loc.startOffset, loc.endOffset, inPlace ? markup : '']);
  }
  if (markup && !inPlace) {
    const offset = remaining[to] ? bounds(remaining[to].node).startOffset : bounds(destination).endTag.startOffset;
    changes.push([offset, offset, markup]);
  }
  return spliceHtml(html, changes);
}

function changeTime(command, item) {
  if (!command.start && !command.end && !command.label && !command['clear-end'] && !command['clear-time']) return item.time;
  if (command['clear-time']) return '미정';
  const previous = timeCore.parseTimetableTime(item.time);
  if (command['clear-end'] && !command.start && previous?.end == null) return item.time;
  const [start, end] = previous ? item.time.match(/\d{1,2}:\d{2}/g) : [];
  const result = timeCore.scheduleTimeValue({
    mode: command.label ? 'label' : 'exact', label: command.label,
    start: command.start ?? start, end: command['clear-end'] ? '' : command.end ?? end
  });
  if (result.error) throw new Error(result.error);
  return result.time;
}

function eventMarkup(html, row, item) {
  const data = {...item, range: timeCore.parseTimetableTime(item.time)?.end != null};
  if (!row) return renderRow(data, item.id, item.kind);
  const old = row.item;
  const changes = [];
  if (old.title !== item.title) changes.push(fieldChange(row.heading, escapeText(item.title)));
  if (old.detail !== item.detail) changes.push(fieldChange(row.remark, escapeText(item.detail)));
  if (old.kind !== item.kind) changes.push(attrChange(row.node, 'data-schedule-kind', item.kind === 'auto' ? '' : item.kind));
  if (old.time !== item.time || old.zone !== item.zone) {
    structure(children(row.clock).every(child => !children(child).length &&
      (tag('small')(child) || (tag('span')(child) && hasClass(child, 'schedule-time-end')))));
    changes.push(fieldChange(row.clock, renderTime(data), ['span','small']));
  }
  return spliceHtml(source(html, row.node), changes, bounds(row.node).startOffset);
}

function positionRows(items) {
  return items.map((item, index) => ({...item, position: index + 1}));
}

function photoFigure(p) {
  return '<figure class="schedule-photo" data-photo-id="' + escapeText(p.photoId) +
    '" data-full-path="' + escapeText(p.fullPath) + '" data-thumb-path="' + escapeText(p.thumbPath) +
    '"><img alt="' + escapeText(p.alt) + '" decoding="async" fetchpriority="low" loading="lazy" src="' +
    escapeText(p.thumbUrl) + '" data-full-url="' + escapeText(p.fullUrl) +
    '" tabindex="0" role="button" aria-label="' + escapeText(p.caption) + ' 크게 보기"><figcaption>' +
    escapeText(p.caption) + '</figcaption></figure>';
}

export function attachPhotos(content, photos, settings) {
  const {root, rows} = schedule(content.html, settings);
  const byId = new Map(rows.map(row => [row.item.id, row]));
  const groups = new Map(), items = [], paths = new Set(), changes = [];
  const ids = new Set([...elements(root)].map(n => attribute(n,'data-photo-id')).filter(Boolean));
  for (const p of photos) {
    const row = byId.get(p.id);
    requireValue(row && row.item.date === p.date, '사진의 일정 ID와 날짜를 확인해 주세요.');
    if (!groups.has(row)) {
      const card = row.heading.parentNode;
      const galleries = [...elements(card)].filter(matches('schedule-gallery'));
      structure(galleries.length <= 1 && (!galleries.length || galleries[0].parentNode === card));
      const figures = [...elements(card)].filter(matches('schedule-photo'));
      structure(figures.every(n => n.parentNode === galleries[0]));
      groups.set(row, {card, gallery:galleries[0], figures, added:[]});
    }
    const group = groups.get(row);
    const exists = group.figures.some(n => attribute(n, 'data-full-path') === p.fullPath ||
      children(n).some(child => attribute(child, 'data-full-url') === p.fullUrl));
    const duplicate = exists || group.added.some(other => other.fullPath === p.fullPath);
    items.push({id:p.id, date:p.date, title:row.item.title, file:p.file, caption:p.caption, alt:p.alt, added:!duplicate});
    if (duplicate) continue;
    requireValue(!ids.has(p.photoId), '이미 사용한 사진 ID입니다. 기존 요청의 상태를 확인해 주세요.');
    ids.add(p.photoId);
    group.added.push(p);
    paths.add(p.fullPath);
    paths.add(p.thumbPath);
  }
  for (const [row, {card, gallery, added}] of groups) {
    if (!added.length) continue;
    const markup = added.map(photoFigure).join('');
    const pos = bounds(gallery ?? card).endTag.startOffset;
    changes.push([pos, pos, gallery ? markup : '<div class="schedule-gallery">' + markup + '</div>']);
    row.item.attachments.photos += added.length;
  }
  const html = spliceHtml(content.html, changes);
  structure(isDeepStrictEqual(rows.map(r => r.item), htmlItems({html}, 'schedule', settings)));
  return {content:{...content, html}, items, paths};
}

export function editSchedule(content, command, settings) {
  const {days, rows} = schedule(content.html, settings);
  const {id, index, item: old} = target(rows.map(row => row.item), command);
  const row = rows[index];
  const date = command['to-date'] ?? command.date ?? old?.date;
  const day = days.find(d => d.date === date);
  requireValue(day, '여행에 등록된 날짜를 선택해 주세요.');
  const transfer = old && old.date !== date;
  if (transfer && old.checkout) {
    requireValue(settings.dates.includes(old.checkout) && old.checkout > date, '숙박 종료일을 확인해 주세요.');
  }
  const from = day.rows.indexOf(row);
  const remaining = day.rows.filter(r => r !== row);
  const item = {
    checkout: '', attachments: {photos:0, links:0, notes:0, warnings:0, costs:0},
    ...old, id, date, title: command.title ?? old?.title,
    detail: command['clear-detail'] ? '' : command.detail ?? old?.detail ?? '',
    kind: command.kind ?? old?.kind ?? 'auto', zone: command['clear-zone'] ? '' : command.zone ?? old?.zone ?? '',
    time: changeTime(command, old ?? {time: '미정'})
  };
  const localZones = [settings.zone];
  if (settings.zone) {
    localZones.push(new Intl.DateTimeFormat('en-US', {timeZone: settings.zone, timeZoneName: 'short'})
      .formatToParts(new Date(date + 'T12:00:00Z')).find(p => p.type === 'timeZoneName')?.value);
  }
  const start = time => timeCore.parseTimetableTime(time)?.start;
  const zone = value => timeCore.normalizeScheduleZone(value, localZones);
  let to = from;
  if (command.before || command.after) to = anchorIndex(remaining.map(r => r.item), command);
  else if (command.action === 'move' && !transfer) throw new Error('같은 날짜에서 이동할 기준 ID를 지정해 주세요.');
  else if (!old || transfer || (start(item.time) != null &&
    (start(old.time) !== start(item.time) || zone(old.zone) !== zone(item.zone)))) {
    to = timeCore.scheduleInsertIndex(remaining.map(r => r.item), item, {localZones}) ?? (from < 0 ? remaining.length : from);
  }
  const removing = command.action === 'delete';
  const markup = removing ? '' : eventMarkup(content.html, row, item);
  const html = replaceRow(content.html, row, markup, day.node, remaining, to, from >= 0 && from === to);
  const expected = days.flatMap(d => {
    const items = d.rows.filter(r => r !== row).map(r => r.item);
    if (d === day && !removing) items.splice(to, 0, item);
    return positionRows(items);
  });
  const updated = schedule(html, settings).rows.map(r => r.item);
  const after = updated.find(r => r.id === id);
  structure(isDeepStrictEqual(expected, updated));
  return {content: {...content, html}, before: old, after};
}

export function editPrep(content, command) {
  const {node, rows} = checklist(content);
  const items = rows.map(r => r.item);
  const {id, index, item: old} = target(items, command);
  const row = rows[index];
  const remaining = rows.filter(r => r !== row);
  const item = {...(old || {id, important: false, checked: false}),
    text: command.text ?? old?.text, due: command['clear-due'] ? '' : command.due ?? old?.due ?? ''};
  requireValue(!item.due || validDate(item.due), '올바른 마감일을 입력해 주세요.');
  let to = old ? index : rows.length;
  if (command.action === 'move') to = anchorIndex(remaining.map(r => r.item), command);
  if (['check', 'uncheck'].includes(command.action)) {
    item.checked = command.action === 'check';
    if (old.checked !== item.checked) {
      const first = remaining.findIndex(r => !r.item.checked);
      to = first < 0 ? remaining.length : first;
    }
  }
  const changes = [];
  if (row && old.text !== item.text) changes.push(fieldChange(row.span, escapeText(item.text)));
  if (row && old.due !== item.due) changes.push(attrChange(row.node, 'data-check-due', item.due));
  const markup = command.action === 'delete' ? '' : row
    ? spliceHtml(source(content.html, row.node), changes, bounds(row.node).startOffset)
    : '<label data-check-id="' + escapeText(id) + '"' + (item.due ? ' data-check-due="' + item.due + '"' : '') +
      '><input type="checkbox"><span contenteditable="false">' + escapeText(item.text) + '</span></label>';
  const html = replaceRow(content.html, row, markup, node, remaining, to, index === to);
  const expected = positionRows(reorder(items, index, to, markup ? item : null));
  const next = {...content, html, checks: expected.map(i => i.checked)};
  structure(isDeepStrictEqual(expected, checklist(next).rows.map(r => r.item)));
  return {content: next, before: old, after: expected.find(r => r.id === id)};
}
