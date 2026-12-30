import {createHash} from 'node:crypto';
import {validatePublished} from './trip-add.mjs';
import {attachPhotos, editPrep, editSchedule, htmlItems} from './trip-edit-html.mjs';
import {preparePhotos} from './trip-edit-photos.mjs';
import {editLedger, ledgerState} from './trip-edit-ledger.mjs';
import {requireValue} from './trip-edit-items.mjs';

// PostgreSQL JSONB can return object keys in a different order. Keep raw numeric tokens intact.
function digest(value) {
  const json = JSON.stringify(value, (_, item) =>
    item && typeof item === 'object' && !Array.isArray(item) && !JSON.isRawJSON(item)
      ? Object.fromEntries(Object.keys(item).sort().map(k => [k, item[k]])) : item);
  return createHash('sha256').update(json).digest('hex');
}

function list(content, command, settings) {
  const {area, query, date} = command;
  let result;
  if (area === 'schedule' || area === 'prep') result = {items: htmlItems(content, area, settings)};
  else {
    const {items, categories, rate, currencies} = ledgerState(content, settings);
    result = {rate, currencies, items: area === 'category' ? categories : area === 'rate' ? [] : items};
    if (area === 'ledger') result.categories = categories;
  }
  result.items = result.items.filter(item => (!date || (area === 'prep' ? item.due : item.date) === date) &&
    (!query || [item.id, item.title, item.detail, item.text, item.name, item.categoryId].some(v =>
      v?.toLowerCase().includes(query.toLowerCase()))));
  return result;
}

const editors = {schedule: editSchedule, prep: editPrep, ledger: editLedger, category: editLedger, rate: editLedger};
const names = {schedule:'일정', prep:'준비', ledger:'지출', category:'카테고리', rate:'환율'};
const actions = {add:'추가', update:'수정', move:'이동', delete:'삭제', check:'완료', uncheck:'미완료'};

function versionInfo(command, change) {
  if (command.action === 'attach-photos') {
    const added = change.items.filter(item => item.added);
    const count = new Set(added.map(item => item.id)).size;
    return {note:'AI · 일정 ' + count + '곳에 사진 ' + added.length + '장 추가', areas:{schedule:count}};
  }
  const {before, after, affected = 0} = change;
  const item = after ?? before;
  const title = item.title ?? item.text ?? item.name ?? item.rate;
  const label = [names[command.area], actions[command.action], item.date, title].filter(Boolean).join(' ');
  const note = Array.from('AI · ' + label.replace(/[\p{Cc}\s]+/gu,' ').trim()).slice(0,120).join('');
  const area = ['category','rate'].includes(command.area) ? 'ledger' : command.area;
  let count = 1 + affected;
  if (before && after) {
    const fields = Object.keys(after).filter(key => key !== 'zone' && key !== 'attachments' && before[key] !== after[key]);
    if (before.zone !== after.zone && !fields.includes('time')) fields.push('time');
    count = Math.max(1, fields.length);
  }
  return {note, areas: {[area]: count}};
}

async function verify(writer, readPublished, record, receipt, status) {
  const revision = record.revision + 1;
  const versionId = receipt.version_id;
  const result = {status: 'unverified', current: 'unknown', versionVerified: false};
  if (!Number.isSafeInteger(versionId) || versionId < 1 || receipt.revision !== revision) return result;
  Object.assign(result, {versionId, revision});
  const [version, current] = await Promise.allSettled([
    Promise.resolve().then(() => writer.readVersion(versionId)), Promise.resolve().then(readPublished)
  ]);
  const snapshot = version.value;
  result.versionVerified = snapshot?.id === versionId && digest(snapshot.note ?? '') === record.noteHash &&
    !!snapshot.content && digest(snapshot.content) === record.resultHash;
  if (current.value) {
    result.currentRevision = current.value.revision;
    if (current.value.updated_at) result.updatedAt = current.value.updated_at;
    if (result.currentRevision === revision && digest(current.value.content) === record.resultHash) result.current = 'exact';
    if (result.currentRevision > revision) result.current = 'later';
  }
  if (record.photoCount && result.versionVerified) {
    try {
      await writer.verifyPhotos(snapshot.content, record.requestId, record.photoCount);
      result.photosVerified = true;
    } catch { result.photosVerified = false; }
  }
  if (result.versionVerified && result.current !== 'unknown' && result.photosVerified !== false) result.status = status;
  return result;
}

function sameOperation(record, operation) {
  if (!operation || !record?.operation) return;
  requireValue(record.operation === operation, '같은 요청 ID에 다른 변경 사항이 있습니다. 기존 요청을 확인해 주세요.');
}

// Never infer a successful mutation from current values alone. A peer could have
// independently moved or removed the item, or restored an earlier snapshot.
async function reconcile(ctx, record, match) {
  const {writer, attempts, requestId, readPublished, operation} = ctx;
  const unknown = {status:'unverified', current:'unknown', versionVerified:false};
  try {
    const receipt = await attempts.receipt(requestId);
    if (record?.resultHash && receipt) return await verify(writer, readPublished, record, receipt, 'already-saved');
    match ??= await writer.findEditVersion(requestId);
  } catch { return unknown; }
  if (!match || match.summary?.source !== 'ai' || match.summary.requestId !== requestId) return unknown;
  sameOperation(match.summary, operation);
  const proof = record ?? {...match.summary, revision: match.revision - 1};
  if (!proof.resultHash || proof.operation !== match.summary.operation || match.revision !== proof.revision + 1) return unknown;
  return verify(writer, readPublished, proof, {version_id: match.id, revision: match.revision}, 'already-saved');
}

async function publish(ctx, changed, command, revision, batch) {
  const {writer, attempts, requestId, operation, readPublished} = ctx;
  const {note, areas} = versionInfo(command, changed);
  const content = command.area === 'rate' ? {...changed.content, exchangeRateUpdated: new Date().toISOString()} : changed.content;
  requireValue(Buffer.byteLength(JSON.stringify(content)) <= 4194304, '공유본이 4 MiB를 초과합니다.');
  const proof = {operation, noteHash: digest(note), resultHash: digest(content)};
  if (batch) Object.assign(proof, {requestId, photoCount:changed.items.filter(item => item.added).length});
  const summary = {source:'ai', areas, requestId, ...proof};
  const record = {...proof, revision};
  if (!await attempts.claim(requestId, revision, proof)) {
    const existing = await attempts.read(requestId);
    sameOperation(existing, operation);
    return reconcile(ctx, existing);
  }
  if (batch) {
    // No document RPC has run yet. Immutable objects can be reused after a partial upload.
    try {
      await writer.uploadPhotos(batch.paths, batch.blobs);
      const latest = await readPublished();
      requireValue(latest.revision === revision && digest(latest.content) === batch.baseHash,
        '사진 준비 중 공유본이 변경되었습니다. 같은 요청 ID로 다시 미리보기해 주세요.');
    } catch (error) {
      await attempts.release(requestId);
      throw error;
    }
  }
  let saved;
  try {
    saved = await writer.save(content, revision, note, summary);
  } catch (error) {
    if (['40001','42501','22023','P0002','PGRST202','PGRST301','PGRST302','PGRST303'].includes(error.code) ||
      [401,403].includes(error.status)) {
      await attempts.release(requestId);
      if (error.code === '40001') throw new Error('공유본이 변경되었습니다. 같은 요청 ID로 다시 미리보기해 주세요.');
      throw error;
    }
    return reconcile(ctx, record);
  }
  if (!Number.isSafeInteger(saved?.version_id) || saved.version_id < 1 || saved.revision !== revision + 1 ||
      !Number.isFinite(Date.parse(saved.updated_at))) return reconcile(ctx, record);
  const receipt = {version_id: saved.version_id, revision: saved.revision};
  try { await attempts.record(requestId, receipt); } catch { /* The exclusive claim still blocks repeats. */ }
  return verify(writer, readPublished, record, receipt, 'saved');
}

export async function runEdit(command, settings, {readPublished, openWriter, attempts}) {
  const {apply, json, 'preview-id': preview, ...args} = command;
  const requestId = args['request-id'];
  const identity = {trip: settings.slug, area: args.area, action: args.action, requestId};
  const status = args.area === 'status';
  const batch = args.action === 'attach-photos' ? await preparePhotos(args, settings) : null;
  const operation = status ? null : digest(batch ? {...args, photos:batch.items} : args);
  let ctx;
  if (apply || status) {
    const record = await attempts.read(requestId);
    sameOperation(record, operation);
    if (record && !record.operation) throw new Error('기존 요청 기록입니다. 원래 명령과 버전 관리에서 확인해 주세요.');
    const writer = await openWriter();
    ctx = {writer, attempts, readPublished, requestId, operation};
    if (status || record) return {...identity, ...await reconcile(ctx, record)};
    const match = await writer.findEditVersion(requestId);
    if (match) return {...identity, ...await reconcile(ctx, null, match)};
  }
  const {content, revision} = validatePublished(await readPublished(), settings.schemaVersion, settings.currencies);
  if (args.area === 'schedule' && args.date) {
    requireValue(settings.dates.includes(args.date), '여행에 등록된 날짜를 선택해 주세요.');
  }
  if (args.action === 'list') return {...identity, status:'list', revision, ...list(content, args, settings)};
  const change = batch ? attachPhotos(content, batch.items, settings) : editors[args.area](content, args, settings);
  const {content: next, paths, ...details} = change;
  const baseHash = digest(content);
  const resultHash = digest(next);
  const previewId = digest({operation, revision, resultHash});
  if (apply) requireValue(preview === previewId, '미리보기와 일치하지 않습니다. 최신 공유본을 다시 미리보기해 주세요.');
  if (baseHash === resultHash) return {...identity, status:'unchanged', revision, ...details};
  if (batch && !apply) requireValue(Buffer.byteLength(JSON.stringify(next)) <= 4194304, '공유본이 4 MiB를 초과합니다.');
  if (!apply) return {...identity, status:'preview', revision, previewId, ...details};
  const uploads = batch && {baseHash, paths, blobs:batch.blobs};
  return {...identity, ...await publish(ctx, change, args, revision, uploads)};
}
