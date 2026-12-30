import {parseArgs} from 'node:util';
import {pathToFileURL} from 'node:url';
import {loadTripConfiguration, createTripApi, timeCore} from './trip-add.mjs';
import {createRequestAttempts} from './trip-add-attempts.mjs';
import {runEditorHelper} from './trip-add-editor.mjs';
import {requireValue, validDate} from './trip-edit-items.mjs';
import {runEdit} from './trip-edit-publish.mjs';
import {createPhotoWriter} from './trip-edit-photos.mjs';

const fields = {
  schedule: {add: 'date title detail start end zone label kind', update:
    'title detail clear-detail start end clear-end zone clear-zone label clear-time kind', move: 'before after to-date', delete: '',
    'attach-photos': 'manifest'},
  prep: {add: 'text due', update: 'text due clear-due', move: 'before after', delete: '', check: '', uncheck: ''},
  ledger: {add: 'name category date undated base quote', update: 'name category date undated base quote',
    move: 'before after', delete: ''},
  category: {add: 'name icon', update: 'name icon', delete: ''},
  rate: {update: 'value'}
};
const flags = new Set(['apply', 'json', 'undated', 'clear-end', 'clear-time', 'clear-zone', 'clear-detail', 'clear-due']);
const usage = [
  'npm run trip:edit -- <area> <action> --trip <slug> [--json]',
  'list [--query TEXT] [--date YYYY-MM-DD]',
  ...Object.entries(fields).flatMap(([area, actions]) => Object.entries(actions).map(([action, keys]) =>
    '  ' + area + ' ' + action + (needsItemId(area, action) ? ' --id ID' : '') +
    keys.split(' ').filter(Boolean).map(key => ' --' + key).join(''))),
  '변경 미리보기: --request-id UUID  |  저장: 같은 인수 + --apply --preview-id ID',
  '결과 확인: status --trip <slug> --request-id UUID',
  '세부 입력 규칙은 docs/OPERATIONS.md#trip-edit 참고'
].join('\n');

function needsItemId(area, action) {
  return area !== 'rate' && area !== 'status' && !['list', 'add', 'attach-photos'].includes(action);
}

export function parseEdit(args) {
  const [area, action] = args;
  const status = area === 'status', list = !status && action === 'list';
  requireValue(status || (Object.hasOwn(fields, area) && (list || Object.hasOwn(fields[area], action))), usage);
  const changes = status || list ? [] : fields[area][action].split(' ').filter(Boolean);
  const needsId = needsItemId(area, action);
  const keys = ['trip', 'json', ...changes];
  if (list) keys.push('query', ...(['category','rate'].includes(area) ? [] : ['date']));
  else keys.push('request-id');
  if (!list && !status) keys.push('apply', 'preview-id');
  if (needsId) keys.push('id');
  let parsed;
  try {
    parsed = parseArgs({args: args.slice(status ? 1 : 2), tokens: true,
      options: Object.fromEntries(keys.map(key => [key, {type: flags.has(key) ? 'boolean' : 'string'}]))});
  } catch { throw new Error('지원하지 않는 인수이거나 값이 누락되었습니다. --help를 확인해 주세요.'); }
  const command = {area, action: status ? 'status' : action};
  for (const {kind, name, value} of parsed.tokens) {
    requireValue(kind === 'option' && !Object.hasOwn(command, name), '중복되거나 잘못된 인수입니다.');
    if (flags.has(name)) command[name] = true;
    else {
      const clean = value.trim().replace(/\r\n?/g, '\n');
      requireValue(clean && !clean.includes('\0'), '--' + name + ' 값을 확인해 주세요.');
      command[name] = clean;
    }
  }
  requireValue(command.trip, '--trip 여행 경로명을 지정해 주세요.');
  for (const date of [command.date, command['to-date'], command.due]) {
    requireValue(!date || validDate(date), '올바른 날짜를 YYYY-MM-DD 형식으로 입력해 주세요.');
  }
  if (list) return command;
  requireValue(/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(command['request-id']),
    '--request-id UUID를 입력해 주세요.');
  command['request-id'] = command['request-id'].toLowerCase();
  if (status) return command;
  requireValue(Boolean(command.apply) === Boolean(command['preview-id']), '--apply와 --preview-id를 함께 사용해 주세요.');
  if (needsId) requireValue(command.id, '--id를 지정해 주세요.');
  if (action === 'attach-photos') requireValue(command.manifest, '사진 목록 파일을 --manifest로 지정해 주세요.');
  for (const group of [['date','undated'], ['due','clear-due'], ['detail','clear-detail'], ['zone','clear-zone'],
    ['end','clear-end'], ['before','after'], ['label','clear-time','start'], ['label','clear-time','end','clear-end']]) {
    requireValue(group.filter(key => command[key]).length <= 1, '함께 사용할 수 없는 옵션입니다. ' + group.join(', '));
  }
  if (action === 'move') {
    requireValue(command.before || command.after || command['to-date'], '이동 기준 또는 날짜를 입력해 주세요.');
    requireValue(command.id !== command.before && command.id !== command.after, '자기 자신을 이동 기준으로 지정할 수 없습니다.');
  }
  if (action === 'update') requireValue(changes.some(key => command[key]), '변경할 값을 입력해 주세요.');
  if (action === 'add') {
    if (area === 'schedule') requireValue(command.date && command.title, '일정 날짜와 제목을 입력해 주세요.');
    if (area === 'prep') requireValue(command.text, '준비 항목 내용을 입력해 주세요.');
    if (area === 'ledger') requireValue(command.category && (command.date || command.undated) &&
      (command.base || command.quote), '카테고리, 날짜 또는 --undated, 금액을 입력해 주세요.');
    if (area === 'ledger' || area === 'category') requireValue(command.name, '항목 이름을 입력해 주세요.');
  }
  if (command.name) requireValue(command.name.length <= (area === 'ledger' ? 80 : 24), '항목 이름을 줄여 주세요.');
  if (command.kind) requireValue(command.kind === timeCore.scheduleKindMode(command.kind), '일정 분류를 확인해 주세요.');
  return command;
}

function describe(item, currencies) {
  if (!currencies || !Object.hasOwn(item, 'amountKrw')) return JSON.stringify(item);
  const {amountKrw, amountUsd, amountSource, ...fields} = item;
  return JSON.stringify({...fields, [currencies.base]: amountKrw, [currencies.quote]: amountUsd,
    source: ({krw: currencies.base, usd: currencies.quote, both: 'both'})[amountSource]});
}

function print(result) {
  const labels = {list: '목록', preview: '미리보기', unchanged: '변경 없음', saved: '저장 확인',
    'already-saved': '기존 저장 확인', unverified: '저장 결과 미확인'};
  console.log([result.trip, labels[result.status], result.versionId && '버전 #' + result.versionId,
    result.revision && 'revision ' + result.revision].filter(Boolean).join(' · '));
  if (result.currencies) console.log('기준 ' + result.currencies.base + ' · 상대 ' + result.currencies.quote);
  if (result.rate) console.log('환율 ' + result.rate);
  if (result.categories) console.log('카테고리 ' + result.categories.map(c => c.id + '=' + c.name).join(', '));
  for (const item of result.items || []) console.log(describe(item, result.currencies));
  if (result.before) console.log('변경 전 ' + describe(result.before, result.currencies));
  if (result.after) console.log('변경 후 ' + describe(result.after, result.currencies));
  if (result.affected != null) console.log('삭제된 카테고리로 이동 ' + result.affected + '건');
  if (result.requestId) console.log('요청 ID ' + result.requestId);
  if (result.versionVerified !== undefined) console.log(result.versionVerified ? '저장 버전 확인 완료' : '저장 버전 확인 필요');
  if (result.updatedAt) console.log('공개본 저장 시각 ' + result.updatedAt);
  if (result.photosVerified !== undefined) console.log(result.photosVerified ? '사진 및 썸네일 확인 완료' : '사진 및 썸네일 확인 필요');
  if (result.previewId) console.log('미리보기 ID ' + result.previewId);
  if (result.current) console.log(({exact:'현재 공개본 일치', later:'이후 공개본 변경', unknown:'공개본 확인 필요'})[result.current],
    result.currentRevision || '');
  if (result.status === 'unverified') console.log('다시 저장하지 말고 같은 요청 ID로 status 또는 버전 관리를 확인해 주세요.');
}

async function main(args) {
  if (!args.length || args[0] === '--help') return console.log(usage);
  const command = parseEdit(args);
  const settings = await loadTripConfiguration(command.trip);
  const result = await runEdit(command, settings, {
    readPublished: createTripApi(settings).readPublished,
    openWriter: async () => {
      const accessToken = await runEditorHelper(settings, 'Token');
      return {...createTripApi(settings, {accessToken}), ...createPhotoWriter(settings, accessToken)};
    },
    attempts: command.apply || command.area === 'status' ? createRequestAttempts(settings.tripId) : null
  });
  if (command.json) console.log(JSON.stringify(result));
  else print(result);
  if (result.status === 'unverified') process.exitCode = 2;
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  const args = process.argv.slice(2);
  try { await main(args); }
  catch (error) {
    console.error(args.includes('--json') ? JSON.stringify({error: error.message}) : error.message);
    process.exitCode = 1;
  }
}
