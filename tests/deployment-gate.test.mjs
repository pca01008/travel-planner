import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile, mkdtemp, mkdir, copyFile, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { TRIPS, HUB_SHARE, ICON_FILES } from '../src/trips/registry.mjs';
const workflow=await readFile(new URL('../.github/workflows/validate.yml',import.meta.url),'utf8');
const SAMPLE_SHA='0123456789abcdef0123456789abcdef01234567';
const OTHER_SHA='fedcba9876543210fedcba9876543210fedcba98';
test('the actual aggregate command rejects failure, cancellation, missing, skipped and bad-output checks',()=>{
  const command=workflow.match(/run: node (scripts\/require-validation\.mjs)/)[1];
  const script=fileURLToPath(new URL('../'+command,import.meta.url));
  const run=(needs,extraEnv={})=>spawnSync(process.execPath,[script],{
    env:{
      ...process.env,
      RESULTS:JSON.stringify(needs),
      EXPECTED_SHA:SAMPLE_SHA,
      EVENT_NAME:'push',
      REF:'refs/heads/main',
      REPEAT_BOUNDARIES:'',
      ...extraEnv
    },
    stdio:'ignore'
  }).status;
  const parallelOutputs={engines:SAMPLE_SHA,chromium_a:SAMPLE_SHA,chromium_b:SAMPLE_SHA,full:''};
  const success={validate:{result:'success'},sql:{result:'success'},browser:{result:'success',outputs:parallelOutputs}};
  const repeatSuccess={validate:{result:'success'},sql:{result:'success'},browser:{result:'success',outputs:{engines:'',chromium_a:'',chromium_b:'',full:SAMPLE_SHA}}};

  // Ordinary parallel runs (push to main, PR, work-branch dispatch without repeat, main dispatch even with repeat=true)
  assert.equal(run(success),0);
  assert.equal(run({...success,browser:{result:'success',outputs:{engines:SAMPLE_SHA,chromium_a:SAMPLE_SHA,chromium_b:SAMPLE_SHA}}}),0);
  assert.equal(run(success,{EVENT_NAME:'pull_request',REF:'refs/pull/42/merge',REPEAT_BOUNDARIES:''}),0);
  assert.equal(run(success,{EVENT_NAME:'workflow_dispatch',REF:'refs/heads/work',REPEAT_BOUNDARIES:'false'}),0);
  assert.equal(run(success,{EVENT_NAME:'workflow_dispatch',REF:'refs/heads/main',REPEAT_BOUNDARIES:'true'}),0);

  // Repeat mode on a manual work-branch run
  const repeatEnv={EVENT_NAME:'workflow_dispatch',REF:'refs/heads/work',REPEAT_BOUNDARIES:'true'};
  assert.equal(run(repeatSuccess,repeatEnv),0);
  assert.equal(run({...repeatSuccess,browser:{result:'success',outputs:{full:SAMPLE_SHA}}},repeatEnv),0);

  // Job failure, cancellation, skipping
  for(const name of Object.keys(success))for(const result of ['failure','cancelled','skipped'])assert.notEqual(run({...success,[name]:{...success[name],result}}),0,`${name}: ${result}`);
  for(const needs of [{validate:success.validate}, {...success,extra:{result:'success'}}, {unrelated:success.validate,sql:success.sql,browser:success.browser}, null])assert.notEqual(run(needs),0);

  // Green matrix with missing, empty, wrong-commit, or unexpected outputs
  for(const key of ['engines','chromium_a','chromium_b']){
    const omitted={...parallelOutputs};delete omitted[key];
    assert.notEqual(run({...success,browser:{result:'success',outputs:omitted}}),0,`missing ${key}`);
    assert.notEqual(run({...success,browser:{result:'success',outputs:{...parallelOutputs,[key]:''}}}),0,`empty ${key}`);
    assert.notEqual(run({...success,browser:{result:'success',outputs:{...parallelOutputs,[key]:OTHER_SHA}}}),0,`wrong SHA ${key}`);
  }
  assert.notEqual(run({...success,browser:{result:'success'}}),0,'missing outputs object');
  assert.notEqual(run({...success,browser:{result:'success',outputs:{...parallelOutputs,full:SAMPLE_SHA}}}),0,'unexpected full output');
  assert.notEqual(run({...success,browser:{result:'success',outputs:{...parallelOutputs,extra:SAMPLE_SHA}}}),0,'unknown output key');
  assert.notEqual(run(repeatSuccess,{EVENT_NAME:'push',REF:'refs/heads/main',REPEAT_BOUNDARIES:'true'}),0,'push cannot use full-only output');
  assert.notEqual(run(repeatSuccess,{EVENT_NAME:'workflow_dispatch',REF:'refs/heads/main',REPEAT_BOUNDARIES:'true'}),0,'main dispatch cannot use full-only output');
  assert.notEqual(run(success,repeatEnv),0,'repeat mode requires full output');
  assert.notEqual(run({...repeatSuccess,browser:{result:'success',outputs:{full:OTHER_SHA}}},repeatEnv),0,'repeat mode wrong SHA');
  assert.notEqual(run({...repeatSuccess,browser:{result:'success',outputs:{full:SAMPLE_SHA,engines:SAMPLE_SHA}}},repeatEnv),0,'repeat mode unexpected group output');

  // Invalid/missing context environment variables
  assert.notEqual(run(success,{EXPECTED_SHA:''}),0);
  assert.notEqual(run(success,{EXPECTED_SHA:'not-a-sha'}),0);
  assert.notEqual(run(success,{EVENT_NAME:''}),0);
  assert.notEqual(run(success,{REF:''}),0);
  assert.notEqual(run(success,{REPEAT_BOUNDARIES:'yes'}),0);
  assert.notEqual(spawnSync(process.execPath,[script],{env:{...process.env,RESULTS:'invalid JSON',EXPECTED_SHA:SAMPLE_SHA,EVENT_NAME:'push',REF:'refs/heads/main',REPEAT_BOUNDARIES:''},stdio:'ignore'}).status,0);
});
test('publication requires aggregate and same-commit artifact, only main pushes deploy',()=>{
  const browser=workflow.split('\n  browser:')[1].split('\n  required:')[0];
  assert.match(browser,/needs: validate/);
  assert.match(browser,/timeout-minutes: 30/);
  assert.match(browser,/fail-fast: false/);
  assert.match(browser,/ref: \$\{\{ github\.sha \}\}/);
  for(const key of ['engines','chromium_a','chromium_b','full'])assert.match(browser,new RegExp(`${key}: \\$\\{\\{ steps\\.proof\\.outputs\\.${key} \\}\\}`));
  const repeatIndex=browser.indexOf('npm run test:browser:repeat');
  const proofIndex=browser.indexOf('id: proof');
  assert.ok(repeatIndex>=0&&proofIndex>repeatIndex,'proof step must run after repeat passes');
  assert.doesNotMatch(browser.slice(proofIndex,browser.indexOf('actions/upload-artifact@v4')),/if:\s*always\(\)/);
  assert.match(browser.slice(proofIndex),/HOME: \/root/);
  assert.match(browser,/name: browser-diagnostics-\$\{\{ matrix\.group \}\}/);
  assert.match(browser,/name: browser-summary-\$\{\{ matrix\.group \}\}/);
  assert.match(browser,/overwrite: true/);

  const required=workflow.split('\n  required:')[1].split('\n  pages-build:')[0];
  assert.match(required,/uses: actions\/checkout@v4/);assert.match(required,/ref: \$\{\{ github\.sha \}\}/);assert.match(required,/node-version-file: \.node-version/);
  for(const envVar of ['RESULTS: \\$\\{\\{ toJSON\\(needs\\) \\}\\}','EXPECTED_SHA: \\$\\{\\{ github\\.sha \\}\\}','EVENT_NAME: \\$\\{\\{ github\\.event_name \\}\\}','REF: \\$\\{\\{ github\\.ref \\}\\}','REPEAT_BOUNDARIES: \\$\\{\\{ inputs\\.repeat_boundaries \\}\\}']){
    assert.match(required,new RegExp(envVar));
  }
  const build=workflow.split('\n  pages-build:')[1].split('\n  deploy:')[0],deploy=workflow.split('\n  deploy:')[1];
  assert.match(build,/needs: required/);assert.match(build,/ref: \$\{\{ github\.sha \}\}/);assert.match(build,/check-pages-artifact\.mjs _site/);
  assert.match(deploy,/needs: \[required, pages-build\]/);assert.match(deploy,/github\.event_name == 'push' && github\.ref == 'refs\/heads\/main'/);assert.match(deploy,/Reject a superseded release/);
  assert.doesNotMatch(workflow.split('\n  deploy:')[0],/pages: write|id-token: write/);
});
test('artifact checker rejects omitted/modified assets and leaked authoring paths',async t=>{
  const root=fileURLToPath(new URL('../',import.meta.url)),site=await mkdtemp(path.join(tmpdir(),'westbound-pages-artifact-'));
  t.after(() => rm(site, { recursive: true, force: true }));
  const check=()=>spawnSync(process.execPath,[path.join(root,'scripts/check-pages-artifact.mjs'),site],{stdio:'ignore'}).status;
  assert.notEqual(check(),0);
  // An incomplete package omitting icons, precached maps, fonts or daylight config must fail.
  const minimal=['index.html','us-west-2027/index.html','us-west-2027/trip-config.js','us-west-2027/sw.js','us-west-2027/pwa.js','us-west-2027/manifest.webmanifest','us-west-2027/assets/PretendardVariable-1.3.9.woff2','us-west-2027/icons/icon-192.png','daylight/index.html'];
  for(const name of minimal){await mkdir(path.dirname(path.join(site,name)),{recursive:true});await copyFile(path.join(root,name),path.join(site,name));}
  assert.notEqual(check(),0,'Incomplete package must be rejected');

  const complete=[
    'index.html','assets/PretendardVariable-1.3.9.woff2','assets/OFL-Pretendard.txt',
    `assets/share/${HUB_SHARE.image}`,
    ...TRIPS.flatMap(trip=>[
      ...[trip.share, trip.slides?.share].filter(item=>item?.image).map(item=>`assets/share/${item.image}`),
      `${trip.slug}/index.html`,`${trip.slug}/trip-config.js`,`${trip.slug}/sw.js`,`${trip.slug}/pwa.js`,`${trip.slug}/manifest.webmanifest`,
      `${trip.slug}/assets/PretendardVariable-1.3.9.woff2`,`${trip.slug}/assets/OFL-Pretendard.txt`,
      ...ICON_FILES.map(icon=>`${trip.slug}/icons/${icon}`),
      ...(trip.assets||[]).map(asset=>`${trip.slug}/assets/${asset}`),
      ...(trip.slides ? [
        `${trip.slug}/slides.html`,
        ...[...trip.slides.assets, ...(trip.slides.thumbnails || [])].map(asset=>`${trip.slug}/slide-assets/${asset}`)
      ] : [])
    ]),
    'daylight/index.html','daylight/trip-config.js','daylight/sw.js','daylight/pwa.js','daylight/manifest.webmanifest',
    'daylight/icons/icon.svg','daylight/icons/icon-192.png','daylight/icons/icon-512.png','daylight/icons/apple-touch-icon.png',
    'daylight/assets/airbnb.webp','daylight/assets/map-airbnb.9f74cd61fac3.webp','daylight/assets/map-alexis-park.bb487c54e63d.webp','daylight/assets/map-waldorf-astoria.40158ebf193c.webp'
  ];
  for(const name of complete){await mkdir(path.dirname(path.join(site,name)),{recursive:true});await copyFile(path.join(root,name),path.join(site,name));}
  assert.equal(check(),0);

  for(const critical of ['us-west-2027/icons/icon-512.png','us-west-2027/assets/map-airbnb.9f74cd61fac3.webp','us-west-2027/assets/canyon-sunset.webp','bali-2027/index.html','bali-2027/assets/ubud-morning.webp','bali-2027/icons/icon-192.png','assets/OFL-Pretendard.txt','daylight/trip-config.js',
    ...complete.filter(name=>name.startsWith('assets/share/'))]){
    await rm(path.join(site,critical));
    assert.notEqual(check(),0,`Omitting ${critical} must fail deployment gate`);
    await copyFile(path.join(root,critical),path.join(site,critical));
  }
  await writeFile(path.join(site,'index.html'),'wrong commit');assert.notEqual(check(),0);await copyFile(path.join(root,'index.html'),path.join(site,'index.html'));
  const exclusions = (await readFile(path.join(root, '_config.yml'), 'utf8')).split(/\r?\n/).map(line => line.trim());
  for (const file of ['OVERNIGHT_BACKLOG.md', 'OVERNIGHT_REPORT.md']) {
    assert.ok(exclusions.includes('- ' + file));
    await writeFile(path.join(site, file), 'internal notes');
    assert.notEqual(check(), 0, file + ' must stay outside Pages');
    await rm(path.join(site, file));
  }
  for (const folder of ['docs', 'work']) {
    const dir = path.join(site, folder);
    await mkdir(dir);
    await writeFile(path.join(dir, 'private.md'), 'fixture');
    assert.notEqual(check(), 0, folder + ' must stay outside Pages');
    await rm(dir, { recursive: true });
  }
});

test('Pages checks slide bytes and rejects retired slides and local trip copies', async t => {
  const root = await mkdtemp(path.join(tmpdir(), 'westbound-pages-slides-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const site = path.join(root, 'site');
  const checker = path.join(root, 'scripts/check-pages-artifact.mjs');
  const check = error => {
    const result = spawnSync(process.execPath, [checker, site], { encoding: 'utf8' });
    if (!error) return assert.equal(result.status, 0, result.stderr);
    assert.notEqual(result.status, 0);
    assert.match(result.stderr, error);
  };
  await mkdir(path.dirname(checker));
  for (const file of ['check-pages-artifact.mjs', 'build-app.mjs']) {
    await copyFile(new URL('../scripts/' + file, import.meta.url), path.join(root, 'scripts', file));
  }
  await mkdir(path.join(root, 'src/trips'), { recursive: true });
  const registry = path.join(root, 'src/trips/registry.mjs');
  await writeFile(registry, "export const TRIPS = [{ slug: 'trip', slides: { assets: ['a.jpg'], thumbnails: ['thumb.webp'] } }];");
  const deck = 'trip/slides.html', asset = 'trip/slide-assets/a.jpg', thumb = 'trip/slide-assets/thumb.webp';
  for (const dir of [root, site]) {
    for (const file of ['index.html', 'assets/PretendardVariable-1.3.9.woff2', 'assets/OFL-Pretendard.txt',
      'trip/assets/OFL-Pretendard.txt', deck, asset, thumb]) {
      await mkdir(path.dirname(path.join(dir, file)), { recursive: true });
      await writeFile(path.join(dir, file), 'fixture');
    }
    for (const slug of ['daylight', 'trip']) {
      await mkdir(path.join(dir, slug), { recursive: true });
      await writeFile(path.join(dir, slug, 'sw.js'), 'const SHELL_PATHS = [];');
      await writeFile(path.join(dir, slug, 'manifest.webmanifest'), '{}');
    }
  }
  check();
  for (const file of [
    'Trip_EDITABLE_2027-01-21.html',
    'trip/Trip_VIEW_ONLY_2027-01-21 (1).html',
    'Trip_EXPENSES_2027-01-21.csv',
    'trip/Trip_EXPENSES_2027-01-21 (1).csv'
  ]) {
    await writeFile(path.join(site, file), 'private local copy');
    check(/Unexpected publication/);
    await rm(path.join(site, file));
  }
  for (const file of [deck, asset, thumb]) {
    await rm(path.join(site, file));
    check(/ENOENT/);
    await writeFile(path.join(site, file), 'stale!!');
    check(/Published asset differs: trip\//);
    await copyFile(path.join(root, file), path.join(site, file));
  }
  await writeFile(registry, "export const TRIPS = [{ slug: 'trip' }];");
  check(/Unexpected published slide file/);
  await rm(path.join(site, deck));
  check(/Unexpected published slide file: trip\/slide-assets\/a.jpg/);
  await rm(path.join(site, asset));
  check(/Unexpected published slide file: trip\/slide-assets\/thumb.webp/);
  await rm(path.join(site, thumb));
  check();
});

// The probe uses the production gate without a branch-protection check named required.
test('intentional failure probe is manual, shares the gate and cannot publish',async()=>{
  const probe=await readFile(new URL('../.github/workflows/gate-probe.yml',import.meta.url),'utf8');
  assert.match(probe,/name: Gate probe \(intentional failure\)/);
  assert.match(probe,/on:\n  workflow_dispatch:/);
  assert.doesNotMatch(probe,/\n  (push|pull_request|schedule|required|deploy):|pages: write|id-token: write|deploy-pages|continue-on-error/);
  assert.doesNotMatch(workflow,/gate_probe/);
  assert.match(probe,/name: Fail deliberately\n        run: exit 1/);
  assert.equal((probe.match(/if: \$\{\{ false \}\}/g)||[]).length,2);
  const aggregate=probe.split('\n  probe-required:')[1].split('\n  probe-pages-build:')[0];
  assert.match(aggregate,/if: always\(\)/);assert.match(aggregate,/needs: \[validate, sql, browser\]/);
  assert.match(aggregate,/RESULTS: \$\{\{ toJSON\(needs\) \}\}/);
  assert.match(aggregate,/EXPECTED_SHA: \$\{\{ github\.sha \}\}/);
  assert.match(aggregate,/EVENT_NAME: \$\{\{ github\.event_name \}\}/);
  assert.match(aggregate,/REF: \$\{\{ github\.ref \}\}/);
  assert.match(aggregate,/REPEAT_BOUNDARIES: ''/);
  assert.match(aggregate,/run: node scripts\/require-validation\.mjs/);
  assert.match(probe.split('\n  probe-pages-build:')[1],/needs: probe-required/);
});
