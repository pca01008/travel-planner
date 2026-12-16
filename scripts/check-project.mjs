import assert from 'node:assert/strict';
import { readFile, access } from 'node:fs/promises';
import { constants } from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { TRIPS } from '../src/trips/registry.mjs';

const root = path.resolve(import.meta.dirname, '..');
const read = file => readFile(path.join(root, file), 'utf8');

const [hubHtml, templateSource, sql, currencySource] = await Promise.all([
  read('index.html'),
  read('trip-config.template.js'),
  read('supabase_setup.sql'),
  read('src/app/currency.js')
]);

function isValidHttpsUrl(value) {
  const text = String(value ?? '');
  try {
    const parsed = new URL(text);
    return /^https:\/\//i.test(text) && !/\s/.test(text) && parsed.protocol === 'https:' && Boolean(parsed.hostname);
  } catch {
    return false;
  }
}

function loadConfigModule(source, filename) {
  const context = { window: {} };
  vm.createContext(context);
  vm.runInContext(source, context, { filename });
  assert.ok(context.window.TRIP_CONFIG, `${filename}: TRIP_CONFIG가 없습니다.`);
  return { config: context.window.TRIP_CONFIG, snapshot: context.window.TRIP_PUBLISHED_SNAPSHOT ?? null };
}

const { config: template } = loadConfigModule(templateSource, 'trip-config.template.js');
assert.equal(template.schemaVersion, 7, 'New trips must use currency-aware schema 7.');
vm.runInNewContext(currencySource + '\ncreateCurrencyPolicy(CONFIG);', { CONFIG: template }, { filename: 'src/app/currency.js' });

assert.ok(TRIPS.length > 0, '등록된 여행이 없습니다.');
assert.match(hubHtml, /<html lang="ko">/, '루트 허브 index.html이 올바르지 않습니다.');
assert.ok(!/<<<<<<<|=======|>>>>>>>/.test([hubHtml, templateSource, sql].join('\n')), '충돌 표식이 남아 있습니다.');

const seenSlugs = new Set();
const seenTripIds = new Set();
const seenCaches = new Set();
const summaries = [];

for (const trip of TRIPS) {
  assert.match(trip.slug, /^[a-z0-9]+(?:-[a-z0-9]+)*$/, `잘못된 여행 경로명입니다: ${trip.slug}`);
  assert.ok(!seenSlugs.has(trip.slug), `여행 경로명이 중복됩니다: ${trip.slug}`);
  seenSlugs.add(trip.slug);
  assert.ok(hubHtml.includes(`href="./${trip.slug}/"`), `루트 허브에 ${trip.slug} 링크가 없습니다.`);

  const tripRoot = path.join(root, trip.slug);
  const [html, configSource, swSource, manifestSource] = await Promise.all([
    read(`${trip.slug}/index.html`),
    read(`${trip.slug}/trip-config.js`),
    read(`${trip.slug}/sw.js`),
    read(`${trip.slug}/manifest.webmanifest`)
  ]);

  const { config, snapshot } = loadConfigModule(configSource, `${trip.slug}/trip-config.js`);
  vm.runInNewContext(currencySource + '\ncreateCurrencyPolicy(CONFIG);', { CONFIG: config }, { filename: 'src/app/currency.js' });
  if (snapshot) {
    assert.equal(snapshot.tripId, trip.tripId, `${trip.slug}: 번들 스냅샷 tripId가 일치하지 않습니다.`);
    assert.ok(Number.isInteger(snapshot.revision) && snapshot.revision >= 0, `${trip.slug}: 번들 스냅샷 revision이 올바르지 않습니다.`);
    assert.ok(typeof snapshot.content?.html === 'string' && snapshot.content.html.trim().length > 0, `${trip.slug}: 번들 스냅샷 본문이 비어 있습니다.`);
    const snapSchema = Number(snapshot.content.schemaVersion ?? 0);
    assert.ok(Number.isInteger(snapSchema) && snapSchema >= 0 && snapSchema <= config.schemaVersion, `${trip.slug}: 번들 스냅샷 스키마가 지원 범위를 벗어났습니다.`);
    if (config.schemaVersion === 7) {
      assert.deepEqual(snapshot.content.currencyCodes, config.ledger.currencies, `${trip.slug}: 스키마 7 번들 스냅샷 통화 쌍이 일치하지 않습니다.`);
    }
  }

  const appMatch = html.match(/<script id="tripAppV4">([\s\S]*?)<\/script>/);
  assert.ok(appMatch, `${trip.slug}/index.html: tripAppV4 스크립트를 찾지 못했습니다.`);
  new Function(appMatch[1]);

  assert.match(config.tripId, /^[a-z0-9]+(?:-[a-z0-9]+)*$/);
  assert.equal(config.tripId, trip.tripId, `${trip.slug}: registry tripId와 설정이 다릅니다.`);
  assert.ok(!seenTripIds.has(config.tripId), `tripId가 중복됩니다: ${config.tripId}`);
  seenTripIds.add(config.tripId);
  assert.ok(config.cacheNamespace && !seenCaches.has(config.cacheNamespace), `cacheNamespace가 없거나 중복됩니다: ${config.cacheNamespace}`);
  seenCaches.add(config.cacheNamespace);

  assert.equal(new Set(config.days.map(day => day.date)).size, config.days.length, `${trip.slug}: 여행 날짜가 중복됩니다.`);
  assert.ok(config.days.length > 0, `${trip.slug}: 여행 날짜가 없습니다.`);
  assert.ok(Date.parse(config.tripStart) < Date.parse(config.tripEnd), `${trip.slug}: 여행 시작·종료 시간이 올바르지 않습니다.`);
  assert.ok([6, 7].includes(config.schemaVersion), `${trip.slug}: Unsupported trip schema.`);
  assert.equal(config.schemaVersion, trip.schemaVersion, `${trip.slug}: registry schemaVersion과 설정이 다릅니다.`);

  const manifest = JSON.parse(manifestSource);
  assert.equal(manifest.start_url, './', `${trip.slug}/manifest.webmanifest: start_url은 ./여야 합니다.`);
  assert.equal(manifest.scope, './', `${trip.slug}/manifest.webmanifest: scope은 ./여야 합니다.`);
  assert.equal(Object.hasOwn(manifest, 'id'), false, `${trip.slug}/manifest.webmanifest: id를 생략해야 경로별 독립 설치가 됩니다.`);

  const ids = new Set();
  for (const item of config.prep.items) {
    assert.ok(item.id && !ids.has(`check:${item.id}`), `${trip.slug}: 체크리스트 ID가 없거나 중복됩니다: ${item.id}`);
    ids.add(`check:${item.id}`);
  }
  for (const item of config.ledger.categories) {
    assert.ok(item.id && !ids.has(`category:${item.id}`), `${trip.slug}: 카테고리 ID가 없거나 중복됩니다: ${item.id}`);
    ids.add(`category:${item.id}`);
  }
  assert.ok(config.ledger.categories.some(item => item.id === 'misc'), `${trip.slug}: misc 카테고리가 필요합니다.`);
  assert.ok(config.ledger.categories.some(item => item.id === 'deleted'), `${trip.slug}: deleted 카테고리가 필요합니다.`);
  assert.equal(config.ledger.categories.find(item => item.id === 'misc')?.system, true, `${trip.slug}: misc 카테고리는 system이어야 합니다.`);
  assert.equal(config.ledger.categories.find(item => item.id === 'deleted')?.system, true, `${trip.slug}: deleted 카테고리는 system이어야 합니다.`);
  assert.ok(Number.isFinite(Number(config.ledger.defaultBudgetKrw)) && Number(config.ledger.defaultBudgetKrw) >= 0, `${trip.slug}: 기본 예산은 0 이상이어야 합니다.`);

  const localPhotoAssets = new Set();
  for (let dayIndex = 0; dayIndex < config.days.length; dayIndex += 1) {
    const day = config.days[dayIndex];
    assert.match(day.date, /^\d{4}-\d{2}-\d{2}$/);
    if (dayIndex > 0) {
      const before = Date.parse(`${config.days[dayIndex - 1].date}T00:00:00Z`);
      const current = Date.parse(`${day.date}T00:00:00Z`);
      assert.equal(current - before, 86_400_000, `${trip.slug}: 여행 날짜가 연속적이지 않습니다: ${day.date}`);
    }
    for (const event of day.events || []) {
      assert.ok(event.title, `${trip.slug} ${day.date}: 일정 제목이 없습니다.`);
      assert.ok(!Object.hasOwn(event, 'extraHtml'), `${trip.slug} ${day.date}: extraHtml 대신 구조화된 reference 또는 tourCosts를 사용하세요.`);
      if (event.map) assert.ok(isValidHttpsUrl(event.map.url), `${trip.slug} ${day.date}: 지도 링크는 올바른 HTTPS 주소여야 합니다.`);
      if (event.reference) {
        assert.ok(event.reference.label, `${trip.slug} ${day.date}: 참고 링크 이름이 없습니다.`);
        assert.ok(isValidHttpsUrl(event.reference.url), `${trip.slug} ${day.date}: 참고 링크는 올바른 HTTPS 주소여야 합니다.`);
      }
      if (event.tourCosts) {
        assert.ok(Array.isArray(event.tourCosts.items) && event.tourCosts.items.length, `${trip.slug} ${day.date}: 현장 비용 항목이 없습니다.`);
        event.tourCosts.items.forEach(item => {
          assert.ok(item.label && item.amount, `${trip.slug} ${day.date}: 현장 비용에는 label과 amount가 필요합니다.`);
        });
      }
      for (const photo of event.photos || []) {
        for (const source of [photo.src, photo.fullUrl].filter(Boolean)) {
          if (/^(?:https?:|data:)/.test(source)) continue;
          const normalized = path.posix.normalize(source.replace(/^\.\//, ''));
          assert.ok(!normalized.startsWith('..'), `${trip.slug} ${day.date}: 잘못된 로컬 사진 경로입니다: ${source}`);
          await access(path.join(tripRoot, normalized), constants.R_OK);
          if (normalized.startsWith('assets/')) localPhotoAssets.add(normalized);
        }
      }
    }
  }

  const shellMatch = swSource.match(/const\s+SHELL_PATHS\s*=\s*(\[[\s\S]*?\]);/);
  assert.ok(shellMatch, `${trip.slug}/sw.js: SHELL_PATHS 배열을 찾지 못했습니다.`);
  const shellPaths = vm.runInNewContext(`(${shellMatch[1]})`, {}, { filename: `${trip.slug}/sw.js` });
  assert.ok(Array.isArray(shellPaths) && shellPaths.length > 0, `${trip.slug}/sw.js: SHELL_PATHS가 비어 있습니다.`);
  const precached = new Set();
  for (const entry of shellPaths) {
    assert.equal(typeof entry, 'string', `${trip.slug}/sw.js: SHELL_PATHS 항목은 문자열이어야 합니다.`);
    const normalized = path.posix.normalize(entry.split(/[?#]/, 1)[0].replace(/^\.\//, ''));
    assert.ok(!normalized.startsWith('..') && !path.posix.isAbsolute(normalized), `${trip.slug}/sw.js: 잘못된 로컬 경로입니다: ${entry}`);
    await access(path.join(tripRoot, normalized), constants.R_OK);
    precached.add(normalized);
  }
  for (const icon of manifest.icons) {
    assert.ok(shellPaths.includes(icon.src), `${trip.slug}/sw.js: 설치 아이콘이 SHELL_PATHS에 없습니다: ${icon.src}`);
  }
  for (const asset of localPhotoAssets) {
    assert.ok(precached.has(asset), `${trip.slug}/sw.js: trip-config.js 사진 자산이 SHELL_PATHS에 없습니다: ./${asset}`);
  }

  assert.match(html, /@supabase\/supabase-js@2\.112\.4/, `${trip.slug}: Supabase SDK 버전이 고정되지 않았습니다.`);
  assert.match(html, /integrity="sha384-[^"]+"/, `${trip.slug}: Supabase SDK 무결성 해시가 없습니다.`);
  assert.ok(!/<<<<<<<|=======|>>>>>>>/.test([html, configSource, swSource, manifestSource].join('\n')), `${trip.slug}: 충돌 표식이 남아 있습니다.`);

  summaries.push(`${trip.slug}(${config.days.length}일/${config.days.reduce((sum, day) => sum + (day.events || []).length, 0)}개 일정/${config.prep.items.length}개 체크)`);
}

assert.match(sql, /save_trip_document/i, '저장 RPC가 없습니다.');
console.log(`검사 통과: ${summaries.join(', ')}`);
