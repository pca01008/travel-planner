/** Raw SDK results and errors; callers own normalization and conflict policy. */
function createTripRepository({client, tripId, offline, publishedReadMs = () => 8000}) {
  let subscription = null;
  let supportsExtendedMetadata = true;
  let supportsSummaryRpc = true;

  function isMissingMetadataColumnError(error) {
    const code = String(error?.code || '');
    const message = String(error?.message || '') + ' ' + String(error?.details || '');
    return code === '42703' || code === 'PGRST204' || /(?:revision|summary)/i.test(message) && /(?:column|schema cache|does not exist)/i.test(message);
  }

  function isMissingSummaryRpcError(error) {
    const code = String(error?.code || '');
    const message = String(error?.message || '') + ' ' + String(error?.details || '');
    return code === 'PGRST202' || (/p_version_summary/i.test(message) && /(?:function|parameter|schema cache)/i.test(message));
  }

  async function fetchPublishedState(externalSignal = null) {
    if (offline || !client) return null;
    const controller = new AbortController();
    const onExternalAbort = () => controller.abort(externalSignal.reason);
    if (externalSignal) {
      if (externalSignal.aborted) controller.abort(externalSignal.reason);
      else externalSignal.addEventListener('abort', onExternalAbort, {once: true});
    }
    const timeout = setTimeout(() => controller.abort(), publishedReadMs());
    try {
      const {data, error} = await client.from('trip_documents')
        .select('content,updated_at,revision').eq('trip_id', tripId)
        .abortSignal(controller.signal).maybeSingle();
      if (error) throw error;
      return data;
    } finally {
      clearTimeout(timeout);
      if (externalSignal) externalSignal.removeEventListener('abort', onExternalAbort);
    }
  }

  function saveDocument(content, revision, note, signal, summary = undefined) {
    const baseArgs = {
      p_trip_id: tripId, p_content: content,
      p_expected_revision: revision, p_version_note: note
    };
    const sendWithSummary = summary !== undefined && summary !== null && supportsSummaryRpc;
    const invoke = args => client.rpc('save_trip_document', args).abortSignal(signal);
    if (!sendWithSummary) return invoke(baseArgs);
    return Promise.resolve(invoke({...baseArgs, p_version_summary: summary})).then(result => {
      if (result?.error && isMissingSummaryRpcError(result.error)) {
        supportsSummaryRpc = false;
        return invoke(baseArgs);
      }
      return result;
    });
  }

  function readVersionMetadata(signal) {
    const query = columns => client.from('trip_document_versions').select(columns)
      .eq('trip_id', tripId).abortSignal(signal)
      .order('created_at', {ascending:false}).order('id', {ascending:false}).limit(50);
    if (!supportsExtendedMetadata) return query('id,note,content_size,created_at');
    return Promise.resolve(query('id,note,content_size,created_at,revision,summary')).then(result => {
      if (result?.error && isMissingMetadataColumnError(result.error)) {
        supportsExtendedMetadata = false;
        return query('id,note,content_size,created_at');
      }
      return result;
    });
  }

  function readVersionContent(id, signal) {
    return client.from('trip_document_versions').select('content')
      .eq('trip_id', tripId).eq('id', id).abortSignal(signal).single();
  }

  function subscribe(onUpdate, onStatus) {
    dispose();
    subscription = client.channel('trip-document-' + tripId);
    subscription.on('postgres_changes', {
      event:'UPDATE', schema:'public', table:'trip_documents', filter:'trip_id=eq.' + tripId
    }, onUpdate).subscribe(onStatus);
  }

  function dispose() {
    if (!subscription) return;
    const previous = subscription;
    subscription = null;
    if (client.removeChannel) void client.removeChannel(previous);
    else void previous.unsubscribe?.();
  }

  return Object.freeze({fetchPublishedState, saveDocument, readVersionMetadata, readVersionContent, subscribe, dispose});
}
