// Limit extra engines to critical input/dialog/draft/export paths.
import { mkdtemp, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { runCommand } from './check-ci.mjs';
import { BROWSER_ENGINE_PAIRS } from './browser-suites.mjs';

async function main() {
  const controller = new AbortController();
  for (const signal of ['SIGINT', 'SIGTERM']) process.once(signal, () => controller.abort());
  const results = [];
  for (const { engine, group } of BROWSER_ENGINE_PAIRS) {
    console.log(`Browser compatibility: ${engine} / ${group}`);
    const env = { ...process.env, TRIP_BROWSER_ENGINE: engine };
    delete env.PWA_BROWSER_CHANNEL;
    const deadlineMs = 180000;
    const result = await runCommand(
      process.execPath,
      ['scripts/check-inputs-browser.mjs', '--functional', '--group=' + group],
      { env, timeoutMs: deadlineMs, signal: controller.signal }
    );
    results.push({ suite: `${engine}/${group}`, engine, group, deadlineMs, ...result });
    console.log(`${engine} / ${group}: ${result.status}; ${(result.elapsedMs / 1000).toFixed(1)}s / 180s`);
    if (result.elapsedMs >= 135000) console.warn(`Timing warning: ${engine} / ${group} used >=75% of its deadline.`);
    if (result.status !== 'passed') { process.exitCode = 1; break; }
  }
  const output = await mkdtemp(path.join(tmpdir(), 'westbound-browser-timing-'));
  await writeFile(path.join(output, 'results.json'), JSON.stringify({ scope: 'extra-engines', results }, null, 2));
  console.log('Engine timings:', output);
  if (!process.exitCode) console.log(`All ${BROWSER_ENGINE_PAIRS.length} extra-engine input groups passed.`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  main().catch(error => {
    console.error(error.message);
    process.exitCode = 1;
  });
}
