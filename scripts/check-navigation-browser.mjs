import { injectBrowserFixture } from './browser-fixtures.mjs';
// Legacy refinement regression checks, with synthetic data and no production requests.
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { readFile, mkdir } from 'node:fs/promises';
import { fileURLToPath, pathToFileURL } from 'node:url';
import path from 'node:path';
import { readBrowserFixture, selectTripTab, selectTheme, ensureExpenseEntryOpen } from './browser-fixtures.mjs';
import { createBrowserDiagnostics } from './browser-diagnostics.mjs';
const playwright = await import(process.argv[2] ? pathToFileURL(process.argv[2]).href : 'playwright');
const engine = process.env.TRIP_BROWSER_ENGINE || 'chromium';
assert.ok(['chromium', 'firefox', 'webkit'].includes(engine), `Unsupported browser: ${engine}`);
const root = new URL('../us-west-2027/', import.meta.url);
const diagnostics = await createBrowserDiagnostics(`navigation-${engine}`);
const output = diagnostics.output;
await mkdir(output, { recursive: true });
const source = injectBrowserFixture((await readFile(new URL('index.html', root), 'utf8'))
  .replace('data-offline="false"', 'data-offline="true"')
  .replace(/<script id="pwaRegistration"[^>]*><\/script>/, '')
  .replace(/<script src="[^"]*supabase[^"]*"[^>]*><\/script>/, ''), 'window.__navigationTest={captureState,applyStatePreservingInputs,updateTripProgress,updateWorldClocks};');
const server = createServer(async (req, res) => {
  const file = new URL(req.url, 'http://localhost').pathname.slice(1) || 'index.html';
  if (!/^(index\.html|trip-config\.js|(?:assets|icons)\/[\w.-]+)$/.test(file)) { res.writeHead(404).end(); return; }
  try {
    const content = file === 'index.html' ? source : await readBrowserFixture(new URL(file, root));
    res.writeHead(200, { 'Content-Type': file.endsWith('.html') ? 'text/html; charset=utf-8' : file.endsWith('.js') ? 'text/javascript; charset=utf-8' : file.endsWith('.woff2') ? 'font/woff2' : file.endsWith('.webp') ? 'image/webp' : 'image/png' }); res.end(content);
  } catch { res.writeHead(404).end(); }
});
await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
const origin = `http://127.0.0.1:${server.address().port}`;
const ready = async page => {
  await page.waitForFunction(() => window.__navigationTest && !document.body.classList.contains('hydrating'));
  const fonts = await page.evaluate(async () => {
    const loaded = await document.fonts.load('700 16px "Pretendard Variable"', '여행 ABC 0123 ₩$');
    return { loaded: loaded.length, family: getComputedStyle(document.body).fontFamily };
  });
  assert.ok(fonts.loaded > 0, 'Real Pretendard font must load before layout checks');
  assert.equal(fonts.family.split(',')[0].trim().replaceAll('"','').replaceAll("'",''), 'Pretendard Variable');
};
let browser;
try {
  browser = await playwright[engine].launch({ headless: true, ...(engine === 'chromium' && process.env.PWA_BROWSER_CHANNEL ? { channel: process.env.PWA_BROWSER_CHANNEL } : {}) });
  diagnostics.scenario('visitor date boundaries');
  for (const timezoneId of ['Asia/Seoul', 'America/Los_Angeles']) {
    const context = await diagnostics.context(browser, { timezoneId, serviceWorkers: 'block' });
    await context.route('**/*', route => route.request().url().startsWith(origin) ? route.continue() : route.abort());
    const page = await context.newPage();
    const offset = timezoneId === 'Asia/Seoul' ? '+09:00' : '-08:00';
    for (const [date, selected] of [['2027-01-20T23:59:59','prep'],['2027-01-21T00:00:00','d1'],['2027-01-25T12:00:00','d5'],['2027-01-31T23:59:59','d11'],['2027-02-01T00:00:00','money']]) {
      await page.goto(origin + '/?previewDate=' + encodeURIComponent(date + offset));await ready(page);
      assert.equal(await page.locator('.day-radio:checked').getAttribute('id'), selected, timezoneId + date);
      await page.locator('#nav-schedule').click();
      assert.equal(await page.locator('.day-radio:checked').getAttribute('id'), /^d/.test(selected) ? selected : 'd1');
    }
    // The same instant crosses a different local day in the two visitor zones.
    await page.goto(origin + '/?previewDate=2027-01-21T00:00:00Z');await ready(page);
    assert.equal(await page.locator('.day-radio:checked').getAttribute('id'), timezoneId === 'Asia/Seoul' ? 'd1' : 'prep');
    await diagnostics.close(context);
  }
  diagnostics.scenario('section state, draft input and refresh');
  const context = await diagnostics.context(browser, { viewport: { width: 390, height: 844 }, ...(engine === 'firefox' ? {} : { isMobile: true }), hasTouch: true, reducedMotion: 'reduce', serviceWorkers: 'block' });
  await context.route('**/*', route => route.request().url().startsWith(origin) ? route.continue() : route.abort());
  const page = await context.newPage();page.setDefaultTimeout(10000);
  await page.goto(origin);await ready(page);
  await selectTripTab(page, 'd4', true);await page.locator('#timetableViewBtn').tap();
  await page.locator('[data-tt-range="1"]').tap();await page.locator('#timetableNext').tap();
  const start = await page.locator('#timetableStart').inputValue();
  assert.equal(start, '4', 'Next from D4 selects D5 index');
  assert.equal(await page.locator('#d5').isChecked(), true, 'Timetable navigation syncs selected date tab');
  await selectTripTab(page, 'money', true);
  assert.equal(await page.locator('.tabs').isVisible(), false);assert.equal(await page.locator('#scheduleViewSwitch').isVisible(), false);
  assert.equal(await page.locator('.expense-entry-toggle').isVisible(), true, 'Mobile ledger entry starts collapsed');
  await ensureExpenseEntryOpen(page, true);
  await page.locator('#expenseName').fill('입력 중인 경비');await page.locator('#expenseUsd').fill('12.34');
  await selectTripTab(page, 'prep', true);await page.locator('#nav-schedule').tap();
  assert.equal(await page.locator('#d5').isChecked(), true);assert.equal(await page.locator('#timetableView').isVisible(), true);
  assert.equal(await page.locator('#timetableStart').inputValue(), start);
  await page.evaluate(() => { const api=window.__navigationTest;api.applyStatePreservingInputs(api.captureState());api.updateTripProgress();api.updateWorldClocks(); });
  assert.equal(await page.locator('#d5').isChecked(), true);assert.equal(await page.locator('#timetableView').isVisible(), true);
  await page.locator('#listViewBtn').tap();
  assert.equal(await page.locator('main .day5.is-active').isVisible(), true, 'Returning to list opens synchronized D5');
  await page.locator('#timetableViewBtn').tap();
  await page.locator('[data-tt-range="all"]').tap();
  await selectTripTab(page, 'd2', true);
  assert.equal(await page.locator('#timetableStart').inputValue(), '1', 'Selecting a date tab from All days opens 1-day view for that date');
  assert.equal(await page.locator('#timetableOverview').isHidden(), true);
  await selectTripTab(page, 'money', true);
  assert.equal(await page.locator('#expenseName').inputValue(), '입력 중인 경비');assert.equal(await page.locator('#expenseUsd').inputValue(), '12.34');
  await page.locator('#addExpense .button-icon').tap();await page.waitForFunction(() => document.querySelectorAll('#expenses .expense').length === 1);
  await page.locator('[data-edit-expense]').tap();await page.locator('#expenseEditName').fill('수정한 경비');await page.locator('#expenseEditSave').tap();
  await page.waitForFunction(() => document.querySelector('#expenses .expense-primary b').textContent === '수정한 경비');
  await selectTripTab(page, 'prep', true);await selectTripTab(page, 'money', true);
  assert.equal(await page.locator('#expenses .expense-primary b').textContent(), '수정한 경비');
  await page.reload();await ready(page);await selectTripTab(page, 'money', true);
  assert.equal(await page.locator('#expenses .expense-primary b').textContent(), '수정한 경비', 'Offline draft survives reload');
  diagnostics.scenario('theme menu keyboard and focus');
  await page.locator('#themeToggle').click();assert.equal(await page.locator('#themeToggle').getAttribute('aria-expanded'), 'true');
  await page.keyboard.press('Escape');assert.equal(await page.locator('#themeMenu').isHidden(), true);assert.equal(await page.locator('#themeToggle').evaluate(el => el === document.activeElement), true);
  await page.keyboard.press('Enter');await page.keyboard.press('ArrowRight');
  assert.equal(await page.locator('html').getAttribute('data-theme-preference'), 'dark');assert.equal(await page.locator('#themeMenu').isHidden(), true);
  assert.equal(await page.locator('#themeToggle').evaluate(el => el === document.activeElement), true);
  await page.locator('#themeToggle').click();await page.keyboard.press('Tab');
  assert.equal(await page.locator('#themeMenu').isHidden(), true);assert.equal(await page.locator('#themeToggle').evaluate(el => el === document.activeElement), false);
  await page.locator('#themeToggle').click();await page.locator('.hero-copy .title').click({position:{x:4,y:4}});assert.equal(await page.locator('#themeMenu').isHidden(), true);
  await page.locator('#themeToggle').click();await page.locator('#themeToggle').click();assert.equal(await page.locator('#themeMenu').isHidden(), true);
  diagnostics.scenario('tools menu keyboard and focus');
  await page.locator('#toolsToggle').click();assert.equal(await page.locator('#toolsToggle').getAttribute('aria-expanded'), 'true');
  assert.equal(await page.locator('#toolsMenu').isVisible(), true);
  assert.equal(await page.locator('#toolsMenu #versionsBtn').count(), 0, 'V1 moves #versionsBtn out of #toolsMenu');
  assert.equal(await page.locator('.editor-bar #versionsBtn').count(), 1, 'V1 places #versionsBtn in .editor-bar');
  await page.keyboard.press('Escape');assert.equal(await page.locator('#toolsMenu').isHidden(), true);assert.equal(await page.locator('#toolsToggle').evaluate(el => el === document.activeElement), true);
  await page.locator('#toolsToggle').click();await page.locator('.hero-copy .title').click({position:{x:4,y:4}});assert.equal(await page.locator('#toolsMenu').isHidden(), true);
  diagnostics.scenario('U4 sticky offset measurement and U8 timetable resize crossing');
  {
    await page.setViewportSize({width:390,height:844});
    await selectTripTab(page,'d1',true);
    await page.locator('#listViewBtn').tap();
    const stickyMetrics=await page.evaluate(()=>{
      const s=getComputedStyle(document.documentElement);
      return {tabs:parseFloat(s.getPropertyValue('--tabs-height'))||0,bar:parseFloat(s.getPropertyValue('--editor-bar-height'))||0,total:parseFloat(s.getPropertyValue('--sticky-top-offset'))||0};
    });
    assert.ok(stickyMetrics.tabs>0&&stickyMetrics.bar>0&&stickyMetrics.total>=stickyMetrics.tabs+stickyMetrics.bar-1,'U4 measures sticky bar heights into CSS variables');
    // U8: Fresh page follows 620px breakpoint before and after open until explicit range choice.
    const u8Page=await context.newPage();
    await u8Page.setViewportSize({width:700,height:844});
    await u8Page.goto(origin);await ready(u8Page);
    await selectTripTab(u8Page,'d3');
    await u8Page.setViewportSize({width:500,height:844});
    await u8Page.locator('#timetableViewBtn').click();
    assert.equal(await u8Page.locator('[data-tt-range="1"]').getAttribute('aria-pressed'),'true','U8 tracks narrow breakpoint even before first timetable open');
    assert.equal(await u8Page.locator('#timetableStart').inputValue(),'2');
    await u8Page.setViewportSize({width:700,height:844});
    await u8Page.waitForFunction(()=>document.querySelector('[data-tt-range="all"]')?.getAttribute('aria-pressed')==='true');
    assert.equal(await u8Page.locator('#timetableStart').inputValue(),'2','U8 preserves timetableStart across resize');
    await u8Page.locator('[data-tt-range="1"]').click();
    await u8Page.setViewportSize({width:500,height:844});
    await u8Page.setViewportSize({width:700,height:844});
    await u8Page.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))));
    assert.equal(await u8Page.locator('[data-tt-range="1"]').getAttribute('aria-pressed'),'true','U8 stops overriding range after explicit user choice');
    await u8Page.close();
  }
  diagnostics.scenario('compact phone header and first task controls');
  for(const width of [320,390]){
    await page.setViewportSize({width,height:900});
    for(const [section,selector] of [['prep','.prepday input[type="checkbox"]'],['money','.expense-entry-toggle']]){
      await selectTripTab(page,section,true);
      const geometry=await page.evaluate(selector=>{
        window.scrollTo({top:0,behavior:'instant'});
        const bounds=selector=>document.querySelector(selector).getBoundingClientRect();
        const heading=bounds('.hero-copy .title'),theme=bounds('#themeToggle'),clocks=bounds('.world-clocks'),dday=bounds('#tripProgress');
        const tripLink=bounds('.trip-list-link');
        return {sameRow:tripLink.top<theme.bottom&&theme.top<tripLink.bottom&&tripLink.right<=theme.left,
          listAboveHeading:tripLink.bottom<=heading.top,
          cover:getComputedStyle(document.querySelector('.hero-top')).backgroundImage,
          height:bounds('header').height,
          ddayVisible:dday.width>0&&dday.height>0&&dday.bottom<=bounds('header').bottom+1,
          clocksBelow:clocks.top>=bounds('.hero-meta').bottom,
          clockText:['#homeClock','#destinationClock'].map(selector=>document.querySelector(selector).textContent),
          control:bounds(selector).bottom,nav:bounds('.bottom-nav').top};
      },selector);
      assert.equal(geometry.sameRow,true,`theme beside trip list link / ${width}px`);
      assert.equal(geometry.listAboveHeading,true,`trip list link above heading / ${width}px`);
      assert.equal(geometry.ddayVisible,true,`header D-Day visible / ${width}px`);
      assert.equal(geometry.clocksBelow,true);
      assert.match(geometry.cover,/canyon-sunset\.webp/);
      assert.ok(geometry.height<=245,`compact canyon header / ${width}px: ${geometry.height}`);
      for(const clock of geometry.clockText)assert.match(clock,/^\d{2}:\d{2}$/);
      assert.ok(geometry.control<=geometry.nav,`${section} first control visible above navigation / ${width}px`);
    }
    await page.locator('#themeStorageStatus').evaluate(el=>{el.textContent='설정을 저장할 수 없어 이번 실행에만 적용됩니다.';el.hidden=false;});
    assert.ok(await page.locator('#themeStorageStatus').evaluate(el=>{
      const warning=el.getBoundingClientRect(),title=document.querySelector('.hero-copy .title').getBoundingClientRect();
      return warning.left>=0&&warning.right<=innerWidth&&warning.bottom<=title.top;
    }),'Theme storage warning fits above the heading');
    await page.locator('#themeStorageStatus').evaluate(el=>el.hidden=true);
  }
  diagnostics.scenario('responsive geometry, themes and screenshots');
  await ensureExpenseEntryOpen(page, true);
  for (const theme of ['light','dark']) {
    await selectTheme(page, theme);
    for (const width of [320,390,519,520,521,620,621,680,681,768,899,900,901,1023,1024,1100,1280,1440,1920]) {
      await page.setViewportSize({ width, height: 900 });
      await page.locator('#themeToggle').click();
      const geometry=await page.evaluate(() => {
        const menu=document.querySelector('#themeMenu').getBoundingClientRect(),add=document.querySelector('#addExpense'),rect=add.getBoundingClientRect(),nav=document.querySelector('.bottom-nav').getBoundingClientRect();
        return { overflow:document.documentElement.scrollWidth>innerWidth, menu:[menu.left,menu.right], add:[rect.width,rect.height,add.scrollWidth,add.clientWidth], nav:nav.bottom, overlap:rect.top < document.querySelector('#expenseUsd').getBoundingClientRect().bottom && rect.bottom > document.querySelector('#expenseUsd').getBoundingClientRect().top && rect.left < document.querySelector('#expenseUsd').getBoundingClientRect().right, hit:document.elementFromPoint(menu.right-12,menu.bottom-12)?.closest('#themeMenu')?.id };
      });
      assert.equal(geometry.overflow,false,`overflow ${theme} ${width}`);assert.ok(geometry.menu[0]>=0&&geometry.menu[1]<=width,`menu ${width}`);assert.equal(geometry.hit,'themeMenu');
      assert.ok(geometry.add[1]>=44&&geometry.add[2]<=geometry.add[3],`add ${width}`);assert.equal(geometry.nav,900);assert.equal(geometry.overlap,false,`currency/add overlap ${width}`);
      const navigation=await page.evaluate(() => {
        const nav=document.querySelector('.bottom-nav').getBoundingClientRect(),buttons=[...document.querySelectorAll('.bottom-nav button')].map(el=>el.getBoundingClientRect());
        return { left:nav.left,top:nav.top,right:nav.right,buttons:buttons.map(r=>({left:r.left,top:r.top,bottom:r.bottom})),contentLeft:document.querySelector('main').getBoundingClientRect().left };
      });
      assert.equal(navigation.left,0);
      if(width>=1024){
        assert.equal(navigation.top,0);assert.ok(navigation.right<=navigation.contentLeft,`sidebar/content ${width}`);
        assert.ok(navigation.buttons.every((r,i)=>i===0||r.top>=navigation.buttons[i-1].bottom),`vertical menu ${width}`);
      }else{
        assert.equal(navigation.right,width);assert.ok(navigation.top>800);
        assert.ok(navigation.buttons.every(r=>r.top===navigation.buttons[0].top),`bottom menu ${width}`);
      }
      if ([320,390,768,1440].includes(width)) await page.screenshot({ path:path.join(output, `${theme}-${width}-menu.png`) });
      await page.keyboard.press('Escape');
      await page.locator('#expenses .expense').last().scrollIntoViewIfNeeded();
      await page.evaluate(() => window.scrollTo(0,document.documentElement.scrollHeight));
      assert.ok(await page.locator('#expenses .expense').last().evaluate(el=>{
        const row=el.getBoundingClientRect(),nav=document.querySelector('.bottom-nav').getBoundingClientRect();
        return innerWidth>=1024?row.left>=nav.right&&row.bottom<=innerHeight:row.bottom<=nav.top;
      }),`last row ${width}`);
      if ([320,1440].includes(width)) await page.screenshot({ path:path.join(output, `${theme}-${width}-ledger.png`), fullPage:true });
      if ([320,390,768,1440].includes(width)) {
        for (const section of ['d1','prep']) {
          await selectTripTab(page, section);
          if (section === 'd1') await page.locator('#listViewBtn').click();
          assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `${section} overflow ${theme} ${width}`);
          await page.screenshot({ path:path.join(output, `${theme}-${width}-${section}.png`), fullPage:true });
        }
        await selectTripTab(page, 'money');
      }
    }
  }
  diagnostics.scenario('desktop keyboard navigation, resize and print');
  await page.setViewportSize({width:1280,height:900});
  await page.locator('#nav-schedule').focus();await page.keyboard.press('Enter');
  assert.equal(await page.locator('#nav-schedule').getAttribute('aria-current'),'page');
  const centerHits=selector=>page.locator(selector).evaluate(el=>{
    const r=el.getBoundingClientRect();
    return el.contains(document.elementFromPoint(r.left+r.width/2,r.top+r.height/2));
  });
  for(const selector of ['#editBtn','#saveBtn','#toolsToggle'])assert.ok(await centerHits(selector),selector+' after section switch');
  await selectTripTab(page,'d2');await page.locator('#listViewBtn').click();
  const stickyTabs=await page.evaluate(()=>{
    const header=document.querySelector('header').getBoundingClientRect();
    window.scrollTo({top:Math.round(header.bottom+window.scrollY+36),behavior:'instant'});
    const tabs=document.querySelector('.tabs'),rect=tabs.getBoundingClientRect(),nav=document.querySelector('.bottom-nav').getBoundingClientRect(),bar=document.querySelector('.editor-bar').getBoundingClientRect();
    const y=Math.round(rect.top+rect.height/2);
    return {top:rect.top,left:rect.left,right:rect.right,navRight:nav.right,width:innerWidth,radius:getComputedStyle(tabs).borderRadius,barCrosses:bar.top<rect.bottom,hits:[rect.left+8,bar.left+40,rect.left+rect.width/2,rect.right-8].every(x=>Boolean(document.elementFromPoint(x,y)?.closest('.tabs')))};
  });
  assert.ok(Math.abs(stickyTabs.top)<=1&&stickyTabs.left===stickyTabs.navRight&&stickyTabs.right===stickyTabs.width&&stickyTabs.radius==='0px','Desktop sticky tabs span the full content width cleanly');
  assert.equal(stickyTabs.barCrosses,true);assert.equal(stickyTabs.hits,true,'Sticky tabs stay above scrolling editor bar on desktop');
  await page.locator('#editBtn').focus();
  assert.ok(await centerHits('#editBtn'),'focus reveals the editor bar under pinned tabs');
  await page.setViewportSize({width:1080,height:900});
  const scrollEdges=await page.evaluate(()=>{
    const tabs=document.querySelector('.tabs'),prev=document.querySelector('#tabsPrev'),next=document.querySelector('#tabsNext');
    return [0,120].map(left=>{tabs.scrollTo({left,behavior:'instant'});const t=tabs.getBoundingClientRect(),p=prev.getBoundingClientRect(),n=next.getBoundingClientRect();return {overflow:tabs.scrollWidth>tabs.clientWidth,leftFlush:Math.abs(p.left-t.left)<=1,rightFlush:Math.abs(n.right-t.right)<=1};});
  });
  assert.ok(scrollEdges.every(e=>e.overflow&&e.leftFlush&&e.rightFlush),'Desktop tab scroll arrows stay flush with edges when tabs overflow');
  await page.setViewportSize({width:1280,height:900});
  await page.evaluate(()=>window.scrollTo({top:0,behavior:'instant'}));
  await page.locator('#nav-schedule').focus();
  await page.keyboard.press('Tab');await page.keyboard.press('Enter');
  assert.equal(await page.locator('#tab-prep').getAttribute('aria-current'),'page');
  await page.keyboard.press('Tab');await page.keyboard.press('Space');
  assert.equal(await page.locator('#tab-money').getAttribute('aria-current'),'page');
  await page.setViewportSize({width:390,height:844});
  assert.equal(await page.locator('#tab-money').getAttribute('aria-current'),'page');
  await page.setViewportSize({width:1280,height:900});
  await page.emulateMedia({media:'print'});
  assert.equal(await page.locator('.bottom-nav').isVisible(),false);
  assert.equal(await page.locator('body').evaluate(el=>getComputedStyle(el).paddingLeft),'0px');
  await page.emulateMedia({media:'screen'});
  await page.evaluate(()=>document.documentElement.dataset.artifactType='readonly');
  assert.equal(await page.locator('body').evaluate(el=>getComputedStyle(el).paddingLeft),'0px');
  await page.evaluate(()=>delete document.documentElement.dataset.artifactType);
  // Reduced visual viewport approximates the layout available above a keyboard.
  await page.setViewportSize({ width:390,height:360 });await ensureExpenseEntryOpen(page);await page.locator('#expenseName').focus();await page.locator('#addExpense').scrollIntoViewIfNeeded();
  assert.ok(await page.locator('#addExpense').evaluate(el=>el.getBoundingClientRect().bottom<=document.querySelector('.bottom-nav').getBoundingClientRect().top));
  await page.setViewportSize({width:640,height:450});await page.evaluate(()=>document.documentElement.style.zoom='2');
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
  assert.ok(await page.locator('.hero-copy .title').evaluate(el=>{
    const title=el.getBoundingClientRect(),theme=document.querySelector('#themeToggle').getBoundingClientRect();
    return title.right<=theme.left||theme.bottom<=title.top;
  }),'Theme control stays clear of the heading at 200% zoom');
  await page.evaluate(()=>document.documentElement.style.zoom='');
  await page.setViewportSize({width:390,height:844});
  await page.locator('[data-remove-expense]').click();await page.locator('#noticeDialog').getByRole('button',{name:'삭제',exact:true}).click();
  await page.waitForFunction(()=>document.querySelectorAll('#expenses .expense').length===0);
  await diagnostics.close(context);
  diagnostics.scenario('unavailable font keeps the interface usable');
  const fallback = await diagnostics.context(browser, { viewport: { width: 320, height: 844 }, serviceWorkers: 'block' });
  await fallback.route('**/*', route => route.request().url().endsWith('.woff2') || !route.request().url().startsWith(origin) ? route.abort() : route.continue());
  const fallbackPage = await fallback.newPage();
  await fallbackPage.goto(origin);await fallbackPage.waitForFunction(() => !document.body.classList.contains('hydrating'));
  await fallbackPage.evaluate(() => document.fonts.ready);
  assert.equal(await fallbackPage.locator('.title').isVisible(), true);
  await fallbackPage.locator('#nav-schedule').click();
  await fallbackPage.locator('#tab-money').click();
  assert.equal(await fallbackPage.locator('.expense-entry-toggle').isVisible(), true);
  await ensureExpenseEntryOpen(fallbackPage);
  assert.equal(await fallbackPage.locator('#expenseName').isVisible(), true);
  assert.ok(await fallbackPage.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  await diagnostics.close(fallback);
  console.log(`${engine}: Navigation/date boundaries, drafts, theme focus, responsive layout and ledger CRUD passed. Screenshots: ${output}`);
} catch(error) { await diagnostics.fail(error);throw error; }
finally { await browser?.close();await new Promise(resolve=>server.close(resolve)); }
