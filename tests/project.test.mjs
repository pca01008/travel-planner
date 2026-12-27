import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { parse } from 'parse5';
import { DEFAULT_TRIP_SLUG, HUB_SHARE, SITE_URL, TRIPS } from '../src/trips/registry.mjs';

const root = path.resolve(import.meta.dirname, '..');
const appHtmlPath = path.join(root, DEFAULT_TRIP_SLUG, 'index.html');
const appConfigPath = path.join(root, DEFAULT_TRIP_SLUG, 'trip-config.js');

test('핵심 배포 파일이 존재한다', async () => {
  const files = [
    'index.html', 'supabase_setup.sql', 'register_trip.sql',
    ...TRIPS.flatMap(trip => [`${trip.slug}/index.html`, `${trip.slug}/trip-config.js`, `${trip.slug}/manifest.webmanifest`, `${trip.slug}/sw.js`])
  ];
  const contents = await Promise.all(files.map(file => readFile(path.join(root, file), 'utf8')));
  contents.forEach((content, index) => assert.ok(content.length > 0, `${files[index]}가 비어 있습니다.`));
});

test('여행 목록, 일정, 슬라이드의 정적 Open Graph 정보는 각 페이지와 공개 썸네일을 가리킨다', async () => {
  assert.match(SITE_URL, /^https:\/\/[^?#]+\/$/);
  const pages = [['', HUB_SHARE.image]];
  for (const { slug, share, slides } of TRIPS) {
    const image = share?.image ?? HUB_SHARE.image;
    pages.push([`${slug}/`, image]);
    if (slides) pages.push([`${slug}/slides.html`, slides.share?.image ?? image]);
  }
  for (const [page, image] of pages) {
    const file = page.endsWith('.html') ? page : page + 'index.html';
    const html = await readFile(path.join(root, file), 'utf8');
    // Parse only the static head before large embedded fonts and app scripts.
    const doc = parse(html.split(/<style\b|<script\b/i, 1)[0]);
    const head = doc.childNodes.find(n => n.tagName === 'html').childNodes.find(n => n.tagName === 'head');
    const og = new Map();
    for (const node of head.childNodes.filter(n => n.tagName === 'meta')) {
      const { property, content } = Object.fromEntries(node.attrs.map(a => [a.name, a.value]));
      if (!property?.startsWith('og:')) continue;
      assert.ok(content?.trim() && !og.has(property), `${file}: ${property}`);
      og.set(property, content);
    }
    assert.equal(og.get('og:url'), SITE_URL + page, file);
    assert.equal(og.get('og:type'), 'website');
    for (const key of ['og:title', 'og:description', 'og:image:alt']) assert.ok(og.has(key), `${file}: ${key}`);
    assert.equal(og.get('og:image'), `${SITE_URL}assets/share/${image}`, file);
    const jpg = await readFile(path.join(root, 'assets/share', image));
    assert.equal(og.get('og:image:type'), 'image/jpeg');
    assert.equal(jpg.readUInt16BE(0), 0xffd8);
    const frame = jpg.findIndex((byte, i) => byte === 0xff && [0xc0, 0xc2].includes(jpg[i + 1]));
    assert.ok(frame > 0, file);
    assert.equal(jpg.readUInt16BE(frame + 7), 800);
    assert.equal(jpg.readUInt16BE(frame + 5), 400);
    assert.equal(og.get('og:image:width'), '800');
    assert.equal(og.get('og:image:height'), '400');
  }
});

test('슬라이드 빌드는 공유 태그 외에 원본과 여행 목록 링크를 유지한다', async () => {
  for (const trip of TRIPS.filter(trip => trip.slides)) {
    const html = await readFile(path.join(root, trip.slug, 'slides.html'), 'utf8');
    const source = await readFile(path.join(root, 'src/trips', trip.slug, 'slides.html'), 'utf8');
    assert.ok(html.replace(/\n<meta property="og:[^>]+>/g, '') === source, trip.slug);
    const links = html.match(/<a\b[^>]*\bhref=["']\.\.\/["'][^>]*>[\s\S]*?<\/a>/gi) || [];
    assert.ok(links.some(link => link.includes('여행 목록')), `${trip.slug} 슬라이드에 여행 목록 링크가 없습니다.`);
  }
});

test('테스트 미리보기는 실제 미국 서부 index.html을 참조한다', async () => {
  for (const file of ['test.html', 'test2.html']) {
    const html = await readFile(path.join(root, file), 'utf8');
    assert.match(html, /src="us-west-2027\/index\.html\?previewDate=/);
  }
});

test('스키마 마이그레이션은 저장된 일정 섹션을 기본값으로 교체하지 않는다', async () => {
  const html = await readFile(appHtmlPath, 'utf8');
  const migration = html.match(/function migratePublishedState\(raw\) \{([\s\S]*?)\n  \}/)?.[1] || '';
  assert.ok(migration, 'migratePublishedState 함수를 찾을 수 없습니다.');
  assert.doesNotMatch(migration, /replaceWith|BASELINE_MAIN_HTML|PUBLISHED_MIGRATION_SELECTORS/);
  assert.doesNotMatch(html, /\bBASELINE_MAIN_HTML\b|\bPUBLISHED_MIGRATION_SELECTORS\b|id="addCheckBtn"|\bbindTimetableControls\b|\bbindClocksControls\b/);
  assert.match(html, /<meta name="mobile-web-app-capable" content="yes">/);
  assert.match(migration, /legacy-row/);
  assert.match(migration, /legacy-check/);
});

test('Supabase 저장은 비공개 편집자 매핑과 낙관적 잠금을 사용한다', async () => {
  const [setup, register] = await Promise.all([
    readFile(path.join(root, 'supabase_setup.sql'), 'utf8'),
    readFile(path.join(root, 'register_trip.sql'), 'utf8')
  ]);
  assert.match(setup, /create table if not exists public\.trip_editors/);
  assert.match(setup, /p_expected_revision bigint/);
  assert.match(setup, /Revision conflict/);
  assert.match(setup, /serialized_size > 4194304/);
  assert.match(setup, /set search_path = public, pg_temp/);
  const editorColumnDrop = setup.indexOf('drop column if exists editor_id');
  const versionPolicyCleanup = setup.indexOf("execute 'drop policy if exists \"only the editor can read trip versions\"");
  const storagePolicyCleanup = setup.indexOf("execute 'drop policy if exists \"editor can upload trip media\"");
  assert.ok(versionPolicyCleanup >= 0 && versionPolicyCleanup < editorColumnDrop, '버전 정책 의존성을 editor_id보다 먼저 제거해야 합니다.');
  assert.ok(storagePolicyCleanup >= 0 && storagePolicyCleanup < editorColumnDrop, 'Storage 정책 의존성을 editor_id보다 먼저 제거해야 합니다.');
  assert.match(setup, /revoke all on public\.trip_document_versions from authenticated;\s*grant select \(id, trip_id, content, note, content_size, created_at, revision, summary\)/);
  assert.match(register, /on conflict \(trip_id\) do nothing/);
  assert.doesNotMatch(register, /do update\s+set editor_id/i);
  assert.match(register, /Ownership was not changed/);
});

test('브라우저 초안은 IndexedDB에 보존되고 저장 시 revision을 확인한다', async () => {
  const html = await readFile(appHtmlPath, 'utf8');
  assert.match(html, /indexedDB\.open\(DRAFT_DB_NAME/);
  assert.match(html, /recoverOnlineDraft/);
  // Editor-entry transitions are covered by real-SDK auth and draft recovery tests.
  assert.match(html, /tripRepository\.saveDocument\(normalized,documentSession\.snapshot\(\)\.publishedRevision/);
  assert.match(html, /receivePublishedState\(payload\.new,'realtime'\)/);
  assert.match(html, /PUBLIC_CACHE_RECORD_KEY/);
  // The drafts browser suite verifies shared IndexedDB writes and legacy cache migration.
  assert.match(html, /metadata\.revision\?\?baseline\.publishedRevision/);
  assert.doesNotMatch(html, /localStorage\.setItem\((?:OFFLINE_)?CACHE_KEY/);
  assert.match(html, /window\.addEventListener\('pagehide'/);
  assert.match(html, /draftWriteGeneration\+\+/);
  assert.match(html, /generation!==draftWriteGeneration/);
  assert.match(html, /request\.onsuccess=\(\)=>resolve\(!request\.result\)/);
  // Draft recovery, cleanup and baseline changes are exercised by the drafts and storage browser suites.
});

test('초기 기본 일정은 최신 공유본 확인이 끝날 때까지 노출하지 않는다', async () => {
  const html = await readFile(appHtmlPath, 'utf8');
  assert.match(html, /<body class="viewing hydrating">/);
  assert.match(html, /id="appLoading" role="status" aria-live="polite"/);
  assert.match(html, /\.hydrating>\.tabs,[^\n]+\.hydrating>main\{display:none\}/);
  assert.match(html, /function finishHydration\(\)/);
  assert.match(html, /await recoverOnlineDraft\(\);finishHydration\(\)/);
  assert.match(html, /hydrate\(\)\.catch\([\s\S]*?\.finally\(finishHydration\)/);
  assert.match(html, /className='viewing offline-mode hydrating'/);
  assert.match(html, /cloneLoading\.hidden=false/);
  assert.match(html, /#previewBanner,#appLoading/);
});

test('current trip preserves schema 6; new trips use currency-aware schema 7', async () => {
  for (const [file,version] of [['us-west-2027/trip-config.js',6], ['bali-2027/trip-config.js',7], ['trip-config.template.js',7]]) {
    const source = await readFile(path.join(root, file), 'utf8');
    assert.match(source, new RegExp('schemaVersion:\\s*'+version));
  }
});

test('편집 세션은 탭 간에 동기화되고 재연결 시 최신본을 확인한다', async () => {
  const html = await readFile(appHtmlPath, 'utf8');
  assert.match(html, /new BroadcastChannel\(channelName\)/);
  assert.match(html, /requestManualLogout/);
  assert.match(html, /handleExternalSignOut/);
  assert.match(html, /window\.addEventListener\('online'.*refreshPublishedState/);
  assert.match(html, /window\.addEventListener\('beforeunload'/);
  assert.match(html, /zonedDateKey\(now,VISITOR_TIME_ZONE\)/);
  assert.match(html, /id="logoutBtn"/);
  const warning = html.match(/async function showInactivityWarning\(\)\{([\s\S]*?)\n  \}/)?.[1] || '';
  assert.match(warning, /clearSessionTimers\(\);if\(choice==='save'\)/);
  assert.match(warning, /else resetInactivityTimer\(\)/);
  assert.match(html, /finally\s*\{setEditorSession\(null\);signingOut=false;\}/);
  // Pending-login cancellation and duplicate-submit state are exercised by the real-SDK browser suite.
});

test('사진은 초안에 스테이징되고 최종 저장에서만 업로드된다', async () => {
  const html = await readFile(appHtmlPath, 'utf8');
  const attach = html.match(/async function attachPhotos\(files\)\{([\s\S]*?)\n  \}/)?.[1] || '';
  assert.ok(attach);
  assert.match(attach, /staged:true/);
  assert.doesNotMatch(attach, /uploadPhotoBlobs/);
  assert.match(html, /materializeStagedPhotos\(normalized\)/);
  assert.match(html, /data-move-photo/);
  assert.match(html, /data-move-row/);
  assert.match(html, /id="photoEditDialog"/);
});

test('공유용 HTML은 사진 포함과 독립 탭 런타임을 제공한다', async () => {
  const html = await readFile(appHtmlPath, 'utf8');
  const views = html.match(/<script id="tripViews">([\s\S]*?)<\/script>/)[1];
  assert.doesNotThrow(() => new Function(views));
  assert.match(views, /function openReader\(settings\)/);
  assert.match(views, /createTimetableController/);
  assert.doesNotMatch(views, /createEditingController|createSession\(|createDraftStorage|createTripRepository|indexedDB|supabase/i);
  assert.match(html, /root\.dataset\.offline='false'/);
  assert.match(html, /label\.setAttribute\('aria-selected'/);
  assert.match(html, /event\.key==='ArrowRight'/);
  assert.match(html, /embedPhotos\(state,\{strict:false\}\)/);
  assert.match(html, /const thumbData=!thumb\|\|thumb===full\?fullData:await fetchAsDataUrl\(thumb\)/);
  assert.match(html, /setOperationBusy\(true,\{cancelable:true,status:'오프라인 작업본 준비 중'\}\)/);
  assert.match(html, /setOperationBusy\(true,\{cancelable:true,status:'인쇄·공유용 사본 준비 중'\}\)/);
  assert.match(html, /root\.querySelectorAll\('main input,main select'\)/);
});

test('offline import keeps document validation and stable ID contracts', async () => {
  const html = await readFile(appHtmlPath, 'utf8');
  // Revision reconfirmation and failed or canceled applications are behavioral import regressions.
  assert.match(html, /IMPORT_ALLOWED_MONEY_IDS/);
  assert.match(html, /seenCheckIds\.has\(label\.dataset\.checkId\)/);
  assert.match(html, /seenRowIds\.has\(row\.dataset\.rowId\)/);
  assert.match(html, /seenPhotoIds\?\.has\(figure\.dataset\.photoId\)/);
  assert.match(html, /DOCUMENT_LEDGER/);
  assert.match(html, /a\.rel='noopener noreferrer'/);
});

test('버전 목록은 메타데이터만 받고 본문은 선택 시 지연 로딩한다', async () => {
  const html = await readFile(appHtmlPath, 'utf8');
  const versions = html.match(/async function openVersions\([^)]*\)\{([\s\S]*?)\n  \}/)?.[1] || '';
  assert.ok(versions);
  assert.match(versions, /tripRepository\.readVersionMetadata\(signal\)/);
  assert.doesNotMatch(versions, /select\('id,content/);
  assert.match(html, /async function loadVersionContent/);
  assert.match(html, /id="versionCompareDialog"/);
  assert.match(html, /p_version_note:\s*note/);
  assert.match(html, /현재 저장하지 않은 초안은 복원본으로 대체/);
  const restore = html.match(/async function restoreSelectedVersion\([^)]*\)\{([\s\S]*?)\n  \}/)?.[1] || '';
  assert.doesNotMatch(restore, /applyState\(restored\)/);
});

test('가계부는 예산 호환 필드를 보존하고 전체 CSV와 필수 카테고리 보호를 제공한다', async () => {
  const [html, config] = await Promise.all([
    readFile(appHtmlPath, 'utf8'),
    readFile(appConfigPath, 'utf8')
  ]);
  assert.doesNotMatch(html, /id="budgetOverview"/);
  assert.doesNotMatch(html, /id="expenseFilterCategory"/);
  assert.doesNotMatch(html, /id="expenseFilterQuery"/);
  assert.doesNotMatch(html, /ledgerFilter|filteredExpenses|등록순/);
  assert.match(html, /function exportExpensesCsv/);
  assert.match(html, /if\(\/\^\[=\+\\-@\]\//);
  assert.match(html, /budgetKrw:Number\.isFinite/);
  assert.match(html, /REQUIRED_CATEGORY_IDS|id==='misc'/);
  assert.match(html, /const deletedIndex=categories\.findIndex\(item=>item\.id===DELETED_CATEGORY_ID\)/);
  assert.match(config, /defaultBudgetKrw:\s*0/);
  assert.match(config, /id:\s*'misc'.*system:\s*true/);
});

test('탭·모달은 키보드 접근성을 제공하고 CSS는 단일 cascade로 정리된다', async () => {
  const html = await readFile(appHtmlPath, 'utf8');
  assert.match(html, /setAttribute\('role','tablist'\)/);
  assert.match(html, /ArrowRight/);
  assert.match(html, /initializeDialogAccessibility/);
  assert.match(html, /focusableIn\(dialog\)/);
  assert.match(html, /event\.key==='Escape'/);
  assert.match(html, /function insertPlainText\(target,text\)/);
  assert.match(html, /range\.insertNode\(node\)/);
  assert.match(html, /insertPlainText\(target,text\)/);
  assert.equal((html.match(/<style(?:\s[^>]*)?>/g) || []).length, 1);
  assert.equal((html.match(/@layer\s+(?:base|itinerary|timeline|session|modern|features|ledger)\s*\{/g) || []).length, 7);
  assert.ok((html.match(/!important/g) || []).length <= 6, 'important 선언이 다시 과도하게 늘었습니다.');
});

test('외부 SDK는 고정 버전과 SRI를 사용하고 설정 뒤에 로드된다', async () => {
  const html = await readFile(appHtmlPath, 'utf8');
  const configIndex = html.indexOf('id="tripConfigScript"');
  const sdkIndex = html.indexOf('@supabase/supabase-js@2.112.4');
  const appIndex = html.indexOf('id="tripAppV4"');
  assert.ok(configIndex >= 0 && configIndex < sdkIndex && sdkIndex < appIndex);
  assert.match(html, /@supabase\/supabase-js@2\.112\.4[^>]+integrity="sha384-[^"]+"[^>]+crossorigin="anonymous"/);
});

test('기본 일정은 자유 HTML 대신 구조화된 링크와 비용 데이터를 사용한다', async () => {
  const [html, config] = await Promise.all([
    readFile(appHtmlPath, 'utf8'),
    readFile(appConfigPath, 'utf8')
  ]);
  assert.doesNotMatch(config, /extraHtml\s*:/);
  assert.match(html, /Object\.hasOwn\(event,'extraHtml'\)/);
  assert.match(html, /renderConfigReference/);
  assert.match(html, /renderConfigTourCosts/);
});

test('문서와 GitHub 검증 설정은 스키마 6 운영 방식과 일치한다', async () => {
  const docs = ['README.md', 'docs/USER_GUIDE.md', 'docs/PROJECT_GUIDE.md', 'docs/OPERATIONS.md'];
  const contents = await Promise.all(docs.map(file => readFile(path.join(root, file), 'utf8')));
  const [readme, , guide] = contents;
  const [workflow, ignore, pages] = await Promise.all([
    readFile(path.join(root, '.github/workflows/validate.yml'), 'utf8'),
    readFile(path.join(root, '.gitignore'), 'utf8'),
    readFile(path.join(root, '_config.yml'), 'utf8')
  ]);
  assert.match(guide, /schemaVersion 6/);
  assert.doesNotMatch(guide, /trip_documents\.editor_id/);
  assert.match(readme, /npm test/);
  assert.match(workflow, /run: npm run test:ci -- --suite=validate/);
  assert.match(ignore, /\/reference\.html/);
  assert.match(pages, /^  - docs\s*$/m);
  assert.match(pages, /^  - work\s*$/m);
  assert.match(ignore, /^\/work\/\s*$/m);
  for (const [index, content] of contents.entries()) {
    for (const [, href] of content.matchAll(/\[[^\]]*\]\(([^)]+)\)/g)) {
      if (/^(?:[a-z][a-z\d+.-]*:|#)/i.test(href)) continue;
      const file = decodeURIComponent(href.split('#')[0]);
      assert.ok((await readFile(path.resolve(root, path.dirname(docs[index]), file))).length > 0,
        `${docs[index]} has an empty link target: ${href}`);
    }
  }
});
