// Single source of truth for browser validation coverage and CI group splits.
export const BROWSER_ENGINES = Object.freeze(['firefox', 'webkit']);
export const BROWSER_ENGINE_GROUPS = Object.freeze(['navigation', 'dialogs', 'editing']);
export const BROWSER_ENGINE_PAIRS = Object.freeze(
  BROWSER_ENGINES.flatMap(engine => BROWSER_ENGINE_GROUPS.map(group => Object.freeze({ engine, group })))
);

export const CHROMIUM_BROWSER_GROUPS = Object.freeze(['chromium-a', 'chromium-b']);
export const PARALLEL_BROWSER_GROUPS = Object.freeze(['engines', ...CHROMIUM_BROWSER_GROUPS]);
export const BROWSER_GROUP_OUTPUT_KEYS = Object.freeze({
  engines: 'engines',
  'chromium-a': 'chromium_a',
  'chromium-b': 'chromium_b',
  full: 'full'
});

export const CHROMIUM_BROWSER_SUITES = Object.freeze([
  Object.freeze({ suite: 'diagnostics', group: 'chromium-a' }),
  Object.freeze({ suite: 'drafts', group: 'chromium-a' }),
  Object.freeze({ suite: 'storage', group: 'chromium-a' }),
  Object.freeze({ suite: 'inputs', group: 'chromium-b' }),
  Object.freeze({ suite: 'imports', group: 'chromium-b' }),
  Object.freeze({ suite: 'versions', group: 'chromium-a' }),
  Object.freeze({ suite: 'ledger', group: 'chromium-b' }),
  Object.freeze({ suite: 'currency', group: 'chromium-b' }),
  Object.freeze({ suite: 'ledger-compat', group: 'chromium-b' }),
  Object.freeze({ suite: 'prep', group: 'chromium-b' }),
  Object.freeze({ suite: 'auth', group: 'chromium-a' }),
  Object.freeze({ suite: 'photos', group: 'chromium-a' }),
  Object.freeze({ suite: 'theme', group: 'chromium-b' }),
  Object.freeze({ suite: 'palette', group: 'chromium-b' }),
  Object.freeze({ suite: 'navigation', group: 'chromium-b' }),
  Object.freeze({ suite: 'pwa', group: 'chromium-b' })
]);

export const CHROMIUM_SUITE_NAMES = Object.freeze(CHROMIUM_BROWSER_SUITES.map(entry => entry.suite));

export function getChromiumSuitesForGroup(group, entries = CHROMIUM_BROWSER_SUITES) {
  if (!CHROMIUM_BROWSER_GROUPS.includes(group)) {
    throw new Error(`Unknown Chromium browser group: ${group}`);
  }
  return entries.filter(entry => entry.group === group).map(entry => entry.suite);
}

export function getRequiredPreflightEngines(browserGroup = null) {
  if (!browserGroup) return ['chromium', 'firefox', 'webkit'];
  if (browserGroup === 'engines') return [...BROWSER_ENGINES];
  if (CHROMIUM_BROWSER_GROUPS.includes(browserGroup)) return ['chromium'];
  throw new Error(`Unknown browser group: ${browserGroup}`);
}

export function validateChromiumSuiteCoverage(entries, discoveredSuites) {
  if (!Array.isArray(entries) || !entries.length) {
    throw new Error('Chromium suite list must be a non-empty array.');
  }
  const seen = new Set();
  const groupCounts = Object.fromEntries(CHROMIUM_BROWSER_GROUPS.map(group => [group, 0]));
  for (const entry of entries) {
    if (!entry || typeof entry.suite !== 'string' || !entry.suite) {
      throw new Error('Chromium suite entry is missing a valid suite name.');
    }
    if (!CHROMIUM_BROWSER_GROUPS.includes(entry.group)) {
      throw new Error(`Chromium suite "${entry.suite}" has unknown group "${entry.group}".`);
    }
    if (seen.has(entry.suite)) {
      throw new Error(`Duplicate Chromium suite entry: ${entry.suite}`);
    }
    seen.add(entry.suite);
    groupCounts[entry.group] += 1;
  }
  for (const [group, count] of Object.entries(groupCounts)) {
    if (count === 0) throw new Error(`Chromium browser group "${group}" has no assigned suites.`);
  }
  const discovered = new Set(discoveredSuites);
  const missing = [...discovered].filter(suite => !seen.has(suite));
  const extra = [...seen].filter(suite => !discovered.has(suite));
  if (missing.length || extra.length) {
    throw new Error(`Chromium suite coverage mismatch (missing: ${missing.join(', ') || 'none'}; extra: ${extra.join(', ') || 'none'}).`);
  }
  return { total: seen.size, groupCounts };
}
