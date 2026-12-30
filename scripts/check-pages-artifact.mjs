import assert from 'node:assert/strict';
import { readFile, readdir } from 'node:fs/promises';
import path from 'node:path';
import vm from 'node:vm';
import * as registry from '../src/trips/registry.mjs';
import { shareFiles, slideFiles } from './build-app.mjs';

const { TRIPS } = registry;
const root = path.resolve(import.meta.dirname, '..');
const site = path.resolve(process.argv[2] || '_site');

function normalizeRelative(prefix, entry) {
  const normalized = path.posix.normalize((prefix ? prefix + '/' : '') + String(entry).split(/[?#]/, 1)[0].replace(/^\.\//, ''));
  assert.ok(!normalized.startsWith('..') && !path.posix.isAbsolute(normalized), `Invalid required asset path: ${entry}`);
  return normalized;
}

async function collectAppAssets(prefix) {
  const base = prefix ? path.join(root, prefix) : root;
  const swSource = await readFile(path.join(base, 'sw.js'), 'utf8');
  const shellMatch = swSource.match(/const\s+SHELL_PATHS\s*=\s*(\[[\s\S]*?\]);/);
  assert.ok(shellMatch, `Missing SHELL_PATHS in ${normalizeRelative(prefix, 'sw.js')}`);
  const shellPaths = vm.runInNewContext(`(${shellMatch[1]})`, {}, { filename: normalizeRelative(prefix, 'sw.js') });
  const manifest = JSON.parse(await readFile(path.join(base, 'manifest.webmanifest'), 'utf8'));
  const iconPaths = (manifest.icons || []).map(icon => icon.src).filter(Boolean);
  return [
    normalizeRelative(prefix, 'sw.js'),
    ...shellPaths.map(entry => normalizeRelative(prefix, entry)),
    ...iconPaths.map(entry => normalizeRelative(prefix, entry))
  ];
}

const required = new Set([
  'index.html',
  'assets/PretendardVariable-1.3.9.woff2',
  'assets/OFL-Pretendard.txt',
  ...shareFiles(registry),
  ...(await Promise.all(TRIPS.map(async trip => [
    ...(await collectAppAssets(trip.slug)),
    ...slideFiles(trip),
    `${trip.slug}/assets/OFL-Pretendard.txt`
  ]))).flat(),
  ...(await collectAppAssets('daylight'))
]);

for (const name of required) {
  const actual = await readFile(path.join(site, name));
  const expected = await readFile(path.join(root, name));
  // A deep-assertion diff on a large binary can exhaust the runner on mismatch.
  assert.ok(actual.equals(expected), `Published asset differs: ${name} (${actual.length}/${expected.length} bytes)`);
}

const forbidden = new Set(['docs', 'work', 'src', 'scripts', 'tests', 'node_modules', 'vendor', 'migrations', 'supabase', 'AGENTS.md', 'PRODUCT.md', 'OVERNIGHT_BACKLOG.md', 'OVERNIGHT_REPORT.md', 'package.json', 'package-lock.json', 'trip-config.template.js', 'supabase_setup.sql', 'register_trip.sql']);
async function inspect(dir) {
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const localCopy = /_(?:EDITABLE|VIEW_ONLY)_.*\.html$/i.test(entry.name) ||
      /_EXPENSES_.*\.csv$/i.test(entry.name);
    assert.ok(!entry.isSymbolicLink() && !forbidden.has(entry.name) && !localCopy &&
      !entry.name.startsWith('.') && !entry.name.endsWith('.log'), `Unexpected publication: ${path.join(dir, entry.name)}`);
    const file = path.join(dir, entry.name);
    if (entry.isDirectory()) await inspect(file);
    else {
      const name = path.relative(site, file).split(path.sep).join('/');
      if (/^[^/]+\/(slides\.html$|slide-assets\/)/.test(name)) {
        assert.ok(required.has(name), `Unexpected published slide file: ${name}`);
      }
    }
  }
}
await inspect(site);
console.log(`Pages artifact: ${required.size} required asset bytes match across hub and ${TRIPS.length} trips; authoring/test/private paths excluded.`);
