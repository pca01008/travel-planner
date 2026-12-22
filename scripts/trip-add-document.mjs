import { parseFragment } from 'parse5';

const htmlNamespace = 'http://www.w3.org/1999/xhtml';
export const escapeText = value => value.replace(/[&<>"']/g, char => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
})[char]);

export function attribute(node, name) {
  return node.attrs?.find(item => item.name === name)?.value;
}

function classes(node) {
  return (attribute(node, 'class') ?? '').split(/[\t\n\f\r ]+/);
}

export function hasClass(node, name) {
  return classes(node).includes(name);
}

export function* elements(root) {
  const pending = [...(root.childNodes ?? [])];
  while (pending.length) {
    const node = pending.pop();
    if (node.tagName) yield node;
    for (const child of node.content?.childNodes ?? node.childNodes ?? []) pending.push(child);
  }
}

function ownedElement(parent, predicate) {
  const matches = parent?.childNodes?.filter(predicate);
  return matches?.length === 1 ? matches[0] : undefined;
}

export function text(node) {
  if (node.nodeName === '#text') return node.value;
  return (node.childNodes ?? []).map(text).join('');
}

function readRow(row) {
  if (!hasClass(row, 'timeline-row')) return null;
  const timeNode = ownedElement(row, child => hasClass(child, 'time'));
  const card = ownedElement(row, child => hasClass(child, 'card'));
  const heading = ownedElement(card, child => child.tagName === 'h3');
  const remark = ownedElement(card, child => hasClass(child, 'remark'));
  if (!timeNode || !heading || !remark) return null;
  const zones = timeNode.childNodes.filter(child => child.tagName === 'small');
  if (zones.length > 1) return null;
  return {
    time: timeNode.childNodes.filter(child => child.tagName !== 'small').map(text).join(''),
    title: text(heading), detail: text(remark), zone: zones.length ? text(zones[0]) : ''
  };
}

function rowId(event) {
  return 'ai-' + event.requestId;
}

export function inspectItinerary(content, event) {
  if (![6, 7].includes(content?.schemaVersion) || typeof content.html !== 'string' || !content.html.trim()) {
    throw new Error('일정 추가에 사용할 스키마 6/7 공유본을 확인해 주세요.');
  }
  const root = parseFragment(content.html, { sourceCodeLocationInfo: true });
  const dayClass = 'day' + (event.dayIndex + 1);
  const panels = [];
  const rows = [];
  for (const node of elements(root)) {
    if (hasClass(node, dayClass)) panels.push(node);
    if (attribute(node, 'data-row-id') === rowId(event)) rows.push(node);
  }
  const [panel] = panels;
  const closingTag = panel?.sourceCodeLocation?.endTag;
  const names = panel && classes(panel);
  if (panels.length !== 1 || !root.childNodes.includes(panel) || panel.tagName !== 'section' ||
      panel.namespaceURI !== htmlNamespace || !names.includes('panel') || !names.includes('day') ||
      names.some(name => (/^day\d+$/.test(name) && name !== dayClass) || ['prepday', 'moneyday'].includes(name)) ||
      !closingTag) {
    throw new Error(event.date + ' 일정 영역을 하나로 확인할 수 없습니다. 웹 편집기에서 해당 날짜를 확인해 주세요.');
  }
  if (rows.length) {
    const row = rows.length === 1 && panel.childNodes.includes(rows[0]) ? readRow(rows[0]) : null;
    const exact = row && ['time', 'title', 'detail', 'zone'].every(key => row[key] === event[key]);
    return { state: exact ? 'exact' : 'mismatch' };
  }
  const normalize = value => value.toLowerCase().trim().replace(/\s+/g, ' ');
  const similar = panel.childNodes.some(node => {
    const row = readRow(node);
    return row && normalize(row.title) === normalize(event.title) && normalize(row.time) === normalize(event.time);
  });
  return { state: 'missing', similar, offset: closingTag.startOffset };
}

export function renderTime(event) {
  const parts = event.range && event.time.match(/^(\d{1,2}:\d{2})(.*)$/);
  const time = parts
    ? escapeText(parts[1]) + '<span class="schedule-time-end">' + escapeText(parts[2]) + '</span>'
    : escapeText(event.time);
  const zone = event.zone ? '<small>' + escapeText(event.zone) + '</small>' : '';
  return time + zone;
}

export function renderRow(event, id, kind = 'auto') {
  const category = kind === 'auto' ? '' : ' data-schedule-kind="' + escapeText(kind) + '"';
  return '<div class="timeline-row" data-row-id="' + escapeText(id) + '"' + category + '>' +
    '<div class="time" contenteditable="false">' + renderTime(event) + '</div>' +
    '<div class="rail"><i class="dot"></i></div><article class="card"><h3>' + escapeText(event.title) +
    '</h3><div class="remark">' + escapeText(event.detail) + '</div></article></div>';
}

export function prepareItinerary(content, event) {
  const target = inspectItinerary(content, event);
  if (target.state !== 'missing') return target;
  const row = renderRow(event, rowId(event));
  const patched = {
    ...content, html: content.html.slice(0, target.offset) + row + content.html.slice(target.offset)
  };
  if (inspectItinerary(patched, event).state !== 'exact') {
    throw new Error(event.date + ' 일정 영역에 행을 추가할 수 없습니다. 웹 편집기에서 구조를 확인해 주세요.');
  }
  return { state: 'missing', similar: target.similar, content: patched };
}
