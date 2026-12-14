import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import vm from 'node:vm';
import { DEFAULT_TRIP_SLUG, TRIPS } from '../src/trips/registry.mjs';

const tripHtmls = Object.fromEntries(await Promise.all(
  TRIPS.map(async trip => [trip.slug, await readFile(new URL(`../${trip.slug}/index.html`, import.meta.url), 'utf8')])
));
const html = tripHtmls[DEFAULT_TRIP_SLUG];
const script = html.match(/<script id="tripThemeBootstrap">([\s\S]*?)<\/script>/)[1];

function readPaletteTokens(source, dark) {
  const palette = source.match(/\/\* PALETTE START[\s\S]*?\/\* PALETTE END \*\//)?.[0];
  const read = css => Object.fromEntries(Array.from(css.matchAll(/(--[\w-]+):([^;]+);/g), match => [match[1], match[2].trim()]));
  const light = read(palette.match(/:root\{([\s\S]*?)\n\}/)[1]);
  return dark ? { ...light, ...read(palette.match(/:root\[data-theme="dark"\]\{([\s\S]*?)\n  \}/)[1]) } : light;
}

test('모든 여행의 팔레트는 한 영역에서 관리하며 기존 변수는 역할별 이름을 참조한다', () => {
  for (const trip of TRIPS) {
    const source = tripHtmls[trip.slug];
    const palette = source.match(/\/\* PALETTE START[\s\S]*?\/\* PALETTE END \*\//)?.[0];
    assert.ok(palette, `${trip.slug}: palette block missing`);
    const css = source.match(/<style id="trip-app-styles">([\s\S]*?)<\/style>/)[1];
    const outside = css.replace(palette, '');
    for (const rule of outside.matchAll(/:root(?:\[[^\]]+\])?\s*\{([^}]+)\}/g)) {
      assert.doesNotMatch(rule[1], /--[\w-]+:\s*(?:#|rgba?\(|linear-gradient|radial-gradient)/, `${trip.slug}: Root color definitions belong in the palette block`);
    }
    for (const dark of [false, true]) {
      const roles = readPaletteTokens(source, dark);
      assert.equal(roles['--cream'], 'var(--canvas)', `${trip.slug}: --cream alias`);
      assert.equal(roles['--navy'], 'var(--heading-ink)', `${trip.slug}: --navy alias`);
      assert.equal(roles['--blue'], 'var(--timeline-accent)', `${trip.slug}: --blue alias`);
      for (const value of Object.values(roles)) for (const ref of value.matchAll(/var\((--[\w-]+)\)/g)) assert.ok(roles[ref[1]], `${trip.slug}: Missing palette role ${ref[1]}`);
    }
  }
});

function app({ stored = null, dark = false, unavailable = false, quota = false, scope, url = 'https://example.com/trip/', lightChrome, darkChrome } = {}) {
  const dataset = {};
  if (scope) dataset.themeScope = scope;
  if (lightChrome) dataset.themeColorLight = lightChrome;
  if (darkChrome) dataset.themeColorDark = darkChrome;
  const root = { dataset };
  const meta = { content: '' }, chrome = { content: '' }, select = { value: '', name: 'themePreference' }, status = {};
  const events = {}, windowEvents = {}, writes = [], reads = [];
  const storage = {
    getItem(key) { reads.push(key); if (unavailable) throw Error('blocked'); return stored; },
    setItem(key, value) { if (unavailable || quota) throw Error('blocked'); writes.push([key, value]); }
  };
  const media = { matches: dark, addEventListener(type, fn) { this.change = fn; } };
  const document = {
    documentElement: root,
    querySelector(selector) { return selector.includes('color-scheme') ? meta : chrome; },
    querySelectorAll() { return ['light','dark','system'].map(value => ({ value, set checked(on) { if(on) select.value=value; } })); },
    getElementById(id) { return id === 'themeStorageStatus' ? status : null; },
    addEventListener(type, fn) { events[type] = fn; }
  };
  vm.runInNewContext(script, { document, URL, location: { href: url }, localStorage: storage,
    window: { matchMedia() { return media; }, addEventListener(type, fn) { windowEvents[type] = fn; } } });
  return { root, meta, chrome, select, status, reads, writes,
    choose(value) { select.value = value; events.change({ target: select }); },
    system(value) { media.matches = value; media.change(); },
    sync(value, key = reads[0], storageArea = storage) { windowEvents.storage({ key, newValue: value, storageArea }); },
    ready() { events.DOMContentLoaded(); },
    controlsReady() { events['trip-theme-controls-ready'](); },
    unrelated() { events.change({ target: { id: 'expenseAmount', value: 'dark' } }); }
  };
}

test('첫 실행은 시스템이 어두워도 밝게, CSS 로드 전에 적용한다', () => {
  const a = app({ dark: true });
  assert.equal(a.root.dataset.theme, 'light');
  assert.equal(a.meta.content, 'only light');
  assert.ok(html.indexOf('id="tripThemeBootstrap"') < html.indexOf('<style'));
  assert.deepEqual(a.writes, []);
});

test('저장된 명시적 선택은 복원하며 여행별 theme-color를 반영하고 시스템 변경에 흔들리지 않는다', () => {
  for (const trip of TRIPS) {
    const a = app({
      stored: 'dark',
      lightChrome: trip.chrome.lightThemeColor,
      darkChrome: trip.chrome.darkThemeColor
    });
    a.controlsReady();
    assert.equal(a.root.dataset.theme, 'dark');
    assert.equal(a.select.value, 'dark');
    assert.ok(tripHtmls[trip.slug].indexOf('id="tripThemeControls"') < tripHtmls[trip.slug].indexOf('id="tripConfigScript"'), 'Controls synchronize before config or SDK can block parsing');
    assert.equal(a.meta.content, 'dark');
    assert.equal(a.chrome.content, trip.chrome.darkThemeColor);
    a.system(false); assert.equal(a.root.dataset.theme, 'dark');
    a.choose('light'); a.system(true);
    assert.equal(a.root.dataset.theme, 'light');
    assert.equal(a.chrome.content, trip.chrome.lightThemeColor);
  }
});

test('기기 설정 선택은 시스템 변경을 따르며 선택 자체는 system으로 유지한다', () => {
  const a = app({ stored: 'system', dark: true });
  assert.equal(a.root.dataset.theme, 'dark');
  a.system(false); assert.equal(a.root.dataset.theme, 'light');
  a.system(true); assert.equal(a.root.dataset.theme, 'dark');
  assert.equal(a.select.value, 'system');
  assert.deepEqual(a.writes, []);
});

test('선택은 배포 디렉터리별 저장소 한 곳에만 쓰고 다른 입력을 무시한다', () => {
  const a = app({ url: 'https://example.com/travel-planner/us-west-2027/index.html?previewDate=2027-01-22' });
  a.choose('dark'); a.unrelated();
  assert.deepEqual(a.writes, [['westbound:theme:/travel-planner/us-west-2027/', 'dark']]);
  assert.notEqual(app({ url: 'https://example.com/travel-planner/bali-2027/' }).reads[0], a.reads[0]);
  assert.doesNotMatch(script, /supabase|fetch\(|indexedDB|captureState|recordHistory|TRIP_CONFIG/);
});

test('저장소 읽기·쓰기 실패와 잘못된 값은 앱을 중단하지 않는다', () => {
  const a = app({ unavailable: true }); a.choose('dark');
  assert.equal(a.root.dataset.theme, 'dark');
  assert.equal(a.status.hidden, false);
  assert.match(a.status.textContent, /이번 실행/);
  const b = app({ quota: true }); b.choose('system');
  assert.equal(b.status.hidden, false);
  for (const stored of ['broken', 'constructor', '', null]) assert.equal(app({ stored }).root.dataset.theme, 'light');
});

test('다른 탭의 설정 변경·삭제만 반영하고 다시 저장하지 않는다', () => {
  const a = app(); a.sync('dark');
  assert.equal(a.root.dataset.theme, 'dark');
  a.sync('light', 'unrelated'); assert.equal(a.root.dataset.theme, 'dark');
  a.sync('light', a.reads[0], {}); assert.equal(a.root.dataset.theme, 'dark');
  a.sync(null); assert.equal(a.root.dataset.theme, 'light');
  a.choose('dark'); a.sync(null, null); assert.equal(a.root.dataset.theme, 'light');
  assert.equal(a.writes.length, 1);
});

test('오프라인 작업본은 원래 배포 경로를 사용하며 인쇄에는 dark 토큰을 쓰지 않는다', () => {
  const a = app({ scope: '/trip/', url: 'file:///downloads/EDITABLE.html', stored: 'dark' });
  assert.equal(a.reads[0], 'westbound:theme:/trip/');
  assert.equal(a.root.dataset.theme, 'dark');
  assert.match(html, /@media screen\{\s*:root\[data-theme="dark"\]/);
  assert.match(html, /function setArtifactBanner\(root,type\)\{resetArtifactTheme\(root,type\)/);
  assert.match(html, /root\.removeAttribute\('data-theme-preference'\)/);
  assert.match(html, /if\(type==='readonly'\)root\.querySelectorAll\('\.theme-toolbar,#tripThemeBootstrap'\)/);
});

test('모든 여행 테마의 본문·보조 글자·버튼·경고·링크 색은 대비 4.5:1 이상이다', () => {
  const luminance = color => {
    const rgb = color.match(/[a-f\d]{2}/gi).map(x => parseInt(x, 16) / 255).map(x => x <= .04045 ? x / 12.92 : ((x + .055) / 1.055) ** 2.4);
    return rgb[0] * .2126 + rgb[1] * .7152 + rgb[2] * .0722;
  };
  for (const trip of TRIPS) {
    for (const dark of [false, true]) {
      const roles = readPaletteTokens(tripHtmls[trip.slug], dark);
      const pairs = [['--ink', '--paper'], ['--muted', '--surface-hover'], ['--on-accent', '--accent'], ['--red', '--danger-bg'], ['--warning-ink', '--warning-bg'], ['--activity-ink', '--activity-bg'], ['--activity-ink', '--surface'], ['--link', '--link-bg'], ['--on-solid', '--solid'], ['--on-danger', '--danger-solid']];
      for (const [foreground, background] of pairs) {
        const fg = roles[foreground], bg = roles[background];
        const a = luminance(fg), b = luminance(bg);
        assert.ok((Math.max(a, b) + .05) / (Math.min(a, b) + .05) >= 4.5, `${trip.slug} ${dark ? 'dark' : 'light'}: ${foreground} (${fg}) on ${background} (${bg})`);
      }
    }
  }
});
