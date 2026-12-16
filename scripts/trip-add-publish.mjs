import { inspectItinerary, prepareItinerary } from './trip-add-document.mjs';

function displayDate(date) {
  const [, month, day] = date.split('-').map(Number);
  return month + '월 ' + day + '일';
}

function clip(value, size) {
  const characters = Array.from(value);
  return characters.length > size ? characters.slice(0, size - 1).join('').trimEnd() + '…' : value;
}

export function itineraryNote(event) {
  const noteText = text => text.replace(/[\p{Cc}\s]+/gu, ' ').trim();
  const prefix = 'AI · ' + displayDate(event.date) + ' ' + clip(noteText(event.time), 42) + ' ';
  const suffix = ' 추가';
  return prefix + clip(noteText(event.title), 120 - Array.from(prefix + suffix).length) + suffix;
}

function review() {
  return new Error('같은 요청 ID의 일정 위치나 내용이 다릅니다. 웹 편집기에서 확인해 주세요.');
}

function savedMetadata(saved, previousRevision) {
  return Number.isSafeInteger(saved?.version_id) && saved.version_id > 0 &&
    saved.revision === previousRevision + 1 && Number.isFinite(Date.parse(saved.updated_at));
}

async function verifySaved(saved, note, event, readPublished, writer) {
  const [document, version] = await Promise.allSettled([
    Promise.resolve().then(readPublished), Promise.resolve().then(() => writer.readVersion(saved.version_id))
  ]);
  let current = 'unknown';
  const currentRevision = document.value?.revision;
  if (currentRevision >= saved.revision) {
    try { current = inspectItinerary(document.value.content, event).state; } catch { /* Report an unverified current row. */ }
  }
  let versionVerified = false;
  if (version.value?.id === saved.version_id && version.value.note === note) {
    try { versionVerified = inspectItinerary(version.value.content, event).state === 'exact'; }
    catch { /* A saved snapshot with an unexpected shape is unverified. */ }
  }
  const verified = versionVerified && (current === 'exact' || (current !== 'unknown' && currentRevision > saved.revision));
  return {
    status: verified ? 'saved' : 'unverified', versionId: saved.version_id, versionVerified,
    savedRevision: saved.revision, updatedAt: saved.updated_at, current, currentRevision
  };
}

async function findSavedRequest(writer, document, current, event, note) {
  const candidates = await writer.findVersions(event.requestId);
  for (const candidate of candidates) {
    const version = await writer.readVersion(candidate.id);
    const inVersion = inspectItinerary(version.content, event).state;
    if (inVersion === 'missing') continue;

    // A later snapshot with a similar AI note can carry this row too. Require a
    // retained predecessor to identify the first appearance of the request.
    if (inVersion !== 'exact' || version.note !== note || !await writer.hasEarlierVersion(version.id)) {
      return { status: 'unverified', historyNeedsReview: true, current, currentRevision: document.revision };
    }
    return {
      status: 'already-saved', versionId: version.id, versionVerified: true,
      updatedAt: version.created_at, current, currentRevision: document.revision
    };
  }
  if (current === 'exact') return { status: 'unverified', current, currentRevision: document.revision };
  return null;
}

async function reconcile(writer, readPublished, event, note) {
  try {
    const document = await readPublished();
    const current = inspectItinerary(document.content, event).state;
    try {
      return await findSavedRequest(writer, document, current, event, note) ??
        { status: 'unverified', current, currentRevision: document.revision };
    } catch {
      return { status: 'unverified', current, currentRevision: document.revision };
    }
  } catch {
    return { status: 'unverified', current: 'unknown' };
  }
}

function rejectedBeforeSave(error) {
  return ['42501', '22023', 'P0002', 'PGRST202', 'PGRST301', 'PGRST302', 'PGRST303'].includes(error.code) ||
    error.status === 401 || error.status === 403;
}

export async function publishItinerary({ event, readPublished, openWriter, attempts }) {
  const note = itineraryNote(event);
  let document = await readPublished();
  let prepared = prepareItinerary(document.content, event);
  if (prepared.state === 'mismatch') throw review();
  const writer = await openWriter();

  const existing = await findSavedRequest(writer, document, prepared.state, event, note);
  if (existing) {
    await attempts.claim(event.requestId, document.revision);
    return existing;
  }
  if (!await attempts.claim(event.requestId, document.revision)) {
    return reconcile(writer, readPublished, event, note);
  }
  let retainAttempt = false;
  try {
    for (let attempt = 0; attempt < 2; attempt++) {
      let saved;
      retainAttempt = true;
      try {
        saved = await writer.save(prepared.content, document.revision, note, { source: 'ai', areas: { schedule: 1 } });
      } catch (error) {
        if (rejectedBeforeSave(error)) {
          retainAttempt = false;
          throw error;
        }
        if (error.code !== '40001') return await reconcile(writer, readPublished, event, note);
        retainAttempt = false;
        if (attempt === 1) throw new Error('공유 일정이 계속 변경되고 있습니다. 같은 요청 ID로 다시 확인해 주세요.');
        document = await readPublished();
        prepared = prepareItinerary(document.content, event);
        if (prepared.state === 'mismatch') {
          retainAttempt = true;
          throw review();
        }
        const concurrent = await findSavedRequest(writer, document, prepared.state, event, note);
        if (concurrent) {
          retainAttempt = true;
          return concurrent;
        }
        continue;
      }
      if (!savedMetadata(saved, document.revision)) return await reconcile(writer, readPublished, event, note);
      return await verifySaved(saved, note, event, readPublished, writer);
    }
  } finally {
    if (!retainAttempt) await attempts.release(event.requestId);
  }
}

export function printItineraryResult(event, result) {
  const summary = displayDate(event.date) + ' ' + event.time + ' ' + event.title + ' 추가';
  const version = result.versionId ? ' · 버전 #' + result.versionId : '';
  const status = result.status === 'unverified' ? '저장 결과 미확인' :
    result.status === 'already-saved' ? summary + ' · 기존 저장 확인' : summary;
  console.log(status + version);
  if (result.current === 'missing') console.log('현재 공유본에서 일정을 찾을 수 없습니다.');
  if (result.current === 'mismatch') console.log('현재 공유본에서 일정 내용이나 위치가 변경됐습니다.');
  if (result.current === 'unknown') console.log('현재 공유본의 일정을 확인할 수 없습니다.');
  console.log([
    '요청 ID ' + event.requestId,
    result.savedRevision && '저장 revision ' + result.savedRevision,
    result.currentRevision && '현재 revision ' + result.currentRevision,
    result.updatedAt && '서버 저장 시각 ' + result.updatedAt
  ].filter(Boolean).join(' · '));
  if (result.status === 'unverified') {
    if (result.historyNeedsReview) console.log('기존 버전에서 이 요청의 첫 저장을 확인할 수 없습니다. 버전 관리에서 확인해 주세요.');
    console.log('재조회할 때 같은 요청 ID를 사용해 주세요.');
    process.exitCode = 2;
  }
}
