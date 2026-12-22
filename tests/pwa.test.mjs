import { createServer } from 'node:http';
import { gzipSync } from 'node:zlib';
import { loadFactory } from './helpers/factories.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import vm from 'node:vm';
import { DEFAULT_TRIP_SLUG, TRIPS } from '../src/trips/registry.mjs';

const read = file => readFile(new URL('../' + file, import.meta.url), 'utf8');
const source = await read(`${DEFAULT_TRIP_SLUG}/sw.js`);
const scope = `https://example.com/travel-planner/${DEFAULT_TRIP_SLUG}/`;

function worker(workerScope = scope, swSource = source) {
  const handlers = {}, stores = new Map(), requests = [];
  const key = request => typeof request === 'string' ? request : request.url;
  const caches = {
    async open(name) {
      if (!stores.has(name)) stores.set(name, new Map());
      const records = stores.get(name);
      return {
        async match(request) { return records.get(key(request))?.clone(); },
        async put(request, response) {
          const body = await response.arrayBuffer();
          records.set(key(request), new Response(body, { status: response.status, statusText: response.statusText, headers: response.headers }));
        },
        async add(request) { records.set(key(request), new Response('precached')); },
        async addAll(requests) { for (const request of requests) await this.add(request); }
      };
    },
    async keys() { return [...stores.keys()]; },
    async delete(name) { return stores.delete(name); }
  };
  const context = vm.createContext({
    URL, Headers, Request, Response, AbortController, setTimeout, clearTimeout, caches,
    console: { warn() {} },
    self: { registration: { scope: workerScope }, location: { origin: new URL(workerScope).origin }, clients: { async claim() {} },
      addEventListener(type, fn) { handlers[type] = fn; } },
    fetch: async request => { requests.push(key(request)); return new Response('fresh'); }
  });
  vm.runInContext(swSource, context);
  return {
    context, stores, requests, caches,
    async install() { let done; handlers.install({ waitUntil(promise) { done = promise; } }); await done; },
    async activate() { let done; handlers.activate({ waitUntil(promise) { done = promise; } }); await done; },
    dispatch(path, options = {}) {
      let result;
      handlers.fetch({ request: { url: new URL(path, workerScope).href, method: 'GET', mode: 'cors', ...options },
        respondWith(promise) { result = promise; } });
      return result;
    }
  };
}

test('모든 여행의 설치 리소스는 하위 경로에서 독립 해석되고 PNG 크기와 SDK 해시가 일치한다', async () => {
  const resolvedIds = new Set();
  for (const trip of TRIPS) {
    const tripScope = `https://example.com/travel-planner/${trip.slug}/`;
    const manifest = JSON.parse(await read(`${trip.slug}/manifest.webmanifest`));
    assert.equal(new URL(manifest.start_url, tripScope).href, tripScope);
    assert.equal(new URL(manifest.scope, tripScope).href, tripScope);
    // Unlike start_url, relative id values resolve against the origin, not the directory.
    const resolvedId = manifest.id ? new URL(manifest.id, new URL(tripScope).origin).href : new URL(manifest.start_url, tripScope).href;
    assert.equal(resolvedId, tripScope, `${trip.slug}: 앱 식별자가 도메인 루트가 아닌 여행 경로여야 합니다.`);
    assert.ok(!resolvedIds.has(resolvedId), `${trip.slug}: 여행별 설치 식별자가 중복됩니다.`);
    resolvedIds.add(resolvedId);
    assert.equal(manifest.display, 'standalone');
    assert.equal(manifest.theme_color, trip.chrome.lightThemeColor);
    for (const icon of manifest.icons) {
      assert.ok(new URL(icon.src, tripScope).href.startsWith(tripScope));
      const png = await readFile(new URL(`../${trip.slug}/${icon.src.replace(/^\.\//, '')}`, import.meta.url));
      assert.equal(png.subarray(1, 4).toString(), 'PNG');
      assert.equal(`${png.readUInt32BE(16)}x${png.readUInt32BE(20)}`, icon.sizes);
    }
    const html = await read(`${trip.slug}/index.html`);
    const sw = await read(`${trip.slug}/sw.js`);
    const sdk = html.match(/<script src="([^"]*supabase[^"]*)" integrity="([^"]+)"/);
    assert.ok(sw.includes(sdk[1]) && sw.includes(sdk[2]));
    const app = worker(tripScope, sw);
    await app.install();
    for (const url of [...app.stores.values()][0].keys()) {
      if (url.startsWith(tripScope)) await readFile(new URL(`../${trip.slug}/${url.slice(tripScope.length)}`, import.meta.url));
    }
  }
});

function parsePngChunks(buffer) {
  assert.deepEqual(buffer.subarray(0, 8), Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));
  const chunks = [];
  for (let offset = 8; offset < buffer.length;) {
    const length = buffer.readUInt32BE(offset);
    const type = buffer.subarray(offset + 4, offset + 8).toString('ascii');
    chunks.push(type);
    offset += 12 + length;
  }
  return chunks;
}

function visualLabelWidth(text) {
  let width = 0;
  for (const ch of text) width += ch.codePointAt(0) > 0x7f ? 2 : 1;
  return width;
}

test('모든 여행의 설치 아이콘 PNG는 표준 sRGB 형식이며 앱 이름은 홈 화면 길이를 넘지 않는다', async () => {
  const expectedIcons = [
    ['apple-touch-icon.png', '180x180'],
    ['icon-192.png', '192x192'],
    ['icon-512.png', '512x512']
  ];
  for (const trip of TRIPS) {
    for (const [file, size] of expectedIcons) {
      const png = await readFile(new URL(`../src/trips/${trip.slug}/icons/${file}`, import.meta.url));
      const chunks = parsePngChunks(png);
      assert.equal(`${png.readUInt32BE(16)}x${png.readUInt32BE(20)}`, size, `${trip.slug}/${file}: 해상도 불일치`);
      assert.equal(png[24], 8, `${trip.slug}/${file}: 8비트 PNG여야 합니다.`);
      assert.ok(png[25] === 2 || png[25] === 6, `${trip.slug}/${file}: RGB 또는 RGBA PNG여야 합니다.`);
      assert.ok(chunks.includes('sRGB'), `${trip.slug}/${file}: 표준 sRGB 청크가 필요합니다. scripts/generate-icons.ps1로 정규화하세요.`);
      assert.equal(chunks.filter(type => type === 'IDAT').length, 1, `${trip.slug}/${file}: 단일 IDAT 청크로 정규화되어야 합니다.`);
      assert.equal(chunks.at(-1), 'IEND', `${trip.slug}/${file}: IEND로 끝나야 합니다.`);
    }
    const manifest = JSON.parse(await read(`${trip.slug}/manifest.webmanifest`));
    const html = await read(`${trip.slug}/index.html`);
    const appleTitle = html.match(/<meta name="apple-mobile-web-app-title" content="([^"]+)">/)?.[1] || '';
    for (const [field, value] of [['manifest.name', manifest.name], ['manifest.short_name', manifest.short_name], ['apple-mobile-web-app-title', appleTitle]]) {
      assert.ok(value.trim().length > 0, `${trip.slug} ${field} must not be empty`);
      assert.ok(visualLabelWidth(value) <= 16, `${trip.slug} ${field} (${value}) is too wide for iOS/Android home-screen labels`);
    }
  }
});

test('온라인 재실행은 최신 화면으로 캐시를 갱신하고 오프라인에서 이를 연다', async () => {
  const app = worker(); await app.install();
  assert.equal(await (await app.dispatch('./', { mode: 'navigate' })).text(), 'fresh');
  app.context.fetch = async () => { throw new Error('offline'); };
  assert.equal(await (await app.dispatch('./index.html', { mode: 'navigate' })).text(), 'fresh');
  assert.equal(await (await app.dispatch('./trip-config.js')).text(), 'precached');
});

test('서버 오류에서는 저장된 화면으로 복구한다', async () => {
  const app = worker(); await app.install();
  app.context.fetch = async () => new Response('unavailable', { status: 503 });
  assert.equal(await (await app.dispatch('./', { mode: 'navigate' })).text(), 'precached');
});

test('응답 없는 네트워크는 제한 시간 뒤 캐시로 복구한다', async () => {
  const app = worker(); await app.install();
  app.context.setTimeout = callback => setTimeout(callback, 5);
  app.context.fetch = async (_request, { signal }) => new Promise((_, reject) => {
    signal.addEventListener('abort', () => reject(new Error('timeout')), { once: true });
  });
  assert.equal(await (await app.dispatch('./', { mode: 'navigate' })).text(), 'precached');
});

test('헤더 이후 본문이 중단된 응답도 오프라인 캐시로 복구한다', async () => {
  const openSockets = new Set();
  const server = createServer((_req, res) => {
    openSockets.add(res);
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    res.write('<!doctype html><html><body>partial');
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const origin = `http://127.0.0.1:${server.address().port}`;
  try {
    const app = worker(origin + '/');
    await app.install();
    app.context.setTimeout = callback => setTimeout(callback, 60);
    app.context.fetch = fetch;
    for (const target of ['./', './?previewDate=2027-01-25']) {
      const response = await app.dispatch(target, { mode: 'navigate' });
      assert.equal(await response.text(), 'precached', `${target}: partial body must fall back to complete cache`);
    }
  } finally {
    for (const res of openSockets) res.destroy();
    await new Promise(resolve => server.close(resolve));
  }
});

test('gzip 압축 응답을 복원할 때 content-encoding과 압축 content-length 헤더를 제거한다', async () => {
  const manifestText = await read(`${DEFAULT_TRIP_SLUG}/manifest.webmanifest`);
  const gzipped = gzipSync(Buffer.from(manifestText, 'utf8'));
  assert.ok(gzipped.length < Buffer.byteLength(manifestText, 'utf8'));
  const server = createServer((_req, res) => {
    res.writeHead(200, {
      'Content-Type': 'application/manifest+json; charset=utf-8',
      'Content-Encoding': 'gzip',
      'Content-Length': String(gzipped.length)
    });
    res.end(gzipped);
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const origin = `http://127.0.0.1:${server.address().port}`;
  try {
    const app = worker(origin + '/');
    await app.install();
    app.context.fetch = (req, init) => fetch(typeof req === 'string' ? req : req.url, init);
    const response = await app.dispatch('./manifest.webmanifest');
    assert.equal(response.headers.get('content-encoding'), null);
    assert.equal(response.headers.get('content-length'), null);
    assert.equal(response.headers.get('content-type'), 'application/manifest+json; charset=utf-8');
    assert.equal(await response.text(), manifestText);

    const cacheName = [...app.stores.keys()][0];
    const cached = await (await app.caches.open(cacheName)).match(`${origin}/manifest.webmanifest`);
    assert.ok(cached);
    assert.equal(cached.headers.get('content-encoding'), null);
    assert.equal(cached.headers.get('content-length'), null);
    assert.equal(await cached.text(), manifestText);
  } finally {
    await new Promise(resolve => server.close(resolve));
  }
});

for(const failure of ['open','match'])test('cache '+failure+' errors allow online shell, config, image and SDK requests',async()=>{
  const app=worker();await app.install();
  const urls=[...[...app.stores.values()][0].keys()];
  const asset=urls.find(url=>/\.(webp|png|svg)$/.test(url)),sdk=urls.find(url=>url.startsWith('https://cdn.'));
  assert.ok(asset&&sdk);
  const original=app.caches.open;
  app.caches.open=async name=>{
    if(failure==='open')throw Error('storage unavailable');
    return {...await original(name),async match(){throw Error('storage unavailable');}};
  };
  for(const [path,options] of [['./',{mode:'navigate'}],['./trip-config.js'],[asset],[sdk]]){
    assert.equal(await (await app.dispatch(path,options)).text(),'fresh');
  }
  assert.equal(app.requests.length,4);
  app.context.fetch=async()=>{throw Error('offline');};
  assert.equal((await app.dispatch('./',{mode:'navigate'})).type,'error');
  assert.equal((await app.dispatch(asset)).type,'error');
});

test('캐시 저장 공간 부족 오류가 나도 완독한 온라인 응답은 유지한다', async () => {
  const app = worker(); await app.install();
  const originalOpen = app.caches.open;
  app.caches.open = async name => {
    const store = await originalOpen(name);
    return {
      ...store,
      async put() { throw new DOMException('Quota exceeded', 'QuotaExceededError'); }
    };
  };
  assert.equal(await (await app.dispatch('./', { mode: 'navigate' })).text(), 'fresh');
});

test('쿼리·미리보기 응답은 기본 화면 캐시를 덮어쓰지 않는다', async () => {
  const app = worker(); await app.install();
  await app.dispatch('./?previewDate=2027-01-25', { mode: 'navigate' });
  app.context.fetch = async () => { throw new Error('offline'); };
  assert.equal(await (await app.dispatch('./', { mode: 'navigate' })).text(), 'precached');
});

test('인증·API·POST·다른 페이지 요청은 가로채지 않는다', async () => {
  const app = worker(); await app.install();
  for (const [url, options] of [
    ['https://example.supabase.co/rest/v1/trip_documents', {}],
    ['https://example.supabase.co/auth/v1/token', {}],
    ['./index.html', { method: 'POST' }], ['./test.html', { mode: 'navigate' }],
    ['../other-app/', { mode: 'navigate' }], ['./trip-config.js?private=1', {}]
  ]) assert.equal(app.dispatch(url, options), undefined);
});

test('캐시 정리는 같은 앱·경로의 이전 버전에만 적용된다', async () => {
  const app = worker(); await app.install();
  const current = [...app.stores.keys()][0], old = current.replace(/v\d+$/, 'v0');
  app.stores.set(old, new Map()); app.stores.set('another-app', new Map());
  app.stores.set('westbound-pwa:other-scope:v0', new Map());
  await app.activate();
  assert.ok(app.stores.has(current)); assert.ok(!app.stores.has(old));
  assert.ok(app.stores.has('another-app')); assert.ok(app.stores.has('westbound-pwa:other-scope:v0'));
});

test('SDK 미연결 또는 오프라인 시작에서도 기존 공개본을 읽고 캐시 시점을 유지한다', async () => {
  for (const client of [null, {}]) {
    let displayed, baselineMetadata, status;
    const record = { state: { html: 'saved itinerary' }, revision: 7, cachedAt: '2026-09-01T00:00:00Z' };
    const context = vm.createContext({
      OFFLINE_MODE: false, client, navigator: { onLine: false }, lastSavedState: record.state,
      blockUnsupportedDocument: () => false, console: { warn() {} }, readPublicCache: async () => record,
      normalizeState: value => value, migratePublishedState: value => value,
      captureState:()=>record.state,fingerprint:JSON.stringify,
      applyState: value => { displayed = value; },
      draftStorage:{writePublicCache:(_state,metadata)=>{baselineMetadata=metadata;return true;}},
      setStatus: value => { status = value; }, initializeHistory() {}, updateDirtyState() {},
      recoverOnlineDraft: async () => {}, finishHydration() {},
      // Halt after reading the cached state, before realtime setup for the mock client.
      TRIP_ID: 'test', getEditorSession: async () => {}
    });
    context.tripRepository={subscribe(){}};
    context.documentSession={snapshot:()=>({lastSavedState:record.state}),acceptPublished(){}};
    const api=loadFactory('documentWorkflow',context,{navigator:context.navigator,console:context.console});
    await api.hydrate();
    assert.equal(displayed.html, 'saved itinerary');
    assert.equal(baselineMetadata.cachedAt, record.cachedAt);
    assert.match(status, /오프라인 캐시 표시/);
  }
});

test('인터넷 연결 표시가 있어도 응답 없는 공유 서버 조회를 취소한다', async () => {

  let signal;
  const query = {
    select() { return this; }, eq() { return this; },
    abortSignal(value) { signal = value; return this; },
    maybeSingle() { return new Promise(resolve => signal.addEventListener('abort', () => resolve({ error: new Error('timeout') }), { once: true })); }
  };
  const api = loadFactory('repository', {
    offline:false, tripId:'test', client:{from:()=>query}
  }, {AbortController,setTimeout:fn=>setTimeout(fn,5),clearTimeout});
  await assert.rejects(api.fetchPublishedState(), /timeout/);
  assert.equal(signal.aborted, true);
});
