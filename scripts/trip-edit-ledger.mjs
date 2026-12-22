import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import {anchorIndex, reorder, requireValue, target, validDate, validateIds} from './trip-edit-items.mjs';

// Load only the local pure factories. Published documents are data, never executable code.
function factory(file, name) {
  const src = readFileSync(new URL('../src/app/' + file + '.js', import.meta.url), 'utf8');
  return vm.runInNewContext(src + '\n' + name, {}, {filename: file + '.js'});
}
const currencyPolicy = factory('currency', 'createCurrencyPolicy');
const ledgerDomain = factory('ledger-domain', 'createLedgerDomain');
const icons = ['✈️','🏨','🍽️','☕','🚗','🚕','⛽','🅿️','🎟️','🎭','🏞️','🛍️','💆','🍸','🎁','💊','📱','💵','📦','🗑️'];

// JSONB may preserve trailing zeroes. Use a numeric view only for validation and calculations.
function numeric(value, api) {
  if (!JSON.isRawJSON(value)) return value;
  const raw = value.rawJSON;
  const number = Number(raw);
  requireValue(Number.isFinite(number), '저장된 숫자를 확인해 주세요.');
  const a = api.decimalParts(raw), b = api.decimalParts(number);
  requireValue(a.n * b.d === b.n * a.d, '저장된 금액의 정밀도를 확인해 주세요.');
  return number;
}

export function ledgerState(content, settings) {
  const policy = currencyPolicy({schemaVersion: settings.schemaVersion, ledger: {currencies: settings.currencies}});
  policy.assertCurrencyPair(content);
  const api = ledgerDomain({...policy, safeDataId: id => id, hashText: () => '', findCategoryId: id => id});
  const {categories, expenses} = content;
  requireValue(Array.isArray(categories) && Array.isArray(expenses), '가계부 데이터를 확인해 주세요.');
  validateIds(categories);
  validateIds(expenses);
  const categoryIds = new Set(categories.map(c => c.id));
  requireValue(['misc','deleted'].every(id => categories.some(c => c.id === id && c.system)) &&
    categories.every(c => typeof c.name === 'string' && c.name.trim()), '기본 카테고리를 확인해 주세요.');
  const rate = api.parseLedgerRate(numeric(content.exchangeRate, api));
  for (const expense of expenses) {
    requireValue(categoryIds.has(expense.categoryId) && typeof expense.name === 'string' && expense.name.trim() &&
      (expense.date === '' || validDate(expense.date)), '저장된 지출의 날짜, 항목, 카테고리를 확인해 주세요.');
    const view = {...expense};
    for (const key of ['amountKrw', 'amountUsd', 'appliedExchangeRate']) view[key] = numeric(view[key], api);
    api.normalizeExpense(view, 0, categories, rate, settings.schemaVersion);
  }
  const items = expenses.map(({id, date, name, categoryId, ...money}, i) =>
    ({id, date, name, categoryId, ...api.expenseMoney(money), position: i + 1}));
  return {items, categories: categories.map(({id, name, icon, system}) => ({id, name, icon, system})),
    rate, currencies: policy.CURRENCY_CODES, api};
}

function editCategory(content, command) {
  const {categories, expenses} = content;
  const {id, index, item: old} = target(categories, command);
  requireValue(!old?.system, '기본 카테고리는 변경할 수 없습니다.');
  if (command.action === 'delete') {
    let affected = 0;
    const next = expenses.map(entry => {
      if (entry.categoryId !== id) return entry;
      affected++;
      return {...entry, categoryId: 'deleted'};
    });
    return {content: {...content, categories: categories.filter(c => c.id !== id), expenses: next},
      before: old, affected, reassignedTo: 'deleted'};
  }
  const icon = command.icon ?? old?.icon ?? '📦';
  requireValue(icons.includes(icon), '웹 편집기에서 지원하는 아이콘을 선택해 주세요.');
  const item = {...old, id, name: command.name ?? old?.name, icon, system: false};
  const to = old ? index : categories.findIndex(c => c.id === 'deleted');
  return {content: {...content, categories: reorder(categories, index, to, item)}, before: old, after: item};
}

export function editLedger(content, command, settings) {
  const {api, categories, items, rate, currencies} = ledgerState(content, settings);
  if (command.area === 'rate') {
    const value = api.parseLedgerRate(command.value);
    return {content: value === rate ? content : {...content, exchangeRate: value},
      before: {rate}, after: {rate: value}, currencies};
  }
  if (command.area === 'category') return editCategory(content, command);

  const {expenses} = content;
  const {id, index, item: old} = target(expenses, command);
  const categoryId = command.category ?? old?.categoryId;
  requireValue(categories.some(c => c.id === categoryId) && (!command.category || categoryId !== 'deleted'),
    '사용할 카테고리 ID를 확인해 주세요.');
  let updated = command.action === 'move' ? old : {...old, id, categoryId, name: command.name ?? old?.name,
    date: command.undated ? '' : command.date ?? old?.date};
  if (command.base || command.quote) {
    const result = api.calculateExpenseInput({krw: command.base || '', usd: command.quote || ''}, rate);
    requireValue(result.money, Object.values(result.errors).join(' '));
    updated = {...updated, ...result.money};
  }
  const to = command.action === 'move' ? anchorIndex(expenses.filter(e => e.id !== id), command)
    : old ? index : expenses.length;
  const next = {...content, expenses: reorder(expenses, index, to, command.action === 'delete' ? null : updated)};
  const after = ledgerState(next, settings).items.find(i => i.id === id);
  return {content: next, before: items[index], after, currencies};
}
