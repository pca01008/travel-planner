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
import { mkdtemp,mkdir,readdir,readFile,writeFile } from 'node:fs/promises';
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
test('actual generated-output check rejects changed source without repairing output',async()=>{
  const root=await mkdtemp(path.join(tmpdir(),'westbound-stale-output-'));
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
  await writeFile(path.join(root,'src/trips/registry.mjs'),`export const ICON_FILES = ['icon.svg'];\nexport const TRIPS = ${JSON.stringify(trips)};\n`);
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
  assert.equal(spawnSync(process.execPath,[script]).status,0);
  const hub = await readFile(path.join(root, 'index.html'), 'utf8');
  assert.match(hub, /href="\.\/early\/"[\s\S]*2027\. 01\. 02 – 01\. 08[\s\S]*A &amp; B → C[\s\S]*href="\.\/late\/"/);
  const before=await readFile(path.join(root,'early/index.html'),'utf8');
  await writeFile(source,'<!doctype html>\n<p>Changed source</p>\n');
  const result=spawnSync(process.execPath,[script,'--check'],{encoding:'utf8'});
  assert.notEqual(result.status,0);assert.match(result.stderr,/is stale/);
  assert.equal(await readFile(path.join(root,'early/index.html'),'utf8'),before);
});
