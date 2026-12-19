function createDocumentController({$,OFFLINE_MODE,applyState,applyStatePreservingInputs,blockUnsupportedDocument,body,bundledSnapshot=null,cancelTabScrollRelease,capturePendingEntry=()=>null,captureState,disposeNavigation=()=>{},disposeTimetable,disposeTripClocks,checklistEditorDirty,client,clone,dialogs,documentSession,draftStorage,fetchPublishedState,fingerprint,finishHydration,flushDraftPersistence,getEditorSession,initializeHistory,isChecklistEditorSaving,isChecklistSaving,isDirty,isOperationBusy=()=>false,isRecoveryDeferred=()=>false,isSaveInFlight,localPreviewMs=()=>0,migratePublishedState,normalizeState,onPreviewChange=()=>{},onRemoteRevision=()=>{},pendingCheckCount,readDraftRecord,readPublicCache,recoverOnlineDraft,restorePendingEntry=()=>{},sessionService,setStatus,resetInactivityTimer,setEditingUI,syncStickyOffsets=()=>{},tripRepository,updateDirtyState,updateTripProgress=()=>{},updateWorldClocks=()=>{}}) {
let refreshGeneration=0,previewExpenseEntry=null;
const canAdoptStartup=row=>typeof documentSession.canAdoptRemote==='function'?documentSession.canAdoptRemote(row,{initial:true}):true;
const hasPublished=()=>Boolean(documentSession.snapshot?.().hasPublishedSnapshot);

function pickBestLocalRecord(cached,bundled){
  const validCache=cached?.state?.html?{...cached,revision:Math.max(0,Number(cached.revision)||0),source:'cache'}:null;
  const validBundled=bundled?.state?.html?{...bundled,revision:Math.max(0,Number(bundled.revision)||0),source:'bundled'}:null;
  if(!validCache)return validBundled;
  if(!validBundled)return validCache;
  return validBundled.revision>validCache.revision?validBundled:validCache;
}

function formatLocalStatus(record,{pendingServer=false}={}){
  if(pendingServer)return '저장된 일정 표시 중 · 최신본 확인 중';
  const label=record.cachedAt?new Date(record.cachedAt).toLocaleString('ko-KR'):'최근';
  return (record.source==='bundled'?'로컬 저장본 표시 · ':'오프라인 캐시 표시 · ')+label+' 기준';
}

function writePublicCache(state,metadata={}){
  const baseline=documentSession.snapshot();
  return draftStorage.writePublicCache(state,{...metadata,revision:metadata.revision??baseline.publishedRevision,updatedAt:metadata.updatedAt??baseline.publishedUpdatedAt});
}



function setPublishedBaseline(row,state,cacheMetadata={}) {
    const normalized=normalizeState(state),current=normalizeState(captureState());
    documentSession.acceptPublished(row,fingerprint(current)===fingerprint(normalized)?normalized:current);
    void writePublicCache(documentSession.snapshot().lastSavedState,cacheMetadata);
  }

function remoteBlocked(){
    const {pendingDraft,documentWriteBlock}=documentSession.flags();
    return pendingDraft||documentWriteBlock||body.classList.contains('editing')||body.classList.contains('previewing')||
      isChecklistSaving()||isChecklistEditorSaving()||pendingCheckCount()||!$('#checklistDialog').hidden||
      isSaveInFlight()||isOperationBusy()||isRecoveryDeferred();
  }

function drainPendingRemote(){
    if(!documentSession.flags().hasPendingRemote||remoteBlocked()||isDirty())return false;
    const {row,state}=documentSession.snapshot().pendingRemoteState;
    if(!documentSession.canAdoptRemote(row))return false;
    return applyPublishedState(row,state);
  }

function receivePublishedState(row,reason){
    if(!row?.content?.html||!documentSession.canAdoptRemote(row))return false;
    onRemoteRevision?.(Number(row.revision)||0);
    const state=normalizeState(migratePublishedState(row.content));
    if(remoteBlocked()){
      if(!documentSession.rememberRemote(row,state))return false;
      setStatus('새 공유 저장본이 있습니다 · 저장 시 비교합니다.');return true;
    }
    return applyPublishedState(row,state,reason);
  }

function applyPublishedState(row,state,reason){
    applyStatePreservingInputs(state);setPublishedBaseline(row,state);initializeHistory();
    setStatus(reason==='reconnect'?'연결 복구 · 최신 저장본 반영':reason==='realtime'?'새 저장본을 반영했습니다.':'최신 저장본을 반영했습니다.');return true;
  }

async function refreshPublishedState(reason='refresh') {
    if(OFFLINE_MODE||!client||!navigator.onLine)return false;
    const generation=++refreshGeneration;
    try{
      const row=await fetchPublishedState();if(generation!==refreshGeneration||!row?.content?.html)return false;
      if(!receivePublishedState(row,reason)&&reason==='reconnect'&&Number(row.revision)===documentSession.snapshot().publishedRevision)setStatus('공유 서버 연결 복구 · 최신 상태');
      return true;
    }catch(error){if(generation!==refreshGeneration)return false;if(blockUnsupportedDocument(error))return false;console.warn(error);setStatus('공유 서버 확인 실패 · 현재 화면 유지');return false;}
  }

async function hydrate(){
    if(OFFLINE_MODE){
      body.classList.add('offline-mode');
      let embedded=null;try{embedded=JSON.parse($('#offlineEmbeddedState').textContent||'null');}catch(error){console.warn(error);}
      const record=await readDraftRecord();
      const embeddedState=normalizeState(embedded?.html?migratePublishedState(embedded):captureState());
      if(record?.state?.html){
        const restored=normalizeState(migratePublishedState(record.state));
        documentSession.establishBaseline(normalizeState(record.dirty&&record.baseState?.html?migratePublishedState(record.baseState):restored));
        applyState(restored);
        setStatus(record.dirty?'저장하지 않은 오프라인 초안을 복구했습니다.':'오프라인 작업본');
      }else{applyState(embeddedState);documentSession.establishBaseline(clone(embeddedState));}
      initializeHistory();updateDirtyState();finishHydration();return;
    }

    let needsReconnectRefresh=false,cacheStatus='',subscribedOnce=false,previewedLocal=null,settled=false,previewTimer=null;
    const onlineCapable=Boolean(client&&navigator.onLine);
    const publishedPromise=onlineCapable?fetchPublishedState():null;
    const localPromise=Promise.resolve().then(()=>readPublicCache()).then(cached=>pickBestLocalRecord(cached,bundledSnapshot)).catch(()=>pickBestLocalRecord(null,bundledSnapshot));
    const clearPreviewTimer=()=>{if(previewTimer!==null){clearTimeout(previewTimer);previewTimer=null;}};
    const delay=Number(localPreviewMs?.())||0;
    if(onlineCapable&&delay>0){
      previewTimer=setTimeout(()=>{
        previewTimer=null;
        void localPromise.then(localRecord=>{
          if(settled||hasPublished()||!localRecord?.state?.html||!canAdoptStartup({revision:localRecord.revision}))return;
          try{
            const state=normalizeState(migratePublishedState(localRecord.state));
            applyState(state);
            documentSession.acceptPublished({revision:localRecord.revision,updatedAt:localRecord.updatedAt},normalizeState(captureState()));
            initializeHistory();updateDirtyState();
            previewedLocal=localRecord;
            setStatus(formatLocalStatus(localRecord,{pendingServer:true}));
            finishHydration();
          }catch(error){
            if(blockUnsupportedDocument(error))finishHydration();
            else console.warn(error);
          }
        });
      },delay);
    }
    try{
      if(!onlineCapable)throw new Error('공유 서버에 연결할 수 없습니다.');
      const published=await publishedPromise;
      settled=true;clearPreviewTimer();
      if(published?.content?.html){
        if(previewedLocal){
          if(receivePublishedState(published,'refresh')){
            refreshGeneration++;
          }else{
            if(previewedLocal.source==='bundled')void writePublicCache(documentSession.snapshot().lastSavedState,previewedLocal);
            if(documentSession.snapshot().publishedRevision===previewedLocal.revision&&!body?.classList?.contains('editing')&&!documentSession.snapshot().pendingDraft&&!body?.classList?.contains('previewing'))setStatus('보기 모드');
          }
        }else if(canAdoptStartup(published)){
          const state=normalizeState(migratePublishedState(published.content));
          applyState(state);setPublishedBaseline(published,state);refreshGeneration++;
        }
      }else if(!hasPublished()){
        const localRecord=await localPromise;
        if(!hasPublished()&&localRecord?.state?.html&&canAdoptStartup({revision:localRecord.revision})){
          const state=normalizeState(migratePublishedState(localRecord.state));
          applyState(state);setPublishedBaseline({revision:localRecord.revision,updatedAt:localRecord.updatedAt},state,localRecord);refreshGeneration++;
          cacheStatus=formatLocalStatus(localRecord);
        }
      }
    }catch(error){
      settled=true;clearPreviewTimer();
      if(blockUnsupportedDocument(error))return;
      console.warn(error);
      if(previewedLocal){
        needsReconnectRefresh=true;
        if(previewedLocal.source==='bundled')void writePublicCache(documentSession.snapshot().lastSavedState,previewedLocal);
        if(documentSession.snapshot().publishedRevision===previewedLocal.revision)cacheStatus=formatLocalStatus(previewedLocal);
      }else if(!hasPublished()){
        needsReconnectRefresh=true;
        const localRecord=await localPromise;
        if(!hasPublished()&&localRecord?.state?.html&&canAdoptStartup({revision:localRecord.revision})){
          const state=normalizeState(migratePublishedState(localRecord.state));
          applyState(state);setPublishedBaseline({revision:localRecord.revision,updatedAt:localRecord.updatedAt},state,localRecord);refreshGeneration++;
          cacheStatus=formatLocalStatus(localRecord);
        }else if(!hasPublished()){
          cacheStatus='연결 실패 · 기본 일정 표시 중 · 최신 공유본 미확인';
        }
      }
    }
    if(!documentSession.snapshot().lastSavedState)documentSession.establishBaseline(normalizeState(captureState()));
    if(!previewedLocal){initializeHistory();updateDirtyState();}
    if(cacheStatus&&!body?.classList?.contains('editing')&&!documentSession.snapshot().pendingDraft)setStatus(cacheStatus);
    if(previewedLocal&&(body?.classList?.contains('editing')||documentSession.snapshot().pendingDraft)){finishHydration();}
    else{await recoverOnlineDraft();finishHydration();}
    if(!client)return;
    tripRepository.subscribe(payload=>{
      try{if(receivePublishedState(payload.new,'realtime'))refreshGeneration++;}catch(error){blockUnsupportedDocument(error);console.warn(error);}
    },status=>{
      if(status!=='SUBSCRIBED')return;
      const reason=needsReconnectRefresh||subscribedOnce?'reconnect':'subscribe';
      subscribedOnce=true;needsReconnectRefresh=false;
      void refreshPublishedState(reason);
    });
    await getEditorSession();
  }
function bindDocumentControls(){
window.addEventListener('online',()=>void refreshPublishedState('reconnect'));
window.addEventListener('offline',()=>setStatus(documentSession.snapshot().pendingDraft?'오프라인 · 초안은 이 브라우저에 보관 중':'오프라인 · 저장된 화면 표시 중'));
document.addEventListener('visibilitychange',()=>{if(document.visibilityState==='visible'){updateTripProgress();updateWorldClocks();void refreshPublishedState('visible');}else void flushDraftPersistence();});
window.addEventListener('pagehide',event=>{void flushDraftPersistence();if(!event.persisted){tripRepository.dispose();sessionService.dispose();dialogs.dispose();disposeNavigation();disposeTimetable();disposeTripClocks();cancelTabScrollRelease();documentSession.cancelHistory();}});
window.addEventListener('beforeunload',event=>{if(!isDirty()&&!isSaveInFlight()&&!pendingCheckCount()&&!isChecklistEditorSaving()&&!checklistEditorDirty())return;void flushDraftPersistence();event.preventDefault();event.returnValue='';});
}

function closePreview(){const previous=documentSession.snapshot().previewReturnState,savedEntry=previewExpenseEntry;if(previous)applyState(previous);previewExpenseEntry=null;if(savedEntry)restorePendingEntry(savedEntry);documentSession.leavePreview();body.classList.remove('previewing');onPreviewChange(null);syncStickyOffsets();updateDirtyState();setStatus(documentSession.snapshot().pendingDraft?'저장 대기 중':'보기 모드');resetInactivityTimer();}
function completePreviewRestore(){const savedEntry=previewExpenseEntry;previewExpenseEntry=null;documentSession.leavePreview();body.classList.remove('previewing');onPreviewChange(null);syncStickyOffsets();return savedEntry;}
function enterHistoricalPreview(state,versionId=null){if(!documentSession.snapshot().previewReturnState)previewExpenseEntry=capturePendingEntry();documentSession.enterPreview(captureState(),versionId);body.classList.add('previewing');setEditingUI(false);applyState(state);onPreviewChange(versionId);syncStickyOffsets();}
function applyImportSnapshot(incoming,baseline,revision,updatedAt){applyState(incoming);documentSession.adoptImportBaseline(baseline,revision,updatedAt);initializeHistory();updateDirtyState();}
return Object.freeze({drainPendingRemote,closePreview,completePreviewRestore,enterHistoricalPreview,applyImportSnapshot,writePublicCache,setPublishedBaseline,receivePublishedState,refreshPublishedState,hydrate,bindDocumentControls});
}
