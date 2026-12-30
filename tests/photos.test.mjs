import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import vm from 'node:vm';
import { webcrypto } from 'node:crypto';
import { loadFactory } from './helpers/factories.mjs';

function app({ webp = true, jpeg = true, nullResult = false, exists = false, error = null, fetchPhoto, session } = {}) {
  const encodes = [], fills = [], uploads = [], sizes = [];
  let closed = 0;
  const context2d = { drawImage() {}, fillRect(...args) { fills.push({ color: this.fillStyle, operation: this.globalCompositeOperation, args }); } };
  const context = vm.createContext({ Blob, AbortController, setTimeout, clearTimeout, URL, crypto: webcrypto, TRIP_ID: 'us-west-2027', MEDIA_BUCKET: 'trip-media',
    SUPABASE_URL:'https://example.test',SUPABASE_PUBLISHABLE_KEY:'public-test-key',operationController:new AbortController(),
    location:{href:'https://example.test/'},FileReader:class {
      readAsDataURL(blob){blob.arrayBuffer().then(bytes=>{this.result='data:'+blob.type+';base64,'+Buffer.from(bytes).toString('base64');this.onload();},error=>this.onerror(error));}
    },
    createImageBitmap: async () => ({ width: 2400, height: 1200, close() { closed++; } }),
    document: { createElement() { return { getContext: () => context2d, toBlob(callback, type, quality) {
      encodes.push({ type, quality }); sizes.push([this.width, this.height]);
      const actual = type === 'image/webp' && !webp || type === 'image/jpeg' && !jpeg ? 'image/png' : type;
      callback(nullResult ? null : new Blob(['encoded ' + actual], { type: actual }));
    } }; } },
    fetch: fetchPhoto|| (async (url,options) => {
      if(options.method==='HEAD')return {ok:exists,status:exists?200:404};
      uploads.push({path:url.split('/object/trip-media/')[1],blob:options.body,options});
      return {ok:!error,json:async()=>error||{Key:'uploaded'}};
    }),
    client: { auth:{getSession:session|| (async()=>({data:{session:{access_token:'test-session-token'}}}))},storage: { from() { return {
      getPublicUrl: path => ({ data: { publicUrl: 'https://example.test/' + path } })
    }; } } }
  });
  Object.assign(context,loadFactory('photoService',{
    client:context.client,TRIP_ID:context.TRIP_ID,MEDIA_BUCKET:context.MEDIA_BUCKET,
    SUPABASE_URL:context.SUPABASE_URL,SUPABASE_PUBLISHABLE_KEY:context.SUPABASE_PUBLISHABLE_KEY,
    operationSignal:()=>context.operationController.signal
  },context));
  return { context, encodes, fills, uploads, sizes, get closed() { return closed; } };
}

test('WebP 출력이 지원되면 크기와 품질을 적용하고 WebP를 유지한다', async () => {
  const a = app(), blob = await a.context.compressImage(new Blob(['input']), 1600, .8);
  assert.equal(blob.type, 'image/webp');
  assert.deepEqual(a.encodes, [{ type: 'image/webp', quality: .8 }]);
  assert.deepEqual(a.sizes, [[1600, 800]]);
  assert.equal(a.closed, 1);
  assert.equal(a.fills.length, 0);
});

test('WebP 요청이 PNG를 반환하면 흰 배경 JPEG로 다시 인코딩한다', async () => {
  const a = app({ webp: false }), blob = await a.context.compressImage(new Blob(['input']), 480, .76);
  assert.equal(blob.type, 'image/jpeg');
  assert.deepEqual(a.encodes.map(e => e.type), ['image/webp', 'image/jpeg']);
  assert.deepEqual(a.sizes, [[480, 240], [480, 240]]);
  assert.equal(a.fills[0].color, '#fff');
  assert.equal(a.fills[0].operation, 'destination-over');
  assert.equal(a.closed, 1);
});

test('JPEG 변환까지 실패하거나 빈 결과가 나오면 잘못된 파일을 업로드하지 않는다', async () => {
  for (const options of [{ webp: false, jpeg: false }, { nullResult: true }]) {
    const a = app(options);
    await assert.rejects(a.context.compressImage(new Blob(['input']), 1600), /변환하지 못|압축 실패/);
    assert.equal(a.uploads.length, 0);
  }
});

test('a failed decode suggests another photo without attempting a resize', async () => {
  const a = app();
  const cause = new Error('decode failed');
  a.context.createImageBitmap = async () => { throw cause; };
  await assert.rejects(a.context.compressImage({}, 480), error => error.cause === cause && /사진.*다시/.test(error.message));
  assert.equal(a.closed, 0);
  assert.equal(a.encodes.length, 0);
});

test('failed canvas setup or drawing releases the decoded bitmap exactly once', async () => {
  for (const step of ['canvas', 'context', 'draw']) {
    const a = app();
    a.context.document.createElement = () => {
      if (step === 'canvas') throw new Error('allocation failed');
      return { getContext: () => step === 'context' ? null : {
        drawImage() { throw new Error('draw failed'); }
      }};
    };
    const failure = await a.context.compressImage({}, 480).catch(error => error);
    assert.equal(a.closed, 1, step);
    assert.match(failure.message, /사진.*다시/);
    assert.equal(a.encodes.length, 0);
    assert.equal(a.uploads.length, 0);
  }
});

test('실제 Blob 형식으로 원본과 썸네일의 확장자 및 MIME을 각각 결정한다', async () => {
  const a = app(), full = new Blob(['full'], { type: 'image/jpeg' }), thumb = new Blob(['thumb'], { type: 'image/webp' });
  const result = await a.context.uploadPhotoBlobs(full, thumb);
  assert.match(result.fullPath, /^us-west-2027\/photos\/[a-f0-9]{64}\.jpg$/);
  assert.match(result.thumbPath, /^us-west-2027\/thumbs\/[a-f0-9]{64}\.webp$/);
  assert.equal(a.uploads.length, 2);
  for (const item of a.uploads) {
    assert.equal(item.options.headers['Content-Type'], item.blob.type);
    assert.equal(item.options.headers['x-upsert'], 'false');
    assert.equal(item.options.headers['Cache-Control'], 'max-age=31536000');
    assert.equal(item.options.headers.Authorization, 'Bearer test-session-token');
    assert.equal(item.options.headers.apikey, 'public-test-key');
    assert.ok(item.options.signal instanceof AbortSignal);
  }
});

test('PNG 또는 5MB 초과 사진은 두 파일 모두 업로드 전에 차단한다', async () => {
  const full = new Blob(['full'], { type: 'image/jpeg' });
  for (const bad of [new Blob(['png'], { type: 'image/png' }), new Blob([], { type: 'image/jpeg' }), new Blob([new Uint8Array(5 * 1024 * 1024 + 1)], { type: 'image/jpeg' })]) {
    const a = app();
    await assert.rejects(a.context.uploadPhotoBlobs(full, bad), /변환하지 못|5MB/);
    assert.equal(a.uploads.length, 0);
  }
});

test('이미 저장된 사진은 재업로드하지 않고 서버 오류는 전달한다', async () => {
  const blob = new Blob(['full'], { type: 'image/jpeg' }), cached = app({ exists: true });
  await cached.context.uploadPhotoBlobs(blob, blob);
  assert.equal(cached.uploads.length, 0);
  const failing = app({ error: { message: 'mime type image/jpeg is not supported' } });
  await assert.rejects(failing.context.uploadPhotoBlobs(blob, blob), e => e.message.includes('not supported'));
});

test('존재 확인 실패·시간 초과·취소는 업로드로 넘어가지 않는다', async () => {
  for(const mode of ['http','network','timeout','cancel']){
    let calls=0,signal;
    const a=app({fetchPhoto:async(_url,options)=>{
      calls++;signal=options.signal;
      if(mode==='http')return {ok:false,status:503};
      if(mode==='network')throw Error('Offline');
      return new Promise(()=>{});
    }});
    if(mode==='timeout')a.context.setTimeout=callback=>setTimeout(callback,5);
    const pending=a.context.uploadImmutableBlob('photo.jpg',new Blob(['photo'],{type:'image/jpeg'}));
    if(mode==='cancel')a.context.operationController.abort(Error('Cancelled'));
    await assert.rejects(pending,/HTTP 503|Offline|시간이 초과|Cancelled/);
    assert.equal(calls,1);
    if(['timeout','cancel'].includes(mode))assert.equal(signal.aborted,true);
  }
});

test('업로드·다운로드는 응답 본문이 멈춰도 제한 시간이 지나면 중단한다', async () => {
  for(const mode of ['upload','download']){
    let signal,delay;
    const a=app({fetchPhoto:async(_url,options)=>{
      signal=options.signal;
      if(options.method==='HEAD')return {ok:false,status:404};
      return {ok:true,json:()=>new Promise(()=>{}),blob:()=>new Promise(()=>{})};
    }});
    a.context.setTimeout=(callback,ms)=>{delay=ms;return setTimeout(callback,5);};
    const pending=mode==='upload'?a.context.uploadImmutableBlob('photo.jpg',new Blob(['photo'],{type:'image/jpeg'})):a.context.fetchAsDataUrl('/photo.jpg');
    await assert.rejects(pending,/시간이 초과/);
    assert.equal(delay,60000);assert.equal(signal.aborted,true);
  }
});

test('취소 후 인증 응답이 늦게 와도 사진 업로드를 시작하지 않는다', async () => {
  let release,called;
  const started=new Promise(resolve=>called=resolve);
  const a=app({session:()=>{called();return new Promise(resolve=>release=resolve);}});
  const pending=a.context.uploadImmutableBlob('photo.jpg',new Blob(['photo'],{type:'image/jpeg'}));
  await started;a.context.operationController.abort(Error('Cancelled'));
  await assert.rejects(pending,/Cancelled/);
  release({data:{session:{access_token:'test-session-token'}}});
  await new Promise(resolve=>setImmediate(resolve));
  assert.equal(a.uploads.length,0);
});

test('unreadable photo upload responses retain HTTP context and never trigger a second POST', async () => {
  const blob = new Blob(['photo'], {type:'image/jpeg'});
  for (const [status, body] of [[502, '<html>bad gateway</html>'], [503, 'null'], [403, ''], [200, '']]) {
    const methods = [];
    const { context } = app({fetchPhoto: async (_url, options) => {
      methods.push(options.method);
      return options.method === 'HEAD' ? new Response(null, {status:404}) : new Response(body, {status});
    }});
    await assert.rejects(context.uploadImmutableBlob('photo.jpg', blob), new RegExp('사진.*HTTP ' + status));
    assert.deepEqual(methods, ['HEAD','POST']);
  }
});

test('an empty download cannot be embedded even with an image MIME type', async () => {
  const {context}=app({fetchPhoto:async()=>new Response(null,{headers:{'Content-Type':'image/jpeg'}})});
  await assert.rejects(context.fetchAsDataUrl('/empty.jpg'),/사진.*비어/);
});

test('offline photos keep their bytes when the server omits the image type', async () => {
  for(const [kind,hex] of [['png','89504e470d0a1a0a'],['jpeg','ffd8ffe0'],['webp','524946460800000057454250']]){
    const bytes=Buffer.from(hex,'hex');
    const {context}=app({fetchPhoto:async()=>new Response(bytes,{headers:{'Content-Type':'application/octet-stream'}})});
    assert.equal(await context.fetchAsDataUrl('/photo'),'data:image/'+kind+';base64,'+bytes.toString('base64'));
  }
  const {context}=app({fetchPhoto:async()=>new Response('<html>unavailable</html>')});
  await assert.rejects(context.fetchAsDataUrl('/photo'),/사진 형식/);
});

test('중복 객체 응답은 재시도 성공으로 처리하고 정상 다운로드를 내장한다', async () => {
  const a=app({error:{message:'The resource already exists'}});
  await a.context.uploadPhotoBlobs(new Blob(['full'],{type:'image/jpeg'}),new Blob(['thumb'],{type:'image/jpeg'}));
  const b=app({fetchPhoto:async()=>({ok:true,blob:async()=>new Blob(['photo'],{type:'image/jpeg'})})});
  assert.equal(await b.context.fetchAsDataUrl('/photo.jpg'),'data:image/jpeg;base64,cGhvdG8=');
});

test('신규 서버와 기존 서버 마이그레이션은 같은 제한된 업로드 경로를 허용한다', async () => {
  const files = ['supabase_setup.sql', 'migrations/20260920_photo_jpeg_fallback.sql'];
  const policies = [];
  for (const file of files) {
    const sql = await readFile(new URL('../' + file, import.meta.url), 'utf8');
    assert.match(sql, /array\['image\/webp','image\/jpeg'\]/);
    const policy = sql.match(/create policy "editor can upload trip media"[\s\S]*?\n\);/)[0];
    policies.push(policy);
    assert.match(policy, /to authenticated/);
    assert.match(policy, /public\.is_trip_editor\(split_part\(name, '\/', 1\)\)/);
    const pattern = new RegExp(policy.match(/and name ~ '([^']+)'/)[1]);
    for (const extension of ['webp', 'jpg']) assert.ok(pattern.test('us-west-2027/photos/' + 'a'.repeat(64) + '.' + extension));
    for (const name of ['us-west-2027/photos/' + 'a'.repeat(64) + '.png', '../photos/' + 'a'.repeat(64) + '.jpg', 'us-west-2027/photos/unhashed.jpg']) assert.ok(!pattern.test(name));
  }
  assert.equal(policies[0], policies[1]);
});
