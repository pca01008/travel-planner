import assert from 'node:assert/strict';
import test from 'node:test';
import {mkdtemp, rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {randomUUID} from 'node:crypto';
import {createRequestAttempts} from '../scripts/trip-add-attempts.mjs';
import {createTripApi, loadTripConfiguration} from '../scripts/trip-add.mjs';
import {parseEdit} from '../scripts/trip-edit.mjs';
import {editPrep, editSchedule, htmlItems} from '../scripts/trip-edit-html.mjs';
import {editLedger} from '../scripts/trip-edit-ledger.mjs';
import {runEdit} from '../scripts/trip-edit-publish.mjs';

const us = await loadTripConfiguration(), bali = await loadTripConfiguration('bali-2027');
const id = '8b307e4a-52fb-4ec4-8a14-d1279518d1eb';
const cmd = (args, settings = us, uuid = id) =>
  parseEdit([...args.split(' '), '--trip', settings.slug, '--request-id', uuid]);
const event = (id, time) => '<div data-row-id="' + id + '" class="timeline-row"><div class="time">' +
  time + '</div><div class="rail"></div><article class="card"><h3>식사</h3><div class="remark">A<br>B</div>' +
  '<a class="reference-link">링크</a><figure class="schedule-photo"><img alt="보존"></figure></article></div>';
const label = id => '<label data-check-id="' + id + '" data-check-important="true" data-extra="1">' +
  '<input type="checkbox"><span>' + id + '</span></label>';
function fixture(settings = us) {
  return {
    schemaVersion: settings.schemaVersion, ...(settings === bali ? {currencyCodes: settings.currencies} : {}),
    html: '<section class="panel day prepday"><div class="checklist"><h3>준비</h3>' +
      ['a','b','c'].map(label).join('\n') + '</div></section>' +
      settings.dates.map((_,i) => '<section class="panel day day' + (i + 1) + '">' +
        (i ? '' : event('one','10:00') + ' \n ' + event('two','15:00')) + '</section>').join('') +
      '<section class="panel day moneyday"></section>',
    checks: [true,false,false], categories: ['misc','deleted','food'].map(id => ({id,name:id,icon:'📦',system:id !== 'food'})),
    expenses: ['e1','e2'].map(id => ({id,name:id,categoryId:'food',date:'',amountKrw:1400,amountUsd:1,
      appliedExchangeRate:1400, amountSource:'krw', extra:1})),
    exchangeRate: settings === us ? 1500 : 0.09, unknown: [JSON.rawJSON('9007199254740993'), JSON.rawJSON('1.2300')]
  };
}

for (const settings of [us,bali]) {
  const run = (content, args) => {
    const command = cmd(args, settings);
    const editor = {schedule:editSchedule, prep:editPrep}[command.area] ?? editLedger;
    const original = JSON.stringify(content);
    const out = editor(content, command, settings);
    assert.equal(JSON.stringify(content), original);
    assert.equal(JSON.stringify(out.content.unknown), '[9007199254740993,1.2300]');
    return out;
  };
  test(settings.slug + ' schedule CRUD, chronology, manual and cross-day moves preserve markup', () => {
    const base = fixture(settings);
    const added = run(base, 'schedule add --date ' + settings.dates[0] + ' --title <점심&> --detail A&B --start 12:00 --end 13:00 --kind food');
    assert.equal(added.after.position, 2);
    assert.match(added.content.html, /&lt;점심&amp;&gt;/);
    const remove = run(added.content, 'schedule delete --id ' + added.after.id);
    assert.deepEqual(remove.content, base);
    const changed = run(base, 'schedule update --id two --title 새제목 --start 8:00 --kind transit');
    assert.equal(changed.after.position, 1);
    assert.equal(changed.after.attachments.photos, 1);
    assert.ok(changed.content.html.includes('A<br>B'));
    const manual = run(changed.content, 'schedule move --id two --after one');
    assert.equal(manual.after.position, 2);
    const transfer = run(manual.content, 'schedule move --id one --to-date ' + settings.dates[1]);
    assert.equal(transfer.after.date, settings.dates[1]);
    assert.ok(transfer.content.html.includes('day2">' + event('one','10:00')));
    const late = run(transfer.content, 'schedule update --id one --start 23:30 --end 01:00 --zone KST');
    assert.match(late.content.html, /23:30<span class="schedule-time-end">~01:00<\/span><small>KST/);
    assert.equal(run(late.content, 'schedule update --id one --start 23:00').after.time,'23:00~01:00');
    assert.equal(run(late.content, 'schedule update --id one --clear-end --clear-zone').after.time,'23:30');
    assert.equal(run(late.content, 'schedule update --id one --clear-time').after.time,'미정');
    assert.equal(run(late.content, 'schedule update --id one --label 아침').after.time, '아침');
    assert.equal(transfer.content.checks, base.checks);
    assert.equal(transfer.content.expenses, base.expenses);
  });
  test(settings.slug + ' PREP keeps the flag paired with the ID through edits, toggles and reordering', () => {
    const base = fixture(settings);
    const added = run(base, 'prep add --text <여권> --due 2026-12-31');
    assert.equal(added.after.checked, false);
    assert.equal(added.after.position, 4);
    assert.deepEqual(run(added.content, 'prep delete --id ' + added.after.id).content, base);
    const changed = run(base, 'prep update --id b --text 서류&항공권 --due 2027-01-01');
    assert.equal(changed.after.important, true);
    assert.match(changed.content.html, /data-extra="1" data-check-due="2027-01-01"/);
    const checked = run(changed.content,'prep check --id c');
    assert.deepEqual(checked.content.checks,[true,true,false]);
    const unchecked = run(checked.content,'prep uncheck --id a');
    assert.deepEqual(unchecked.content.checks,[true,false,false]);
    const moved = run(unchecked.content,'prep move --id b --before c');
    assert.deepEqual(moved.content.checks,[false,true,false]);
    assert.deepEqual(htmlItems(moved.content,'prep',settings).map(i=>i.id),['b','c','a']);
    const cleared = run(moved.content,'prep update --id b --clear-due');
    assert.equal(cleared.after.due,'');
    assert.equal(cleared.content.expenses,base.expenses);
    let empty = base;
    for (const item of ['a','b','c']) empty = run(empty,'prep delete --id ' + item).content;
    assert.deepEqual(run(empty,'prep add --text 재등록').content.checks,[false]);
  });
  test(settings.slug + ' expense amounts, ordering, categories, rate and precision', () => {
    const base = fixture(settings);
    const added = run(base, 'ledger add --category food --name 택시 --quote 100 --undated');
    assert.equal(added.after.amountKrw, settings === us ? 150000 : 9);
    assert.equal(added.after.appliedExchangeRate, base.exchangeRate);
    assert.deepEqual(run(added.content, 'ledger delete --id ' + added.after.id).content,base);
    const edited = run(base,'ledger update --id e1 --name 점심 --date 2027-02-01 --category misc');
    assert.equal(edited.after.appliedExchangeRate,1400);
    assert.equal(edited.after.amountUsd,1);
    const moved = run(edited.content,'ledger move --id e1 --after e2');
    assert.equal(moved.content.expenses[1],edited.content.expenses[0]);
    const pair = run(moved.content,'ledger update --id e1 --base 4500 --quote 3');
    assert.equal(pair.after.amountSource,'both');
    assert.equal(run(pair.content,'ledger update --id e1 --base 700').after.amountUsd,null);
    const rate = run(pair.content,'rate update --value 1250.25');
    assert.equal(rate.content.expenses,pair.content.expenses);
    const cat = run(rate.content,'category add --name 쇼핑');
    const renamed = run(cat.content,'category update --id ' + cat.after.id + ' --icon ☕');
    assert.equal(renamed.after.icon,'☕');
    const removed = run(renamed.content,'category delete --id food');
    assert.equal(removed.affected,1);
    assert.deepEqual(removed.content.expenses.map(e=>e.categoryId), ['deleted','misc']);
    assert.equal(removed.content.html,base.html);
    assert.throws(()=>run(base,'category delete --id misc'));
    assert.throws(()=>run(base,'ledger update --id e1 --category invalid'));
    assert.throws(()=>run(base,'ledger update --id e1 --base 1.2'));
    assert.throws(()=>run(base,'ledger update --id e1 --quote 0'));
    assert.throws(()=>run(base,'rate update --value 0'));
  });
}

test('rejects ambiguous or malformed input and shapes before publication', () => {
  for (const args of ['prep update --id b', 'prep move --id b --before b', 'schedule delete --id a --id b',
    'prep add --text A --due 2027-02-29','schedule update --id two --start 10:00 --label a',
    'rate update --value 1 --apply','ledger update --id e1 --undated --date 2027-01-01',
    'ledger delete --name no','category move --id a --after b','prep delete --id a --server foo']) {
    assert.throws(() => cmd(args), args);
  }
  const base = fixture();
  const update = cmd('schedule update --id one --title 안녕');
  for (const html of [base.html.replace('two','one'), base.html.replace('day1"', 'day2"'),
    base.html.replace('식사','<a>식사</a>'),base.html.replace('data-row-id="one"', 'data-row-id="bad id"')]) {
    assert.throws(() => editSchedule({...base,html}, update, us));
  }
  assert.throws(()=>editSchedule(base,cmd('schedule move --id one --to-date 2027-05-10'),us));
  assert.throws(()=>editSchedule(base,cmd('schedule move --id one --to-date 2027-01-22 --after two'),us));
  assert.throws(()=>editPrep({...base,checks:[]},cmd('prep delete --id b')));
  assert.throws(()=>editLedger({...base,expenses:[...base.expenses,base.expenses[0]]},cmd('ledger delete --id e1'),us));
  assert.throws(()=>editLedger({...fixture(bali),currencyCodes:{base:'KRW',quote:'USD'}},cmd('ledger delete --id e1'),bali));
});

function backend(t, mode = '') {
  let document = {content:fixture(),revision:8};
  const versions = [], records = new Map(), receipts = new Map();
  const attempts = {
    read:async key=>records.get(key),receipt:async key=>receipts.get(key),
    record:async (key,v)=>receipts.set(key,v),release:async key=>records.delete(key),
    claim:async (key,revision,info)=>{
      if (records.has(key)) return false;
      records.set(key,{...info,revision});
      return true;
    }
  };
  const writer = {
    findEditVersion: async key=>versions.find(v=>v.summary?.requestId === key),
    readVersion: async key=>versions.find(v=>v.id===key),
    async save(content,revision,note,summary) {
      if (mode === 'conflict') throw Object.assign(new Error(), {code:'40001'});
      if (mode === 'rejected') throw Object.assign(new Error(), {code:'42501'});
      if (mode === 'timeout') throw new Error();
      assert.equal(document.revision,revision);
      document={content,revision:revision+1};
      const version = {id:40+versions.length, ...document,note,summary: mode.startsWith('old') ? null : summary};
      versions.push(version);
      if (mode.includes('lost')) throw new Error();
      return {revision:document.revision,version_id:version.id,updated_at:new Date().toISOString()};
    }
  };
  const deps = {readPublished:async()=>document, attempts, openWriter:async()=>writer};
  const run = command=>runEdit(command,us,deps);
  const ready = async args=>{
    const command = cmd(args);
    const result = await run(command);
    assert.equal(result.status,'preview');
    return {...command,apply:true,'preview-id':result.previewId};
  };
  return {run, ready, versions, records, receipts, deps, advance:()=>{document={...document,revision:document.revision+1};}};
}

test('anonymous listing and no-op never open a writer, and preview binds the revision and arguments',async t=>{
  const b=backend(t);
  const command=await b.ready('prep delete --id a');
  b.deps.openWriter=async()=>assert.fail('unexpected login');
  assert.equal((await b.run(parseEdit(['prep','list','--trip',us.slug,'--query','b']))).items.length,1);
  assert.equal((await b.run(cmd('prep check --id a'))).status,'unchanged');
  const other=backend(t);
  await assert.rejects(other.run({...command,id:'b'}),/미리보기/);
  other.advance();
  await assert.rejects(other.run(command),/미리보기/);
  assert.equal(other.versions.length,0);
});

test('concurrent delete, status, replay after deletion, changed arguments and later revisions',async t=>{
  const b=backend(t);
  const command=await b.ready('prep delete --id b');
  const results=await Promise.all([b.run(command),b.run(command)]);
  assert.equal(results.filter(r=>r.status==='saved').length,1);
  assert.equal(b.versions.length,1);
  assert.equal(b.versions[0].summary.areas.prep,1);
  assert.equal((await b.run(command)).status,'already-saved');
  b.advance();
  const status=await b.run(cmd('status'));
  assert.equal(status.versionId,40);
  assert.equal(status.current,'later');
  await assert.rejects(b.run({...command,id:'a'}),/다른 변경/);
  b.records.clear();b.receipts.clear();
  assert.equal((await b.run(command)).status,'already-saved');
  assert.equal(b.versions.length,1);
});

for (const [mode,expected] of Object.entries({lost:'already-saved',old:'saved','old-lost':'unverified',timeout:'unverified'})) {
  test('reconciliation of ' + mode + ' does not resend an uncertain save',async t=>{
    const b=backend(t,mode);
    const command=await b.ready('ledger move --id e1 --after e2');
    assert.equal((await b.run(command)).status,expected);
    assert.equal((await b.run(command)).status,expected==='saved'?'already-saved':expected);
    b.versions.length=0;
    assert.equal((await b.run(command)).status,'unverified');
    assert.equal(b.versions.length,0);
    assert.equal(b.records.size,1);
  });
}

test('definite rejection releases the request, wrong snapshots never verify',async t=>{
  for(const mode of ['conflict','rejected']){
    const b=backend(t,mode);
    await assert.rejects(b.run(await b.ready('rate update --value 1410')));
    assert.equal(b.records.size,0);
    assert.equal(b.versions.length,0);
  }
  const b=backend(t);
  const result=await b.run(await b.ready('rate update --value 1410'));
  assert.equal(result.status,'saved');
  assert.ok(b.versions[0].content.exchangeRateUpdated);
  b.versions[0].content=fixture();
  assert.equal((await b.run(cmd('status'))).status,'unverified');
});

test('editor-only version lookup scopes the query and tolerates servers without metadata',async()=>{
  const api=createTripApi(us,{accessToken:'synthetic',fetcher:async url=>{
    assert.equal(url.searchParams.get('trip_id'),'eq.'+us.tripId);
    assert.equal(url.searchParams.get('summary->>requestId'),'eq.'+id);
    return Response.json({code:'42703'},{status:400});
  }});
  assert.equal(await api.findEditVersion(id),null);
  await assert.rejects(createTripApi(us).findEditVersion(id),/편집자/);
});

test('older RPC fallback preserves raw numeric tokens and detects a rounded server snapshot',async t=>{
  const b=backend(t);
  const posts=[];
  const api=createTripApi(us,{accessToken:'fixture',fetcher:async(url, options)=>{
    if (options.method === 'GET') {
      if (url.searchParams.has('summary->>requestId')) return Response.json({code:'42703'},{status:400});
      return Response.json(b.versions);
    }
    assert.ok(url.pathname.endsWith('/rpc/save_trip_document'));
    posts.push(options.body);
    const data=JSON.parse(options.body);
    if (data.p_version_summary) return Response.json({code:'PGRST202'},{status:404});
    const result=await (await b.deps.openWriter()).save(data.p_content,data.p_expected_revision,data.p_version_note);
    return Response.json(result);
  }});
  const run=command=>runEdit(command,us,{...b.deps,openWriter:async()=>api});
  // Simulate a server which rounded a field. The receipt alone cannot verify that snapshot.
  const result=await run(await b.ready('prep check --id c'));
  assert.equal(posts.length,2);
  for(const post of posts)assert.match(post,/9007199254740993,1\.2300/);
  assert.equal(result.status,'unverified');
  assert.equal(result.versionId,40);
  assert.equal(result.versionVerified,false);
});

test('unknown or expired history cannot verify a deletion from absence alone',async t=>{
  const b=backend(t);
  const command=await b.ready('schedule delete --id one');
  assert.equal((await b.run(command)).versionVerified,true);
  b.versions.length=0;
  assert.equal((await b.run(command)).status,'unverified');
  assert.equal(b.versions.length,0);
});

test('raw numeric rate and historical precision survive expense metadata edits',()=>{
  const base=fixture();
  base.exchangeRate=JSON.rawJSON('1500.00');
  Object.assign(base.expenses[0],{amountKrw:JSON.rawJSON('1400.500'),amountUsd:null,appliedExchangeRate:null});
  const next=editLedger(base,cmd('ledger update --id e1 --name 새이름'),us).content;
  assert.equal(next.expenses[0].amountKrw,base.expenses[0].amountKrw);
  assert.equal(next.exchangeRate,base.exchangeRate);
  assert.equal(editLedger(base,cmd('ledger update --id e1 --quote 0.05'),us).after.amountKrw,75);
});

test('local receipt and claim survive a fresh store without persisting the document',async t=>{
  const dir=await mkdtemp(join(tmpdir(),'trip-edit-test-'));
  t.after(()=>rm(dir,{recursive:true,force:true}));
  const b=backend(t);
  b.deps.attempts=createRequestAttempts(us.tripId,dir);
  const command=await b.ready('schedule add --date 2027-01-21 --title 합성');
  const saved=await b.run(command);
  b.deps.attempts=createRequestAttempts(us.tripId,dir);
  const record=await b.deps.attempts.read(id);
  assert.equal(JSON.stringify(record).includes('합성'),false);
  assert.equal((await b.run(cmd('status'))).versionId,saved.versionId);
  assert.equal(await b.deps.attempts.read(randomUUID()),null);
});
