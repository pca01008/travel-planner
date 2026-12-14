// Deliberately small multi-trip source assembler: no runtime loader or new dependencies.
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const root = path.resolve(import.meta.dirname, '..');
const sourceRoot = path.join(root, 'src');
const includes = /^[\t ]*(?:<!-- @include ([\w./{}-]+) -->|\/\* @include ([\w./{}-]+) \*\/|\/\/ @include ([\w./{}-]+))\r?$/gm;

function interpolate(text, vars = {}) {
  return text.replace(/\{\{(\w+)\}\}/g, (match, key) => {
    if (!Object.hasOwn(vars, key)) return match;
    return String(vars[key]);
  });
}

export async function assemble(file, vars = {}, ancestors = []) {
  const target = interpolate(file, vars);
  const resolved = path.resolve(sourceRoot, target);
  if (!resolved.startsWith(sourceRoot + path.sep)) throw new Error(`Include outside src: ${target}`);
  if (ancestors.includes(resolved)) throw new Error(`Circular include: ${target}`);
  const source = (await readFile(resolved, 'utf8')).replace(/\r\n/g, '\n');
  let output = '', offset = 0;
  for (const match of source.matchAll(includes)) {
    output += interpolate(source.slice(offset, match.index), vars);
    output += (await assemble(match[1] || match[2] || match[3], vars, [...ancestors, resolved])).replace(/\n$/, '');
    offset = match.index + match[0].length;
  }
  return output + interpolate(source.slice(offset), vars);
}

function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[ch]);
}

function iconQuery(trip) {
  return trip.iconVersion ? `?v=${encodeURIComponent(trip.iconVersion)}` : '';
}

function renderTripCard(trip) {
  const style = [
    `--card-header:${trip.hub.headerGradient}`,
    `--card-kicker:${trip.hub.kickerColor}`,
    `--card-accent:${trip.hub.accent}`,
    `--card-on-accent:${trip.hub.onAccent || '#ffffff'}`
  ].join(';');
  return [
    `    <a class="trip-card" href="./${escapeHtml(trip.slug)}/" style="${escapeHtml(style)}">`,
    `      <div class="trip-card-head">`,
    `        <div>`,
    `          <span class="trip-card-kicker">${escapeHtml(trip.hub.kicker)}</span>`,
    `          <h2 class="trip-card-title">${escapeHtml(trip.hub.title)}</h2>`,
    `        </div>`,
    `        <img class="trip-card-icon" src="./${escapeHtml(trip.slug)}/icons/icon.svg${iconQuery(trip)}" alt="" width="46" height="46">`,
    `      </div>`,
    `      <div class="trip-card-body">`,
    `        <div class="trip-meta">`,
    `          <div class="trip-meta-row"><span>기간</span><strong>${escapeHtml(trip.hub.dates)}</strong></div>`,
    `          <div class="trip-meta-row"><span>경로</span><strong>${escapeHtml(trip.hub.route)}</strong></div>`,
    `          <div class="trip-meta-row"><span>통화</span><strong>${escapeHtml(trip.hub.currency)}</strong></div>`,
    `        </div>`,
    `        <div class="trip-cta"><span>여행 앱 열기</span><span class="trip-cta-badge">이동 →</span></div>`,
    `      </div>`,
    `    </a>`
  ].join('\n');
}

function renderManifest(trip) {
  return JSON.stringify({
    name: trip.manifest.name,
    short_name: trip.manifest.short_name,
    description: trip.manifest.description,
    lang: 'ko',
    start_url: './',
    scope: './',
    display: 'standalone',
    background_color: trip.chrome.backgroundColor,
    theme_color: trip.chrome.lightThemeColor,
    icons: [
      { src: './icons/icon-192.png' + iconQuery(trip), sizes: '192x192', type: 'image/png', purpose: 'any' },
      { src: './icons/icon-512.png' + iconQuery(trip), sizes: '512x512', type: 'image/png', purpose: 'any' },
      { src: './icons/icon-512.png' + iconQuery(trip), sizes: '512x512', type: 'image/png', purpose: 'maskable' }
    ]
  }, null, 2) + '\n';
}

function buildShellPaths(trip, iconFiles) {
  const paths = [
    './index.html',
    './trip-config.js',
    './pwa.js',
    './manifest.webmanifest',
    './assets/PretendardVariable-1.3.9.woff2',
    ...iconFiles.map(file => `./icons/${file}${iconQuery(trip)}`),
    ...(trip.assets || []).map(file => `./assets/${file}`)
  ];
  return '[\n  ' + paths.map(item => `'${item}'`).join(',\n  ') + '\n]';
}

async function emitText(outputRelative, content, check) {
  const filename = path.join(root, outputRelative);
  const normalized = content.replace(/\r\n/g, '\n');
  if (check) {
    let existing;
    try { existing = (await readFile(filename, 'utf8')).replace(/\r\n/g, '\n'); }
    catch (error) {
      if (error.code === 'ENOENT') throw new Error(`${outputRelative} is stale (missing). Run npm run build and commit source + output.`);
      throw error;
    }
    if (existing !== normalized) throw new Error(`${outputRelative} is stale. Run npm run build and commit source + output.`);
  } else {
    await mkdir(path.dirname(filename), { recursive: true });
    await writeFile(filename, normalized);
  }
}

async function emitBinary(sourceAbs, outputRelative, check) {
  const filename = path.join(root, outputRelative);
  const expected = await readFile(sourceAbs);
  if (check) {
    let existing;
    try { existing = await readFile(filename); }
    catch (error) {
      if (error.code === 'ENOENT') throw new Error(`${outputRelative} is stale (missing). Run npm run build and commit source + output.`);
      throw error;
    }
    if (!existing.equals(expected)) throw new Error(`${outputRelative} is stale. Run npm run build and commit source + output.`);
  } else {
    await mkdir(path.dirname(filename), { recursive: true });
    await writeFile(filename, expected);
  }
}

export async function build({ check = false } = {}) {
  const registry = await import(pathToFileURL(path.join(sourceRoot, 'trips/registry.mjs')).href);
  const { TRIPS, SITE_TITLE = 'Travel Planner', SHARED_FONT_ASSETS = [], ICON_FILES = [] } = registry;
  const hubBanner = '<!-- Generated by npm run build from src/hub/index.html. Edit src/, not this file. -->\n';
  const hubHtml = (await assemble('hub/index.html', {
    siteTitle: escapeHtml(SITE_TITLE),
    tripCards: TRIPS.map(renderTripCard).join('\n')
  })).replace('<!doctype html>\n', '<!doctype html>\n' + hubBanner);
  await emitText('index.html', hubHtml, check);

  const pwaSource = path.join(sourceRoot, 'pwa/pwa.js');
  for (const trip of TRIPS) {
    const vars = {
      palette: trip.palette,
      headerArt: escapeHtml(trip.headerArt || ''),
      iconQuery: iconQuery(trip),
      lightThemeColor: trip.chrome.lightThemeColor,
      darkThemeColor: trip.chrome.darkThemeColor,
      appleTitle: escapeHtml(trip.manifest.appleTitle || trip.manifest.short_name),
      pageTitle: escapeHtml(trip.manifest.name)
    };
    const htmlBanner = `<!-- Generated by npm run build from src/index.html for ${trip.slug}. Edit src/, not this file. -->\n`;
    const html = (await assemble('index.html', vars)).replace('<!doctype html>\n', '<!doctype html>\n' + htmlBanner);
    await emitText(`${trip.slug}/index.html`, html, check);

    const configBanner = `// Generated by npm run build from src/${trip.configEntry}. Edit src/, not this file.\n`;
    const configJs = configBanner + await assemble(trip.configEntry, vars);
    await emitText(`${trip.slug}/trip-config.js`, configJs, check);

    await emitText(`${trip.slug}/manifest.webmanifest`, renderManifest(trip), check);

    const swBanner = `// Generated by npm run build from src/pwa/sw.template.js for ${trip.slug}. Edit src/, not this file.\n`;
    const swJs = swBanner + await assemble('pwa/sw.template.js', {
      swVersion: trip.swVersion || 'v1',
      shellPaths: buildShellPaths(trip, ICON_FILES)
    });
    await emitText(`${trip.slug}/sw.js`, swJs, check);

    await emitBinary(pwaSource, `${trip.slug}/pwa.js`, check);

    for (const file of SHARED_FONT_ASSETS) {
      await emitBinary(path.join(root, 'assets', file), `${trip.slug}/assets/${file}`, check);
    }
    for (const file of trip.assets || []) {
      await emitBinary(path.join(sourceRoot, 'trips', trip.slug, 'assets', file), `${trip.slug}/assets/${file}`, check);
    }
    for (const file of ICON_FILES) {
      await emitBinary(path.join(sourceRoot, 'trips', trip.slug, 'icons', file), `${trip.slug}/icons/${file}`, check);
    }
  }

  console.log(check
    ? `Generated hub and ${TRIPS.length} trip apps are current.`
    : `Built hub and ${TRIPS.length} trip apps (${TRIPS.map(t => t.slug).join(', ')}).`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  await build({ check: process.argv.includes('--check') });
}
