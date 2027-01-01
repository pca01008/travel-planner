import { execFile } from 'node:child_process';
import { lstat, readFile } from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { promisify } from 'node:util';
import { TRIPS } from '../src/trips/registry.mjs';
import { loadTripConfig } from './sync-trip-snapshots.mjs';

const root = path.resolve(import.meta.dirname, '..');

// Recognize modern secret keys, personal access tokens and legacy service-role JWTs.
// A JWT payload is used only to classify a possible leak, never to authorize access.
export function hasPrivateKey(text) {
  if (/sb_secret_[\w-]{12,}|sbp_[\w-]{20,}/.test(text)) return true;
  for (const [, payload] of text.matchAll(/eyJ[\w-]+\.([\w-]+)\.[\w-]+/g)) {
    try {
      if (JSON.parse(Buffer.from(payload, 'base64url').toString()).role === 'service_role') return true;
    } catch { /* Not a JSON token. */ }
  }
  return false;
}

export async function checkFiles(directory = root) {
  const { stdout } = await promisify(execFile)('git', ['ls-files', '-z', '--cached', '--others', '--exclude-standard'],
    { cwd: directory, encoding: 'utf8' });
  for (const file of stdout.split('\0')) {
    if (!file || /\.(png|jpe?g|webp|woff2)$/i.test(file)) continue;
    const fullPath = path.join(directory, file);
    const stat = await lstat(fullPath).catch(error => {
      if (error.code !== 'ENOENT') throw error;
    });
    if (!stat?.isFile()) continue;
    if (hasPrivateKey(await readFile(fullPath, 'utf8'))) {
      throw new Error(`Possible private Supabase credential in ${JSON.stringify(file)}. Remove it and rotate exposed credentials.`);
    }
  }
}

export function validatePublicConfig({ url, publishableKey } = {}) {
  if (typeof url !== 'string' || !/^https:\/\/[a-z0-9]{20}\.supabase\.co$/.test(url)
      || typeof publishableKey !== 'string' || !/^sb_publishable_[\w-]+$/.test(publishableKey)) {
    throw new Error('Expected a hosted Supabase project URL and a publishable key.');
  }
}

export async function checkAuth(config, fetchImpl = fetch) {
  validatePublicConfig(config);
  let settings;
  try {
    const response = await fetchImpl(config.url + '/auth/v1/settings', {
      method: 'GET', headers: { apikey: config.publishableKey, Accept: 'application/json' },
      cache: 'no-store', redirect: 'error', signal: AbortSignal.timeout(10000)
    });
    if (response.status !== 200) throw new Error();
    settings = await response.json();
  } catch {
    throw new Error('Could not verify public Auth settings. Check connectivity and project availability.');
  }
  if (settings?.disable_signup !== true) throw new Error('Public sign-up must be disabled (disable_signup=true).');
  if (settings.mailer_autoconfirm !== false) throw new Error('Require email confirmation (mailer_autoconfirm=false).');
  if (settings.external?.email !== true) throw new Error('Email login must remain enabled for editors.');
  if (settings.external.anonymous_users !== false) throw new Error('Disable anonymous sign-ins (anonymous_users=false).');
}

async function main() {
  await checkFiles();
  const projects = new Map();
  for (const { slug } of TRIPS) {
    const { config } = await loadTripConfig(slug);
    validatePublicConfig(config.supabase);
    projects.set(config.supabase.url, config.supabase);
  }
  console.log('Supabase credential checks passed for the working tree and all trip configurations.');
  if (process.argv.includes('--live')) {
    for (const config of projects.values()) await checkAuth(config);
    console.log(`Auth checked for ${projects.size} project(s). Public sign-up and anonymous sign-in disabled, email confirmation required, email login enabled.`);
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch(error => { console.error(error.message); process.exitCode = 1; });
}
