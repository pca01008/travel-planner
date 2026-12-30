import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';
import vm from 'node:vm';
import { prepareItinerary } from './trip-add-document.mjs';
import { runEditorHelper } from './trip-add-editor.mjs';
import { printItineraryResult, publishItinerary } from './trip-add-publish.mjs';
import { createRequestAttempts } from './trip-add-attempts.mjs';

import { DEFAULT_TRIP_SLUG, findTrip } from '../src/trips/registry.mjs';

const root = new URL('../', import.meta.url);
const timeUrl = new URL('src/app/timetable-core.js', root);
const usage = [
  'npm run trip:connect [-- --trip <slug>]',
  'npm run trip:add -- [--trip <slug>] --date YYYY-MM-DD --title "제목" --request-id UUID',
  '  [--start HH:MM [--end HH:MM] | --label "미정"] [--zone "PST"] [--detail "메모"] [--apply]'
].join('\n');

export async function loadTripConfiguration(slug = DEFAULT_TRIP_SLUG) {
  const trip = findTrip(slug);
  const configUrl = new URL(`${trip.slug}/trip-config.js`, root);
  const context = { window: {} };
  vm.runInNewContext(await readFile(configUrl, 'utf8'), context, { filename: fileURLToPath(configUrl), timeout: 1000 });
  const config = context.window.TRIP_CONFIG;
  const schemaVersion = Number(config?.schemaVersion);
  const currencies = config?.ledger?.currencies || (schemaVersion === 6 ? { base: 'KRW', quote: 'USD' } : null);
  if (config?.tripId !== trip.tripId || schemaVersion !== trip.schemaVersion ||
      !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(config?.tripId ?? '') ||
      ![6, 7].includes(schemaVersion) ||
      (schemaVersion === 6 && (currencies.base !== 'KRW' || currencies.quote !== 'USD')) ||
      (schemaVersion === 7 && (!currencies?.base || !currencies?.quote || currencies.base === currencies.quote)) ||
      !Array.isArray(config.days) ||
      !config.days.length || !config.days.every(day => /^\d{4}-\d{2}-\d{2}$/.test(day.date)) ||
      new Set(config.days.map(day => day.date)).size !== config.days.length ||
      !/^https:\/\/[a-z0-9-]+\.supabase\.co\/?$/.test(config.supabase?.url ?? '') ||
      !/^sb_publishable_[\w-]+$/.test(config.supabase?.publishableKey ?? '')) {
    throw new Error(`${trip.slug}/trip-config.js에서 스키마 6/7 여행과 Supabase 공개 설정을 확인해 주세요.`);
  }
  return {
    slug: trip.slug,
    tripId: config.tripId,
    schemaVersion,
    currencies: currencies ? { base: currencies.base, quote: currencies.quote } : null,
    dates: Array.from(config.days, day => day.date),
    zone: config.clocks?.destination?.timeZone,
    editorEmail: config.editorEmail,
    origin: new URL(config.supabase.url).origin,
    mediaBucket: config.supabase.mediaBucket || 'trip-media',
    publicKey: config.supabase.publishableKey
  };
}

export const timeCore = vm.runInNewContext(
  (await readFile(timeUrl, 'utf8')) + '\ncreateTimetableCore();', {},
  { filename: fileURLToPath(timeUrl), timeout: 1000 }
);

export function parseRequest(args, dates) {
  const options = Object.fromEntries(
    ['trip', 'date', 'title', 'detail', 'start', 'end', 'label', 'zone', 'request-id'].map(name => [name, { type: 'string' }])
  );
  let values;
  try {
    ({ values } = parseArgs({ args, options: { ...options, apply: { type: 'boolean' } }, allowPositionals: false }));
  } catch {
    throw new Error('인수를 확인해 주세요.\n' + usage);
  }
  const date = values.date;
  const dayIndex = dates.indexOf(date);
  if (dayIndex < 0) throw new Error('여행 날짜를 YYYY-MM-DD 형식으로 입력해 주세요. (' + dates.join(', ') + ')');
  const title = cleanText(values.title);
  if (!title) throw new Error('--title에 일정 제목을 입력해 주세요.');
  const requestId = values['request-id']?.toLowerCase();
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(requestId ?? '')) {
    throw new Error('--request-id에 새 요청의 UUID를 입력하고 재시도에서 같은 값을 사용해 주세요.');
  }
  if (Object.hasOwn(values, 'label') && (Object.hasOwn(values, 'start') || Object.hasOwn(values, 'end'))) {
    throw new Error('--label 또는 --start/--end 중 한 가지를 입력해 주세요.');
  }
  const time = timeCore.scheduleTimeValue({
    mode: Object.hasOwn(values, 'label') ? 'label' : 'exact',
    label: cleanText(values.label), start: cleanText(values.start), end: cleanText(values.end)
  });
  if (time.error) throw new Error(time.error);
  return {
    date, dayIndex, title, requestId, apply: values.apply ?? false,
    detail: cleanText(values.detail), zone: cleanText(values.zone), time: time.time,
    range: timeCore.parseTimetableTime(time.time)?.end != null
  };
}

function cleanText(value = '') {
  if (value.includes('\0')) throw new Error('입력에 NUL 문자를 사용할 수 없습니다.');
  return value.replace(/\r\n?/g, '\n').trim();
}

export function createTripApi(settings, { fetcher = fetch, accessToken } = {}) {
  async function request(route, params, body) {
    const url = new URL(route, settings.origin);
    url.search = new URLSearchParams(params);
    let response;
    try {
      response = await fetcher(url, {
        method: body === undefined ? 'GET' : 'POST',
        headers: {
          apikey: settings.publicKey,
          ...(accessToken ? { Authorization: 'Bearer ' + accessToken } : {}),
          ...(body === undefined ? {} : { 'Content-Type': 'application/json' })
        },
        body: body === undefined ? undefined : JSON.stringify(body),
        signal: AbortSignal.timeout(8000),
        redirect: 'error'
      });
    } catch (error) {
      const denied = ['EACCES', 'EPERM'].includes(error?.cause?.code ?? error?.code);
      throw new Error(denied ? 'Supabase 네트워크 접근이 거부되었습니다. 실행 환경의 권한을 확인해 주세요.' :
        'Supabase 연결에 실패했습니다. 네트워크를 확인해 주세요.', { cause: error });
    }

    let data;
    try {
      // Preserve numeric tokens that Node would round or
      // normalize when it sends the rest of the JSONB document back.
      data = JSON.parse(await response.text(), (_, value, context) =>
        typeof value === 'number' && JSON.stringify(value) !== context.source
          ? JSON.rawJSON(context.source) : value
      );
    } catch { /* A malformed response cannot confirm success. */ }
    if (!response.ok) {
      const errorMessage = accessToken && (response.status === 401 || data?.code === 'PGRST301')
        ? '편집자 인증이 만료되었습니다. npm run trip:connect로 다시 연결해 주세요.'
        : response.status === 403 || data?.code === '42501'
          ? '해당 여행의 편집 권한이 없습니다. 편집자 계정을 확인해 주세요.'
          : 'Supabase 요청에 실패했습니다. (HTTP ' + response.status + ')';
      throw Object.assign(new Error(errorMessage), {
        status: response.status, code: typeof data?.code === 'string' ? data.code : undefined
      });
    }
    if (data === undefined) throw new Error('Supabase 응답을 확인할 수 없습니다.');
    return data;
  }

  function readVersions(params) {
    if (!accessToken) throw new Error('버전 조회에는 편집자 세션이 필요합니다.');
    return request('/rest/v1/trip_document_versions', { trip_id: 'eq.' + settings.tripId, ...params });
  }

  return {
    async readPublished() {
      const rows = await request('/rest/v1/trip_documents', {
        select: 'content,revision,updated_at', trip_id: 'eq.' + settings.tripId
      });
      if (!Array.isArray(rows) || rows.length > 1) throw new Error('여행 공유본 조회 결과가 올바르지 않습니다.');
      return validatePublished(rows[0], settings.schemaVersion ?? 6, settings.currencies ?? null);
    },
    save(content, revision, note, summary = undefined) {
      if (!accessToken) throw new Error('저장에는 편집자 세션이 필요합니다.');
      const baseBody = {
        p_trip_id: settings.tripId, p_content: content, p_expected_revision: revision, p_version_note: note
      };
      if (summary === undefined || summary === null) {
        return request('/rest/v1/rpc/save_trip_document', {}, baseBody);
      }
      return request('/rest/v1/rpc/save_trip_document', {}, { ...baseBody, p_version_summary: summary })
        .catch(error => {
          if (error?.code === 'PGRST202') return request('/rest/v1/rpc/save_trip_document', {}, baseBody);
          throw error;
        });
    },
    async readVersion(id) {
      const rows = await readVersions({ select: 'id,note,content,created_at', id: 'eq.' + id });
      if (!Array.isArray(rows) || rows.length !== 1 || rows[0].id !== id) {
        throw new Error('해당 저장 버전을 찾을 수 없습니다.');
      }
      return rows[0];
    },
    async findEditVersion(requestId) {
      let rows;
      try {
        rows = await readVersions({
          select: 'id,revision,summary', 'summary->>requestId': 'eq.' + requestId, limit: 2
        });
      } catch (error) {
        if (['42703', 'PGRST204'].includes(error.code)) return null;
        throw error;
      }
      if (!Array.isArray(rows) || rows.length > 1 || rows.some(row =>
        !Number.isSafeInteger(row?.id) || row.id < 1 || row.summary?.requestId !== requestId)) {
        throw new Error('요청 ID에 해당하는 버전을 확인할 수 없습니다.');
      }
      return rows[0] ?? null;
    },
    async findVersions(requestId) {
      const rows = await readVersions({
        select: 'id', 'content->>html': 'like.*ai-' + requestId + '*', order: 'id.asc', limit: 50
      });
      if (!Array.isArray(rows) || rows.some(row => !Number.isSafeInteger(row.id) || row.id <= 0)) {
        throw new Error('같은 요청의 저장 이력을 확인할 수 없습니다.');
      }
      return rows;
    },
    async hasEarlierVersion(id) {
      const rows = await readVersions({ select: 'id', id: 'lt.' + id, limit: 1 });
      if (!Array.isArray(rows)) throw new Error('직전 저장 버전을 확인할 수 없습니다.');
      return rows.length === 1 && rows[0].id < id;
    }
  };
}

export function validatePublished(document, expectedSchema = 6, expectedCurrencies = null) {
  if (!document || typeof document.content?.html !== 'string' || !document.content.html.trim() ||
      !Number.isSafeInteger(document.revision) || document.revision < 1) {
    throw new Error('여행 공유본이 없습니다. 웹 편집기에서 먼저 일정을 저장해 주세요.');
  }
  if (![6, 7].includes(document.content.schemaVersion) || document.content.schemaVersion !== expectedSchema) {
    throw new Error(`스키마 ${expectedSchema} 공유본이 필요합니다. 웹 편집기에서 공유본의 버전을 확인해 주세요.`);
  }
  if ((expectedSchema >= 7 || document.content.currencyCodes) && expectedCurrencies) {
    const codes = document.content.currencyCodes;
    if (!codes || codes.base !== expectedCurrencies.base || codes.quote !== expectedCurrencies.quote) {
      throw new Error('공유본의 통화 설정이 여행 설정과 다릅니다. 웹 편집기에서 확인해 주세요.');
    }
  }
  return document;
}

function extractTripSlug(args) {
  let slug = DEFAULT_TRIP_SLUG;
  const rest = [];
  for (let i = 0; i < args.length; i += 1) {
    const arg = args[i];
    if (arg === '--trip') {
      if (i + 1 >= args.length) throw new Error('--trip 뒤에 여행 경로명을 입력해 주세요.\n' + usage);
      slug = args[++i];
    } else if (arg.startsWith('--trip=')) {
      slug = arg.slice('--trip='.length);
    } else {
      rest.push(arg);
    }
  }
  return { slug, rest };
}

async function main(args) {
  if (args.length === 1 && args[0] === '--help') {
    console.log(usage);
    return;
  }
  const { slug, rest } = extractTripSlug(args);
  const settings = await loadTripConfiguration(slug);
  if (rest.length === 1 && rest[0] === '--connect') {
    await runEditorHelper(settings, 'Connect');
    console.log(settings.tripId + ' · 편집자 연결 확인');
    return;
  }
  const event = parseRequest(rest, settings.dates);
  const { readPublished } = createTripApi(settings);
  if (event.apply) {
    const result = await publishItinerary({
      event, readPublished, attempts: createRequestAttempts(settings.tripId),
      openWriter: async () => createTripApi(settings, { accessToken: await runEditorHelper(settings, 'Token') })
    });
    printItineraryResult(event, result);
    return;
  }
  const published = await readPublished();
  const prepared = prepareItinerary(published.content, event);
  if (prepared.state === 'mismatch') throw new Error('같은 요청 ID의 일정 위치나 내용이 다릅니다. 웹 편집기에서 확인해 주세요.');
  const state = prepared.state === 'exact' ? '이미 있는 요청' : '미리보기';
  console.log(event.date + ' ' + event.time + ' ' + event.title + ' · ' + state + ' · revision ' + published.revision);
  if (prepared.similar) console.log('같은 날짜와 시간에 제목이 비슷한 일정이 있습니다. 별도 일정인지 확인해 주세요.');
}

if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {
  try { await main(process.argv.slice(2)); }
  catch (error) { console.error(error.message); process.exitCode = 1; }
}
