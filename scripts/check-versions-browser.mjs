import { fixtureConfig, injectBrowserFixture, injectArchivedFixture, selectTripTab } from './browser-fixtures.mjs';
import { randomUUID } from 'node:crypto';
import { parseEdit } from './trip-edit.mjs';
import { runEdit } from './trip-edit-publish.mjs';
import { publishItinerary } from './trip-add-publish.mjs';
// Real version controls against a synthetic, gated loopback backend.
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { readFile, mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { createBrowserDiagnostics } from './browser-diagnostics.mjs';
import { readBrowserFixture, clickToolAction } from './browser-fixtures.mjs';

const diagnostics = await createBrowserDiagnostics('versions');
const { chromium } = await import(process.argv[2] ? pathToFileURL(process.argv[2]).href : 'playwright');
const root = new URL('../us-west-2027/', import.meta.url);
const source = await readFile(process.env.VERSIONS_FIXTURE_HTML || new URL('index.html', root), 'utf8');
const injectVersionFixture=process.env.VERSIONS_FIXTURE_HTML&&!source.includes('// @browser-fixture')?injectArchivedFixture:injectBrowserFixture;
const output = await mkdtemp(path.join(tmpdir(), 'westbound-versions-'));
const plans = new Map();
let versions = [], writes = 0;
let aiFixture = null;

function addFixtureVersion(content, revision, note, summary = null) {
  assert.ok(aiFixture);
  assert.equal(revision, aiFixture.document.revision);
  const nextId = versions[0].id + 1;
  const createdAt = '2026-12-04T08:00:00.000Z';
  const nextRevision = revision + 1;
  versions.unshift({
    id: nextId, note, created_at: createdAt, content,
    content_size: Buffer.byteLength(JSON.stringify(content)),
    revision: nextRevision, summary
  });
  aiFixture.document = {content, revision: nextRevision, updated_at: createdAt};
  return {version_id: nextId, revision: nextRevision, updated_at: createdAt};
}
function plan(url, { held = false, status = 200, data } = {}) {
  let release, start, finish;
  const gate = new Promise(resolve => { release = resolve; });
  const started = new Promise(resolve => { start = resolve; });
  const finished = new Promise(resolve => { finish = resolve; });
  const item = { gate, release, started, start, finished, finish, status, data };
  if (!held) release();
  plans.set(url, [...(plans.get(url) || []), item]);
  return item;
}
const stub = `<script>
window.__versionReads=[];window.__ignoreVersionAbort=true;
async function versionRead(url,signal){
  const read={url,aborted:false,settled:false};window.__versionReads.push(read);
  signal?.addEventListener('abort',()=>read.aborted=true,{once:true});
  try{const response=await fetch(url,{signal:window.__ignoreVersionAbort?undefined:signal});if(!response.ok)throw new Error('Fixture HTTP '+response.status);return {data:await response.json()};}
  finally{read.settled=true;}
}
window.supabase={createClient:()=>({
  auth:{getSession:async()=>({data:{session:{user:{email:TRIP_CONFIG.editorEmail}}}}),onAuthStateChange:callback=>{window.__signOut=()=>callback('SIGNED_OUT',null);},signOut:async()=>({})},
  storage:{from:()=>({getPublicUrl:key=>({data:{publicUrl:location.origin+'/assets/fixture.png'}})})},
  from:table=>{let id,signal;const q={select:()=>q,eq:(key,value)=>{if(key==='id')id=value;return q;},order:()=>q,abortSignal:value=>{signal=value;return q;},
    maybeSingle:()=>versionRead('/mock/document',signal),limit:()=>versionRead('/mock/versions',signal),single:()=>versionRead('/mock/version/'+id,signal)};return q;},
  rpc:(name,body)=>({abortSignal:async signal=>{
    const response=await fetch('/mock/'+name,{method:'POST',body:JSON.stringify(body),signal});
    if(!response.ok)throw new Error('Fixture RPC HTTP '+response.status);
    return {data:await response.json()};
  }}),
  channel:()=>({on:()=>({subscribe:()=>{}})})
})};</script>`;
const server = createServer(async (req, res) => {
  try {
    if (req.method === 'POST' && req.url === '/mock/save_trip_document' && aiFixture) {
      const chunks = [];
      for await (const chunk of req) chunks.push(chunk);
      const body = JSON.parse(Buffer.concat(chunks).toString('utf8'));
      assert.equal(body.p_trip_id, 'browser-fixture');
      aiFixture.webNotes.push(body.p_version_note);
      const result = addFixtureVersion(body.p_content, body.p_expected_revision, body.p_version_note, body.p_version_summary ?? null);
      res.writeHead(200, {'Content-Type':'application/json'}).end(JSON.stringify(result));
      return;
    }
    if (req.method !== 'GET') { writes++; res.writeHead(405).end(); return; }
    if (req.url === '/mock/document') {
      res.writeHead(200, {'Content-Type':'application/json'}).end(
        JSON.stringify(aiFixture?.document ?? {content:{},revision:0})
      );
      return;
    }
    if (req.url.startsWith('/mock/')) {
      const item = plans.get(req.url)?.shift();
      if (item) { item.start(); await item.gate; }
      const data = item?.data ?? (req.url === '/mock/versions'
        ? versions.map(({content, ...metadata}) => metadata)
        : {content:versions.find(version => String(version.id) === req.url.split('/').at(-1))?.content});
      res.writeHead(item?.status || 200, {'Content-Type':'application/json'}).end(JSON.stringify(data));
      item?.finish(); return;
    }
    const url = new URL(req.url, 'http://localhost');
    const file = url.pathname.slice(1) || 'index.html';
    if (!/^(index\.html|trip-config\.js|(?:assets|icons)\/[\w.-]+)$/.test(file)) { res.writeHead(404).end(); return; }
    let body = await readBrowserFixture(new URL(file, root));
    if (file === 'index.html') {
      body = injectVersionFixture(source.replace(/<script id="pwaRegistration"[^>]*><\/script>/, '')
        .replace(/<script src="[^"]*supabase[^"]*"[^>]*><\/script>/, stub), 'const originalVersionFlush=flushDraftPersistence;flushDraftPersistence=async(...args)=>{const result=await originalVersionFlush(...args);await window.__versionDraftGate?.();return result;};window.__versionTest={captureState,normalizeState};', {versionReadMs:url.searchParams.has('fastTimeout')?150:8000});
    }
    res.setHeader('Content-Type', file.endsWith('.html') ? 'text/html; charset=utf-8' : file.endsWith('.js') ? 'text/javascript; charset=utf-8' : 'application/octet-stream');
    res.end(body);
  } catch (error) { res.writeHead(500).end(error.message); }
});
await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
const origin = `http://127.0.0.1:${server.address().port}`;
let browser;
async function fixture(mobile, fast = false) {
  const context = await diagnostics.context(browser, { viewport:{width:mobile?390:1280,height:900}, isMobile:mobile, hasTouch:mobile, reducedMotion:'reduce' });
  await context.route('**/*', route => route.request().url().startsWith(origin + '/') ? route.continue() : route.abort());
  const page = await context.newPage(); page.setDefaultTimeout(10000);
  await page.goto(origin + (fast ? '/?fastTimeout' : '/'));
  await page.waitForFunction(() => window.__versionTest && !document.body.classList.contains('hydrating') && document.body.classList.contains('authenticated'));
  const state = await page.evaluate(() => window.__versionTest.normalizeState(window.__versionTest.captureState()));
  versions = [1,2].map(id => ({id,note:'Fixture '+id,created_at:'2026-10-25T00:00:00Z',content_size:100,content:{...structuredClone(state),html:state.html.replace('일정 1-1','Historical '+id)}}));
  return {context,page,state};
}
async function open(page) {
  await page.locator('#versionsBtn').click();
  await page.locator('.version-item').nth(1).waitFor();
}
const choose = (page, id, action) => {
  const row = page.locator('.version-item').nth(id - 1);
  if (action === '미리보기' || action === '공개본 보기') return row.locator('[data-version-action^="preview:"]').click();
  if (action === '비교' || action === '비교·복원') return row.locator('[data-version-action^="compare:"]').click();
  return row.getByRole('button', {name: action}).click();
};
async function finish(page, item) {
  item.release(); await item.finished;
  await page.waitForFunction(() => window.__versionReads.every(read => read.settled));
  await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
}
async function inactive(page, state) {
  assert.equal(await page.locator('#versionCompareDialog').isVisible(), false);
  assert.equal(await page.locator('body').evaluate(el => el.classList.contains('previewing')), false);
  assert.deepEqual(await page.evaluate(() => window.__versionTest.normalizeState(window.__versionTest.captureState())), state);
}
try {
  browser = await chromium.launch({headless:true,...(process.env.PWA_BROWSER_CHANNEL?{channel:process.env.PWA_BROWSER_CHANNEL}:{})});
  diagnostics.scenario('narrow fallback timestamps, close buttons and preview focus');
  {
    const {page,context,state}=await fixture(false);
    try{
      aiFixture={document:{revision:7,updated_at:'2026-10-25T23:04:02Z',content:state}};
      await page.reload();await page.waitForFunction(()=>!document.body.classList.contains('hydrating'));
      await selectTripTab(page,'money');await page.locator('#nav-schedule').click();
      for(const id of ['editBtn','versionsBtn','toolsToggle']){
        assert.ok(await page.locator('#'+id).evaluate(el=>{
          const r=el.getBoundingClientRect();
          return el.contains(document.elementFromPoint(r.left+r.width/2,r.top+r.height/2));
        }),id+' visible after desktop section switch');
      }
      await page.setViewportSize({width:320,height:568});
      await page.addStyleTag({content:'.version-head *, .version-compare-head * { font-size: 18px !important }'});
      const fits=id=>page.locator('#'+id).evaluate(el=>{
        const range=document.createRange();range.selectNodeContents(el);
        return range.getClientRects().length===1&&el.getBoundingClientRect().right<=innerWidth&&el.parentElement.scrollWidth<=el.parentElement.clientWidth+1;
      });
      await open(page);
      assert.match(await page.locator('#versionBaselineNote').innerText(),/\d{2}:04:02/);
      assert.ok(await fits('closeVersionsBtn'));
      await choose(page,1,'비교');
      await page.locator('#versionCompareDialog').waitFor();
      assert.match(await page.locator('#versionCompareHeadline').innerText(),/\d{2}:04/);
      assert.ok(await fits('versionCompareClose'));
      await page.locator('#versionCompareClose').click();
      await choose(page,1,'미리보기');
      await page.locator('#closePreviewBtn').click();
      assert.equal(await page.evaluate(()=>document.activeElement.id),'versionsBtn');
    }finally{aiFixture=null;await diagnostics.close(context);}
  }
  for (const mobile of [false,true]) {
    for (const change of ['boundary move','reordered move','within-day reorder','move with title edit','unchanged']) {
      diagnostics.scenario(`comparison: ${change} / ${mobile?'mobile':'desktop'}`);
      const {context,page,state} = await fixture(mobile);
      const incoming = await page.evaluate(({state,change}) => {
        const template=document.createElement('template');template.innerHTML=state.html;
        const first=template.content.querySelector('.day1'),second=template.content.querySelector('.day2');
        const row=first.querySelector('.timeline-row:last-child');
        const order=()=>Array.from(template.content.querySelectorAll('.timeline-row'),item=>item.dataset.rowId);
        const beforeOrder=order();
        if(change==='within-day reorder')first.insertBefore(row,first.querySelector('.timeline-row'));
        else if(change!=='unchanged'){
          if(change==='reordered move')second.append(row);
          else second.insertBefore(row,second.querySelector('.timeline-row'));
          if(change==='move with title edit')row.querySelector('h3').textContent='Moved and renamed';
        }
        return {state:{...state,html:template.innerHTML},beforeOrder,afterOrder:order()};
      },{state,change});
      const moved=change.includes('move'),reordered=change==='reordered move'||change==='within-day reorder';
      assert.equal(new Set(incoming.afterOrder).size,incoming.beforeOrder.length,'Stable event IDs survive');
      if(reordered)assert.notDeepEqual(incoming.afterOrder,incoming.beforeOrder);
      else assert.deepEqual(incoming.afterOrder,incoming.beforeOrder,'Boundary move preserves flattened order');
      versions[0].content=incoming.state;
      await open(page);
      assert.deepEqual(await page.locator('.version-item').first().locator('.version-row-actions > button').allTextContents(), ['미리보기', '비교']);
      await choose(page,1,'비교');await page.locator('#versionCompareDialog').waitFor();
      const items=await page.locator('#versionCompareDiff li').allTextContents();
      const expected=[];
      if(moved)expected.push(new RegExp('DAY 2 일정 '+(change==='reordered move'?'3':'1')+' 날짜: 2027-01-21 → 2027-01-22'));
      if(change==='move with title edit')expected.push(/제목: 일정 1-4 → Moved and renamed/);
      if(reordered)expected.push(/^일정 표시 순서 변경$/);
      assert.equal(items.length,expected.length,'Only meaningful date/content/order changes are reported');
      expected.forEach(pattern=>assert.ok(items.some(item=>pattern.test(item)),`Missing comparison entry: ${pattern}; got ${items}`));
      if(!expected.length){
        assert.equal(await page.locator('#versionCompareDiff .diff-empty').textContent(),'최신 공개본과 같습니다. 복원이 필요 없습니다.');
        assert.equal(await page.locator('#versionCompareRestore').isDisabled(),true,'Equal public copy disables restore');
      }
      if(moved)await page.screenshot({path:path.join(output,`${mobile?'mobile':'desktop'}-${change.replaceAll(' ','-')}.png`)});
      assert.deepEqual(await page.evaluate(()=>window.__versionTest.normalizeState(window.__versionTest.captureState())),state,'Comparison does not alter the current document');
      await diagnostics.close(context);
    }
    for (const action of ['비교','미리보기']) for (const close of ['button','escape']) {
      diagnostics.scenario(`${action}: close via ${close} / ${mobile?'mobile':'desktop'}`);
      const {context,page,state} = await fixture(mobile); await open(page);
      const pending = plan('/mock/version/1',{held:true}); await choose(page,1,action); await pending.started;
      if (close === 'button') await page.locator('#closeVersionsBtn').click(); else await page.keyboard.press('Escape');
      await finish(page,pending); await inactive(page,state);
      assert.equal(await page.locator('#versionDialog').isVisible(),false);
      assert.equal(await page.evaluate(() => window.__versionReads.at(-1).aborted),true);
      // Reopening must remain usable after cancellation.
      await open(page); await choose(page,2,'비교'); await page.locator('#versionCompareDialog').waitFor();
      assert.match(await page.locator('#versionCompareHeadline').textContent(),/→ #2$/);
      await diagnostics.close(context);
    }
    for (const first of ['비교','미리보기']) for (const second of ['비교','미리보기']) {
      diagnostics.scenario(`reversed responses ${first} → ${second} / ${mobile?'mobile':'desktop'}`);
      const {context,page} = await fixture(mobile); await open(page);
      const old = plan('/mock/version/1',{held:true}); await choose(page,1,first); await old.started;
      await choose(page,2,second);
      if (second === '비교') await page.locator('#versionCompareDialog').waitFor();
      else await page.waitForFunction(() => document.body.classList.contains('previewing'));
      await finish(page,old);
      assert.equal(await page.locator('#versionCompareDialog').isVisible(),second==='비교');
      if (second === '비교') assert.match(await page.locator('#versionCompareHeadline').textContent(),/→ #2$/);
      else {
        assert.match(await page.locator('#previewLabel').textContent(),/#2 미리보기/);
        assert.match(await page.locator('.day1 h3').first().textContent(),/Historical 2/);
        await page.locator('#closePreviewBtn').click();
      }
      await diagnostics.close(context);
    }
    for (const action of ['비교','미리보기','list']) {
      diagnostics.scenario(`sign-out during ${action} / ${mobile?'mobile':'desktop'}`);
      const {context,page,state} = await fixture(mobile);
      if (action !== 'list') await open(page);
      const pending = plan(action==='list'?'/mock/versions':'/mock/version/1',{held:true});
      if (action === 'list') await page.locator('#versionsBtn').click(); else await choose(page,1,action);
      await pending.started; await page.evaluate(() => window.__signOut());
      await page.waitForFunction(() => !document.body.classList.contains('authenticated'));
      await finish(page,pending); await inactive(page,state);
      assert.equal(await page.locator('#versionDialog').isVisible(),false);
      await diagnostics.close(context);
    }
    diagnostics.scenario(`closed/reopened list ignores old metadata / ${mobile?'mobile':'desktop'}`);
    {
      const {context,page} = await fixture(mobile);
      const old = plan('/mock/versions',{held:true,data:[{id:99,note:'Stale list'}]});
      await page.locator('#versionsBtn').click(); await old.started;
      await page.locator('#closeVersionsBtn').click(); await open(page); await finish(page,old);
      assert.equal(await page.locator('.version-item').count(),2);
      assert.doesNotMatch(await page.locator('#versionList').textContent(),/Stale list/);
      await diagnostics.close(context);
    }
    for (const boundary of ['close','new selection','sign-out']) {
      diagnostics.scenario(`preview interrupted during draft persistence: ${boundary} / ${mobile?'mobile':'desktop'}`);
      const {context,page,state} = await fixture(mobile); await open(page);
      await page.evaluate(()=>{
        window.__versionDraftGate=()=>new Promise(resolve=>{window.__releaseVersionDraft=resolve;window.__versionDraftEntered=true;});
      });
      await choose(page,1,'미리보기');
      await page.waitForFunction(()=>window.__versionDraftEntered);
      if(boundary==='close')await page.locator('#closeVersionsBtn').click();
      else if(boundary==='new selection'){await choose(page,2,'비교');await page.locator('#versionCompareDialog').waitFor();}
      else {await page.evaluate(()=>window.__signOut());await page.waitForFunction(()=>!document.body.classList.contains('authenticated'));}
      await page.evaluate(async()=>{window.__versionDraftGate=null;window.__releaseVersionDraft();await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));});
      if(boundary==='new selection'){
        assert.equal(await page.locator('body').evaluate(el=>el.classList.contains('previewing')),false);
        assert.match(await page.locator('#versionCompareHeadline').textContent(),/→ #2$/);
      }else await inactive(page,state);
      await diagnostics.close(context);
    }
    for (const action of ['비교','미리보기','list']) for (const transport of ['ignores abort','honors abort']) {
      diagnostics.scenario(`stalled ${action}, ${transport} / ${mobile?'mobile':'desktop'}`);
      const {context,page,state} = await fixture(mobile,true);
      if (transport === 'honors abort') await page.evaluate(() => window.__ignoreVersionAbort=false);
      if (action !== 'list') await open(page);
      const pending = plan(action==='list'?'/mock/versions':'/mock/version/1',{held:true});
      if (action === 'list') await page.locator('#versionsBtn').click(); else await choose(page,1,action);
      await pending.started;
      await page.waitForFunction(() => document.querySelector('#versionLoadStatus').textContent.includes('시간이 초과'));
      assert.equal(await page.locator('#versionLoadStatus').isVisible(),true);
      await page.screenshot({path:path.join(output,`${mobile?'mobile':'desktop'}-${action==='list'?'list':'content'}-timeout.png`)});
      await inactive(page,state); await finish(page,pending); await inactive(page,state);
      // In-place retry repeats the exact failed action without reopening the dialog.
      const readsBeforeRetry=await page.evaluate(()=>window.__versionReads.length);
      if (action === 'list') { await page.locator('#retryVersionListBtn').click(); await page.locator('.version-item').nth(1).waitFor(); }
      else { await page.locator('[data-version-retry="1"]').click(); if(action==='비교')await page.locator('#versionCompareDialog').waitFor();else await page.waitForFunction(()=>document.body.classList.contains('previewing')); }
      assert.ok(await page.evaluate(()=>window.__versionReads.length)>=readsBeforeRetry+1);
      assert.equal(await page.locator('#versionLoadStatus').isVisible(),false);
      await diagnostics.close(context);
    }
    diagnostics.scenario(`HTTP failure shown inside versions and retry / ${mobile?'mobile':'desktop'}`);
    {
      const {context,page} = await fixture(mobile); await open(page);
      plan('/mock/version/1',{status:503}); await choose(page,1,'비교');
      await page.waitForFunction(()=>document.querySelector('#versionLoadStatus').textContent.includes('불러오지 못'));
      assert.equal(await page.locator('#versionLoadStatus').isVisible(),true);
      await page.locator('[data-version-retry="1"]').click(); await page.locator('#versionCompareDialog').waitFor();
      await page.locator('#versionCompareClose').click(); await choose(page,1,'미리보기');
      await page.waitForFunction(()=>document.body.classList.contains('previewing'));
      await page.locator('#closePreviewBtn').click();
      await diagnostics.close(context);
    }
  }
  assert.equal(writes,0,'Version reads never publish or restore fixture data');
  if (!process.env.VERSIONS_FIXTURE_HTML) {
    diagnostics.scenario('CLI itinerary save, timetable, version preview and comparison, and ordinary web save');
    const {context,page,state} = await fixture(false);
    const event = {
      requestId: 'f8d840e3-0fb9-406b-aacf-d39159ad43ef', date: '2027-01-24', dayIndex: 3,
      time: '18:00~19:00', zone: 'PST', range: true, title: 'AI 테스트 저녁 <식사> & 대화', detail: '합성 메모'
    };
    aiFixture = {document: {content: state, revision: 8}, webNotes: []};
    versions = [{id: 41, note: '이전 저장', content: state, created_at: '2026-12-04T07:00:00.000Z', content_size: 100}];
    try {
      const receipt = await publishItinerary({
        event, readPublished: async () => aiFixture.document,
        attempts: {claim: async () => true},
        openWriter: async () => ({
          findVersions: async () => [],
          save: async (...params) => addFixtureVersion(...params),
          readVersion: async id => versions.find(version => version.id === id)
        })
      });
      assert.equal(receipt.status, 'saved');
      assert.equal(receipt.versionId, 42);

      await page.reload();
      await page.waitForFunction(() => !document.body.classList.contains('hydrating') && document.body.classList.contains('authenticated'));
      await selectTripTab(page, 'd4');
      const row = page.locator('.day4 .timeline-row[data-row-id="ai-' + event.requestId + '"]');
      await row.waitFor();
      assert.equal(await row.locator('h3').textContent(), event.title);
      assert.equal(await row.locator('.remark').textContent(), event.detail);
      assert.equal(await row.locator('.time .schedule-time-end').textContent(), '~19:00');
      assert.equal(await row.locator('.time small').textContent(), 'PST');
      assert.equal(await page.locator('.day4 .timeline-row').last().getAttribute('data-row-id'), 'ai-' + event.requestId);
      await page.locator('#timetableViewBtn').click();
      await page.locator('[data-tt-range="1"]').click();
      const block = page.locator('#timetableView .tt-event:not(.tt-overview-event)').filter({hasText: event.title});
      await block.waitFor();
      assert.equal(await block.count(), 1);
      assert.match(await block.getAttribute('aria-label'), /18:00.*19:00.*PST/);
      await page.locator('#listViewBtn').click();

      await open(page);
      const aiNotes = page.locator('#versionList .version-item strong').filter({hasText: /^AI ·/});
      assert.deepEqual(await aiNotes.allTextContents(), ['AI · 1월 24일 18:00~19:00 AI 테스트 저녁 <식사> & 대화 추가']);
      assert.match(await page.locator('.version-item').first().locator('.version-row-meta').textContent(), /^#42 ·/);
      assert.equal(await page.locator('.version-item').first().locator('.version-badge-latest').textContent(), '최신 공개본');
      await page.locator('[data-version-filter="ai"]').click();
      assert.equal(await page.locator('.version-item').count(), 1);
      await page.locator('[data-version-filter="all"]').click();
      assert.equal(await page.locator('.version-item').count(), 2);
      await choose(page, 1, '공개본 보기');
      await page.waitForFunction(() => document.body.classList.contains('previewing'));
      assert.match(await page.locator('#previewLabel').textContent(), /#42 공개본/);
      assert.equal(await row.locator('h3').textContent(), event.title);
      await page.locator('#closePreviewBtn').click();

      // Compare #41 while previewing #41: must still diff latest public (#42) -> #41.
      await open(page);
      await choose(page, 2, '미리보기');
      await page.waitForFunction(() => document.body.classList.contains('previewing'));
      assert.match(await page.locator('#previewLabel').textContent(), /#41 미리보기/);
      await page.locator('#previewCompareBtn').click();
      await page.locator('#versionCompareDialog').waitFor();
      assert.match(await page.locator('#versionCompareHeadline').textContent(), /최신 공개본 #42 → #41/);
      const comparison = await page.locator('#versionCompareDiff li').allTextContents();
      assert.equal(comparison.length, 1);
      assert.ok(comparison[0].includes(event.title));
      await page.locator('#versionCompareClose').click();
      await page.locator('#closeVersionsBtn').click();
      await page.locator('#closePreviewBtn').click();

      await page.locator('#editBtn').click();
      await page.locator('body.editing').waitFor();
      await page.locator('.day4 .timeline-row h3').first().fill('브라우저에서 수정한 일정');
      await page.locator('#editBtn').click();
      await page.locator('#noticeInput').waitFor({state: 'visible'});
      await page.locator('#noticeInput').dispatchEvent('keydown', {key: 'Enter', isComposing: true, bubbles: true, cancelable: true});
      assert.equal(await page.locator('#noticeDialog').isVisible(), true, 'Composing Enter must not submit version note');
      await page.locator('#noticeInput').fill('Enter 버전 메모');
      await page.locator('#noticeInput').press('Enter');
      await page.waitForFunction(() => document.querySelector('#status').textContent === '공유 저장 완료');
      assert.deepEqual(aiFixture.webNotes, ['Enter 버전 메모']);
      await open(page);
      assert.equal(await page.locator('.version-item strong').first().textContent(), 'Enter 버전 메모');
      assert.equal(await aiNotes.count(), 1);
      // V7: Date group headings and expandable exact timestamp/byte details.
      assert.ok(await page.locator('.version-date-group').count() >= 1);
      const firstDetail = page.locator('.version-item .version-detail').first();
      assert.equal(await firstDetail.evaluate(el => el.open), false);
      await firstDetail.locator('summary').click();
      assert.equal(await firstDetail.evaluate(el => el.open), true);
      assert.match(await firstDetail.locator('small').textContent(), /KB|B/);
      // V3: Independent per-group 80-item expansion preserves <ul><li> semantics and sibling groups.
      const largeState = await page.evaluate(base => {
        const template = document.createElement('template');
        template.innerHTML = base.html;
        const list = template.content.querySelector('.prepday .checklist');
        for (let i = 1; i <= 84; i++) {
          const label = document.createElement('label');
          label.dataset.checkId = 'v3-extra-' + i;
          label.innerHTML = `<input type="checkbox"><span>대용량 준비 항목 ${i}</span>`;
          list.appendChild(label);
        }
        const expenses = Array.from({length: 84}, (_, i) => ({
          id: 'v3-exp-' + i, name: '대용량 경비 ' + (i + 1), amountKrw: 1000, amountUsd: null,
          amountSource: 'krw', appliedExchangeRate: null, date: '2027-01-21', categoryId: 'food'
        }));
        return {
          ...base,
          html: template.innerHTML,
          checks: [...(base.checks || []), ...Array(84).fill(false)],
          expenses
        };
      }, aiFixture.document.content);
      versions.push({id: 99, note: 'V3 대용량 비교', created_at: '2026-12-03T05:00:00.000Z', content_size: 4096, content: largeState});
      await page.locator('#closeVersionsBtn').click();
      await open(page);
      await page.locator('.version-item [data-version-action="compare:99"]').click();
      await page.locator('#versionCompareDialog').waitFor();
      const diffGroups = page.locator('#versionCompareDiff details.diff-group');
      assert.equal(await diffGroups.count(), 2, 'V3 renders separate collapsible groups for PREP and ledger');
      assert.equal(await diffGroups.nth(0).locator('ul > li').count(), 80);
      assert.equal(await diffGroups.nth(1).locator('ul > li').count(), 80);
      assert.match(await diffGroups.nth(0).locator('.diff-more-btn').textContent(), /4건 더보기/);
      await diffGroups.nth(0).locator('.diff-more-btn').click();
      assert.equal(await diffGroups.nth(0).locator('ul > li').count(), 84, 'Expanding group 1 reveals all 84 items');
      assert.equal(await diffGroups.nth(1).locator('ul > li').count(), 80, 'Expanding group 1 leaves group 2 limit untouched');
      await page.locator('#versionCompareClose').click();
      await page.locator('#closeVersionsBtn').click();
      assert.equal(await page.evaluate(() => document.activeElement?.id), 'versionsBtn', 'Closing version list returns focus to top-bar versions button');
    } finally {
      aiFixture = null;
      await diagnostics.close(context);
    }
  }
  if (!process.env.VERSIONS_FIXTURE_HTML) {
    diagnostics.scenario('CLI changes round-trip through daily view, PREP, ledger, CSV and history');
    const {context, page, state} = await fixture(false);
    try {
      aiFixture = {document: {content: state, revision: 8}, webNotes: []};
      versions = [{id: 41, note: '이전 저장', content: state, created_at: '2026-12-04T07:00:00.000Z', content_size: 100}];
      const settings = {slug: 'browser-fixture', schemaVersion: 6, currencies: {base:'KRW', quote:'USD'},
        dates: fixtureConfig.days.map(d => d.date), zone: fixtureConfig.clocks.destination.timeZone};
      const deps = {
        readPublished: async () => aiFixture.document,
        attempts: {read: async () => null, claim: async () => true, record: async () => {}},
        openWriter: async () => ({
          findEditVersion: async () => null, save: async (...args) => addFixtureVersion(...args),
          readVersion: async id => versions.find(v => v.id === id)
        })
      };
      for (const args of [
        'schedule add --title CLI미팅 --date 2027-01-21 --start 08:30 --end 08:45',
        'prep check --id fixture-check-2',
        'ledger add --name CLI식사 --category food --quote 2 --undated'
      ]) {
        const command = parseEdit([...args.split(' '), '--trip', settings.slug, '--request-id', randomUUID()]);
        const preview = await runEdit(command, settings, deps);
        const saved = await runEdit({...command, apply:true, 'preview-id':preview.previewId}, settings, deps);
        assert.equal(saved.status, 'saved');
      }
      await page.reload();
      await page.waitForFunction(() => !document.body.classList.contains('hydrating') && document.body.classList.contains('authenticated'));
      await selectTripTab(page, 'd1');
      assert.equal(await page.locator('.day1 .timeline-row h3').nth(1).textContent(), 'CLI미팅');
      await page.locator('#timetableViewBtn').click();
      await page.locator('[data-tt-range="1"]').click();
      await page.locator('#timetableView .tt-event:not(.tt-overview-event)').filter({hasText:'CLI미팅'}).waitFor();
      await page.locator('#listViewBtn').click();
      await selectTripTab(page, 'prep');
      assert.equal(await page.locator('.checklist label').first().getAttribute('data-check-id'), 'fixture-check-2');
      assert.equal(await page.locator('.checklist label input').first().isChecked(), true);
      assert.match(await page.locator('.prep-progress').textContent(), /1 \/ 12/);
      await selectTripTab(page, 'money');
      assert.match(await page.locator('#totalKrw').textContent(), /2,900/);
      const download = page.waitForEvent('download');
      await page.locator('#expenseCsvExport').click();
      assert.match(await readFile(await (await download).path(), 'utf8'), /"CLI식사","식비","2900","2","KRW","1450"/);
      await open(page);
      for (const [area, count] of [['ai',3],['schedule',1],['prep',1],['ledger',1]]) {
        await page.locator('[data-version-filter="' + area + '"]').click();
        assert.equal(await page.locator('.version-item').count(), count);
      }
      await page.locator('[data-version-filter="all"]').click();
      await page.locator('[data-version-action="compare:41"]').click();
      await page.locator('#versionCompareDialog').waitFor();
      assert.equal(await page.locator('#versionCompareDiff details.diff-group').count(), 3);
      assert.deepEqual(aiFixture.webNotes, []);
    } finally {
      aiFixture = null;
      await diagnostics.close(context);
    }
  }
  assert.equal(writes, 0, 'Only the explicitly enabled normal save may POST');
  if (!process.env.VERSIONS_FIXTURE_HTML) console.log('Current app: AI itinerary rendering, version checks and ordinary web save passed.');
  console.log(`Versions: date/content/order comparisons, close/Escape, reversed selections, sign-out, stale lists, bounded reads and retries passed on desktop/mobile. Captures: ${output}`);
} catch (error) { await diagnostics.fail(error); throw error; }
finally { for(const items of plans.values())for(const item of items)item.release(); await browser?.close(); server.closeAllConnections(); await new Promise(resolve=>server.close(resolve)); }
