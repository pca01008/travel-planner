import assert from 'node:assert/strict';
import test from 'node:test';
import {randomUUID} from 'node:crypto';
import {mkdtemp, rm, writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {dirname, join} from 'node:path';
import {createPhotoWriter} from '../scripts/trip-edit-photos.mjs';
import sharp from 'sharp';
import {loadTripConfiguration} from '../scripts/trip-add.mjs';
import {parseEdit} from '../scripts/trip-edit.mjs';
import {runEdit} from '../scripts/trip-edit-publish.mjs';
import {createRequestAttempts} from '../scripts/trip-add-attempts.mjs';
import {htmlItems} from '../scripts/trip-edit-html.mjs';

const args = ['schedule', 'attach-photos', '--trip', 'us-west-2027', '--request-id', randomUUID()];
test('photos require a manifest, trip and request UUID and reject single-row flags', () => {
  assert.equal(parseEdit([...args, '--manifest', '사진 목록.json']).manifest, '사진 목록.json');
  for (const bad of [args, [...args, '--manifest', 'm', '--id', 'r'], [...args, '--manifest', 'm', '--apply'],
    [...args.slice(0, 4), '--manifest', 'm'], [...args.slice(0, 2), ...args.slice(4), '--manifest', 'm']]) {
    assert.throws(() => parseEdit(bad));
  }
});

function card(id, extra = '') {
  return '<div class="timeline-row" data-row-id="' + id + '"><div class="time">09:00</div>' +
    '<article class="card"><h3>여행 ' + id + '</h3><div class="remark">원본 &amp; 링크</div>' +
    '<a href="https://example.test/" data-keep="ok">링크</a>' + extra + '</article></div>';
}

async function fixture(t, trip = 'us-west-2027') {
  const settings = {...await loadTripConfiguration(trip), origin:'https://storage.example.test', publicKey:'public'};
  const base = await mkdtemp(join(tmpdir(), 'trip-photos-'));
  t.after(() => rm(base, {recursive:true, force:true}));
  const manifest = join(base, '사진 목록.json');
  const oldFigure = '<figure class="schedule-photo map-capture" data-photo-id="old"><img alt="기존 지도"></figure>';
  const original = {
    schemaVersion:settings.schemaVersion, ...(settings.schemaVersion === 7 ? {currencyCodes:settings.currencies} : {}),
    html:settings.dates.map((_, i) => '<section class="panel day day' + (i+1) + '">' +
      (i === 0 ? card('a') : i === 1 ? card('b', '<div class="schedule-gallery single-media">' + oldFigure + '</div>') : '') +
      '</section>').join('\n'),
    checks:[false,true], expenses:[{name:'기존',raw:JSON.rawJSON('1.2300')}], unknown:'보존'
  };
  let doc = {content:original, revision:9};
  const objects = new Map(), calls = [], versions = [], flags = {};
  const prefix = settings.origin + '/storage/v1/object/';
  const fetcher = async (url, options) => {
    const method = options.method;
    calls.push(method);
    const location = prefix + (method === 'POST' ? '' : 'public/') + settings.mediaBucket + '/';
    assert.ok(url.startsWith(location + trip + '/'));
    assert.equal(options.redirect, 'error');
    const path = url.slice(location.length);
    if (method === 'POST') {
      assert.equal(options.headers.Authorization, 'Bearer synthetic');
      assert.equal(options.headers['x-upsert'], 'false');
      assert.equal(options.headers['Content-Type'], 'image/webp');
      assert.ok(!objects.has(path));
      if (flags.failThumb && path.includes('/thumbs/')) return Response.json({message:'storage failed'}, {status:403});
      objects.set(path, Buffer.from(await options.body.arrayBuffer()));
      if (flags.advance) { doc = {...doc,revision:doc.revision+1}; flags.advance = false; }
      return Response.json({});
    }
    assert.equal(options.headers, undefined);
    if (method === 'HEAD') return new Response(null, {status:objects.has(path) ? 200 : 400});
    assert.equal(method, 'GET');
    return new Response(flags.corrupt ? 'broken bytes' : objects.get(path),
      {headers:{'Content-Type':'image/webp'}, status:objects.has(path) ? 200 : 404});
  };
  const writer = {
    ...createPhotoWriter(settings,'synthetic',fetcher),
    findEditVersion:async key => versions.find(v => v.summary.requestId === key),
    readVersion:async id => versions.find(v => v.id === id),
    async save(content, revision, note, summary) {
      assert.equal(doc.revision, revision);
      doc = {content, revision:revision+1, updated_at:'2026-12-29T01:33:00.000Z'};
      versions.push({id:51,...doc,note,summary});
      if (flags.lose) throw new Error('response lost');
      return {version_id:51,revision:doc.revision,updated_at:doc.updated_at};
    }
  };
  const attempts = createRequestAttempts(trip, base);
  const run = cmd => runEdit(cmd, settings, {readPublished:async () => doc, attempts,
    openWriter:async () => { calls.push('login'); return writer; }});
  const command = () => parseEdit(['schedule','attach-photos','--trip',trip,'--request-id',randomUUID(),'--manifest',manifest]);
  const status = cmd => run(parseEdit(['status','--trip',trip,'--request-id',cmd['request-id']]));
  const apply = async (cmd = command()) => {
    const preview = await run(cmd);
    assert.equal(preview.status,'preview');
    return {...cmd,apply:true,'preview-id':preview.previewId};
  };
  const image = (file, background) => sharp({create:{width:1750,height:700,channels:3,background}})
    .png().withExif({IFD0:{Artist:'private'}}).toFile(join(base,file));
  await image('여행.png','orange');
  await image('second.png','purple');
  const a = {id:'a', date:settings.dates[0], file:'여행.png',caption:'사진 "A" & <태그>',alt:'노을 <해변> & 바다'};
  const b = {...a,id:'b',date:settings.dates[1],caption:'다른 날'};
  const write = (photos, target = trip) => writeFile(manifest, '\uFEFF'+JSON.stringify({trip:target,photos}));
  await write([a]);
  return {write, a, b, flags, calls, objects, versions, original, settings, attempts, command, apply, status,
    run, image, oldFigure, manifest, advance:() => { doc = {...doc,revision:doc.revision+1}; }};
}

for (const trip of ['us-west-2027','bali-2027']) {
  test(trip + ' batches, deduplicates, keeps existing maps and verifies the published bytes', async t => {
    const f = await fixture(t, trip);
    await f.write([f.a, f.a, {...f.a, file:'second.png'}, f.b]);
    const cmd = f.command(), preview = await f.run(cmd);
    assert.deepEqual(preview.items.map(x=>x.added),[true,false,true,true]);
    assert.deepEqual(f.calls,[]);
    const command = await f.apply(cmd);
    assert.equal(command['preview-id'],preview.previewId);
    const result = await f.run(command);
    assert.equal(result.status,'saved');
    assert.equal(result.current,'exact');
    assert.ok(result.photosVerified && result.versionVerified);
    assert.equal(result.updatedAt,'2026-12-29T01:33:00.000Z');
    assert.equal(f.objects.size,4);
    for (const [path,bytes] of f.objects) {
      const meta = await sharp(bytes).metadata();
      assert.equal(meta.format,'webp');
      assert.equal(meta.width,path.includes('/thumbs/') ? 480 : 1600);
      assert.equal(meta.exif,undefined);
    }
    const {content,summary} = f.versions[0];
    assert.equal(summary.areas.schedule,2);
    assert.equal(summary.photoCount,3);
    assert.deepEqual(htmlItems(content,'schedule',f.settings).map(x=>x.attachments.photos),[2,2]);
    assert.ok(content.html.includes(f.oldFigure));
    assert.match(content.html,/사진 &quot;A&quot; &amp; &lt;태그&gt;/);
    assert.match(content.html,/노을 &lt;해변&gt; &amp; 바다/);
    assert.doesNotMatch(JSON.stringify(content),/여행\.png|second\.png|synthetic|private/);
    const restored = content.html.replace(/<figure class="schedule-photo"[^]*?<\/figure>/g,'')
      .replace('<div class="schedule-gallery"></div>','');
    assert.deepEqual({...content,html:restored},f.original);
    assert.equal((await f.run(command)).status,'already-saved');
    assert.equal((await f.run(f.command())).status,'unchanged');
    assert.equal(f.versions.length,1);
    assert.equal(f.calls.filter(x=>x==='POST').length,4);
  });
}

test('invalid input cannot log in or publish', async t => {
  const f = await fixture(t);
  for (const bad of [{id:'unknown'}, {date:f.b.date}, {file:'../file.png'}, {file:'https://example.test/a'},
    {file:'absent'}, {caption:' '}, {alt:'x'.repeat(161)}, {caption:'x'.repeat(101)}, {alt:''}, {secret:'extra'}]) {
    await f.write([{...f.a,...bad}]);
    await assert.rejects(f.run(f.command()));
  }
  await f.write([f.a], 'bali-2027');
  await assert.rejects(f.run(f.command()),/trip/);
  await f.write([]);
  await assert.rejects(f.run(f.command()));
  await f.write([f.a]);
  await writeFile(join(dirname(f.manifest),f.a.file),'<svg xmlns="http://www.w3.org/2000/svg" width="1" height="1"/>');
  await assert.rejects(f.run(f.command()),/JPEG/);
  await writeFile(f.manifest,'[]oops');
  await assert.rejects(f.run(f.command()),/JSON/);
  assert.deepEqual(f.calls,[]);
});

test('file, metadata and revision changes invalidate preview before media writes', async t => {
  const f = await fixture(t);
  const cmd = await f.apply();
  await f.write([{...f.a,alt:'변경'}]);
  await assert.rejects(f.run(cmd), /미리보기/);
  await f.write([f.a]);
  await f.image(f.a.file, 'blue');
  await assert.rejects(f.run(cmd), /미리보기/);
  const next = await f.apply();
  f.advance();
  await assert.rejects(f.run(next),/미리보기/);
  assert.equal(f.objects.size + f.versions.length,0);
});

test('partial upload, corrupted objects and revision race leave document untouched and uploads reusable', async t => {
  const f = await fixture(t);
  const originalRequest = f.command();
  const cmd = await f.apply(originalRequest);
  f.flags.failThumb = true;
  await assert.rejects(f.run(cmd),/storage failed/);
  assert.equal(f.objects.size,1);
  f.flags.failThumb = false;
  f.flags.corrupt = true;
  await assert.rejects(f.run(cmd),/저장소/);
  f.flags.corrupt = false;
  f.flags.advance = true;
  await assert.rejects(f.run(cmd),/공유본/);
  assert.equal(f.versions.length,0);
  assert.equal(f.objects.size,2);
  assert.equal(await f.attempts.read(cmd['request-id']),null);
  const retry = await f.apply(originalRequest);
  assert.notEqual(retry['preview-id'],cmd['preview-id']);
  const n = f.calls.length;
  assert.equal((await f.run(retry)).status,'saved');
  assert.ok(!f.calls.slice(n).includes('POST'));
});

test('lost receipt and absent local manifest recover by UUID without resending', async t => {
  const f = await fixture(t);
  const cmd = await f.apply();
  f.flags.lose = true;
  assert.equal((await f.run(cmd)).status,'already-saved');
  await rm(f.manifest);
  f.flags.corrupt = true;
  const failed = await f.status(cmd);
  assert.equal(failed.status,'unverified');
  assert.equal(failed.photosVerified,false);
  f.flags.corrupt = false;
  assert.ok((await f.status(cmd)).photosVerified);
  assert.equal(f.versions.length,1);
  assert.equal(f.calls.filter(x=>x==='POST').length,2);
});

test('two concurrent attempts share one claim and one publication', async t => {
  const f = await fixture(t);
  const cmd = await f.apply();
  const results = await Promise.all([f.run(cmd), f.run(cmd)]);
  assert.equal(results.filter(r => r.status === 'saved').length, 1);
  assert.equal(f.versions.length, 1);
  assert.equal(f.calls.filter(x => x === 'POST').length, 2);
  assert.equal((await f.status(cmd)).photosVerified, true);
  await f.write([{...f.a, caption:'달라진 설명'}]);
  await assert.rejects(f.run(cmd), /다른 변경/);
});

test('a 13-photo JPEG and WebP batch preserves an existing gallery and creates a single version', async t => {
  const f = await fixture(t);
  const rows = [];
  for (let i=0; i<13; i++) {
    const file = i + (i % 2 ? '.jpg' : '.webp');
    await sharp({create:{width:120,height:80,channels:3,background:{r:10*i,g:100,b:200}}})
      .toFile(join(dirname(f.manifest),file));
    rows.push({...(i % 2 ? f.a : f.b), file, caption:'사진 ' + i});
  }
  await f.write(rows);
  const result = await f.run(await f.apply());
  assert.equal(result.photosVerified,true);
  assert.equal(f.objects.size,26);
  assert.equal(f.versions.length,1);
  assert.equal(f.versions[0].summary.photoCount,13);
  assert.deepEqual(htmlItems(f.versions[0].content,'schedule',f.settings).map(x=>x.attachments.photos),[6,8]);
});
