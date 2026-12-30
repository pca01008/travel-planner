import assert from 'node:assert/strict';
import test from 'node:test';
import { readFile } from 'node:fs/promises';
import { parseFragment } from 'parse5';
import { loadFactory } from './helpers/factories.mjs';

const currency = loadFactory('currency', {schemaVersion:6});
const api = loadFactory('ledger', {...currency,safeDataId:(id,fallback)=>id||fallback,hashText:()=> 'hash',findCategoryId:id=>id});
const plain = value => JSON.parse(JSON.stringify(value));

test('ledger decimal validation rejects precision, malformed commas, nonpositive and unsafe money', () => {
  assert.equal(api.parseLedgerInput(' 14,000 ', 'krw'), 14000);
  assert.equal(api.parseLedgerInput('10.01', 'usd'), 10.01);
  for (const value of ['', ' ', '0', '-1', '1e3', 'Infinity', 'NaN', '1,00', '1.', '원10', '9007199254740992'])
    assert.throws(() => api.parseLedgerInput(value, 'krw'), undefined, value);
  assert.throws(() => api.parseLedgerInput('1.1', 'krw'), /원 단위/);
  assert.throws(() => api.parseLedgerInput('1.001', 'usd'), /둘째 자리/);
  assert.throws(() => api.parseLedgerInput('90071992547409.91', 'usd'), /범위/);
});

test('exchange rates reject numeric round-trip precision loss without restricting exact fractions', () => {
  for (const raw of ['', ' ', '0', '-1', 'bad', '1,45', 'Infinity', '1e3', '1450.1234567890123456789', '9007199254740993', '0.'+'0'.repeat(324)+'1', '1'.repeat(401)])
    assert.throws(() => api.parseLedgerRate(raw), undefined, raw);
  for (const [raw, expected] of [[' 1,450.125 ', 1450.125], ['1450.0000000000000000', 1450], ['0001450.1250', 1450.125], ['0.0000001', .0000001], ['9007199254740991', Number.MAX_SAFE_INTEGER]])
    assert.equal(api.parseLedgerRate(raw), expected, raw);
});

test('ledger exact half-up conversions, zero calculated cents and rate errors', () => {
  assert.equal(api.convertLedgerAmount(14000, 'krw', 1400), 10);
  assert.equal(api.convertLedgerAmount(10, 'usd', 1400), 14000);
  assert.equal(api.convertLedgerAmount(.01, 'usd', 1350), 14);
  assert.equal(api.convertLedgerAmount(1, 'krw', 1400), 0);
  assert.equal(api.convertLedgerAmount(1, 'usd', 1.005), 1);
  for (const rate of [0, -1, Infinity, NaN]) assert.throws(() => api.convertLedgerAmount(10, 'usd', rate));
  assert.throws(() => api.convertLedgerAmount(Number.MAX_SAFE_INTEGER, 'usd', 1400));
});

test('input source is explicit, base-only leaves quote blank, both ignore global rate, original edit keeps its rate', () => {
  const form = api.emptyExpenseInput(); form.krw = '14000'; form.krwAuto = false;
  assert.deepEqual(plain(api.calculateExpenseInput(form,NaN).money), {amountKrw:14000,amountUsd:null,amountSource:'krw',appliedExchangeRate:null});
  form.usd = '10';
  assert.deepEqual(plain(api.calculateExpenseInput(form,NaN).money), {amountKrw:14000,amountUsd:10,amountSource:'both',appliedExchangeRate:null});
  form.krw = '';
  assert.deepEqual(plain(api.calculateExpenseInput(form,1500).money), {amountKrw:15000,amountUsd:10,amountSource:'usd',appliedExchangeRate:1500});
  form.usd = ''; assert.equal(api.calculateExpenseInput(form,1500).empty,true);
  form.original = {amountKrw:1.49,amountUsd:0,amountSource:'krw',appliedExchangeRate:1350};
  assert.deepEqual(plain(api.calculateExpenseInput(form,1500).money),form.original);
  form.original = {amountKrw:15000,amountUsd:null,amountSource:'krw',appliedExchangeRate:null};
  assert.deepEqual(plain(api.calculateExpenseInput(form,1500).money),form.original);
  form.touched=true; form.krw='1.49'; assert.equal(api.calculateExpenseInput(form,1500).money,undefined);
});

test('legacy migration preserves original precision and is deterministic and idempotent', () => {
  const old=[{id:'a',amount:1.49,currency:'KRW'},{id:'b',amount:.01,currency:'USD'}];
  const converted=plain(api.normalizeExpenses(old,[],1350,5));
  assert.equal(converted[0].amountKrw,1.49);assert.equal(converted[0].amountUsd,0);
  assert.equal(converted[1].amountKrw,14);assert.equal(converted[1].amountUsd,.01);
  assert.deepEqual(plain(api.normalizeExpenses(old,[],1350,5)),converted);
  assert.deepEqual(plain(api.normalizeExpenses(converted,[],1500,6)),converted);
  assert.equal(api.sumLedgerAmounts([{amountUsd:.1},{amountUsd:null},{amountUsd:.2}],'amountUsd'),.3);
  assert.equal(api.formatLedgerSum([{amountKrw:9007199254740991},{amountKrw:9007199254740991}],'krw'),'₩18,014,398,509,481,982');
  assert.equal(api.formatLedgerSum([{amountUsd:.1},{amountUsd:null},{amountUsd:.2}],'usd'),'$0.30');
  assert.equal(api.formatLedgerSum([{amountKrw:15000,amountUsd:null}],'usd'),'$0.00');
});

test('ledger totals classify krw entries as base-only and usd/both entries as quote-paid', () => {
  assert.deepEqual(plain(api.summarizeLedgerTotals([])), {
    totalBase: '₩0', baseOnlyBase: '₩0', quotePaidQuote: '$0.00', quotePaidBase: '₩0', hasBaseOnly: false, hasQuotePaid: false
  });
  const krwOnly = { amountKrw: 2000000, amountUsd: null, amountSource: 'krw', appliedExchangeRate: null };
  const legacyKrw = { amountKrw: 10000, amountUsd: 7.54, amountSource: 'krw', appliedExchangeRate: 1325.5 };
  const usdAuto = { amountKrw: 145000, amountUsd: 100, amountSource: 'usd', appliedExchangeRate: 1450 };
  const manualBoth = { amountKrw: 296000, amountUsd: 200, amountSource: 'both', appliedExchangeRate: null };
  assert.equal(api.isQuotePaidExpense(krwOnly), false);
  assert.equal(api.isQuotePaidExpense(legacyKrw), false);
  assert.equal(api.isQuotePaidExpense(usdAuto), true);
  assert.equal(api.isQuotePaidExpense(manualBoth), true);
  assert.deepEqual(plain(api.summarizeLedgerTotals([krwOnly, legacyKrw])), {
    totalBase: '₩2,010,000', baseOnlyBase: '₩2,010,000', quotePaidQuote: '$0.00', quotePaidBase: '₩0', hasBaseOnly: true, hasQuotePaid: false
  });
  assert.deepEqual(plain(api.summarizeLedgerTotals([usdAuto, manualBoth])), {
    totalBase: '₩441,000', baseOnlyBase: '₩0', quotePaidQuote: '$300.00', quotePaidBase: '₩441,000', hasBaseOnly: false, hasQuotePaid: true
  });
  assert.deepEqual(plain(api.summarizeLedgerTotals([krwOnly, legacyKrw, usdAuto, manualBoth])), {
    totalBase: '₩2,451,000', baseOnlyBase: '₩2,010,000', quotePaidQuote: '$300.00', quotePaidBase: '₩441,000', hasBaseOnly: true, hasQuotePaid: true
  });
});

test('date normalization preserves blank and valid dates and clears invalid values',()=>{
  const dates=['',null,'bad','2027-02-29','2027-04-31','2027-13-01','0000-01-01','2028-02-29','0001-01-01'];
  const expenses=api.normalizeExpenses(dates.map(date=>({date,amount:10,currency:'USD'})),[],1400,5);
  assert.deepEqual(plain(expenses.map(expense=>expense.date)),['','','','','','','','2028-02-29','0001-01-01']);
});

test('expense ID repair reserves existing and future IDs and is idempotent',()=>{
  const ids=['x','x-duplicate-2','x','expense-duplicate-2','expense-duplicate-2-1','x'];
  const expenses=plain(api.normalizeExpenses(ids.map(id=>({id,amount:10,currency:'USD'})),[],1400,5));
  assert.deepEqual(expenses.map(expense=>expense.id),['x','x-duplicate-2','expense-duplicate-2-2','expense-duplicate-2','expense-duplicate-2-1','expense-duplicate-5']);
  assert.deepEqual(plain(api.normalizeExpenses(expenses,[],1600,6)),expenses);
});

test('schema 6 preserves base-only and legacy KRW auto entries while rejecting damaged money', () => {
  const valid={amountKrw:14000,amountUsd:10,amountSource:'usd',appliedExchangeRate:1400};
  const krwOnly={amountKrw:15000,amountUsd:null,amountSource:'krw',appliedExchangeRate:null};
  const legacyKrwAuto={amountKrw:14000,amountUsd:10,amountSource:'krw',appliedExchangeRate:1400};
  assert.deepEqual(plain(api.normalizeExpenses([krwOnly,legacyKrwAuto],[],1500,6).map(api.expenseMoney)),[krwOnly,legacyKrwAuto]);
  for(const patch of [
    {amountKrw:null},
    {amountUsd:null},
    {amountUsd:0},
    {amountSource:'invalid'},
    {appliedExchangeRate:null},
    {amountKrw:1.5},
    {amountKrw:15000},
    {amountSource:'both'},
    {amountSource:'both',amountUsd:null,appliedExchangeRate:null},
    {amountSource:'both',appliedExchangeRate:null,amountUsd:1.001},
    {amountSource:'krw',amountUsd:null,appliedExchangeRate:1400},
    {amountSource:'krw',amountUsd:undefined,appliedExchangeRate:null},
    {amountSource:'krw',amountKrw:0,amountUsd:null,appliedExchangeRate:null},
    {amountSource:'krw',amountUsd:11,appliedExchangeRate:1400},
    {amountSource:'krw',amountUsd:10,appliedExchangeRate:null}
  ])
    assert.throws(()=>api.normalizeExpenses([{...valid,...patch}],[],1400,6),undefined,JSON.stringify(patch));
  assert.throws(()=>api.normalizeExpenses([{amount:10,currency:'USD'}],[],1400,6));
  assert.throws(()=>api.normalizeExpenses({},[],1400,6));
});

test('server incremental migration matches installed RPC and checks schema under the row lock', async () => {
  const setup=await readFile(new URL('../supabase_setup.sql',import.meta.url),'utf8');
  const migration=await readFile(new URL('../migrations/20261216_version_metadata.sql',import.meta.url),'utf8');
  const legacyMigration=await readFile(new URL('../migrations/20261024_ledger_schema_guard.sql',import.meta.url),'utf8');
  const body=source=>source.replaceAll('\r\n','\n').match(/function public.save_trip_document\([\s\S]*?\n\$\$;/)[0];
  assert.equal(body(migration),body(setup));
  assert.match(body(legacyMigration),/for update;[\s\S]*incoming_schema_version < stored_schema_version[\s\S]*insert into public.trip_document_versions/);
  assert.match(body(setup),/for update;[\s\S]*incoming_schema_version < stored_schema_version[\s\S]*insert into public.trip_document_versions/);
  assert.match(body(setup),/is_trip_editor/);assert.match(body(setup),/p_expected_revision <> current_revision/);
});

function ledgerFixture() {
  const nodes = new Map();
  const makeNode = id => {
    const listeners = new Map();
    return {
      id, value: '', textContent: '', innerHTML: '', hidden: true, disabled: false,
      classList: { toggle(){}, add(){}, remove(){} },
      setAttribute(){}, focus(){}, click(){ this.onclick?.(); },
      querySelector: () => null, querySelectorAll: () => [],
      addEventListener(type, fn){ listeners.set(type, fn); },
      trigger(type, event = {}){ listeners.get(type)?.(event); }
    };
  };
  const $ = selector => {
    const key = selector.replace(/^#/, '');
    if (!nodes.has(key)) nodes.set(key, makeNode(key));
    return nodes.get(key);
  };
  const fixture = { pendingRemoteState: null, nextChoice: 'cancel', mutations: 0 };
  const choices = [], statuses = [];
  const docListeners = new Map();
  const controller = loadFactory('ledgerController', {
    $, CURRENCY_CODES: { base: 'KRW', quote: 'USD' }, DEFAULT_BUDGET_KRW: 0,
    DEFAULT_CATEGORIES: [
      { id: 'food', name: '식비', icon: '🍽️', system: false },
      { id: 'misc', name: '기타', icon: '📦', system: true },
      { id: 'deleted', name: '삭제된 카테고리', icon: '🗑️', system: true }
    ],
    DEFAULT_EXCHANGE_RATE: 1300, DELETED_CATEGORY_ID: 'deleted', EXPORT_BASE_NAME: 'TEST',
    ICON_CANDIDATES: ['🍽️', '☕', '📦'], LEDGER_CURRENCIES: currency.LEDGER_CURRENCIES,
    calculateExpenseInput: api.calculateExpenseInput, clone: structuredClone,
    currencyLabel: currency.currencyLabel, decorateButtonIcons: () => {},
    documentAdapter: { migrationNotice: () => '' },
    documentSession: { snapshot: () => ({ pendingDraft: false, pendingRemoteState: fixture.pendingRemoteState, lastSavedState: fixture.baseline }) },
    emptyExpenseInput: api.emptyExpenseInput, escapeHtml: value => String(value ?? '')
      .replaceAll('&','&amp;').replaceAll('"','&quot;').replaceAll('<','&lt;').replaceAll('>','&gt;'),
    finishMutation: () => { fixture.mutations++; },
    formatKrw: value => '₩' + value, formatUsd: value => '$' + value,
    isOperationBusy: () => false, isQuotePaidExpense: api.isQuotePaidExpense, parseLedgerRate: api.parseLedgerRate,
    requireEditor: async (_purpose, fn) => { fixture.beforeAction?.(); return fn?.(); }, resetInactivityTimer: () => {},
    setFieldError: () => {}, setStatus: msg => statuses.push(msg),
    showChoice: async opts => { choices.push(opts); fixture.duringChoice?.(); return fixture.nextChoice; },
    showDialog: el => { el.hidden = false; }, summarizeLedgerTotals: api.summarizeLedgerTotals, todayLocal: () => '2027-01-21',
    uid: p => p + '-1', updateDirtyState: () => {}
  }, {
    queueMicrotask, CSS: { escape: String },
    document: {
      querySelector: () => null, getElementById: () => null,
      addEventListener(type, fn){ docListeners.set(type, fn); }
    }
  });
  controller.bindLedgerControls();
  return Object.assign(fixture, { controller, $, choices, statuses });
}

const meal = {id:'meal',name:'lunch',date:'',categoryId:'food',amountSource:'krw',amountKrw:1000,amountUsd:null,appliedExchangeRate:null};

function ledgerButtons(html) {
  const buttons = [];
  function visit(node) {
    if (node.tagName === 'button') buttons.push(Object.fromEntries(node.attrs.map(attr => [attr.name, attr.value])));
    node.childNodes?.forEach(visit);
  }
  visit(parseFragment(html));
  return buttons;
}

test('expense and category actions expose their escaped target names', () => {
  const { controller, $ } = ledgerFixture();
  const state = controller.readLedgerState();
  const category = 'Cafe "A" & B';
  const expense = 'Coffee <A> "iced"';
  state.categories[0].name = category;
  state.expenses = [{ ...meal, name: expense }];
  controller.restoreLedgerState(state);
  controller.renderLedger();
  for (const [selector, name, actions] of [
    ['#expenses', expense, ['edit-expense','remove-expense']],
    ['#settingsCategoryList', category, ['category-edit','category-delete']]
  ]) {
    const buttons = ledgerButtons($(selector).innerHTML);
    const names = actions.map(action => buttons.find(button => 'data-'+action in button)['aria-label']);
    assert.deepEqual(names, [name+' 수정',name+' 삭제']);
  }
});

test('ledger rendering preserves category order, shares and movement boundaries', () => {
  const { controller, $ } = ledgerFixture();
  const state = controller.readLedgerState();
  state.expenses = [
    { ...meal, id:'misc-payment', categoryId:'misc', amountKrw:2000 },
    meal, { ...meal, id:'snack', amountKrw:1000, amountSource:'both', amountUsd:1 }
  ];
  controller.restoreLedgerState(state);
  controller.renderLedger();
  const summary = $('#categorySummary').innerHTML;
  assert.match(summary, /식비.*2건 · 50%.*₩2,000.*달러 \$1.00 포함.*기타.*1건 · 50%.*₩2,000/);
  assert.doesNotMatch(summary, /삭제된 카테고리/);
  const moves = ledgerButtons($('#expenses').innerHTML).filter(button => button['data-move-expense']);
  assert.deepEqual(moves.map(button => [button['data-move-expense'], button['data-move-direction'], 'disabled' in button]), [
    ['misc-payment','-1',true], ['misc-payment','1',false], ['meal','-1',false],
    ['meal','1',false], ['snack','-1',false], ['snack','1',true]
  ]);
  assert.deepEqual(controller.readLedgerState(), state);
  controller.restoreLedgerState({ ...state, expenses: [{ ...meal, amountKrw:0, amountSource:'usd', amountUsd:0.01 }] });
  controller.renderLedger();
  assert.match($('#categorySummary').innerHTML, /1건 · 0%/);
  assert.ok(ledgerButtons($('#expenses').innerHTML).filter(button => button['data-move-expense']).every(button => 'disabled' in button));
});

test('expense deletion rechecks the selected row after confirmation and authentication', async () => {
  const changed = { ...meal, amountKrw: 2000 };
  for (const [live, pending, allowed] of [
    [[changed], null, false], [[], null, false], [[meal], [changed], false], [[meal], [], false],
    [[meal], [meal, { ...meal, id:'other' }], true]
  ]) {
    const fixture = ledgerFixture();
    const { controller } = fixture;
    fixture.baseline = { ...controller.readLedgerState(), expenses: [meal] };
    controller.restoreLedgerState(fixture.baseline);
    fixture.nextChoice = 'delete';
    fixture.beforeAction = () => {
      controller.restoreLedgerState({ ...fixture.baseline, expenses: live });
      if (pending) fixture.pendingRemoteState = { state: { expenses: pending } };
    };
    await controller.deleteExpense(meal.id);
    assert.deepEqual(controller.readLedgerState().expenses, allowed ? [] : live);
    assert.equal(fixture.mutations, Number(allowed));
    if (!allowed) assert.match(fixture.statuses.at(-1), /변경/);
  }
});

test('unrelated pending changes do not block deleting a private expense or editing it again', async () => {
  for (const shared of [[], [meal]]) {
    const fixture = ledgerFixture();
    const { controller, $ } = fixture;
    fixture.baseline = { ...controller.readLedgerState(), expenses: shared };
    fixture.pendingRemoteState = { state: { expenses: [...shared, { ...meal, id: 'other' }] } };
    controller.restoreLedgerState({ ...fixture.baseline, expenses: [{ ...meal, name: 'draft' }] });
    controller.openExpenseDialog(meal.id);
    $('#expenseEditName').value = 'dinner';
    await controller.saveExpenseChanges();
    assert.equal(controller.readLedgerState().expenses[0].name, 'dinner');
    fixture.nextChoice = 'delete';
    await controller.deleteExpense(meal.id);
    assert.deepEqual(controller.readLedgerState().expenses, []);
    assert.equal(fixture.mutations, 2);
  }
});

test('stale expense and category messages remain accessible in the active dialog', async () => {
  const fixture = ledgerFixture();
  const { controller, $ } = fixture;
  const state = { ...controller.readLedgerState(), expenses: [meal] };
  controller.restoreLedgerState(state);
  controller.openExpenseDialog(meal.id);
  $('#expenseEditName').value = 'draft';
  controller.restoreLedgerState({ ...state, expenses: [{ ...meal, name:'remote' }] });
  await controller.saveExpenseChanges();
  assert.equal($('#expenseDialog').hidden, false);
  assert.equal($('#expenseEditName').value, 'draft');
  assert.equal($('#expenseConflict').hidden, false);
  assert.match($('#expenseConflict').textContent, /변경/);
  controller.openExpenseDialog(meal.id);
  assert.equal($('#expenseConflict').hidden, true);
  $('#expenseEditCancel').click();
  controller.openLedgerSettings();
  fixture.nextChoice = 'delete';
  fixture.beforeAction = () => controller.restoreLedgerState({ ...state, expenses: [] });
  await controller.deleteCategory('food');
  assert.equal($('#categoryConflict').hidden, false);
  assert.match($('#categoryConflict').textContent, /변경/);
  controller.openLedgerSettings();
  assert.equal($('#categoryConflict').hidden, true);
  assert.equal(fixture.mutations, 0);
});

test('category deletion confirms the affected expenses even when the count is unchanged', async () => {
  const newMeal = { ...meal, id: 'second' };
  const other = { ...meal, id: 'taxi', categoryId: 'misc' };
  for (const [live, pending, allowed] of [
    [[newMeal], null, false], [[meal, newMeal], null, false],
    [[meal], [newMeal], false], [[meal], [], false],
    [[meal, other], [other, meal], true], [[meal, newMeal], [meal, other], true]
  ]) {
    const fixture = ledgerFixture();
    const { controller } = fixture;
    fixture.baseline = { ...controller.readLedgerState(), expenses: [meal] };
    const initial = allowed ? live : [meal];
    controller.restoreLedgerState({ ...fixture.baseline, expenses: initial });
    fixture.nextChoice = 'delete';
    fixture.beforeAction = () => {
      controller.restoreLedgerState({ ...fixture.baseline, expenses: live });
      if (pending) fixture.pendingRemoteState = { state: { ...fixture.baseline, expenses: pending } };
    };
    await controller.deleteCategory('food');
    const state = controller.readLedgerState();
    assert.equal(state.categories.some(category => category.id === 'food'), !allowed);
    assert.deepEqual(state.expenses, live.map(item => allowed && item.categoryId === 'food'
      ? { ...item, categoryId: 'deleted' } : item));
    assert.equal(fixture.mutations, Number(allowed));
    if (!allowed) assert.match(fixture.statuses.at(-1), /변경/);
  }
});

test('retyping the opening rate never undoes a shared change or creates a draft', async () => {
  for (const pending of [false, true]) {
    const fixture = ledgerFixture();
    const { controller, $ } = fixture;
    controller.openLedgerSettings();
    const input = $('#settingsExchangeRate');
    input.value = '1234';
    input.trigger('input');
    const state = { ...controller.readLedgerState(), exchangeRate: 1500 };
    if (pending) fixture.pendingRemoteState = { state };
    else controller.restoreLedgerState(state);
    controller.renderLedger();
    input.value = '1,300';
    input.trigger('input');
    assert.equal(await controller.updateExchangeRate(), true);
    assert.equal(controller.readLedgerState().exchangeRate, pending ? 1300 : 1500);
    assert.equal(fixture.choices.length, 0);
    assert.equal(fixture.mutations, 0);
  }
});

test('editing a refreshed rate uses the value that was visible when typing began', async () => {
  const fixture = ledgerFixture();
  const { controller, $ } = fixture;
  controller.openLedgerSettings();
  controller.restoreLedgerState({ ...controller.readLedgerState(), exchangeRate: 1500 });
  controller.renderLedger();
  const input = $('#settingsExchangeRate');
  assert.equal(input.value, '1500');
  input.value = '1400';
  input.trigger('input');
  assert.equal(await controller.updateExchangeRate(), true);
  assert.equal(controller.readLedgerState().exchangeRate, 1400);
  assert.equal(fixture.choices.length, 0);
});

test('an overwrite cannot confirm a newer rate that arrived during the prompt', async () => {
  const fixture = ledgerFixture();
  const { controller, $ } = fixture;
  controller.openLedgerSettings();
  $('#settingsExchangeRate').value = '1400';
  $('#settingsExchangeRate').trigger('input');
  fixture.pendingRemoteState = { state: { exchangeRate: 1500 } };
  fixture.nextChoice = 'overwrite';
  fixture.duringChoice = () => { fixture.pendingRemoteState = { state: { exchangeRate: 1600 } }; };
  assert.equal(await controller.updateExchangeRate(), false);
  assert.equal(fixture.mutations, 0);
  assert.equal($('#settingsExchangeRate').value, '1400');
  assert.equal(await controller.updateExchangeRate(), true);
  assert.match(fixture.choices.at(-1).message, /1600/);
  assert.equal(controller.readLedgerState().exchangeRate, 1400);
});

test('a pending change elsewhere leaves a private category editable', async () => {
  const fixture = ledgerFixture();
  const { controller, $ } = fixture;
  fixture.baseline = controller.readLedgerState();
  fixture.pendingRemoteState = { state: { ...fixture.baseline, exchangeRate: 1400 } };
  controller.openCategoryDialog();
  $('#categoryName').value = 'new';
  await controller.saveCategory();
  controller.openCategoryDialog('category-1');
  $('#categoryName').value = 'renamed';
  await controller.saveCategory();
  assert.equal(controller.readLedgerState().categories.find(c => c.id === 'category-1').name, 'renamed');
  assert.equal(fixture.choices.length, 0);
});

test('category overwrite only authorizes the category version that was shown', async () => {
  for (const change of ['rename', 'delete', 'refresh', 'other']) {
    const fixture = ledgerFixture();
    const { controller, $ } = fixture;
    controller.openCategoryDialog('food');
    $('#categoryName').value = 'draft';
    const state = controller.readLedgerState();
    const renamed = name => ({...state, categories: state.categories.map(c => c.id === 'food' ? {...c, name} : c)});
    if (change === 'refresh') controller.restoreLedgerState(renamed('first'));
    else fixture.pendingRemoteState = { state: renamed('first') };
    fixture.nextChoice = 'overwrite';
    fixture.duringChoice = () => {
      if (change === 'refresh') controller.restoreLedgerState(renamed('second'));
      if (change === 'rename') fixture.pendingRemoteState = { state: renamed('second') };
      if (change === 'delete') fixture.pendingRemoteState = { state: { categories: [] } };
      if (change === 'other') fixture.pendingRemoteState = { state: { ...renamed('first'), exchangeRate: 999 } };
    };
    await controller.saveCategory();
    assert.match(fixture.choices[0].message, /first/);
    assert.equal(fixture.mutations, Number(change === 'other'), change);
    assert.equal($('#categoryDialog').hidden, change === 'other');
    assert.equal($('#categoryName').value, 'draft');
    assert.equal(controller.readLedgerState().categories[0].name,
      change === 'other' ? 'draft' : change === 'refresh' ? 'second' : state.categories[0].name);
  }
});

test('ledger settings and category dialogs detect concurrent remote changes while allowing unrelated edits', async () => {
  const fixture = ledgerFixture();
  const { controller, $, choices, statuses } = fixture;

  // 1. Exchange rate conflict: A opens at 1300, types 1400; B delivers 1500.
  controller.openLedgerSettings();
  $('#settingsExchangeRate').value = '1400';
  $('#settingsExchangeRate').trigger('input');
  controller.restoreLedgerState({ ...controller.readLedgerState(), exchangeRate: 1500 });
  controller.renderLedger();
  assert.equal($('#settingsExchangeRate').value, '1400');

  fixture.nextChoice = 'cancel';
  assert.equal(await controller.updateExchangeRate(), false);
  assert.equal(choices.length, 1);
  assert.match(choices[0].message, /1500/);
  assert.match(choices[0].message, /1400/);
  assert.equal(controller.readLedgerState().exchangeRate, 1500);
  assert.equal(fixture.mutations, 0);

  fixture.nextChoice = 'remote';
  assert.equal(await controller.updateExchangeRate(), true);
  assert.equal(controller.readLedgerState().exchangeRate, 1500);
  assert.equal($('#settingsExchangeRate').value, '1500');
  assert.equal(fixture.mutations, 0);

  // A private expense delays the incoming revision. Only adopt the chosen rate.
  const fixed={id:'existing',name:'meal',date:'',categoryId:'food',amountSource:'usd',amountUsd:10,amountKrw:14500,appliedExchangeRate:1450};
  controller.restoreLedgerState({...controller.readLedgerState(),exchangeRate:1450,expenses:[fixed]});
  controller.openLedgerSettings();
  $('#settingsExchangeRate').value='1600';
  $('#settingsExchangeRate').trigger('input');
  fixture.pendingRemoteState={row:{revision:11},state:{exchangeRate:1500,exchangeRateUpdated:'2027-01-22T00:00:00Z'}};
  fixture.nextChoice='cancel';
  assert.equal(await controller.updateExchangeRate(),false);
  assert.equal(controller.readLedgerState().exchangeRate,1450);
  fixture.nextChoice='remote';
  assert.equal(await controller.updateExchangeRate(),true);
  const adopted=controller.readLedgerState();
  assert.equal(adopted.exchangeRate,1500);
  assert.equal(adopted.exchangeRateUpdated,fixture.pendingRemoteState.state.exchangeRateUpdated);
  assert.deepEqual(adopted.expenses,[fixed]);
  assert.equal(api.calculateExpenseInput({...api.emptyExpenseInput(),usd:'10'},adopted.exchangeRate).money.amountKrw,15000);
  assert.equal(fixture.mutations,1);

  // Dirty-tab pendingRemoteState rate conflict with overwrite choice.
  controller.openLedgerSettings();
  $('#settingsExchangeRate').value = '1420';
  $('#settingsExchangeRate').trigger('input');
  fixture.pendingRemoteState = { state: { exchangeRate: 1550, categories: controller.readLedgerState().categories } };
  fixture.nextChoice = 'overwrite';
  assert.equal(await controller.updateExchangeRate(), true);
  assert.equal(controller.readLedgerState().exchangeRate, 1420);
  assert.equal(fixture.mutations, 2);
  fixture.pendingRemoteState = null;

  // Unrelated remote edit (rate stays 1420) proceeds without prompt.
  const choicesBefore = choices.length;
  controller.openLedgerSettings();
  $('#settingsExchangeRate').value = '1460';
  $('#settingsExchangeRate').trigger('input');
  controller.restoreLedgerState({ ...controller.readLedgerState(), expenses: [{ id: 'e1', name: 'remote', amountKrw: 1000, amountUsd: null, amountSource: 'krw', appliedExchangeRate: null, date: '', categoryId: 'food' }] });
  assert.equal(await controller.updateExchangeRate(), true);
  assert.equal(choices.length, choicesBefore);
  assert.equal(controller.readLedgerState().exchangeRate, 1460);

  // 2. Category rename conflict and remote deletion guard.
  controller.openCategoryDialog('food');
  $('#categoryName').value = '식사·간식';
  controller.restoreLedgerState({
    ...controller.readLedgerState(),
    categories: controller.readLedgerState().categories.map(c => c.id === 'food' ? { ...c, name: '외식' } : c)
  });
  fixture.nextChoice = 'cancel';
  await controller.saveCategory();
  assert.equal(choices.length, choicesBefore + 1);
  assert.match(choices.at(-1).message, /외식/);
  assert.match(choices.at(-1).message, /식사·간식/);
  assert.equal(controller.readLedgerState().categories.find(c => c.id === 'food').name, '외식');

  // Remote category deletion must not fall back to misc.
  controller.openCategoryDialog('food');
  $('#categoryName').value = '새 이름';
  controller.restoreLedgerState({
    ...controller.readLedgerState(),
    categories: controller.readLedgerState().categories.filter(c => c.id !== 'food')
  });
  await controller.saveCategory();
  assert.match(statuses.at(-1), /삭제되었습니다/);
  assert.equal(controller.readLedgerState().categories.find(c => c.id === 'misc').name, '기타');
});
