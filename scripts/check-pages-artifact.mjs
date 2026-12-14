import assert from 'node:assert/strict';
import { readFile, readdir } from 'node:fs/promises';
import path from 'node:path';
import { TRIPS, ICON_FILES } from '../src/trips/registry.mjs';

const root = path.resolve(import.meta.dirname, '..');
const site = path.resolve(process.argv[2] || '_site');

const required = [
  'index.html',
  'assets/PretendardVariable-1.3.9.woff2',
  'daylight/index.html',
  ...TRIPS.flatMap(trip => [
    `${trip.slug}/index.html`,
    `${trip.slug}/trip-config.js`,
    `${trip.slug}/sw.js`,
    `${trip.slug}/pwa.js`,
    `${trip.slug}/manifest.webmanifest`,
    `${trip.slug}/assets/PretendardVariable-1.3.9.woff2`,
    ...ICON_FILES.map(icon => `${trip.slug}/icons/${icon}`),
    ...(trip.assets || []).map(asset => `${trip.slug}/assets/${asset}`)
  ])
];

for (const name of required) {
  const actual = await readFile(path.join(site, name));
  const expected = await readFile(path.join(root, name));
  // A deep-assertion diff on a large binary can exhaust the runner on mismatch.
  assert.ok(actual.equals(expected), `Published asset differs: ${name} (${actual.length}/${expected.length} bytes)`);
}

const forbidden = new Set(['docs', 'src', 'scripts', 'tests', 'node_modules', 'vendor', 'migrations', 'supabase', 'AGENTS.md', 'PRODUCT.md', 'package.json', 'package-lock.json', 'trip-config.template.js', 'supabase_setup.sql', 'register_trip.sql']);
async function inspect(dir) {
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    assert.ok(!entry.isSymbolicLink() && !forbidden.has(entry.name) && !entry.name.startsWith('.') && !entry.name.endsWith('.log'), `Unexpected publication: ${path.join(dir, entry.name)}`);
    if (entry.isDirectory()) await inspect(path.join(dir, entry.name));
  }
}
await inspect(site);
console.log(`Pages artifact: required hub and ${TRIPS.length} trip asset bytes match; authoring/test/private paths excluded.`);
