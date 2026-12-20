// Separate processes retain each suite's diagnostics and deadline.
import { fileURLToPath, pathToFileURL } from 'node:url';
import { mkdtemp, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { runCommand } from './check-ci.mjs';
import { CHROMIUM_SUITE_NAMES } from './browser-suites.mjs';

export function parseBrowserArgs(args, allSuites = CHROMIUM_SUITE_NAMES) {
  const flags = args.filter(arg => arg.startsWith('--'));
  const positionals = args.filter(arg => !arg.startsWith('--'));
  const onlyFlags = flags.filter(arg => arg.startsWith('--only='));
  if (flags.length !== onlyFlags.length || onlyFlags.length > 1 || positionals.length > 1) {
    throw new Error('Use --only=inputs,drafts for a labeled partial run.');
  }
  const only = onlyFlags[0] || null;
  const suites = only ? only.slice(7).split(',') : [...allSuites];
  if (!suites.length || suites.some(suite => !suite || !allSuites.includes(suite)) || new Set(suites).size !== suites.length) {
    throw new Error('Use --only=inputs,drafts for a labeled partial run.');
  }
  return { only: Boolean(only), suites, modulePath: positionals[0] || null };
}

async function main() {
  const { only, suites, modulePath } = parseBrowserArgs(process.argv.slice(2));
  const controller = new AbortController();
  for (const name of ['SIGINT', 'SIGTERM']) process.once(name, () => controller.abort());
  const results = [];
  for (const suite of suites) {
    if (controller.signal.aborted) { results.push({ suite, status: 'not-run' }); continue; }
    console.log(`\n${only ? 'PARTIAL browser' : 'Browser'} suite: ${suite}`);
    const deadlineMs = suite === 'drafts' ? 300000 : 180000;
    const result = await runCommand(
      process.execPath,
      [fileURLToPath(new URL(`./check-${suite}-browser.mjs`, import.meta.url)), ...(modulePath ? [modulePath] : [])],
      { timeoutMs: deadlineMs, signal: controller.signal }
    );
    results.push({ suite, deadlineMs, ...result });
    console.log(`${suite}: ${result.status}; ${(result.elapsedMs / 1000).toFixed(1)}s / ${deadlineMs / 1000}s`);
    if (result.elapsedMs >= deadlineMs * 0.75) console.warn(`Timing warning: ${suite} used >=75% of its deadline; investigate before increasing it.`);
  }
  const output = await mkdtemp(path.join(tmpdir(), 'westbound-browser-timing-'));
  await writeFile(path.join(output, 'results.json'), JSON.stringify({ scope: only ? 'PARTIAL' : 'full Chromium', results }, null, 2));
  console.log('Browser timings:', output);
  if (results.some(result => result.status !== 'passed')) process.exitCode = 1;
  else console.log(`${only ? 'PARTIAL: ' : ''}All ${suites.length} browser suites passed.`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  main().catch(error => {
    console.error(error.message);
    process.exitCode = 1;
  });
}
