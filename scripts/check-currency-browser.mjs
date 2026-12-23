import { injectBrowserFixture } from './browser-fixtures.mjs';
// Reusable-currency checks use synthetic data and never contact production.
import assert from 'node:assert/strict';
import { readFile, mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { fixtureConfig, readBrowserFixture, selectTripTab, ensureExpenseEntryOpen } from './browser-fixtures.mjs';
import { createBrowserDiagnostics } from './browser-diagnostics.mjs';

const { chromium } = await import(process.argv[2] ? pathToFileURL(process.argv[2]).href : 'playwright');
const diagnostics=await createBrowserDiagnostics('currency');
const source=await readFile(new URL('../us-west-2027/index.html',import.meta.url),'utf8');
const output=await mkdtemp(path.join(tmpdir(),'westbound-currency-'));
const origin='http://127.0.0.1:37899';
const html=injectBrowserFixture(source.replace('data-offline="false"','data-offline="true"')
  .replace(/<script id="pwaRegistration"[^>]*><\/script>/,'')
  .replace(/<script src="[^"]*supabase[^"]*"[^>]*><\/script>/,''), 'window.__currencyTest={captureState,normalizeState,exportOfflineHtml,exportStaticHtml,flushDraftPersistence,persistState};');
const errors=[];
let browser;
try {
  browser=await chromium.launch({headless:true,...(process.env.PWA_BROWSER_CHANNEL?{channel:process.env.PWA_BROWSER_CHANNEL}:{})});
  for(const [base,quote,rate,amount,expected,baseTotal,quoteTotal] of [
    ['KRW','IDR',0.09,'100000',9000,'₩9,000','IDR100,000'],
    ['KRW','JPY',10,'123',1230,'₩1,230','¥123'],
    ['EUR','USD',0.925,'10',9.25,'€9.25','$10.00']
  ]) {
    diagnostics.scenario(`${base}/${quote} entry, draft, CSV, offline and readonly exports`);
    const config=structuredClone(fixtureConfig);
    Object.assign(config,{schemaVersion:7,tripId:'currency-'+quote.toLowerCase(),cacheNamespace:'currency_'+base+'_'+quote});
    Object.assign(config.ledger,{currencies:{base,quote},defaultExchangeRate:rate});
    config.clocks.destination={label:'TOKYO',timeZone:'Asia/Tokyo'};
    if(quote==='IDR'){
      config.clocks.destination={label:'BALI',timeZone:'Asia/Makassar'};
      config.days=config.days.slice(0,6).map((day,i)=>({...day,events:[
        {title:'Arrival',time:'09:00',zone:i===0?'KST':'WITA'},
        {title:'Visit',time:i===1?'15:00 WITA':'15:00',zone:i===5?'KST':i===1?'':'WITA'}
      ]}));
      config.days[2].events=[{title:'야간 이동',time:'23:20~01:30',zone:'WITA'}];
      config.days[3].events=[];
    }
    config.days.forEach(day=>day.events.forEach(event=>delete event.photos));
    const context=await diagnostics.context(browser,{viewport:{width:390,height:844},locale:'ko-KR',acceptDownloads:true,serviceWorkers:'block',reducedMotion:'reduce'});
    await context.route('**/*',async route=>{
      const url=new URL(route.request().url());
      if(url.protocol==='file:'||url.protocol==='data:')return route.continue();
      if(url.origin!==origin)return route.abort();
      if(url.pathname==='/index.html')return route.fulfill({body:html,contentType:'text/html; charset=utf-8'});
      if(url.pathname==='/trip-config.js')return route.fulfill({body:'window.TRIP_CONFIG='+JSON.stringify(config),contentType:'text/javascript'});
      if(/^\/(assets|icons)\/[\w.-]+$/.test(url.pathname))return route.fulfill({body:await readBrowserFixture(new URL('../us-west-2027'+url.pathname,import.meta.url))});
      return route.abort();
    });
    const page=await context.newPage();page.setDefaultTimeout(10000);
    page.on('pageerror',error=>errors.push(error.message));
    if(quote==='IDR')await page.clock.install({time:new Date(config.days[0].date+'T15:05:00+08:00')});
    await page.goto(origin+'/index.html');
    await page.waitForFunction(()=>!document.body.classList.contains('hydrating'));
    if(quote==='IDR'){
      await selectTripTab(page,'d1');
      await page.locator('#timetableViewBtn').click();
      assert.equal(await page.locator('.tt-day-column .tt-event').count(),1);
      assert.match(await page.locator('.tt-loose .tt-event').innerText(),/KST/);
      const marker=page.locator('#timetableGrid .tt-now-line');
      assert.match(await marker.innerText(),/15:05/);
      const top=await marker.evaluate(el=>el.style.top);
      await page.locator('.tt-loose summary').click();
      await page.locator('.tt-day-column .tt-event').focus();
      await page.clock.fastForward(300000);
      assert.match(await marker.innerText(),/15:10/);
      assert.notEqual(await marker.evaluate(el=>el.style.top),top);
      assert.equal(await page.locator('.tt-loose details').evaluate(el=>el.open),false);
      assert.equal(await page.locator('.tt-day-column .tt-event:focus').count(),1);
      await page.locator('[data-tt-range="all"]').click();
      assert.equal(await page.locator('.tt-overview-column .tt-event').count(),8);
      assert.match(await page.locator('#timetableSummary').innerText(),/9개 일정/);
      assert.match(await page.locator('.tt-overview-count').nth(3).innerText(),/전날부터 1개/);
      await page.clock.setSystemTime(new Date(config.days[3].date+'T00:10:00+08:00'));
      await page.evaluate(()=>document.dispatchEvent(new Event('visibilitychange')));
      assert.equal(await page.locator('.tt-overview-day.is-today').getAttribute('data-tt-open-day'),'3');
      assert.equal(await page.locator('.tt-overview-column').nth(3).locator('.tt-now-line').count(),1);
      await page.locator('.tt-overview-day').nth(2).click();
      assert.match(await page.locator('.tt-day-footer').innerText(),/이동 1건 · 40분/);
      await page.locator('#timetableNext').click();
      assert.match(await page.locator('#timetableSummary').innerText(),/전날부터 1개/);
      assert.match(await page.locator('.tt-day-footer').innerText(),/이동 1건 · 1시간 30분/);
      await page.locator('[data-tt-range="all"]').click();
      assert.equal(await page.locator('.tt-overview-loose-item').count(),2);
      await page.locator('.tt-overview-day').nth(1).click();
      assert.equal(await page.locator('.tt-day-column .tt-event').count(),2);
      await page.locator('.tt-day-column .tt-event').last().click();
      assert.match(await page.locator('#timetableDetailTiming').innerText(),/15:00 · WITA/);
      await page.locator('#timetableDetailClose').click();
      await page.locator('#listViewBtn').click();
    }
    await selectTripTab(page,'money');
    await ensureExpenseEntryOpen(page);
    assert.match(await page.locator('label[for="expenseUsd"]>span').innerText(),new RegExp(quote));
    await page.locator('#expenseName').fill('기본 통화 단독');
    await page.locator('#expenseKrw').fill(String(expected));
    assert.equal(await page.locator('#expenseUsd').inputValue(),'');
    await page.locator('#expenseKrw').fill('');
    await page.locator('#expenseName').fill('테스트 경비');
    await page.locator('#expenseUsd').fill(amount);
    assert.equal(await page.locator('#expenseKrw').inputValue(),String(expected));
    await page.locator('#addExpense').click();
    await page.waitForFunction(()=>window.__currencyTest.captureState().expenses.length===1);
    assert.equal(await page.locator('.money-total-title').innerText(),base==='EUR'?'총 지출 (유로 기준)':'총 지출 (원화 기준)');
    assert.equal(await page.locator('.money-total-base-label').innerText(),base==='EUR'?'유로 결제':'원화 결제');
    assert.equal(await page.locator('.money-total-quote-label').innerText(),quote==='JPY'?'엔화 결제':quote==='IDR'?'루피아 결제':'달러 결제');
    assert.equal(await page.locator('#totalKrw').innerText(),baseTotal);
    assert.equal(await page.locator('#totalBaseOnly').innerText(),base==='EUR'?'€0.00':'₩0');
    assert.equal(await page.locator('#totalUsd').innerText(),quoteTotal);
    assert.equal(await page.locator('#totalQuoteBase').innerText(),'('+baseTotal+')');
    let state=await page.evaluate(()=>window.__currencyTest.captureState());
    assert.deepEqual(state.currencyCodes,{base,quote});
    assert.equal(state.expenses[0].amountKrw,expected);
    assert.equal(state.expenses[0].appliedExchangeRate,rate);
    assert.equal(await page.evaluate(()=>window.__currencyTest.flushDraftPersistence()),true);
    await page.reload();await page.waitForFunction(()=>!document.body.classList.contains('hydrating'));
    assert.equal((await page.evaluate(()=>window.__currencyTest.captureState())).expenses[0].amountKrw,expected);
    await selectTripTab(page,'money');
    const mismatch=await page.evaluate(()=>{const api=window.__currencyTest,state=api.captureState();state.currencyCodes.quote='GBP';try{api.normalizeState(state);return 'accepted';}catch(error){return error.code;}});
    assert.equal(mismatch,'DOCUMENT_CURRENCY');
    assert.equal((await page.evaluate(()=>window.__currencyTest.captureState())).currencyCodes.quote,quote);
    // CSV must identify the actual automatically calculated currency.
    const csvPending=page.waitForEvent('download');await page.locator('#expenseCsvExport').click();
    const csv=await csvPending;const csvPath=path.join(output,quote+'.csv');await csv.saveAs(csvPath);
    assert.match(await readFile(csvPath,'utf8'),new RegExp('"'+base+'","'+rate+'"'));
    // A hidden dialog can still leak its contents into serialized HTML.
    await page.evaluate(()=>{
      const image=document.querySelector('#photoViewerImage');
      image.src='data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aP1sAAAAASUVORK5CYII=';
      image.alt='removed-photo-1219';
      for(const id of ['checklistEditorRows','versionList','versionCompareDiff','importSummary','importDiff','authError','noticeMessage','timetableDetailTitle','settingsCategoryList','categoryIconPicker']){
        document.getElementById(id).textContent='canceled-dialog-1219';
      }
    });
    for(const type of ['editable','readonly']){
      const pending=page.waitForEvent('download');
      await page.evaluate(type=>type==='editable'?window.__currencyTest.exportOfflineHtml():window.__currencyTest.exportStaticHtml(),type);
      const download=await pending,file=path.join(output,quote+'-'+type+'.html');await download.saveAs(file);
      const exported=await readFile(file,'utf8');
      assert.doesNotMatch(exported,/src="(?:src\/|trip-config\.js)/);
      assert.equal(/removed-photo-1219|canceled-dialog-1219|CAQAAAC1HAwCAAAAC0lEQVR42mP8/.test(exported),false,type+' must exclude stale dialog data');
      const copy=await context.newPage();await copy.goto(pathToFileURL(file).href);
      if(type==='editable'){
        await copy.waitForFunction(()=>!document.body.classList.contains('hydrating'));
        assert.notEqual(await copy.locator('.editor-bar').getAttribute('aria-busy'),'true');
        await selectTripTab(copy,'prep');
        await copy.locator('#editBtn').click();
        assert.equal(await copy.locator('#checklistEditorRows textarea').count(),config.prep.items.length);
        await copy.locator('#checklistCancel').click();
        const restored=await copy.evaluate(()=>window.__currencyTest.captureState());
        const imported=await page.evaluate(payload=>window.__currencyTest.normalizeState(payload,true),restored);
        assert.deepEqual(imported.expenses,state.expenses);
        assert.deepEqual(imported.currencyCodes,{base,quote});
        assert.deepEqual(restored.currencyCodes,{base,quote});assert.deepEqual(restored.expenses,state.expenses);
      }else{
        await selectTripTab(copy,'money');
        assert.equal(await copy.locator('#exchangeRate').inputValue(),String(rate),'Read-only currency export preserves displayed rate');
        const controlText=await copy.locator('.exchange-rate-control').innerText();
        assert.ok(controlText.includes('1 '+quote)&&controlText.includes(base),`Read-only currency labels missing: ${controlText}`);
      }
      assert.equal(await copy.locator('#totalKrw').textContent(),baseTotal);
      assert.equal(await copy.locator('#totalUsd').textContent(),quoteTotal);
      assert.equal(await copy.locator('#totalQuoteBase').textContent(),'('+baseTotal+')');
      await copy.close();
    }
    // Reusing the same trip with another currency must block saving its draft.
    config.ledger.currencies={base,quote:'GBP'};
    await page.reload();await page.waitForFunction(()=>!document.body.classList.contains('hydrating'));
    assert.match(await page.locator('#status').innerText(),/통화가 다릅니다/);
    assert.equal(await page.evaluate(()=>window.__currencyTest.persistState(window.__currencyTest.captureState())),false);
    await diagnostics.close(context);
  }
  assert.deepEqual(errors,[]);
  console.log('Currency browser checks passed: KRW/IDR, KRW/JPY and EUR/USD, entry, draft reload, CSV, both HTML exports, currency mismatch write block.');
  console.log('Synthetic output: '+output);
} catch(error) {await diagnostics.fail(error);throw error;}
finally {await browser?.close();}
