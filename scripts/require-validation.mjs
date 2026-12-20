// Shared fail-closed gate for publication and the intentional failure probe.
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { BROWSER_GROUP_OUTPUT_KEYS, PARALLEL_BROWSER_GROUPS } from './browser-suites.mjs';

const REQUIRED_JOBS = Object.freeze(['validate', 'sql', 'browser']);
const SHA_PATTERN = /^[0-9a-f]{40}$/;
const KNOWN_OUTPUT_KEYS = Object.freeze(Object.values(BROWSER_GROUP_OUTPUT_KEYS));

export function expectedBrowserOutputKeys({ eventName, ref, repeatBoundaries = '' }) {
  if (typeof eventName !== 'string' || !eventName.trim()) {
    throw new Error('Validation gate rejected: missing EVENT_NAME.');
  }
  if (typeof ref !== 'string' || !ref.trim()) {
    throw new Error('Validation gate rejected: missing REF.');
  }
  const normalizedRepeat = repeatBoundaries == null ? '' : String(repeatBoundaries);
  if (!['', 'false', 'true'].includes(normalizedRepeat)) {
    throw new Error(`Validation gate rejected: invalid REPEAT_BOUNDARIES value "${normalizedRepeat}".`);
  }
  const isRepeatMode = eventName === 'workflow_dispatch' && ref !== 'refs/heads/main' && normalizedRepeat === 'true';
  return isRepeatMode
    ? [BROWSER_GROUP_OUTPUT_KEYS.full]
    : PARALLEL_BROWSER_GROUPS.map(group => BROWSER_GROUP_OUTPUT_KEYS[group]);
}

export function validateGate({ results, expectedSha, eventName, ref, repeatBoundaries = '' }) {
  if (!results || typeof results !== 'object' || Array.isArray(results)) {
    throw new Error('Validation gate rejected: validate, sql and browser must all succeed.');
  }
  if (Object.keys(results).length !== REQUIRED_JOBS.length || REQUIRED_JOBS.some(name => results[name]?.result !== 'success')) {
    throw new Error('Validation gate rejected: validate, sql and browser must all succeed.');
  }
  if (typeof expectedSha !== 'string' || !SHA_PATTERN.test(expectedSha)) {
    throw new Error('Validation gate rejected: missing or invalid EXPECTED_SHA.');
  }
  const expectedKeys = expectedBrowserOutputKeys({ eventName, ref, repeatBoundaries });
  const outputs = results.browser?.outputs;
  if (!outputs || typeof outputs !== 'object' || Array.isArray(outputs)) {
    throw new Error('Validation gate rejected: missing browser completion outputs.');
  }
  for (const key of Object.keys(outputs)) {
    if (!KNOWN_OUTPUT_KEYS.includes(key)) {
      throw new Error(`Validation gate rejected: unexpected browser output "${key}".`);
    }
  }
  for (const key of expectedKeys) {
    if (outputs[key] !== expectedSha) {
      throw new Error(`Validation gate rejected: browser output "${key}" did not match expected commit ${expectedSha}.`);
    }
  }
  for (const key of KNOWN_OUTPUT_KEYS) {
    if (!expectedKeys.includes(key) && outputs[key]) {
      throw new Error(`Validation gate rejected: unexpected non-empty browser output "${key}".`);
    }
  }
  return { expectedKeys, expectedSha };
}

function main() {
  const results = JSON.parse(process.env.RESULTS || 'null');
  const { expectedKeys } = validateGate({
    results,
    expectedSha: process.env.EXPECTED_SHA,
    eventName: process.env.EVENT_NAME,
    ref: process.env.REF,
    repeatBoundaries: process.env.REPEAT_BOUNDARIES ?? ''
  });
  console.log(`Validation gate passed (${expectedKeys.join(', ')}).`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  try {
    main();
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
