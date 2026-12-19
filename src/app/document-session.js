/** Single owner of publication, preview, dirty and undo transitions. */
function createDocumentSession({clone, normalize, fingerprint, historyDelay=()=>400}) {
  let lastSavedState=null, publishedRevision=0, publishedUpdatedAt='', hasPublishedSnapshot=false;
  let pendingRemoteState=null, draftBaselineUnknown=false, previewReturnState=null, previewVersionId=null;
  let pendingDraft=false, documentWriteBlock='', history=[], historyIndex=-1, historyTimer=null;

  let baselineFingerprint,historyFingerprint;

  function flags(){
    return {hasPendingRemote:Boolean(pendingRemoteState),hasBaseline:Boolean(lastSavedState),hasPublishedSnapshot,pendingDraft,documentWriteBlock,historyIndex,historyLength:history.length};
  }
  function snapshot() {
    return Object.freeze({lastSavedState:clone(lastSavedState),publishedRevision,publishedUpdatedAt,
      pendingRemoteState:clone(pendingRemoteState),draftBaselineUnknown,previewReturnState:clone(previewReturnState),
      previewVersionId,...flags()});
  }
  function establishBaseline(state){lastSavedState=clone(state);baselineFingerprint=undefined;}
  function clearSupersededRemote(){
    if(Number(pendingRemoteState?.row?.revision)<=publishedRevision)pendingRemoteState=null;
  }
  function acceptPublished(row,state){
    establishBaseline(state);publishedRevision=Math.max(0,Number(row?.revision)||0);
    publishedUpdatedAt=String(row?.updated_at||row?.updatedAt||'');
    hasPublishedSnapshot=true;clearSupersededRemote();draftBaselineUnknown=false;
  }
  function prepareOverwrite(row,state){acceptPublished(row,state);}
  function adoptImportBaseline(state,revision,updatedAt){
    establishBaseline(state);draftBaselineUnknown=false;hasPublishedSnapshot=true;publishedRevision=revision;publishedUpdatedAt=updatedAt;clearSupersededRemote();
  }
  function restoreDraftBaseline({baseline,revision,updatedAt,unknown,remote}){
    establishBaseline(baseline);publishedRevision=Math.max(0,Number(revision)||0);
    publishedUpdatedAt=String(updatedAt||'');hasPublishedSnapshot=true;draftBaselineUnknown=unknown;clearSupersededRemote();
    if(remote&&canAdoptRemote(remote.row))pendingRemoteState=clone(remote);
  }
  function canAdoptRemote(row,{initial=false}={}){
    const revision=Number(row?.revision);
    if(!Number.isFinite(revision)||revision<0)return false;
    const pending=Number(pendingRemoteState?.row?.revision)||0;
    if(initial&&!hasPublishedSnapshot)return revision>=pending;
    return revision>publishedRevision&&revision>=pending;
  }
  function rememberRemote(row,state){
    if(!canAdoptRemote(row)||Number(row.revision)===Number(pendingRemoteState?.row?.revision))return false;
    pendingRemoteState={row:clone(row),state:clone(state)};return true;
  }
  function markClean(){pendingDraft=false;}
  function acceptOfflineSave(state){establishBaseline(state);pendingDraft=false;}
  function dirty(current,currentFingerprint){
    if(!lastSavedState)return false;
    const workingFingerprint=previewReturnState?fingerprint(previewReturnState):(currentFingerprint??fingerprint(current));
    baselineFingerprint??=fingerprint(lastSavedState);
    return workingFingerprint!==baselineFingerprint;
  }
  function updateDirty(current,currentFingerprint){const wasDirty=pendingDraft;pendingDraft=dirty(current,currentFingerprint);return {wasDirty,pendingDraft};}
  function enterPreview(current,versionId=null){if(!previewReturnState)previewReturnState=clone(current);if(versionId!==undefined)previewVersionId=versionId;}
  function leavePreview(){const state=previewReturnState;previewReturnState=null;previewVersionId=null;return clone(state);}
  function blockWrites(message){documentWriteBlock=message;}

  // PREP may adopt only its own changes while unrelated edits keep their old revision.
  function acceptPrepResult({nextBase,saved,result,noOtherDraft,offline,localBaseline}){
    if(noOtherDraft&&!offline){
      establishBaseline(normalize(localBaseline));publishedRevision=Number(result.revision);
      publishedUpdatedAt=result.updated_at;hasPublishedSnapshot=true;clearSupersededRemote();draftBaselineUnknown=false;
    }else{
      establishBaseline(nextBase);
      if(offline||(!draftBaselineUnknown&&fingerprint(nextBase)===fingerprint(saved))){
        publishedRevision=Number(result.revision);publishedUpdatedAt=result.updated_at;if(!offline)hasPublishedSnapshot=true;clearSupersededRemote();
      }else if(canAdoptRemote(result))pendingRemoteState={row:{...result,content:clone(saved)},state:clone(saved)};
    }
  }
  function initializeHistory(current){history=[clone(current)];historyIndex=0;historyFingerprint=undefined;}
  function hasCurrentHistory(current,currentFingerprint=fingerprint(current)){
    if(historyIndex<0||historyIndex>=history.length)return false;
    historyFingerprint??=fingerprint(history[historyIndex]);
    return historyFingerprint===currentFingerprint;
  }
  function recordLocalChange(next,nextFingerprint=fingerprint(next)){
    if(historyIndex>=0){
      historyFingerprint??=fingerprint(history[historyIndex]);
      if(historyFingerprint===nextFingerprint)return false;
    }
    historyFingerprint=nextFingerprint;
    history=history.slice(0,historyIndex+1);history.push(clone(next));if(history.length>100)history.shift();
    historyIndex=history.length-1;return true;
  }
  function moveHistory(offset){const next=historyIndex+offset;if(next<0||next>=history.length)return null;historyIndex=next;historyFingerprint=undefined;return clone(history[next]);}
  function reconcileHistory(transform){historyFingerprint=undefined;history=history.map(state=>{try{return transform(clone(state));}catch(_){return state;}});}
  function cancelHistory(){
    const pending=historyTimer!==null;
    clearTimeout(historyTimer);historyTimer=null;
    return pending;
  }
  function queueHistory(record){
    cancelHistory();
    historyTimer=setTimeout(()=>{historyTimer=null;record();},historyDelay());
  }
  return Object.freeze({snapshot,flags,establishBaseline,acceptPublished,prepareOverwrite,adoptImportBaseline,
    restoreDraftBaseline,canAdoptRemote,rememberRemote,markClean,acceptOfflineSave,dirty,updateDirty,enterPreview,leavePreview,blockWrites,
    acceptPrepResult,initializeHistory,hasCurrentHistory,recordLocalChange,moveHistory,reconcileHistory,cancelHistory,queueHistory});
}
