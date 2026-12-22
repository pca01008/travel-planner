export function requireValue(condition, message) {
  if (!condition) throw new Error(message);
}

export function validDate(date) {
  if (!/^\d{4}-\d\d-\d\d$/.test(date) || date.startsWith('0000-')) return false;
  const instant = new Date(date + 'T00:00:00Z');
  return Number.isFinite(instant.getTime()) && instant.toISOString().startsWith(date + 'T');
}

export function validateIds(items) {
  const seen = new Set();
  for (const {id} of items) {
    requireValue(typeof id === 'string' && /^[a-zA-Z0-9_-]{1,96}$/.test(id) && !seen.has(id),
      '항목 ID가 없거나 중복 또는 손상되었습니다. 웹 편집기에서 확인해 주세요.');
    seen.add(id);
  }
}

export function target(items, command) {
  const adding = command.action === 'add';
  const id = adding ? command.area + '-' + command['request-id'] : command.id;
  const index = items.findIndex(item => item.id === id);
  requireValue(adding ? index < 0 : index >= 0, adding ? '이미 존재하는 요청 ID입니다.' : '대상 ID를 찾을 수 없습니다.');
  return {id, index, item: items[index]};
}

// Compute against the destination after removing the original, including downward moves.
export function anchorIndex(items, command) {
  const index = items.findIndex(item => item.id === (command.before ?? command.after));
  requireValue(index >= 0, '이동 기준 ID를 대상 목록에서 찾을 수 없습니다.');
  return index + (command.after ? 1 : 0);
}

export function reorder(items, from, to, replacement) {
  const next = items.slice();
  if (from >= 0) next.splice(from, 1);
  if (replacement) next.splice(to, 0, replacement);
  return next;
}
