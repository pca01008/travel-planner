// Deliberately small multi-trip source assembler: no runtime loader or new dependencies.
import { access, mkdir, readdir, readFile, unlink, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { runInNewContext } from 'node:vm';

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

export function shareFiles({ HUB_SHARE, TRIPS }) {
  const previews = [HUB_SHARE, ...TRIPS.flatMap(trip => [trip.share, trip.slides?.share])];
  return previews.filter(preview => preview?.image).map(({ image }) => {
    if (!/^[\w.-]+\.jpg$/.test(image)) throw new Error(`Invalid share image: ${image}`);
    return `assets/share/${image}`;
  });
}

function renderShareMeta({ SITE_URL, SITE_TITLE }, page, { title, description, image, alt }) {
  if (!SITE_URL) return '';
  if (!title || !description || !alt || !image) {
    throw new Error(`Invalid link preview for ${page || 'index.html'}`);
  }
  const fields = {
    type: 'website',
    site_name: SITE_TITLE,
    url: new URL(page, SITE_URL).href,
    title, description,
    image: new URL(`assets/share/${image}`, SITE_URL).href,
    'image:type': 'image/jpeg',
    'image:width': 800,
    'image:height': 400,
    'image:alt': alt
  };
  return Object.entries(fields).map(([key, value]) =>
    `<meta property="og:${key}" content="${escapeHtml(value)}">`).join('\n');
}

function iconQuery(trip) {
  return trip.iconVersion ? `?v=${encodeURIComponent(trip.iconVersion)}` : '';
}

function renderTripCard({ trip, title, dates, route }) {
  const slug = escapeHtml(trip.slug);
  const name = escapeHtml(title);
  const icon = `./${slug}/icons/icon.svg${iconQuery(trip)}`;
  const summary = `<img class="trip-card-icon" src="${icon}" alt="" width="38" height="38">
        <strong id="trip-title-${slug}">${name}</strong>
        <span class="trip-details" id="trip-details-${slug}"><span>${escapeHtml(dates)}</span> <span>${escapeHtml(route)}</span></span>`;
  if (trip.slides) {
    const photos = (trip.slides.thumbnails || []).map(file => `./${slug}/slide-assets/${escapeHtml(file)}`);
    if (!photos.length) photos.push(icon);
    return `    <div class="trip-card trip-with-slides">
      <a class="trip-plan" href="./${slug}/" aria-label="일정 보기 (${name})" aria-describedby="trip-details-${slug}">
        ${summary}
        <span class="trip-open">일정 보기<span class="trip-chevron" aria-hidden="true"></span></span>
      </a>
      <a class="trip-slides" href="./${slug}/slides.html" aria-label="슬라이드 보기 (${name})">
        <span class="trip-album" aria-hidden="true">
          ${photos.map(src => `<img src="${src}" alt="" width="68" height="47">`).join('\n          ')}
          <svg viewBox="0 0 24 24"><path d="M9 6.9Q9 5.7 10.2 6.4L18 11Q19.5 12 18 13L10.2 17.6Q9 18.3 9 17.1Z"/></svg>
        </span>
        슬라이드
      </a>
    </div>`;
  }
  return `    <a class="trip-card" href="./${slug}/" aria-labelledby="trip-title-${slug}" aria-describedby="trip-details-${slug}">
        ${summary}
        <span class="trip-chevron" aria-hidden="true"></span>
    </a>`;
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

function escapeInlineJson(value) {
  return JSON.stringify(value)
    .replace(/</g, '\\u003c')
    .replace(/\u2028/g, '\\u2028')
    .replace(/\u2029/g, '\\u2029');
}

export function validateSnapshotCurrency(content, config, maxSchema, label) {
  const legacy = { base: 'KRW', quote: 'USD' };
  const expected = maxSchema === 7 ? config?.ledger?.currencies : legacy;
  const codes = content.currencyCodes ?? (maxSchema === 6 ? legacy : null);
  const pre7 = Number(content.schemaVersion ?? 0) < 7;
  if (!expected || !codes || codes.base !== expected.base || codes.quote !== expected.quote ||
      (pre7 && (codes.base !== legacy.base || codes.quote !== legacy.quote))) {
    throw new Error(`${label}: schema-${maxSchema} currencyCodes mismatch.`);
  }
}

async function readTripSnapshot(trip, config) {
  const snapshotPath = path.join(sourceRoot, 'trips', trip.slug, 'snapshot.json');
  let raw;
  try { raw = await readFile(snapshotPath, 'utf8'); }
  catch (error) {
    if (error.code === 'ENOENT') return null;
    throw error;
  }
  const snapshot = JSON.parse(raw);
  if (!snapshot || typeof snapshot !== 'object') throw new Error(`${trip.slug}/snapshot.json: invalid snapshot object.`);
  if (snapshot.tripId !== trip.tripId) throw new Error(`${trip.slug}/snapshot.json: tripId mismatch (${snapshot.tripId} !== ${trip.tripId}).`);
  const revision = Number(snapshot.revision);
  if (!Number.isInteger(revision) || revision < 0) throw new Error(`${trip.slug}/snapshot.json: invalid revision (${snapshot.revision}).`);
  if (snapshot.content === null || snapshot.content === undefined) return null;
  if (typeof snapshot.content !== 'object' || typeof snapshot.content.html !== 'string' || !snapshot.content.html.trim()) {
    throw new Error(`${trip.slug}/snapshot.json: content.html must be a non-empty string.`);
  }
  const maxSchema = Number(trip.schemaVersion);
  const contentSchema = Number(snapshot.content.schemaVersion ?? 0);
  if (!Number.isInteger(contentSchema) || contentSchema < 0 || contentSchema > maxSchema) {
    throw new Error(`${trip.slug}/snapshot.json: unsupported content schemaVersion (${snapshot.content.schemaVersion}).`);
  }
  validateSnapshotCurrency(snapshot.content, config, maxSchema, `${trip.slug}/snapshot.json`);
  return snapshot;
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

async function emitBinary(expected, outputRelative, check) {
  const filename = path.join(root, outputRelative);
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

export function slideFiles({ slug, slides }) {
  if (!slides) return [];
  const files = [`${slug}/slides.html`];
  const { assets, thumbnails = [] } = slides;
  if (!Array.isArray(thumbnails) || thumbnails.length > 3) throw new Error(`Invalid slide thumbnails for ${slug}`);
  for (const asset of [...assets, ...thumbnails]) {
    if (/[\\:#?%]/.test(asset) || asset.split('/').some(part => !part || part.startsWith('.'))) {
      throw new Error(`Invalid slide asset: ${asset}`);
    }
    files.push(`${slug}/slide-assets/${asset}`);
  }
  return files;
}

async function buildSlides(trip, check, shareMeta) {
  const files = new Set(slideFiles(trip));
  // Only the generated deck and its dedicated asset directory belong to this step.
  async function removeRetired(dir) {
    for (const entry of await readdir(path.join(root, dir), { withFileTypes: true })) {
      if (dir === trip.slug && !['slides.html', 'slide-assets'].includes(entry.name)) continue;
      const file = `${dir}/${entry.name}`;
      if (entry.isSymbolicLink()) throw new Error(`Unexpected slide symlink: ${file}`);
      if (entry.isDirectory()) {
        if (file === `${trip.slug}/slides.html`) throw new Error(`Expected a file: ${file}`);
        await removeRetired(file);
      } else if (!files.has(file)) {
        if (check) throw new Error(`${file} is stale (retired). Run npm run build.`);
        await unlink(path.join(root, file));
      }
    }
  }
  await removeRetired(trip.slug);
  for (const file of files) {
    let bytes = await readFile(path.join(sourceRoot, 'trips', file));
    if (shareMeta && file === `${trip.slug}/slides.html`) {
      // Preserve the supplied deck, including line endings and embedded media.
      const end = bytes.indexOf('</title>');
      if (end < 0) throw new Error(`Missing slide title: ${file}`);
      const at = end + '</title>'.length;
      bytes = Buffer.concat([bytes.subarray(0, at), Buffer.from('\n' + shareMeta), bytes.subarray(at)]);
    }
    await emitBinary(bytes, file, check);
  }
}

export async function build({ check = false } = {}) {
  const registry = await import(pathToFileURL(path.join(sourceRoot, 'trips/registry.mjs')).href);
  const { TRIPS, SITE_TITLE = 'Travel Planner', SHARED_FONT_ASSETS = [], ICON_FILES = [] } = registry;
  const hubTrips = [];
  for (const file of shareFiles(registry)) await access(path.join(root, file));
  const pwaSource = path.join(sourceRoot, 'pwa/pwa.js');
  for (const trip of TRIPS) {
    const share = { ...registry.HUB_SHARE, title: trip.manifest.name, description: trip.manifest.description, ...trip.share };
    const vars = {
      shareMeta: renderShareMeta(registry, `${trip.slug}/`, share),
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
    let configJs = configBanner + await assemble(trip.configEntry, vars);
    const configWindow = {};
    runInNewContext(configJs, { window: configWindow }, { filename: trip.configEntry, timeout: 1000 });
    const { tripStart, title, travelDatesLabel, routeLabel } = configWindow.TRIP_CONFIG || {};
    const start = Date.parse(tripStart);
    if (!Number.isFinite(start) || !title || !travelDatesLabel || !routeLabel) {
      throw new Error(`${trip.configEntry}: the trip list requires tripStart, title, travelDatesLabel, and routeLabel.`);
    }
    const snapshot = await readTripSnapshot(trip, configWindow.TRIP_CONFIG);
    if (snapshot) {
      configJs = configJs.replace(/\n*$/, '\n') + `window.TRIP_PUBLISHED_SNAPSHOT = ${escapeInlineJson(snapshot)};\n`;
    }
    hubTrips.push({ trip, start, title, dates: travelDatesLabel.replace(' - ', ' – '), route: routeLabel });
    await emitText(`${trip.slug}/trip-config.js`, configJs, check);

    await emitText(`${trip.slug}/manifest.webmanifest`, renderManifest(trip), check);

    const swBanner = `// Generated by npm run build from src/pwa/sw.template.js for ${trip.slug}. Edit src/, not this file.\n`;
    const swJs = swBanner + await assemble('pwa/sw.template.js', {
      swVersion: trip.swVersion || 'v1',
      shellPaths: buildShellPaths(trip, ICON_FILES)
    });
    await emitText(`${trip.slug}/sw.js`, swJs, check);

    await emitBinary(await readFile(pwaSource), `${trip.slug}/pwa.js`, check);

    for (const file of SHARED_FONT_ASSETS) {
      await emitBinary(await readFile(path.join(root, 'assets', file)), `${trip.slug}/assets/${file}`, check);
    }
    for (const file of trip.assets || []) {
      await emitBinary(await readFile(path.join(sourceRoot, 'trips', trip.slug, 'assets', file)), `${trip.slug}/assets/${file}`, check);
    }
    for (const file of ICON_FILES) {
      await emitBinary(await readFile(path.join(sourceRoot, 'trips', trip.slug, 'icons', file)), `${trip.slug}/icons/${file}`, check);
    }
    await buildSlides(trip, check, trip.slides && renderShareMeta(registry, `${trip.slug}/slides.html`, {
      ...share, title: `${share.title} 슬라이드`, ...trip.slides.share
    }));
  }

  hubTrips.sort((first, second) => first.start - second.start);
  const hubBanner = '<!-- Generated by npm run build from src/hub/index.html. Edit src/, not this file. -->\n';
  const hubHtml = (await assemble('hub/index.html', {
    siteTitle: escapeHtml(SITE_TITLE),
    shareMeta: renderShareMeta(registry, '', { title: SITE_TITLE, ...registry.HUB_SHARE }),
    tripCards: hubTrips.map(renderTripCard).join('\n')
  })).replace('<!doctype html>\n', '<!doctype html>\n' + hubBanner);
  await emitText('index.html', hubHtml, check);

  console.log(check
    ? `Generated hub and ${TRIPS.length} trip apps are current.`
    : `Built hub and ${TRIPS.length} trip apps (${TRIPS.map(t => t.slug).join(', ')}).`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  await build({ check: process.argv.includes('--check') });
}
