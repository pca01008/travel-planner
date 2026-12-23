// Exercise actual downloads from both generated shells, with synthetic trips only.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { fixtureConfig, readBrowserFixture, clickToolAction, selectTheme, selectTripTab } from './browser-fixtures.mjs';

export async function downloadCopy(page,kind,file) {
  await clickToolAction(page,'#exportMenuBtn');
  const pending=page.waitForEvent('download');
  await page.locator(kind==='editable'?'#offlineExportBtn':'#exportBtn').click();
  await (await pending).saveAs(file);
  return pathToFileURL(file).href;
}

async function layout(page,width) {
  await page.setViewportSize({width,height:900});
  return page.evaluate(async ()=>{
    await document.fonts.ready;
    window.scrollTo({top:0,behavior:'instant'});
    await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
    const geometry=selector=>{
      const el=document.querySelector(selector),rect=el.getBoundingClientRect(),css=getComputedStyle(el);
      return [Math.round(rect.x),Math.round(rect.y),Math.round(rect.width),Math.round(rect.height),css.fontFamily,css.color,css.backgroundColor];
    };
    return {overflow:document.documentElement.scrollWidth>innerWidth,
      regions:['.hero-top','.hero-copy','.world-clocks','.tabs','.bottom-nav','#scheduleViewSwitch','.day1 .card','.day1 .schedule-kind-badge'].map(geometry)};
  });
}

async function checkPrint(page,days) {
  const view=()=>page.evaluate(()=>[document.querySelector('.day-radio:checked')?.id,window.scrollY,document.activeElement?.id,
    document.querySelector('[data-tt-range][aria-pressed=true]')?.dataset.ttRange,document.querySelector('[data-check-filter][aria-pressed=true]')?.dataset.checkFilter]);
  const prior=await view();
  await page.evaluate(()=>window.dispatchEvent(new Event('beforeprint')));
  await page.emulateMedia({media:'print'});
  assert.equal(await page.locator('main .panel.day:visible').count(),days+2);
  assert.equal(await page.locator('.prepday .checklist label:visible').count(),fixtureConfig.prep.items.length);
  assert.deepEqual(await page.locator('.tabs:visible,.bottom-nav:visible,.editor-bar:visible,#timetableView:visible,.expense-entry:visible,.checklist-summary-bar:visible').evaluateAll(els=>els.map(el=>el.className)),[]);
  await page.emulateMedia({media:'screen'});
  await page.evaluate(()=>window.dispatchEvent(new Event('afterprint')));
  assert.deepEqual(await view(),prior);
}

export async function checkExportParity({browser,diagnostics,output}) {
  for(const slug of ['us-west-2027','bali-2027']){
    diagnostics.scenario('single-file navigation, artwork and print / '+slug);
    const base=new URL('../'+slug+'/',import.meta.url), config=structuredClone(fixtureConfig);
    if(slug==='bali-2027'){
      config.schemaVersion=7;
      config.ledger.currencies={base:'KRW',quote:'IDR'};
      config.ledger.defaultExchangeRate=0.09;
      config.days=config.days.slice(0,8);
      config.clocks.destination.timeZone='Asia/Makassar';
    }
    config.prep.items[0].due='2027-01-02';
    const html=(await readFile(new URL('index.html',base),'utf8'))
      .replace(/<script (?:id="pwaRegistration"|src="[^"]*supabase[^"]*")[^>]*><\/script>/g,'');
    const context=await diagnostics.context(browser,{viewport:{width:1440,height:900},reducedMotion:'reduce',hasTouch:true});
    const errors=[],requests=[];
    context.on('page',p=>{p.on('pageerror',e=>errors.push(e.message));p.setDefaultTimeout(6500);});
    await context.clock.setFixedTime(new Date('2027-01-10T02:00:00Z'));
    const app=await context.newPage();
    await context.route('**/*',async route=>{
      const url=new URL(route.request().url());
      if(url.protocol==='file:'||url.protocol==='data:')return route.continue();
      if(url.origin!=='http://127.0.0.1:38761'||route.request().frame().page()!==app){
        requests.push(url.href);return route.abort();
      }
      const name=url.pathname.slice(1);
      if(!name)return route.fulfill({contentType:'text/html; charset=utf-8',body:html});
      if(name==='trip-config.js')return route.fulfill({contentType:'text/javascript',body:'window.TRIP_CONFIG='+JSON.stringify(config)+';'});
      if(!/^(?:assets|icons)\/[\w.-]+$/.test(name))return route.abort();
      return route.fulfill({body:await readBrowserFixture(new URL(name,base))});
    });
    await app.goto('http://127.0.0.1:38761/');
    await app.waitForSelector('body:not(.hydrating)');
    await selectTripTab(app,'prep');
    await app.locator('[data-check-filter="overdue"]').click();
    await app.locator('.checklist-sort-btn').click();
    await selectTripTab(app,'d1');
    await app.locator('#timetableViewBtn').click();
    await app.locator('[data-tt-range="1"]').click();
    const copies=[];
    for(const kind of ['editable','readonly']){
      const url=await downloadCopy(app,kind,path.join(output,slug+'-'+kind+'.html'));
      if(kind==='readonly'){
        const fallback=await diagnostics.context(browser,{javaScriptEnabled:false,offline:true});
        const plain=await fallback.newPage();
        await plain.goto(url);
        assert.equal(await plain.locator('.panel.day:visible').count(),config.days.length+2);
        assert.equal(await plain.locator('.checklist label:visible').count(),config.prep.items.length);
        assert.equal(await plain.locator('.bottom-nav:visible,.tabs:visible,.editor-bar:visible').count(),0);
        await diagnostics.close(fallback);
      }
      const copy=await context.newPage();
      if(kind==='readonly')await copy.addInitScript(()=>Object.defineProperty(window,'indexedDB',{get(){throw Error('Reader requested a draft');}}));
      await copy.goto(url);
      await copy.waitForSelector(kind==='editable'?'body:not(.hydrating)':'body.reader-ready');
      assert.equal(await copy.locator('#timetableView').isVisible(),true);
      assert.equal(await copy.locator('[data-tt-range="1"]').getAttribute('aria-pressed'),'true');
      assert.equal(await copy.locator('a.trip-list-link,script[src],link[rel=manifest]').count(),0);
      assert.equal(await copy.evaluate(()=>['image/webp','image/png','font/woff2'].every(type=>
        document.getElementById('trip-app-styles').textContent.includes('data:'+type+';base64,'))),true);
      await checkPrint(copy,config.days.length);
      assert.equal(await copy.locator('#timetableView').isVisible(),true);
      await copy.locator('[data-tt-event="0:2"]').tap();
      await copy.locator('#timetableDetail .schedule-photo img').press('Enter');
      await copy.locator('#photoViewerClose').waitFor();
      await copy.locator('#photoViewerImage').evaluate(img=>img.decode());
      assert.equal(await copy.locator('main .schedule-photo[data-staged=true]').count(),0);
      await copy.keyboard.press('Escape');
      await copy.locator('#photoViewer').waitFor({state:'hidden'});
      assert.equal(await copy.locator('#timetableDetail .schedule-photo img:focus').count(),1);
      await copy.keyboard.press('Escape');
      await copy.locator('#listViewBtn').click();
      await selectTripTab(copy,'prep');
      assert.equal(await copy.locator('.checklist-sort-btn').getAttribute('aria-pressed'),'true');
      assert.equal(await copy.locator('.checklist label:visible').count(),1);
      await checkPrint(copy,config.days.length);
      assert.equal(await copy.locator('.checklist label:visible').count(),1);
      await copy.locator('[data-check-filter="all"]').tap();
      assert.equal(await copy.locator('.checklist label:visible').count(),config.prep.items.length);
      if(kind==='readonly')assert.equal(await copy.locator('.checklist input:enabled').count(),0);
      await selectTripTab(copy,'d1');
      await copy.locator('#tab-d1').press('ArrowRight');
      assert.equal(await copy.locator('.day2').isVisible(),true);
      await copy.locator('#tab-d2').press('Home');
      copies.push(copy);
    }
    await app.locator('#listViewBtn').click();
    // Compare against the clean viewing state, without the transient download receipt.
    await app.locator('#status').evaluate(el=>el.textContent='보기 모드');
    for(const theme of ['light','dark']){
      for(const p of [app,...copies])await selectTheme(p,theme);
      for(const width of (theme==='light'?[320,390,620,621,810,811,1023,1024,1440]:[390,1440])){
        const reference=await layout(app,width);
        assert.equal(reference.overflow,false);
        for(const [index,p] of [app,...copies].entries()){
          if(index)assert.deepEqual(await layout(p,width),reference,slug+' '+theme+' '+width+'px copy '+index);
          if(width===390||width===1440)await p.screenshot({path:path.join(output,[slug,theme,width,index].join('-')+'.png')});
        }
      }
    }
    await app.route(/\/(?:icons\/icon-192\.png|assets\/[^/]+\.webp)/,route=>route.fulfill({status:503}));
    const fallback=await downloadCopy(app,'readonly',path.join(output,slug+'-plain.html'));
    assert.match(await app.locator('#status').innerText(),/표지, 아이콘 제외/);
    await copies[1].goto(fallback);
    assert.equal(await copies[1].locator('html[data-cover-missing][data-mark-missing] .day1').isVisible(),true);
    assert.equal(await copies[1].locator('.hero-top').evaluate(el=>getComputedStyle(el).backgroundImage),'none');
    assert.deepEqual(errors,[]);
    assert.deepEqual(requests,[]);
    await diagnostics.close(context);
  }
}
