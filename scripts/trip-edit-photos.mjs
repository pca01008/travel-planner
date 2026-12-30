import {createHash} from 'node:crypto';
import {readFile, realpath, stat} from 'node:fs/promises';
import {dirname, isAbsolute, relative, resolve, sep} from 'node:path';
import vm from 'node:vm';
import {parseFragment} from 'parse5';
import {attribute, elements, hasClass} from './trip-add-document.mjs';
import {requireValue} from './trip-edit-items.mjs';

const serviceUrl = new URL('../src/app/photo-service.js', import.meta.url);
const hash = data => createHash('sha256').update(data).digest('hex');
const clean = (v, limit) => typeof v === 'string' && v.trim() && v.length <= limit && !/\p{Cc}/u.test(v);
const mediaUrl = (settings, path) => settings.origin + '/storage/v1/object/public/' + settings.mediaBucket + '/' + path;

async function localImage(base, file) {
  requireValue(clean(file, 1024) && !isAbsolute(file) && !/[:\\]/.test(file) && !file.split('/').includes('..'),
    '사진은 목록 폴더 안의 상대 경로로 지정해 주세요. 하위 폴더 구분에는 /를 사용하세요.');
  const path = await realpath(resolve(base, file));
  const rel = relative(base, path);
  requireValue(!isAbsolute(rel) && rel !== '..' && !rel.startsWith('..' + sep), '사진이 목록 폴더 밖에 있습니다.');
  const info = await stat(path);
  requireValue(info.isFile() && info.size > 0 && info.size <= 20 * 1024 * 1024, '사진 파일은 최대 20 MiB입니다.');
  return readFile(path);
}

async function encode(input) {
  const {default: sharp} = await import('sharp');
  const image = sharp(input, {limitInputPixels: 100_000_000});
  const meta = await image.metadata();
  requireValue(['jpeg','png','webp'].includes(meta.format) && (meta.pages ?? 1) === 1,
    '정지 사진 JPEG, PNG, WebP만 지원합니다.');
  const webp = async (size, quality) => {
    const bytes = await image.clone().rotate().resize(size, size, {fit:'inside', withoutEnlargement:true})
      .webp({quality}).toBuffer();
    requireValue(bytes.length > 0 && bytes.length <= 5 * 1024 * 1024, '변환된 사진은 최대 5 MiB입니다.');
    return bytes;
  };
  return {full:await webp(1600, 80), thumb:await webp(480, 76)};
}

// Keep the exact previewed bytes for this invocation. No original file or local path goes into the document.
export async function preparePhotos(command, settings) {
  const filename = await realpath(command.manifest);
  let manifest;
  try { manifest = JSON.parse((await readFile(filename, 'utf8')).replace(/^\uFEFF/, '')); }
  catch { throw new Error('사진 목록 JSON을 읽을 수 없습니다.'); }
  requireValue(manifest?.trip === settings.tripId && Array.isArray(manifest.photos) && manifest.photos.length,
    '목록의 trip과 photos 배열을 확인해 주세요.');
  requireValue(/^[a-z0-9_-]+$/.test(settings.mediaBucket), '사진 저장소 설정을 확인해 주세요.');
  const items = [], blobs = new Map(), files = new Map();
  for (const [index, entry] of manifest.photos.entries()) {
    const {id, date, file, caption, alt} = entry ?? {};
    requireValue(typeof id === 'string' && /^[a-zA-Z0-9_-]{1,96}$/.test(id) && settings.dates.includes(date) &&
      clean(caption, 100) && clean(alt, 160) && Object.keys(entry).every(key => ['id','date','file','caption','alt'].includes(key)),
      '사진 목록 ' + (index + 1) + '번의 ID, 날짜, 설명(100자), 대체 텍스트(160자)를 확인해 주세요.');
    if (!files.has(file)) {
      const input = await localImage(dirname(filename), file);
      const {full, thumb} = await encode(input);
      const fullPath = settings.tripId + '/photos/' + hash(full) + '.webp';
      const thumbPath = settings.tripId + '/thumbs/' + hash(thumb) + '.webp';
      blobs.set(fullPath, full);
      blobs.set(thumbPath, thumb);
      files.set(file, {sourceHash:hash(input), fullPath, thumbPath,
        fullUrl:mediaUrl(settings, fullPath), thumbUrl:mediaUrl(settings, thumbPath)});
    }
    items.push({id, date, file, caption:caption.trim(), alt:alt.trim(), ...files.get(file),
      photoId:'photo-' + command['request-id'] + '-' + index});
  }
  return {items, blobs};
}

export function createPhotoWriter(settings, accessToken, fetcher = fetch) {
  const request = (url, options) => fetcher(url, {...options, redirect:'error'});
  async function verifyObject(path) {
    const [trip, folder, filename] = path.split('/');
    requireValue(trip === settings.tripId && ['photos','thumbs'].includes(folder) &&
      /^[a-f0-9]{64}\.webp$/.test(filename) && path === [trip,folder,filename].join('/'), '잘못된 사진 경로입니다.');
    const response = await request(mediaUrl(settings, path), {method:'GET', cache:'no-store', signal:AbortSignal.timeout(60000)});
    requireValue(response.ok && response.headers.get('content-type')?.split(';')[0] === 'image/webp' &&
      hash(Buffer.from(await response.arrayBuffer())) + '.webp' === filename, '저장소의 사진과 원본 변환 결과가 다릅니다.');
  }

  async function uploadPhotos(paths, blobs) {
    // Reuse the app's immutable HEAD/insert-only POST flow with the connected editor's in-memory session.
    const factory = vm.runInNewContext(await readFile(serviceUrl, 'utf8') + '\ncreatePhotoService;', {
      fetch:request, crypto:globalThis.crypto, Blob, AbortController, setTimeout, clearTimeout
    }, {timeout:1000});
    const client = {
      auth:{getSession:async () => ({data:{session:{access_token:accessToken}}})},
      storage:{from:() => ({getPublicUrl:path => ({data:{publicUrl:mediaUrl(settings,path)}})})}
    };
    const service = factory({client, TRIP_ID:settings.tripId, MEDIA_BUCKET:settings.mediaBucket,
      SUPABASE_URL:settings.origin, SUPABASE_PUBLISHABLE_KEY:settings.publicKey});
    for (const path of paths) {
      const bytes = blobs.get(path);
      requireValue(bytes && path.endsWith('/' + hash(bytes) + '.webp'), '미리보기 사진을 확인해 주세요.');
      await service.uploadImmutableBlob(path, new Blob([bytes], {type:'image/webp'}));
      await verifyObject(path);
    }
  }

  // Status can verify the saved objects even when the original manifest has been removed.
  async function verifyPhotos(content, requestId, count) {
    const figures = [...elements(parseFragment(content.html))].filter(n =>
      hasClass(n, 'schedule-photo') && attribute(n,'data-photo-id')?.startsWith('photo-' + requestId + '-'));
    requireValue(figures.length === count, '저장한 사진 개수가 다릅니다.');
    const paths = new Set();
    for (const figure of figures) {
      const img = figure.childNodes.find(n => n.tagName === 'img');
      for (const [pathKey, urlKey] of [['data-full-path','data-full-url'], ['data-thumb-path','src']]) {
        const path = attribute(figure, pathKey);
        requireValue(img && path && attribute(img, urlKey) === mediaUrl(settings,path), '저장한 사진 링크가 다릅니다.');
        paths.add(path);
      }
    }
    for (const path of paths) await verifyObject(path);
  }
  return {uploadPhotos, verifyPhotos};
}
