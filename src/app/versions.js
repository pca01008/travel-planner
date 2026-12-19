function createVersionsController({$,OFFLINE_MODE,VISITOR_TIME_ZONE='Asia/Seoul',body,buildDiff,clone,closePreview,documentSession,draftWorkflow,enterHistoricalPreview,escapeHtml,fingerprint,flushDraftPersistence,formatAreaSummary=()=>'요약 없음',isAiVersionRecord=()=>false,isChecklistSaving,isDirty,isOperationBusy,isSaveInFlight,matchesVersionFilter=()=>true,migratePublishedState,normalizeState,pendingCheckCount,publishRestore,recordHistory,recoverOnlineDraft,renderDiff,requireEditor,resetInactivityTimer,runtimeOptions,sessionService,setStatus,showChoice,showDialog,summarizeDiffAreas=null,tripRepository,zonedDateKey=null}) {
let selectedVersion = null;
let versionRequest = null;
let versionRecords = [];
let publicBaseline = null;
let activeFilter = 'all';
let rowError = null;
let listError = '';
let savedScrollTop = 0;
let returnFocusSelector = null;
let activePreviewVersion = null;
const versionContentCache = new Map();
const VERSION_FILTERS = [['all','전체'],['schedule','일정'],['prep','준비'],['ledger','가계부'],['ai','AI']];

  function formatBytes(value){const size=Number(value)||0;if(size<1024)return size+' B';if(size<1024*1024)return (size/1024).toFixed(1)+' KB';return (size/1024/1024).toFixed(1)+' MB';}
  function dateKeyInZone(value){
    const date=value instanceof Date?value:new Date(value);
    if(!Number.isFinite(date.getTime()))return '';
    if(typeof zonedDateKey==='function')return zonedDateKey(date,VISITOR_TIME_ZONE);
    const parts=new Intl.DateTimeFormat('en-CA',{timeZone:VISITOR_TIME_ZONE,year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(date);
    const map=Object.fromEntries(parts.filter(part=>part.type!=='literal').map(part=>[part.type,part.value]));
    return map.year+'-'+map.month+'-'+map.day;
  }
  function shiftDateKey(dateKey,deltaDays){
    if(!/^\d{4}-\d{2}-\d{2}$/.test(dateKey||''))return '';
    return new Date(Date.parse(dateKey+'T00:00:00Z')+deltaDays*86400000).toISOString().slice(0,10);
  }
  function formatDateHeading(dateKey,todayKey,yesterdayKey){
    if(!/^\d{4}-\d{2}-\d{2}$/.test(dateKey||''))return '날짜 미확인';
    const [year,month,day]=dateKey.split('-').map(Number);
    if(dateKey===todayKey)return '오늘 · '+month+'월 '+day+'일';
    if(dateKey===yesterdayKey)return '어제 · '+month+'월 '+day+'일';
    return String(year)===todayKey.slice(0,4)?month+'월 '+day+'일':year+'년 '+month+'월 '+day+'일';
  }
  function formatMinuteTime(value){
    const date=new Date(value);
    if(!Number.isFinite(date.getTime()))return '--:--';
    return new Intl.DateTimeFormat('ko-KR',{timeZone:VISITOR_TIME_ZONE,hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).format(date);
  }
  function clockPart(value){return String(value).padStart(2,'0');}
  function formatExactTime(value){
    const date=new Date(value);
    if(!Number.isFinite(date.getTime()))return '';
    const parts=new Intl.DateTimeFormat('ko-KR',{timeZone:VISITOR_TIME_ZONE,year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',second:'2-digit',hourCycle:'h23',timeZoneName:'short'}).formatToParts(date);
    const map=Object.fromEntries(parts.filter(part=>part.type!=='literal').map(part=>[part.type,part.value]));
    return map.year+'. '+map.month+'. '+map.day+'. '+clockPart(map.hour)+':'+clockPart(map.minute)+':'+clockPart(map.second)+(map.timeZoneName?' '+map.timeZoneName:'');
  }
  function formatHeadlineTime(value){
    const date=new Date(value);
    if(!Number.isFinite(date.getTime()))return '';
    const parts=new Intl.DateTimeFormat('ko-KR',{timeZone:VISITOR_TIME_ZONE,month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).formatToParts(date);
    const map=Object.fromEntries(parts.filter(part=>part.type!=='literal').map(part=>[part.type,part.value]));
    return map.month+'/'+map.day+' '+clockPart(map.hour)+':'+clockPart(map.minute);
  }
  function verifiedLatestId(){
    if(!publicBaseline||!Number.isSafeInteger(publicBaseline.revision)||publicBaseline.revision<=0)return null;
    const match=versionRecords.find(row=>Number.isSafeInteger(Number(row.revision))&&Number(row.revision)===publicBaseline.revision);
    return match?match.id:null;
  }
  function isVerifiedLatest(version){
    const latestId=verifiedLatestId();
    return latestId!==null&&version?.id===latestId;
  }
  function versionDisplayTitle(version){
    const raw=String(version?.note||'').trim();
    const ai=isAiVersionRecord(version);
    if(!raw)return (ai?'AI · ':'')+'버전 #'+version.id;
    return ai&&!/^AI\s*·/.test(raw)?'AI · '+raw:raw;
  }
  function invalidateVersionRequest(){const request=versionRequest;versionRequest=null;request?.controller.abort();}
  function beginVersionRequest(){invalidateVersionRequest();return versionRequest={controller:new AbortController()};}
  function isCurrentVersionRequest(request,{requireListOpen=true}={}){
    return versionRequest===request&&Boolean(sessionService.current())&&!sessionService.isSigningOut()&&(!requireListOpen||!$('#versionDialog').hidden);
  }
  function setVersionLoadStatus(message=''){const status=$('#versionLoadStatus');if(!status)return;status.textContent=message;status.hidden=!message;}
  function updateBaselineNote(){
    const note=$('#versionBaselineNote');if(!note)return;
    const latestId=verifiedLatestId();
    if(latestId!==null){note.textContent='최신 공개본 #'+latestId+' 기준';note.hidden=false;}
    else if(publicBaseline?.updatedAt){note.textContent='최신 공개본 · '+formatExactTime(publicBaseline.updatedAt)+' 기준';note.hidden=false;}
    else{note.textContent='';note.hidden=true;}
  }
  function closeVersions(){
    invalidateVersionRequest();
    $('#versionDialog').hidden=true;
    $('#versionCompareDialog').hidden=true;
    selectedVersion=null;
    rowError=null;
    listError='';
    setVersionLoadStatus();
    resetInactivityTimer();
  }
  async function readVersionRequest(task,request){
    const signal=request.controller.signal;
    let rejectAbort;
    const aborted=new Promise((_,reject)=>{rejectAbort=()=>reject(signal.reason||new Error('버전 불러오기를 취소했습니다.'));signal.addEventListener('abort',rejectAbort,{once:true});if(signal.aborted)rejectAbort();});
    const timeout=setTimeout(()=>request.controller.abort(new Error('불러오기 시간이 초과되었습니다. 다시 시도해 주세요.')),runtimeOptions.versionReadMs);
    try{const result=await Promise.race([task(signal),aborted]);if(result?.error)throw result.error;return result?.data!==undefined?result.data:result;}
    finally{clearTimeout(timeout);signal.removeEventListener('abort',rejectAbort);}
  }
  function errorMessageFor(error,request){
    return request?.controller.signal.aborted?(request.controller.signal.reason?.message||'불러오기 시간이 초과되었습니다. 다시 시도해 주세요.'):'버전을 불러오지 못했습니다. 다시 시도해 주세요.';
  }
  function showVersionLoadError(error,request,{version=null,action=''}={}){
    if(!isCurrentVersionRequest(request,{requireListOpen:false}))return;
    console.error(error);
    const message=errorMessageFor(error,request);
    if(version&&!$('#versionDialog').hidden){
      rowError={versionId:version.id,action,message};
      setVersionLoadStatus(message);
      renderVersionList({preserveScroll:true});
    }else{
      setVersionLoadStatus(message);
    }
  }
  async function loadVersionContent(version,request,{requireListOpen=true}={}){
    if(versionContentCache.has(version.id))return clone(versionContentCache.get(version.id));
    const data=await readVersionRequest(signal=>tripRepository.readVersionContent(version.id,signal),request);
    if(!isCurrentVersionRequest(request,{requireListOpen}))return null;
    if(!data?.content)throw new Error('버전 본문이 없습니다.');
    const state=normalizeState(migratePublishedState(data.content));
    versionContentCache.set(version.id,state);
    while(versionContentCache.size>5)versionContentCache.delete(versionContentCache.keys().next().value);
    return clone(state);
  }
  async function fetchVerifiedPublicSnapshot(request,{requireListOpen=true}={}){
    const row=await readVersionRequest(signal=>tripRepository.fetchPublishedState(signal),request);
    if(!isCurrentVersionRequest(request,{requireListOpen}))return null;
    if(row?.content?.html){
      const state=normalizeState(migratePublishedState(row.content));
      const revision=Math.max(0,Number(row.revision)||0);
      const updatedAt=String(row.updated_at||'');
      publicBaseline={revision,updatedAt,state};
      updateBaselineNote();
      return publicBaseline;
    }
    const fallback=documentSession.snapshot().lastSavedState;
    if(row&&Number(row.revision||0)===0&&fallback?.html){
      publicBaseline={revision:0,updatedAt:String(row.updated_at||documentSession.snapshot().publishedUpdatedAt||''),state:normalizeState(fallback)};
      updateBaselineNote();
      return publicBaseline;
    }
    throw new Error('최신 공개본을 확인하지 못했습니다.');
  }
  function renderFilters(){
    const box=$('#versionFilters');if(!box)return;
    box.innerHTML=VERSION_FILTERS.map(([key,label])=>'<button type="button" class="version-filter-btn" data-version-filter="'+key+'" aria-pressed="'+String(activeFilter===key)+'">'+label+'</button>').join('');
    box.querySelectorAll('[data-version-filter]').forEach(button=>{
      button.onclick=()=>{
        activeFilter=button.dataset.versionFilter;
        renderFilters();
        renderVersionList();
        box.querySelector('[data-version-filter="'+activeFilter+'"]')?.focus({preventScroll:true});
      };
    });
  }
  function renderVersionList({preserveScroll=false,focusSelector=null}={}){
    const list=$('#versionList');if(!list)return;
    const prevScroll=preserveScroll?list.scrollTop:0;
    updateBaselineNote();
    if(listError){
      list.innerHTML='<div class="version-error-box" role="alert"><p>'+escapeHtml(listError)+'</p><button type="button" class="action-muted" id="retryVersionListBtn">목록 다시 시도</button></div>';
      const retry=$('#retryVersionListBtn');
      if(retry)retry.onclick=()=>void openVersions({preserveFilter:true});
      return;
    }
    if(!versionRecords.length){
      list.innerHTML='<div class="version-empty">아직 저장된 버전이 없습니다.</div>';
      return;
    }
    const filtered=versionRecords.filter(version=>matchesVersionFilter(version,activeFilter));
    if(!filtered.length){
      list.innerHTML='<div class="version-empty">선택한 조건에 맞는 저장 기록이 없습니다.</div>';
      return;
    }
    const todayKey=dateKeyInZone(new Date()),yesterdayKey=shiftDateKey(todayKey,-1);
    const previewId=documentSession.snapshot().previewVersionId;
    const latestId=verifiedLatestId();
    const groups=new Map();
    filtered.forEach(version=>{
      const key=dateKeyInZone(version.created_at)||'unknown';
      if(!groups.has(key))groups.set(key,[]);
      groups.get(key).push(version);
    });
    list.innerHTML='';
    groups.forEach((rows,dateKey)=>{
      const heading=document.createElement('div');
      heading.className='version-date-group';
      heading.textContent=formatDateHeading(dateKey,todayKey,yesterdayKey);
      list.appendChild(heading);
      rows.forEach(version=>{
        const latest=latestId!==null&&version.id===latestId;
        const previewing=previewId!==null&&version.id===previewId;
        const failed=rowError&&rowError.versionId===version.id;
        const title=versionDisplayTitle(version);
        const minuteTime=formatMinuteTime(version.created_at);
        const exactTime=formatExactTime(version.created_at);
        const summaryText=formatAreaSummary(version.summary);
        const item=document.createElement('div');
        item.className='version-item'+(latest?' is-latest':'')+(previewing?' is-previewing':'');
        item.dataset.versionId=String(version.id);
        const badges=(latest?'<span class="version-badge version-badge-latest">최신 공개본</span>':'')+(previewing?'<span class="version-badge version-badge-preview">미리보기 중</span>':'');
        const detail='<details class="version-detail"><summary>상세</summary><small>'+escapeHtml(exactTime)+' · '+escapeHtml(formatBytes(version.content_size))+'</small></details>';
        const actions=failed
          ?'<div class="version-row-error" role="alert"><span>'+escapeHtml(rowError.message)+'</span><button type="button" class="action-muted" data-version-retry="'+version.id+'" aria-label="#'+version.id+' 다시 시도">다시 시도</button></div>'
          :'<div class="version-row-actions">'
            +(latest
              ?'<button class="action-muted" type="button" data-version-action="preview:'+version.id+'" aria-label="#'+version.id+' 공개본 보기">공개본 보기</button>'
              :'<button class="action-muted" type="button" data-version-action="preview:'+version.id+'" aria-label="#'+version.id+' 미리보기">미리보기</button><button class="action-primary" type="button" data-version-action="compare:'+version.id+'" aria-label="#'+version.id+' 비교">비교</button>')
            +detail+'</div>';
        item.innerHTML='<div class="version-row-head"><div class="version-row-title"><strong>'+escapeHtml(title)+'</strong>'+badges+'</div><small class="version-row-meta">#'+version.id+' · '+escapeHtml(minuteTime)+' · '+escapeHtml(summaryText)+'</small></div>'+actions;
        const previewBtn=item.querySelector('[data-version-action="preview:'+version.id+'"]');
        if(previewBtn)previewBtn.onclick=()=>void previewVersion(version);
        const compareBtn=item.querySelector('[data-version-action="compare:'+version.id+'"]');
        if(compareBtn)compareBtn.onclick=()=>void compareVersion(version);
        const retryBtn=item.querySelector('[data-version-retry="'+version.id+'"]');
        if(retryBtn)retryBtn.onclick=()=>{
          const retryAction=rowError?.action||'compare';
          rowError=null;
          if(retryAction==='preview')void previewVersion(version);
          else void compareVersion(version);
        };
        list.appendChild(item);
      });
    });
    if(preserveScroll)list.scrollTop=prevScroll;
    if(focusSelector)list.querySelector(focusSelector)?.focus({preventScroll:true});
  }
  function updatePreviewBanner(version){
    const label=$('#previewLabel'),compareBtn=$('#previewCompareBtn');
    if(!version){
      activePreviewVersion=null;
      if(compareBtn)compareBtn.hidden=true;
      return;
    }
    activePreviewVersion=version;
    const latest=isVerifiedLatest(version);
    if(label)label.textContent='#'+version.id+(latest?' 공개본':' 미리보기')+' · 읽기 전용';
    if(compareBtn){
      compareBtn.hidden=latest;
      compareBtn.setAttribute('aria-label','#'+version.id+' 최신 공개본과 비교');
    }
  }
  async function previewVersion(version,{fromCompare=false}={}){
    if(isSaveInFlight()||isOperationBusy()||isChecklistSaving()||pendingCheckCount())return;
    const requireListOpen=!fromCompare&&!$('#versionDialog').hidden;
    const request=beginVersionRequest();
    rowError=null;
    setVersionLoadStatus('버전 #'+version.id+' 불러오는 중');
    try{
      const state=await loadVersionContent(version,request,{requireListOpen});
      if(!isCurrentVersionRequest(request,{requireListOpen})||isSaveInFlight()||isOperationBusy()||isChecklistSaving()||pendingCheckCount())return;
      documentSession.cancelHistory();recordHistory();await flushDraftPersistence();
      if(!isCurrentVersionRequest(request,{requireListOpen})||isSaveInFlight()||isOperationBusy()||isChecklistSaving()||pendingCheckCount())return;
      // Keep the original working copy even when switching between previews.
      enterHistoricalPreview(state,version.id);
      updatePreviewBanner(version);
      closeVersions();
      setStatus(isVerifiedLatest(version)?'최신 공개본 미리보기 · 편집하려면 종료를 눌러 주세요.':'과거 저장본 미리보기 · 편집하려면 종료를 눌러 주세요.');
    }catch(error){showVersionLoadError(error,request,{version,action:'preview'});}
  }
  function renderCompareDialog(){
    if(!selectedVersion)return;
    const {version,groups,total,comparedLatestId,comparedUpdatedAt,stale}=selectedVersion;
    const hasDraft=isDirty()||draftWorkflow.isRecoveryDeferred();
    $('#versionCompareTitle').textContent='복원 전 비교';
    const baseLabel=comparedLatestId!==null?'최신 공개본 #'+comparedLatestId:comparedUpdatedAt?'최신 공개본 ('+formatHeadlineTime(comparedUpdatedAt)+')':'최신 공개본';
    const headline=$('#versionCompareHeadline');
    if(headline)headline.textContent=baseLabel+' → #'+version.id;
    const summaryText=(version.note?version.note+' · ':'')+'총 '+total+'건 변경';
    renderDiff($('#versionCompareSummary'),$('#versionCompareDiff'),groups,summaryText);
    if(!total)$('#versionCompareDiff').innerHTML='<div class="diff-empty version-equal">최신 공개본과 같습니다. 복원이 필요 없습니다.</div>';
    const staleBox=$('#versionCompareStale');
    if(staleBox)staleBox.hidden=!stale;
    const draftBox=$('#versionCompareDraftWarning');
    if(draftBox){
      draftBox.hidden=!hasDraft;
      draftBox.textContent=draftWorkflow.isRecoveryDeferred()
        ?'이 브라우저에 보관 중인 초안이 있습니다. 복원 전 초안을 복구하거나 삭제해야 합니다. 공개본과의 차이에는 포함되지 않습니다.'
        :'복원하면 저장하지 않은 초안이 사라집니다. 공개본과의 차이에는 포함되지 않습니다.';
    }
    const previewBtn=$('#versionComparePreview');
    if(previewBtn){
      previewBtn.setAttribute('aria-label','#'+version.id+' 미리보기');
      previewBtn.hidden=false;
    }
    const restoreBtn=$('#versionCompareRestore');
    if(restoreBtn){
      restoreBtn.disabled=!total||stale;
      restoreBtn.setAttribute('aria-label','#'+version.id+' 이 버전 복원');
    }
  }
  async function compareVersion(version,{fromPreview=false,fromCompare=false,staleNotice=false}={}){
    const requireListOpen=!fromPreview&&!fromCompare&&!$('#versionDialog').hidden;
    if(requireListOpen){
      savedScrollTop=$('#versionList')?.scrollTop||0;
      returnFocusSelector='[data-version-action="compare:'+version.id+'"]';
    }
    const request=beginVersionRequest();
    rowError=null;
    if(!fromCompare)selectedVersion=null;
    setVersionLoadStatus('버전 #'+version.id+' 비교 준비 중');
    try{
      const [publicSnap,state]=await Promise.all([
        fetchVerifiedPublicSnapshot(request,{requireListOpen}),
        loadVersionContent(version,request,{requireListOpen})
      ]);
      if(!publicSnap||!state||!isCurrentVersionRequest(request,{requireListOpen}))return;
      const groups=buildDiff(publicSnap.state,state);
      const total=groups.reduce((sum,group)=>sum+group.items.length,0);
      selectedVersion={
        version,state,groups,total,
        publicState:publicSnap.state,
        comparedRevision:publicSnap.revision,
        comparedUpdatedAt:publicSnap.updatedAt,
        comparedLatestId:verifiedLatestId(),
        stale:false
      };
      renderCompareDialog();
      setVersionLoadStatus();
      showDialog($('#versionCompareDialog'));
      if(staleNotice)setStatus('다른 사람이 새 버전을 저장해 최신 공개본과 다시 비교했습니다.');
    }catch(error){
      showVersionLoadError(error,request,{version,action:'compare'});
      if(fromPreview||fromCompare){
        setStatus(errorMessageFor(error,request));
      }
    }
  }
  async function restoreSelectedVersion(){
    if(!selectedVersion||selectedVersion.stale||!selectedVersion.total)return;
    const target=selectedVersion.version;
    if(draftWorkflow.isRecoveryDeferred()){
      await recoverOnlineDraft();
      if(draftWorkflow.isRecoveryDeferred())return;
      await compareVersion(target,{fromCompare:true});
      return;
    }
    const currentSelection=selectedVersion;
    const hasDraft=isDirty();
    const id=currentSelection.version.id;
    const noteLine=currentSelection.version.note?currentSelection.version.note+'\n':'';
    const message=noteLine+'여행 전체에 적용됩니다. 기존 공개본은 저장 기록에 남습니다.'+(hasDraft?'\n\n현재 저장하지 않은 초안은 복원본으로 대체됩니다. 보관하려면 취소하고 먼저 저장하세요.':'');
    const choice=await showChoice({
      title:'버전 #'+id+'을 새 버전으로 공개할까요?',
      message,
      choices:[{label:'취소',value:'cancel'},{label:'복원하고 공개',value:'restore',className:'action-danger'}]
    });
    if(choice!=='restore'||selectedVersion!==currentSelection)return;
    const request=beginVersionRequest();
    let latest;
    try{
      latest=await readVersionRequest(signal=>tripRepository.fetchPublishedState(signal),request);
    }catch(error){
      console.error(error);
      setStatus('최신 공개본을 확인하지 못했습니다. 연결을 확인한 뒤 다시 시도해 주세요.');
      return;
    }
    if(versionRequest!==request||selectedVersion!==currentSelection||!sessionService.current()||sessionService.isSigningOut())return;
    const latestRevision=Math.max(0,Number(latest?.revision)||0);
    if(latestRevision!==currentSelection.comparedRevision){
      selectedVersion.stale=true;
      renderCompareDialog();
      await compareVersion(currentSelection.version,{fromCompare:true,staleNotice:true});
      return;
    }
    const summary=summarizeDiffAreas?summarizeDiffAreas(currentSelection.groups,'restore'):null;
    const result=await publishRestore(clone(currentSelection.state),{
      expectedRevision:currentSelection.comparedRevision,
      note:'버전 #'+id+' 복원',
      summary
    });
    if(result?.status==='conflict'){
      await compareVersion(currentSelection.version,{fromCompare:true,staleNotice:true});
      return;
    }
    if(result?.status==='saved'){
      $('#versionCompareDialog').hidden=true;
      $('#versionDialog').hidden=true;
      selectedVersion=null;
      activePreviewVersion=null;
      setStatus('버전 #'+id+'을 새 저장본으로 복원했습니다.');
    }
  }
  async function openVersions({preserveFilter=false}={}){
    if(OFFLINE_MODE||!sessionService.current()||sessionService.isSigningOut())return;
    const request=beginVersionRequest(),list=$('#versionList');
    selectedVersion=null;
    rowError=null;
    listError='';
    if(!preserveFilter)activeFilter='all';
    $('#versionCompareDialog').hidden=true;
    setVersionLoadStatus();
    renderFilters();
    list.innerHTML='<div class="version-empty">저장 목록을 불러오는 중입니다.</div>';
    showDialog($('#versionDialog'));
    try{
      const [metaResult,pubResult]=await Promise.allSettled([
        readVersionRequest(signal=>tripRepository.readVersionMetadata(signal),request),
        readVersionRequest(signal=>tripRepository.fetchPublishedState(signal),request)
      ]);
      if(!isCurrentVersionRequest(request))return;
      if(metaResult.status==='rejected')throw metaResult.reason;
      versionRecords=Array.isArray(metaResult.value)?metaResult.value:[];
      if(pubResult.status==='fulfilled'&&pubResult.value){
        const row=pubResult.value;
        if(row.content?.html){
          publicBaseline={revision:Math.max(0,Number(row.revision)||0),updatedAt:String(row.updated_at||''),state:normalizeState(migratePublishedState(row.content))};
        }else{
          publicBaseline=null;
        }
      }else{
        publicBaseline=null;
      }
      renderVersionList();
    }catch(error){
      if(!isCurrentVersionRequest(request))return;
      listError=errorMessageFor(error,request);
      setVersionLoadStatus(listError);
      renderVersionList();
    }
  }
  function onPreviewChange(versionId){
    if(versionId===null)updatePreviewBanner(null);
    if(!$('#versionDialog').hidden)renderVersionList({preserveScroll:true});
  }
  function onRemoteRevision(revision){
    if(selectedVersion&&!$('#versionCompareDialog').hidden&&Number(revision)>Number(selectedVersion.comparedRevision)){
      selectedVersion.stale=true;
      renderCompareDialog();
    }
  }
  function resetVersionSelection(){selectedVersion=null;rowError=null;}
  function returnToVersionList(){
    invalidateVersionRequest();
    $('#versionCompareDialog').hidden=true;
    selectedVersion=null;
    if(!$('#versionDialog').hidden){
      renderVersionList({preserveScroll:false,focusSelector:returnFocusSelector});
      const list=$('#versionList');
      if(list)list.scrollTop=savedScrollTop;
    }else if(!OFFLINE_MODE&&sessionService.current()&&!sessionService.isSigningOut()){
      void openVersions({preserveFilter:true});
    }
  }
  function bindVersionsControls(){
    $('#versionsBtn').onclick=()=>requireEditor('versions');
    $('#closePreviewBtn').onclick=()=>{closePreview();$('#versionsBtn').focus();};
    if($('#previewCompareBtn'))$('#previewCompareBtn').onclick=()=>{
      if(!activePreviewVersion)return;
      const version=activePreviewVersion;
      void requireEditor('versions-compare',()=>compareVersion(version,{fromPreview:true}));
    };
    $('#closeVersionsBtn').onclick=closeVersions;
    $('#versionCompareClose').onclick=returnToVersionList;
    if($('#versionComparePreview'))$('#versionComparePreview').onclick=()=>{
      if(selectedVersion)void previewVersion(selectedVersion.version,{fromCompare:true});
    };
    if($('#versionCompareRefresh'))$('#versionCompareRefresh').onclick=()=>{
      if(selectedVersion)void compareVersion(selectedVersion.version,{fromCompare:true});
    };
    $('#versionCompareRestore').onclick=restoreSelectedVersion;
  }

return Object.freeze({formatBytes,invalidateVersionRequest,beginVersionRequest,isCurrentVersionRequest,setVersionLoadStatus,closeVersions,readVersionRequest,showVersionLoadError,loadVersionContent,previewVersion,compareVersion,restoreSelectedVersion,openVersions,onPreviewChange,onRemoteRevision,resetVersionSelection,bindVersionsControls});
}
