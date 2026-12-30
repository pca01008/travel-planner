import test from 'node:test';
import assert from 'node:assert/strict';
import { selectSuites,parseCiArgs,browserCommandsForGroup,checkEnvironment,runCommand,verify } from '../scripts/check-ci.mjs';
import {
  BROWSER_ENGINES,
  BROWSER_ENGINE_GROUPS,
  BROWSER_ENGINE_PAIRS,
  CHROMIUM_BROWSER_SUITES,
  CHROMIUM_SUITE_NAMES,
  PARALLEL_BROWSER_GROUPS,
  getChromiumSuitesForGroup,
  getRequiredPreflightEngines,
  validateChromiumSuiteCoverage
} from '../scripts/browser-suites.mjs';
import { parseBrowserArgs } from '../scripts/check-browsers.mjs';
import { mkdtemp,mkdir,readdir,readFile,writeFile,rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
const baseline={platform:'linux',release:'ID=ubuntu\nVERSION_ID="24.04"',node:'24.22.1',npm:'11.19.1',expectedNode:'24.22.1',expectedNpm:'11.19.1'};
test('required environment rejects mismatched tools, OS and browser overrides',()=>{
  checkEnvironment(baseline);
  for(const change of [{platform:'win32'},{release:'ID=ubuntu\nVERSION_ID="26.04"'},{node:'22.22.1'},{npm:''},{channel:'chrome'},{engine:'webkit'}])assert.throws(()=>checkEnvironment({...baseline,...change}));
});
test('full and explicitly partial selections cannot hide unknown or duplicate stages',()=>{
  assert.deepEqual(selectSuites([]),['validate','sql','browser']);assert.deepEqual(selectSuites(['--suite=sql']),['sql']);
  assert.deepEqual(parseCiArgs([]),{suites:['validate','sql','browser'],browserGroup:null});
  assert.deepEqual(parseCiArgs(['--suite=browser']),{suites:['browser'],browserGroup:null});
  for(const group of PARALLEL_BROWSER_GROUPS){
    assert.deepEqual(parseCiArgs(['--suite=browser',`--browser-group=${group}`]),{suites:['browser'],browserGroup:group});
    assert.deepEqual(parseCiArgs([`--browser-group=${group}`,'--suite=browser']),{suites:['browser'],browserGroup:group});
  }
  for(const args of [
    ['--skip-sql'],
    ['--suite=unknown'],
    ['--suite='],
    ['--suite=sql','--suite=sql'],
    ['--browser-group=engines'],
    ['--suite=validate','--browser-group=engines'],
    ['--suite=sql','--browser-group=chromium-a'],
    ['--suite=browser','--browser-group='],
    ['--suite=browser','--browser-group=full'],
    ['--suite=browser','--browser-group=unknown'],
    ['--suite=browser','--browser-group=engines','--browser-group=engines'],
    ['--suite=browser','--browser-group=engines','--browser-group=chromium-a']
  ])assert.throws(()=>parseCiArgs(args),`Expected rejection for ${JSON.stringify(args)}`);

  assert.deepEqual(browserCommandsForGroup(null),[['run','test:browser:smoke'],['run','test:browser']]);
  assert.deepEqual(browserCommandsForGroup('engines'),[['run','test:browser:smoke']]);
  assert.deepEqual(browserCommandsForGroup('chromium-a'),[['run','test:browser','--',`--only=${getChromiumSuitesForGroup('chromium-a').join(',')}`]]);
  assert.deepEqual(browserCommandsForGroup('chromium-b'),[['run','test:browser','--',`--only=${getChromiumSuitesForGroup('chromium-b').join(',')}`]]);
  assert.throws(()=>browserCommandsForGroup('full'));
  assert.deepEqual(getRequiredPreflightEngines(null),['chromium','firefox','webkit']);
  assert.deepEqual(getRequiredPreflightEngines('engines'),['firefox','webkit']);
  assert.deepEqual(getRequiredPreflightEngines('chromium-a'),['chromium']);
  assert.deepEqual(getRequiredPreflightEngines('chromium-b'),['chromium']);
  assert.throws(()=>getRequiredPreflightEngines('unknown'));
});
test('browser runner argument parsing rejects empty, repeated and unknown selections',()=>{
  assert.deepEqual(parseBrowserArgs([]),{only:false,suites:[...CHROMIUM_SUITE_NAMES],modulePath:null});
  assert.deepEqual(parseBrowserArgs(['--only=inputs,drafts']),{only:true,suites:['inputs','drafts'],modulePath:null});
  assert.deepEqual(parseBrowserArgs(['/opt/playwright','--only=inputs']),{only:true,suites:['inputs'],modulePath:'/opt/playwright'});
  for(const args of [
    ['--only='],
    ['--only=inputs,'],
    ['--only=,inputs'],
    ['--only=unknown'],
    ['--only=inputs,inputs'],
    ['--only=inputs','--only=inputs'],
    ['--only=inputs','--only=drafts'],
    ['--unknown'],
    ['one','two']
  ])assert.throws(()=>parseBrowserArgs(args),`Expected rejection for ${JSON.stringify(args)}`);
});
test('browser group definitions cover every Chromium suite and engine pair exactly once and match workflow',async()=>{
  const scriptsDir=path.resolve(import.meta.dirname,'../scripts');
  const discovered=(await readdir(scriptsDir))
    .map(name=>name.match(/^check-(.+)-browser\.mjs$/)?.[1])
    .filter(Boolean)
    .sort();
  const coverage=validateChromiumSuiteCoverage(CHROMIUM_BROWSER_SUITES,discovered);
  assert.equal(coverage.total,discovered.length);
  const groupA=getChromiumSuitesForGroup('chromium-a');
  const groupB=getChromiumSuitesForGroup('chromium-b');
  assert.equal(groupA.length+groupB.length,discovered.length);
  assert.equal(new Set([...groupA,...groupB]).size,discovered.length);
  assert.deepEqual([...groupA,...groupB].sort(),discovered);

  assert.equal(BROWSER_ENGINE_PAIRS.length,6);
  const expectedPairs=BROWSER_ENGINES.flatMap(engine=>BROWSER_ENGINE_GROUPS.map(group=>`${engine}:${group}`));
  assert.deepEqual(BROWSER_ENGINE_PAIRS.map(pair=>`${pair.engine}:${pair.group}`),expectedPairs);
  assert.deepEqual([...BROWSER_ENGINES],['firefox','webkit']);
  assert.deepEqual([...BROWSER_ENGINE_GROUPS],['navigation','dialogs','editing']);

  assert.throws(()=>validateChromiumSuiteCoverage(CHROMIUM_BROWSER_SUITES.slice(1),discovered),/missing/);
  assert.throws(()=>validateChromiumSuiteCoverage([...CHROMIUM_BROWSER_SUITES,CHROMIUM_BROWSER_SUITES[0]],discovered),/Duplicate/);
  assert.throws(()=>validateChromiumSuiteCoverage([...CHROMIUM_BROWSER_SUITES,{suite:'extra-fake',group:'chromium-a'}],discovered),/extra/);
  assert.throws(()=>validateChromiumSuiteCoverage(CHROMIUM_BROWSER_SUITES.map(entry=>({...entry,group:'chromium-a'})),discovered),/no assigned suites/);
  assert.throws(()=>validateChromiumSuiteCoverage([{suite:discovered[0],group:'chromium-c'}],discovered),/unknown group/);

  const workflow=await readFile(new URL('../.github/workflows/validate.yml',import.meta.url),'utf8');
  for(const group of PARALLEL_BROWSER_GROUPS)assert.match(workflow,new RegExp(`"${group}"`));
  assert.match(workflow,/"full"/);
  assert.match(workflow,/--suite=browser --browser-group=\$\{\{ matrix\.group \}\}/);
});
test('missing prerequisites stop before tests; subset success remains PARTIAL',async()=>{
  let calls=0;const execute=async()=>{calls++;return {status:'passed'};};
  const failed=await verify({suites:selectSuites([]),prepare:async()=>{throw Error('Missing SQL');},execute});
  assert.equal(failed.status,'setup-failed');assert.equal(calls,0);assert.ok(Object.values(failed.results).every(item=>item.status==='not-run'));
  const partial=await verify({suites:['validate'],prepare:async()=>({versions:{}}),execute});assert.equal(partial.scope,'PARTIAL');assert.equal(partial.results.sql.status,'not-run');
  const grouped=await verify({suites:['browser'],browserGroup:'chromium-a',prepare:async()=>({versions:{}}),execute});assert.equal(grouped.scope,'PARTIAL');assert.equal(grouped.browserGroup,'chromium-a');
});
test('failed/stale-output validation and browser failure propagate without a full pass',async()=>{
  for(const failure of ['validate','browser']){
    const calls=[];const report=await verify({suites:selectSuites([]),prepare:async()=>({versions:{}}),execute:async suite=>{calls.push(suite);return {status:suite===failure?'failed':'passed',code:suite===failure?1:0};}});
    assert.equal(report.status,'failed');assert.equal(report.results[failure].code,1);if(failure==='validate')assert.deepEqual(calls,['validate']);
  }
});
test('child exit failure, setup failure, deadline and cancellation remain distinct',async()=>{
  assert.equal((await runCommand(process.execPath,['-e','process.exit(7)'],{stdio:'ignore'})).code,7);
  assert.equal((await runCommand('nonexistent-trip-test-program',[],{stdio:'ignore'})).status,'setup-failed');
  assert.equal((await runCommand(process.execPath,['-e','setInterval(()=>{},1000)'],{timeoutMs:60,stdio:'ignore'})).status,'deadline');
  const controller=new AbortController();setTimeout(()=>controller.abort(),60);
  assert.equal((await runCommand(process.execPath,['-e','setInterval(()=>{},1000)'],{signal:controller.signal,stdio:'ignore'})).status,'cancelled');
});
async function buildFixture(t) {
  const root=await mkdtemp(path.join(tmpdir(),'westbound-stale-output-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  await mkdir(path.join(root,'scripts'));
  const trips = ['late', 'early'].map(slug => ({
    slug,
    configEntry: `trips/${slug}/config.js`,
    chrome: { lightThemeColor: '#133128', darkThemeColor: '#0f1a16', backgroundColor: '#f4f6f1' },
    manifest: { name: slug, short_name: slug, description: 'Fixture' }
  }));
  for (const { slug } of trips) await mkdir(path.join(root, 'src/trips', slug, 'icons'), { recursive: true });
  await mkdir(path.join(root,'src/hub'),{recursive:true});
  await mkdir(path.join(root,'src/pwa'),{recursive:true});
  await mkdir(path.join(root,'assets'),{recursive:true});
  const script=path.join(root,'scripts/build-app.mjs');
  await writeFile(script,await readFile(new URL('../scripts/build-app.mjs',import.meta.url)));
  const register = () => writeFile(path.join(root,'src/trips/registry.mjs'),`export const ICON_FILES = ['icon.svg'];\nexport const TRIPS = ${JSON.stringify(trips)};\n`);
  await register();
  await writeFile(path.join(root,'src/hub/index.html'),'<!doctype html>\n<main>{{tripCards}}</main>\n');
  const source=path.join(root,'src/index.html');
  await writeFile(source,'<!doctype html>\n<p>Fixture {{lightThemeColor}}</p>\n');
  for (const [slug, month] of [['late', '10'], ['early', '01']]) {
    const config = {
      tripStart: `2027-${month}-02T09:00:00+09:00`,
      title: `${slug} trip`,
      travelDatesLabel: `2027. ${month}. 02 - ${month}. 08`,
      routeLabel: 'A & B → C'
    };
    await writeFile(path.join(root,'src/trips',slug,'config.js'),`window.TRIP_CONFIG = ${JSON.stringify(config)};\n`);
    await writeFile(path.join(root,'src/trips',slug,'icons','icon.svg'),'<svg/>\n');
  }
  await writeFile(path.join(root,'src/pwa/pwa.js'),'// pwa\n');
  await writeFile(path.join(root,'src/pwa/sw.template.js'),'const VERSION="{{swVersion}}";const SHELL_PATHS={{shellPaths}};\n');
  return { root, source, trips, register, script };
}

test('build rejects a mislabeled legacy snapshot before embedding it', async t => {
  const { root, script, trips: [trip], register } = await buildFixture(t);
  Object.assign(trip, { tripId: trip.slug, schemaVersion: 6 });
  await register();
  const file = path.join(root, 'src/trips', trip.slug, 'snapshot.json');
  const snapshot = { tripId: trip.tripId, revision: 1, content: { schemaVersion: 6, html: '<p>test</p>' } };
  await writeFile(file, JSON.stringify(snapshot));
  assert.equal(spawnSync(process.execPath, [script]).status, 0);
  snapshot.content.currencyCodes = { base: 'KRW', quote: 'IDR' };
  await writeFile(file, JSON.stringify(snapshot));
  const result = spawnSync(process.execPath, [script], { encoding: 'utf8' });
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /currencyCodes mismatch/);
});

test('actual generated-output check rejects changed source without repairing output',async t=>{
  const { root, source, script } = await buildFixture(t);
  assert.equal(spawnSync(process.execPath,[script]).status,0);
  const hub = await readFile(path.join(root, 'index.html'), 'utf8');
  assert.match(hub, /href="\.\/early\/"[\s\S]*2027\. 01\. 02 – 01\. 08[\s\S]*A &amp; B → C[\s\S]*href="\.\/late\/"/);
  const before=await readFile(path.join(root,'early/index.html'),'utf8');
  await writeFile(source,'<!doctype html>\n<p>Changed source</p>\n');
  const result=spawnSync(process.execPath,[script,'--check'],{encoding:'utf8'});
  assert.notEqual(result.status,0);assert.match(result.stderr,/is stale/);
  assert.equal(await readFile(path.join(root,'early/index.html'),'utf8'),before);
});

test('slides are optional per trip, byte-exact and retired independently of the app', async t => {
  const { root, trips: [late, early], register, script } = await buildFixture(t);
  const run = (args = [], error) => {
    const result = spawnSync(process.execPath, [script, ...args], { encoding: 'utf8' });
    if (!error) return assert.equal(result.status, 0, result.stderr);
    assert.notEqual(result.status, 0);
    assert.match(result.stderr, error);
  };
  const read = file => readFile(path.join(root, file), 'utf8');
  const deck = '<!doctype html>\r\n<title>{{palette}}</title>\r\n';
  const image = Buffer.from([0, 255, 13, 10]);
  const asset = 'late/slide-assets/images/cover.webp';
  run();
  const original = await read('index.html');
  const worker = await read('late/sw.js');
  assert.doesNotMatch(original, /slides\.html|슬라이드|trip-album/);
  assert.equal(original.match(/<a class="trip-card"/g).length, 2);

  late.slides = { assets: ['images/cover.webp'] };
  await register();
  run([], /ENOENT.*slides\.html/);
  await writeFile(path.join(root, 'src/trips/late/slides.html'), deck);
  run([], /ENOENT.*cover\.webp/);
  await mkdir(path.join(root, 'src/trips/late/slide-assets/images'), { recursive: true });
  await writeFile(path.join(root, 'src/trips', asset), image);
  run();
  const one = await read('index.html');
  assert.match(one, /<a class="trip-card" href="\.\/early\/"/);
  assert.deepEqual([...one.matchAll(/href="([^"]+)"/g)].map(m => m[1]), ['./early/', './late/', './late/slides.html']);
  const [, plan, album] = one.match(/<a [^>]*>.*?<\/a>/gs);
  assert.match(plan, /aria-label="일정 보기 \(late trip\)"/);
  assert.match(plan, /<strong[^>]*>late trip<\/strong>.*>일정 보기</s);
  assert.match(album, /aria-label="슬라이드 보기 \(late trip\)"/);
  assert.match(album, /class="trip-album" aria-hidden="true">\s*<img src="\.\/late\/icons\/icon.svg" alt=""/);
  assert.doesNotMatch(one, /cover\.webp|slide-assets|iframe/);
  assert.equal(await read('late/sw.js'), worker);
  assert.equal(await read('late/slides.html'), deck);
  assert.deepEqual(await readFile(path.join(root, asset)), image);
  run(['--check']);
  await writeFile(path.join(root, asset), 'wrong');
  run(['--check'], /cover\.webp is stale/);
  assert.equal(await read(asset), 'wrong');
  await rm(path.join(root, 'late/slides.html'));
  run(['--check'], /slides\.html is stale \(missing\)/);

  const thumbnails = ['first.webp', 'second.webp', 'front.webp'];
  early.slides = { assets: [], thumbnails: ['../index.html'] };
  await register();
  run([], /Invalid slide asset/);
  early.slides = { assets: [], thumbnails };
  await register();
  await writeFile(path.join(root, 'src/trips/early/slides.html'), deck);
  run([], /ENOENT.*first\.webp/);
  await mkdir(path.join(root, 'src/trips/early/slide-assets'));
  for (const file of thumbnails) await writeFile(path.join(root, 'src/trips/early/slide-assets', file), image);
  run();
  const both = await read('index.html');
  assert.deepEqual([...both.matchAll(/href="([^"]+)"/g)].map(m => m[1]), ['./early/', './early/slides.html', './late/', './late/slides.html']);
  assert.equal(both.match(/슬라이드\s*<\/a>/g).length, 2);
  assert.deepEqual([...both.matchAll(/src="\.\/early\/slide-assets\/([^"]+)"/g)].map(m => m[1]), thumbnails);
  assert.doesNotMatch(await read('early/sw.js'), /slide-assets|slides\.html/);
  await writeFile(path.join(root, 'early/slide-assets/front.webp'), 'stale');
  run(['--check'], /front\.webp is stale/);
  run();
  assert.doesNotMatch(both, /<a class="trip-card"/);
  await writeFile(path.join(root, 'early/slides.html'), 'old');
  run(['--check'], /slides\.html is stale/);

  late.slides.assets = ['../index.html'];
  await register();
  run([], /Invalid slide asset/);
  late.slides.assets = [];
  await register();
  run(['--check'], /cover\.webp is stale \(retired\)/);
  run();
  await assert.rejects(read(asset), { code: 'ENOENT' });
  delete late.slides;
  delete early.slides;
  await register();
  run(['--check'], /slides\.html is stale \(retired\)/);
  run();
  run(['--check']);
  assert.equal(await read('index.html'), original);
  await assert.rejects(read('late/slides.html'), { code: 'ENOENT' });
  await assert.rejects(read('early/slides.html'), { code: 'ENOENT' });
  await assert.rejects(read('early/slide-assets/front.webp'), { code: 'ENOENT' });
  assert.equal(await read('src/trips/early/slides.html'), deck);
});
