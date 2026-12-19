function createChecklistController({$,$$,HOME_TIME_ZONE='Asia/Seoul',OFFLINE_MODE,PREVIEW_NOW=NaN,SCHEMA_VERSION,TRIP_ID,applyStatePreservingInputs,body,buildDiff=null,captureState,checkLabelText,clearDraftRecord,clone,dateKeyNumber,documentSession,draftWorkflow,drainPendingRemote=()=>{},escapeHtml,fetchPublishedState,fingerprint,focusableIn,iconSvg=()=>'',isOperationBusy,isRevisionConflict,isSaveInFlight,migratePublishedState,normalizeCheckDue,normalizeState,requireEditor,resetInactivityTimer,runtimeOptions,setStatus,showDialog,summarizeDiffAreas=null,tripRepository,uid,updateDirtyState,updateEditableEmpty,writeDraftRecord,writePublicCache,zonedDateKey}) {
const CHECKLIST_SOON_DAYS = 7;
const pendingChecks = new Map();
const checkFeedback = new Map();
let checklistQueue = Promise.resolve();
let checklistSaving = false;
let checklistAuthPending = false;
let checklistSortByDue = false;
let checklistFilter = 'all';
let checklistEditorBase = [];
let checklistEditorItems = [];
const newChecklistItemIds = new Set();
const invalidChecklistItemIds = new Set();
let checklistEditorSaving = false;
let dragFromIndex = null;
let dropTargetIndex = null;
let dropPosition = 'before';

  const parseDue=normalizeCheckDue||(value=>{
    const text=String(value??'').trim();
    if(!/^\d{4}-\d{2}-\d{2}$/.test(text))return '';
    const [year,month,day]=text.split('-').map(Number);
    const date=new Date(Date.UTC(year,month-1,day));
    return date.getUTCFullYear()===year&&date.getUTCMonth()===month-1&&date.getUTCDate()===day?text:'';
  });
  const toDayNumber=dateKeyNumber||(dateKey=>Date.parse(dateKey+'T00:00:00Z')/86400000);
  const toTodayKey=()=>{
    const now=Number.isFinite(PREVIEW_NOW)?PREVIEW_NOW:Date.now();
    if(zonedDateKey)return zonedDateKey(now,HOME_TIME_ZONE);
    const parts=new Intl.DateTimeFormat('en-CA',{timeZone:HOME_TIME_ZONE,year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(new Date(now));
    const map=Object.fromEntries(parts.filter(part=>part.type!=='literal').map(part=>[part.type,part.value]));
    return map.year+'-'+map.month+'-'+map.day;
  };
  function formatShortDueDate(due,diff) {
    const [year,month,day]=due.split('-').map(Number);
    return Number.isFinite(diff)&&Math.abs(diff)>=300?year+'.'+month+'.'+day:month+'/'+day;
  }
  function classifyChecklistDue(due,checked,todayKey=toTodayKey()) {
    const normalized=parseDue(due);
    const diff=normalized?toDayNumber(normalized)-toDayNumber(todayKey):Infinity;
    const shortDate=normalized?formatShortDueDate(normalized,diff):'';
    if(checked)return {status:'done',due:normalized,diff,sortGroup:4,primary:'',secondary:normalized?shortDate:'미정'};
    if(!normalized)return {status:'tbd',due:'',diff:Infinity,sortGroup:3,primary:'',secondary:'기한 미정'};
    if(diff<0)return {status:'overdue',due:normalized,diff,sortGroup:0,primary:'▲ '+Math.abs(diff)+'일 지남',secondary:shortDate+' 마감'};
    if(diff===0)return {status:'soon',due:normalized,diff:0,sortGroup:1,primary:'D-DAY',secondary:shortDate+' 마감'};
    if(diff<=CHECKLIST_SOON_DAYS)return {status:'soon',due:normalized,diff,sortGroup:1,primary:'D-'+diff,secondary:shortDate+' 마감'};
    return {status:'ok',due:normalized,diff,sortGroup:2,primary:'D-'+diff,secondary:shortDate};
  }
  function summarizeChecklistItems(items,todayKey=toTodayKey()) {
    const counts={overdue:0,soon:0,ok:0,tbd:0,done:0};
    items.forEach(item=>{counts[classifyChecklistDue(item.due,item.checked,todayKey).status]++;});
    return counts;
  }
  function sortChecklistEntries(items,todayKey=toTodayKey()) {
    return items.map((item,index)=>({item,index,meta:classifyChecklistDue(item.due,item.checked,todayKey)}))
      .sort((a,b)=>{
        if(a.meta.sortGroup!==b.meta.sortGroup)return a.meta.sortGroup-b.meta.sortGroup;
        if(a.meta.diff!==b.meta.diff)return a.meta.diff<b.meta.diff?-1:1;
        return a.index-b.index;
      });
  }

  // Patch the latest published snapshot by stable checklist ID, never a local
  // document draft. The existing revision-checked RPC makes each patch atomic.
  function checklistItems(state) {
    const template=document.createElement('template');template.innerHTML=state.html;
    return Array.from(template.content.querySelectorAll('.prepday .checklist label')).map((label,index)=>({id:label.dataset.checkId,text:checkLabelText(label),important:label.dataset.checkImportant==='true',due:parseDue(label.dataset.checkDue),checked:Boolean(state.checks?.[index])}));
  }
  function checklistShape(items){return JSON.stringify(items.map(({id,text,important,due})=>({id,text,important:Boolean(important),due:parseDue(due)})));}
  function patchCheck(state,id,value) {
    const next=clone(state),items=checklistItems(next),index=items.findIndex(item=>item.id===id);
    if(index<0)throw new Error('항목이 삭제되었습니다. 목록을 새로 확인해 주세요.');
    if(items[index].checked===value)return next;
    const [item]=items.splice(index,1);item.checked=value;
    const firstIncomplete=items.findIndex(entry=>!entry.checked);
    items.splice(firstIncomplete<0?items.length:firstIncomplete,0,item);
    return patchChecklist(next,items);
  }
  function patchChecklist(state,items) {
    const next=clone(state),template=document.createElement('template');template.innerHTML=next.html;
    const list=template.content.querySelector('.prepday .checklist');
    list.querySelectorAll('label,.check-feedback,.checklist-summary-bar,.checklist-filter-empty,.prep-progress,.check-group-label').forEach(el=>el.remove());
    items.forEach(item=>{const label=document.createElement('label');label.dataset.checkId=item.id;if(item.important)label.dataset.checkImportant='true';const due=parseDue(item.due);if(due)label.dataset.checkDue=due;const input=document.createElement('input');input.type='checkbox';const span=document.createElement('span');span.contentEditable='false';span.textContent=item.text;label.append(input,span);list.append(label);});
    next.html=template.innerHTML;next.checks=items.map(item=>Boolean(item.checked));return next;
  }
  function syncChecklistControls() {
    const busy=checklistSaving||pendingChecks.size>0;
    $$('.prepday .checklist input[type="checkbox"]').forEach(input=>{input.disabled=body.classList.contains('editing')||body.classList.contains('previewing')||isOperationBusy()||checklistAuthPending||pendingChecks.has(input.closest('label').dataset.checkId)||!$('#checklistDialog').hidden;});
    if(busy){$('#editBtn').disabled=true;$('#saveBtn').disabled=true;}
    else $('#editBtn').disabled=false;
    if(body.classList.contains('previewing'))$('#saveBtn').disabled=true;
  }
  function updatePrepSummary(list,labels) {
    const badge=$('#tab-prep .nav-badge');
    list.querySelectorAll(':scope > .prep-progress,:scope > .check-group-label').forEach(el=>el.remove());
    const total=labels.length;
    const states=labels.map(label=>Boolean(label.querySelector('input[type="checkbox"]')?.checked));
    const done=states.filter(Boolean).length,left=total-done;
    if(badge)badge.textContent=total?done+'/'+total:'';
    if(!total)return;
    const pct=Math.round((done/total)*100);
    const progress=document.createElement('div');
    progress.className='prep-progress';
    progress.innerHTML='<div class="prep-progress-head"><strong>'+done+' / '+total+' 완료 ('+pct+'%)</strong><span>'+(left?'남은 항목 '+left+'개':'모든 준비 완료')+'</span></div><div class="prep-progress-bar" aria-hidden="true"><i style="width:'+pct+'%"></i></div>';
    const heading=list.querySelector(':scope > h3');
    if(heading)heading.after(progress);else list.prepend(progress);
    if(checklistSortByDue||checklistFilter!=='all')return;
    const lastChecked=states.lastIndexOf(true),firstUnchecked=states.indexOf(false);
    if(done>0&&left>0&&lastChecked<firstUnchecked){
      const doneGroup=document.createElement('div');doneGroup.className='check-group-label is-done';doneGroup.textContent='완료됨 ('+done+')';labels[0].before(doneGroup);
      const todoGroup=document.createElement('div');todoGroup.className='check-group-label is-todo';todoGroup.textContent='남은 준비 ('+left+')';labels[firstUnchecked].before(todoGroup);
    }else if(done===0){
      const todoGroup=document.createElement('div');todoGroup.className='check-group-label is-todo';todoGroup.textContent='남은 준비 ('+left+')';labels[0].before(todoGroup);
    }else if(left===0){
      const doneGroup=document.createElement('div');doneGroup.className='check-group-label is-done';doneGroup.textContent='완료됨 ('+done+')';labels[0].before(doneGroup);
    }else{
      const mixedGroup=document.createElement('div');mixedGroup.className='check-group-label';mixedGroup.textContent='완료 '+done+' · 남은 준비 '+left;labels[0].before(mixedGroup);
    }
  }
  function refreshChecklistDeadlines() {
    const list=$('.prepday .checklist');if(!list)return;
    const labels=Array.from(list.querySelectorAll('label'));
    const todayKey=toTodayKey();
    const entries=labels.map((label,index)=>{
      const due=parseDue(label.dataset.checkDue);
      if(due)label.dataset.checkDue=due;else label.removeAttribute('data-check-due');
      const checked=Boolean(label.querySelector('input[type="checkbox"]')?.checked);
      return {label,index,due,checked,meta:classifyChecklistDue(due,checked,todayKey)};
    });
    const counts={overdue:0,soon:0,ok:0,tbd:0,done:0};
    let visibleCount=0;
    entries.forEach(({label,meta})=>{
      counts[meta.status]++;
      label.dataset.dueStatus=meta.status;
      const visible=checklistFilter==='all'||meta.status===checklistFilter;
      if(visible){label.removeAttribute('data-filter-hidden');visibleCount++;}
      else label.dataset.filterHidden='true';
      const feedback=label.nextElementSibling;
      if(feedback?.classList.contains('check-feedback')){
        if(visible||feedback.dataset.error==='true'||feedback.textContent)feedback.removeAttribute('data-filter-hidden');
      }
      let dueEl=label.querySelector(':scope > .check-due');
      if(!dueEl){dueEl=document.createElement('div');dueEl.className='check-due';label.append(dueEl);}
      dueEl.innerHTML=(meta.primary?'<strong>'+escapeHtml(meta.primary)+'</strong>':'')+(meta.secondary?'<small>'+escapeHtml(meta.secondary)+'</small>':'');
    });
    updatePrepSummary(list,labels);
    let bar=list.querySelector(':scope > .checklist-summary-bar');
    if(!bar){
      bar=document.createElement('div');bar.className='checklist-summary-bar';
      bar.innerHTML='<div class="checklist-summary-counts" role="group" aria-label="마감 기한 필터"></div><button type="button" class="checklist-sort-btn" aria-pressed="false">기한순 ⇅</button>';
      const progress=list.querySelector(':scope > .prep-progress'),heading=list.querySelector(':scope > h3');
      if(progress)progress.after(bar);else if(heading)heading.after(bar);else list.prepend(bar);
    }
    const countsEl=bar.querySelector('.checklist-summary-counts');
    const summarySpecs=[['all','전체',labels.length],['overdue','지남',counts.overdue],['soon','임박',counts.soon],['ok','여유',counts.ok],['tbd','미정',counts.tbd],['done','완료',counts.done]];
    summarySpecs.forEach(([key,label,n])=>{
      let chip=countsEl.querySelector('[data-check-filter="'+key+'"]');
      if(!chip){
        chip=document.createElement('button');chip.type='button';
        chip.className='check-summary-chip check-filter-btn';
        chip.dataset.checkFilter=key;chip.dataset.summaryStatus=key;
        chip.innerHTML='<span>'+label+'</span><b></b>';countsEl.append(chip);
      }
      chip.dataset.zero=String(n===0);chip.setAttribute('aria-pressed',String(checklistFilter===key));
      chip.querySelector('b').textContent=String(n);
    });
    const sortBtn=bar.querySelector('.checklist-sort-btn');
    if(sortBtn){
      sortBtn.setAttribute('aria-pressed',String(checklistSortByDue));
      sortBtn.textContent=checklistSortByDue?'마감 임박순 ✓':'마감 임박순';
    }
    list.querySelectorAll(':scope > .checklist-filter-empty').forEach(el=>el.remove());
    if(labels.length&&visibleCount===0){
      const empty=document.createElement('p');
      empty.className='checklist-filter-empty';
      empty.textContent='해당하는 준비 항목이 없습니다.';
      list.append(empty);
    }
    if(checklistSortByDue){
      list.dataset.checklistSorted='due';
      const sorted=sortChecklistEntries(entries.map(({due,checked},index)=>({due,checked,label:entries[index].label})),todayKey);
      sorted.forEach(({item},rank)=>{
        item.label.style.order=String(rank*2);
        const feedback=item.label.nextElementSibling;
        if(feedback?.classList.contains('check-feedback'))feedback.style.order=String(rank*2+1);
      });
    }else{
      list.removeAttribute('data-checklist-sorted');
      entries.forEach(({label})=>{
        label.style.removeProperty('order');
        if(label.hasAttribute('style')&&!label.getAttribute('style').trim())label.removeAttribute('style');
        const feedback=label.nextElementSibling;
        if(feedback?.classList.contains('check-feedback')){
          feedback.style.removeProperty('order');
          if(feedback.hasAttribute('style')&&!feedback.getAttribute('style').trim())feedback.removeAttribute('style');
        }
      });
    }
  }
  function renderCheckFeedback() {
    $$('.check-feedback').forEach(el=>el.remove());
    $$('.prepday .checklist label').forEach(label=>{
      const id=label.dataset.checkId,pending=pendingChecks.get(id),feedback=checkFeedback.get(id);
      if(pending)label.querySelector('input').checked=pending.value;
      if(!pending&&!feedback)return;
      const line=document.createElement('div');line.className='check-feedback';line.setAttribute('role','status');line.setAttribute('aria-live','polite');
      line.textContent=pending?'저장 중…':feedback.message;
      if(!pending&&feedback.error){line.dataset.error='true';const retry=document.createElement('button');retry.type='button';retry.dataset.retryCheck=id;retry.textContent='재시도';line.append(retry);}
      label.after(line);
    });
    refreshChecklistDeadlines();
    syncChecklistControls();
  }

  async function commitChecklistPatch(transform,note,isApplied) {
    if(documentSession.snapshot().documentWriteBlock)throw new Error(documentSession.snapshot().documentWriteBlock);
    if(isSaveInFlight()||isOperationBusy())throw new Error('다른 저장이 끝난 뒤 다시 시도해 주세요.');
    checklistSaving=true;syncChecklistControls();
    try {
      for(let attempt=0;attempt<3;attempt++) {
        const row=OFFLINE_MODE?null:await fetchPublishedState();
        if(!OFFLINE_MODE&&!row)throw new Error('공유 저장본을 확인하지 못했습니다.');
        const remote=row?.content?.html?normalizeState(migratePublishedState(row.content)):clone(documentSession.snapshot().lastSavedState);
        let saved=normalizeState(transform(remote,true));
        let result={revision:documentSession.snapshot().publishedRevision,updated_at:documentSession.snapshot().publishedUpdatedAt};
        if(!OFFLINE_MODE&&fingerprint(saved)===fingerprint(remote)){
          transform(remote,'verified');saved=remote;result=row;
        }else if(!OFFLINE_MODE){
          const summary=summarizeDiffAreas&&buildDiff?summarizeDiffAreas(buildDiff(remote,saved),'prep'):undefined;
          const controller=new AbortController(),timeout=setTimeout(()=>controller.abort(),runtimeOptions.saveMs);
          let response,failure;
          try{response=await tripRepository.saveDocument(saved,Number(row.revision)||0,note,controller.signal,summary);}
          catch(error){failure=error;}finally{clearTimeout(timeout);}
          if(response?.error&&isRevisionConflict(response.error)){if(attempt<2)continue;throw response.error;}
          const uncertain=controller.signal.aborted||failure||response?.status>=500||response?.status===408||response?.status===0||(!response?.data&&!response?.error);
          if(uncertain){
            // Read once after an ambiguous write; never automatically resend it.
            let latest;try{latest=await fetchPublishedState();}catch(_){}
            const latestState=latest?.content?.html?normalizeState(migratePublishedState(latest.content)):null;
            if(!latestState||!isApplied(latestState)){
              if(latestState)documentSession.rememberRemote(latest,latestState);
              const error=new Error('저장 결과 확인 필요 · 연결 후 재시도해 주세요.');error.uncertain=true;throw error;
            }
            // Refresh list completion flags from the verified snapshot, including
            // changes made after our commit. Keep unrelated local drafts private.
            transform(latestState,'verified');saved=latestState;result=latest;
          }else{
            if(response.error)throw response.error;
            result=response.data;
          }
        }
        // Transfer only this operation's result into the local draft and its
        // undo history. Unrelated local changes remain unpublished and dirty.
        const localBefore=captureState(),baseBefore=clone(documentSession.snapshot().lastSavedState);
        const nextLocal=transform(localBefore),nextBase=normalizeState(transform(baseBefore));
        if(OFFLINE_MODE){
          draftWorkflow.cancelPendingWrites();
          const dirty=fingerprint(nextLocal)!==fingerprint(nextBase);
          const ok=await writeDraftRecord({tripId:TRIP_ID,schemaVersion:SCHEMA_VERSION,state:nextLocal,baseState:nextBase,baseRevision:documentSession.snapshot().publishedRevision,baseUpdatedAt:documentSession.snapshot().publishedUpdatedAt,savedAt:new Date().toISOString(),dirty});
          if(!ok)throw new Error('브라우저에 저장하지 못했습니다. 다시 시도해 주세요.');
        }
        const persistedItems=checklistItems(nextLocal);pendingChecks.forEach((pending,id)=>{const item=persistedItems.find(item=>item.id===id);if(item)pending.before=item.checked;});
        const noOtherDraft=fingerprint(localBefore)===fingerprint(baseBefore)&&!body.classList.contains('editing');
        if(noOtherDraft&&!OFFLINE_MODE){
          applyStatePreservingInputs(saved);
          // captureState deliberately excludes optimistic values still in flight.
          documentSession.acceptPrepResult({nextBase,saved,result,noOtherDraft,offline:OFFLINE_MODE,localBaseline:captureState()});
        }else{
          applyStatePreservingInputs(nextLocal);documentSession.acceptPrepResult({nextBase,saved,result,noOtherDraft,offline:OFFLINE_MODE});
        }
        documentSession.reconcileHistory(transform);
        if(!OFFLINE_MODE)void writePublicCache(saved,{revision:Number(result.revision),updatedAt:result.updated_at});
        return saved;
      }
    }finally{checklistSaving=false;syncChecklistControls();}
  }
  async function authorizeCheck(id,value) {
    if(checklistAuthPending||pendingChecks.has(id))return;
    checklistAuthPending=true;syncChecklistControls();
    const release=()=>{checklistAuthPending=false;syncChecklistControls();};
    try{await requireEditor('checklist',()=>{release();queueCheck(id,value);},release);}catch(error){release();checkFeedback.set(id,{error:true,value,message:'저장 실패'});renderCheckFeedback();}
  }
  async function requestCheckToggle(input) {
    const id=input.closest('label').dataset.checkId,value=input.checked;
    input.checked=!value;
    if(body.classList.contains('editing')||body.classList.contains('previewing')||isOperationBusy())return;
    await authorizeCheck(id,value);
  }
  function queueCheck(id,value) {
    const input=$$('.prepday .checklist label').find(label=>label.dataset.checkId===id)?.querySelector('input');if(!input)return;
    pendingChecks.set(id,{before:input.checked,value});checkFeedback.delete(id);input.checked=value;renderCheckFeedback();
    checklistQueue=checklistQueue.then(async()=>{
      let saved;
      try{saved=await commitChecklistPatch(state=>patchCheck(state,id,value),'준비 체크 변경',state=>checklistItems(state).some(item=>item.id===id&&item.checked===value));checkFeedback.set(id,{message:OFFLINE_MODE?'이 브라우저에 저장됨':'저장됨'});}
      catch(error){checkFeedback.set(id,{error:true,value,message:error.uncertain||/항목이 삭제/.test(error.message||'')?error.message:'저장 실패'});}
      finally{
        const before=pendingChecks.get(id)?.before,activeEl=document.activeElement,restoreFocus=activeEl===document.body||activeEl?.closest?.('label')?.dataset.checkId===id;pendingChecks.delete(id);
        const currentLabel=$$('.prepday .checklist label').find(label=>label.dataset.checkId===id),current=currentLabel?.querySelector('input');if(current)current.checked=saved?value:before;
        updateDirtyState();renderCheckFeedback();
        if(restoreFocus&&$('.day-radio:checked')?.id==='prep'&&$('#authDialog').hidden){
          if(current&&currentLabel.dataset.filterHidden!=='true')current.focus({preventScroll:true});
          else{
            const fallback=$('.prepday .checklist label:not([data-filter-hidden="true"]) input[type="checkbox"]')||$('.prepday .check-filter-btn[aria-pressed="true"]');
            fallback?.focus({preventScroll:true});
          }
        }
        resetInactivityTimer();
        if(saved&&!documentSession.snapshot().pendingDraft&&!OFFLINE_MODE&&!draftWorkflow.isRecoveryDeferred())await clearDraftRecord();
        if(saved){const feedback=checkFeedback.get(id);setTimeout(()=>{if(checkFeedback.get(id)===feedback){checkFeedback.delete(id);renderCheckFeedback();}},3500);}
      }
    });
  }
  function checklistEditorDirty(){return !$('#checklistDialog').hidden&&checklistShape(checklistEditorItems)!==checklistShape(checklistEditorBase);}
  let checklistOpenGeneration=0;
  function syncChecklistTextareaHeight(textarea){
    if(!textarea)return;
    textarea.style.height='auto';
    if(textarea.scrollHeight)textarea.style.height=textarea.scrollHeight+'px';
  }
  function syncChecklistEditorHeights(){
    if($('#checklistDialog').hidden)return;
    $$('#checklistEditorRows .checklist-text').forEach(syncChecklistTextareaHeight);
  }
  function clearChecklistDragState(){
    dragFromIndex=null;dropTargetIndex=null;dropPosition='before';
    $$('#checklistEditorRows .checklist-editor-row').forEach(row=>{row.classList.remove('is-dragging','drop-before','drop-after');row.draggable=false;});
  }
  function updateChecklistHeaderCount(){
    const countEl=$('#checklistEditorCount');
    if(!countEl)return;
    const completed=checklistEditorItems.filter(item=>item.checked).length;
    countEl.textContent='총 '+checklistEditorItems.length+'개 · 완료 '+completed;
  }
  function closeChecklistEditor(){
    checklistOpenGeneration++;
    invalidChecklistItemIds.clear();
    clearChecklistDragState();
    $('#checklistDialog').hidden=true;
    syncChecklistControls();drainPendingRemote();
  }
  async function openChecklistEditor(isCurrent) {
    if(pendingChecks.size||checklistSaving)return false;
    const generation=++checklistOpenGeneration;
    let base=checklistItems(captureState());
    if(!OFFLINE_MODE&&checklistShape(base)===checklistShape(checklistItems(documentSession.snapshot().lastSavedState))){
      try{
        const latest=await fetchPublishedState();
        if(latest?.content?.html)base=checklistItems(normalizeState(migratePublishedState(latest.content)));
      }catch(_){}
    }
    if(generation!==checklistOpenGeneration||!isCurrent())return false;
    checklistEditorBase=base;
    checklistEditorItems=clone(checklistEditorBase);newChecklistItemIds.clear();invalidChecklistItemIds.clear();clearChecklistDragState();
    $('#checklistEditorError').textContent='';renderChecklistEditor();showDialog($('#checklistDialog'));syncChecklistEditorHeights();requestAnimationFrame(syncChecklistEditorHeights);syncChecklistControls();return true;
  }
  function renderChecklistEditor({scrollTop,scrollToBottom=false,focusSelector=null,ensureVisible=false}={}) {
    const rowsBox=$('#checklistEditorRows');
    updateChecklistHeaderCount();
    rowsBox.innerHTML=checklistEditorItems.length?checklistEditorItems.map((item,index)=>{
      const invalid=invalidChecklistItemIds.has(item.id),due=parseDue(item.due);
      return '<div class="checklist-editor-row'+(item.checked?' is-completed':'')+(invalid?' is-invalid':'')+'" data-check-index="'+index+'" data-item-id="'+escapeHtml(item.id)+'"><button type="button" class="checklist-drag-handle" tabindex="-1" aria-hidden="true" title="끌어서 순서 변경">'+iconSvg('grip')+'</button><input type="checkbox" disabled aria-label="완료 상태"'+(item.checked?' checked':'')+'><div class="checklist-input-wrap"><div class="checklist-text-row"><textarea class="checklist-text" rows="1" data-check-index="'+index+'" aria-label="항목 '+(index+1)+'" aria-invalid="'+(invalid?'true':'false')+'" placeholder="새 체크 항목">'+escapeHtml(item.text)+'</textarea>'+(item.checked?'<span class="checklist-done-badge">완료</span>':'')+'</div><div class="checklist-due-field"><label class="checklist-due-label"><span>마감</span><input type="date" class="checklist-due-input" data-check-due-index="'+index+'" aria-label="항목 '+(index+1)+' 마감 기한" value="'+escapeHtml(due)+'"></label><button type="button" class="checklist-due-clear" data-check-action="clear-due" data-index="'+index+'"'+(due?'':' disabled')+'>미정</button></div></div><div class="checklist-row-actions"><button type="button" class="checklist-row-btn" data-check-action="up" data-index="'+index+'" aria-label="위로 이동" title="위로 이동 (Alt+↑)"'+(index===0?' disabled':'')+'>'+iconSvg('up')+'</button><button type="button" class="checklist-row-btn" data-check-action="down" data-index="'+index+'" aria-label="아래로 이동" title="아래로 이동 (Alt+↓)"'+(index===checklistEditorItems.length-1?' disabled':'')+'>'+iconSvg('down')+'</button><button type="button" class="checklist-row-btn delete" data-check-action="delete" data-index="'+index+'">삭제</button></div></div>';
    }).join(''):'<div class="checklist-editor-empty">체크 항목이 없습니다. 아래 <strong>항목 추가</strong> 버튼으로 새 항목을 추가해 주세요.</div>';
    syncChecklistEditorHeights();
    if(scrollToBottom)rowsBox.scrollTop=rowsBox.scrollHeight;
    else if(typeof scrollTop==='number')rowsBox.scrollTop=scrollTop;
    if(focusSelector){
      const target=rowsBox.querySelector(focusSelector)||$('#checklistDialog').querySelector(focusSelector);
      if(target){
        target.focus({preventScroll:typeof scrollTop==='number'&&!ensureVisible});
        if(scrollToBottom||ensureVisible)target.scrollIntoView({block:'nearest'});
      }
    }
  }
  function moveChecklistItem(fromIndex,toIndex,{focusAction='',focusText=false}={}){
    if(checklistEditorSaving||fromIndex===toIndex||fromIndex<0||toIndex<0||fromIndex>=checklistEditorItems.length||toIndex>=checklistEditorItems.length)return;
    const rowsBox=$('#checklistEditorRows'),scrollTop=rowsBox?.scrollTop??0;
    const [moved]=checklistEditorItems.splice(fromIndex,1);
    checklistEditorItems.splice(toIndex,0,moved);
    let focusSelector=null;
    if(focusText)focusSelector='.checklist-text[data-check-index="'+toIndex+'"]';
    else if(focusAction){
      const atBoundary=(focusAction==='up'&&toIndex===0)||(focusAction==='down'&&toIndex===checklistEditorItems.length-1);
      const targetAction=atBoundary?(focusAction==='up'?'down':'up'):focusAction;
      focusSelector='[data-check-action="'+targetAction+'"][data-index="'+toIndex+'"]';
    }
    renderChecklistEditor({scrollTop,focusSelector,ensureVisible:true});
    resetInactivityTimer();
  }
  function addChecklistItem() {
    if(checklistEditorSaving||$('#checklistDialog').hidden)return;
    let id;do{id=uid('check');}while(checklistEditorItems.some(item=>item.id===id));
    newChecklistItemIds.add(id);checklistEditorItems.push({id,text:'',due:'',checked:false});
    const lastIndex=checklistEditorItems.length-1;
    renderChecklistEditor({scrollToBottom:true,focusSelector:'.checklist-text[data-check-index="'+lastIndex+'"]',ensureVisible:true});
    const row=$$('#checklistEditorRows .checklist-editor-row').at(-1),checkbox=row?.querySelector('input[type="checkbox"]');
    if(checkbox){checkbox.defaultChecked=false;checkbox.checked=false;}
    resetInactivityTimer();
  }
  async function saveChecklistEditor() {
    if(checklistEditorSaving)return;
    const items=checklistEditorItems.map(item=>({...item,text:item.text.trim(),due:parseDue(item.due)}));
    const emptyItems=items.filter(item=>!item.text);
    if(emptyItems.length){
      invalidChecklistItemIds.clear();
      emptyItems.forEach(item=>invalidChecklistItemIds.add(item.id));
      $('#checklistEditorError').textContent='빈 항목을 입력하거나 삭제해 주세요.';
      const firstEmpty=items.findIndex(item=>!item.text);
      renderChecklistEditor({focusSelector:'.checklist-text[data-check-index="'+firstEmpty+'"]',ensureVisible:true});
      return;
    }
    invalidChecklistItemIds.clear();
    if(checklistShape(items)===checklistShape(checklistEditorBase)){closeChecklistEditor();return;}
    checklistEditorSaving=true;$('#checklistSave').textContent='저장 중…';clearChecklistDragState();
    $$('#checklistDialog button,#checklistDialog .checklist-text,#checklistDialog .checklist-due-input').forEach(el=>el.disabled=true);
    try{
      let publishedItems;
      await commitChecklistPatch((state,remotePass)=>{
        if(remotePass){
          const latest=checklistItems(state),shape=checklistShape(latest);
          if(shape!==checklistShape(checklistEditorBase)&&shape!==checklistShape(items))throw new Error('다른 곳에서 목록이 변경되었습니다. 취소 후 다시 열어 주세요.');
          publishedItems=items.map(item=>({...item,checked:remotePass!=='verified'&&newChecklistItemIds.has(item.id)?false:latest.find(old=>old.id===item.id)?.checked??false}));
        }
        return patchChecklist(state,publishedItems);
      },'준비 목록 편집',state=>checklistShape(checklistItems(state))===checklistShape(items));
      $('#checklistDialog').hidden=true;checkFeedback.clear();renderCheckFeedback();updateDirtyState();
      if(!documentSession.snapshot().pendingDraft&&!OFFLINE_MODE&&!draftWorkflow.isRecoveryDeferred())await clearDraftRecord();
      setStatus(OFFLINE_MODE?'목록을 이 브라우저에 저장했습니다.':'목록 저장됨');
    }catch(error){
      // Submitted IDs may now exist remotely. A later explicit retry must retain
      // completion changes made after that uncertain commit.
      if(error.uncertain)newChecklistItemIds.clear();
      $('#checklistEditorError').textContent=error.uncertain||/다른 곳|브라우저/.test(error.message||'')?error.message:'저장 실패 · 다시 시도해 주세요.';
    }
    finally{checklistEditorSaving=false;$('#checklistSave').textContent='저장';$('#checklistSave').disabled=false;$('#checklistCancel').disabled=false;$('#checklistAdd').disabled=false;if($('#checklistClose'))$('#checklistClose').disabled=false;renderChecklistEditor();syncChecklistControls();resetInactivityTimer();drainPendingRemote();}
  }

  function decorateChecklist() {
    const seenCheckIds=new Set();
    $$('.checklist label').forEach(label=>{
      if(!label.dataset.checkId||seenCheckIds.has(label.dataset.checkId))label.dataset.checkId=uid('check');seenCheckIds.add(label.dataset.checkId);
      let span=label.querySelector('span');
      if(!span){ span=document.createElement('span'); span.textContent=Array.from(label.childNodes).filter(n=>n.nodeType===Node.TEXT_NODE).map(n=>n.textContent).join('').trim(); Array.from(label.childNodes).filter(n=>n.nodeType===Node.TEXT_NODE).forEach(n=>n.remove()); label.appendChild(span); }
    });
    $$('.checklist label>span[data-placeholder]').forEach(updateEditableEmpty);
    refreshChecklistDeadlines();
  }

function pendingCheckCount(){return pendingChecks.size;}
function pendingCheckBefore(id){return pendingChecks.get(id)?.before;}
function isChecklistSaving(){return checklistSaving;}
function isChecklistEditorSaving(){return checklistEditorSaving;}
function checklistEditorSnapshot(){return clone(checklistEditorItems);}
function isChecklistSortedByDue(){return checklistSortByDue;}
function activeChecklistFilter(){return checklistFilter;}

// Keep labels in document order because saved checks are positional.
function tabThroughDeadlines(event){
  if(!checklistSortByDue||event.key!=='Tab'||event.altKey||event.ctrlKey||event.metaKey||event.defaultPrevented)return;
  const list=$('.prepday .checklist[data-checklist-sorted]');
  if(!list||!list.getClientRects().length||getComputedStyle(list).readingFlow==='flex-visual')return;
  const controls=focusableIn(body),items=controls.filter(el=>list.contains(el)&&el.closest('label,.check-feedback'));
  if(!items.length)return;
  const start=controls.indexOf(items[0]),last=items.at(-1);
  const rank=el=>Number(el.closest('label,.check-feedback').style.order);
  controls.splice(start,items.length,...items.sort((a,b)=>rank(a)-rank(b)));
  const index=controls.indexOf(event.target),next=controls[index+(event.shiftKey?-1:1)];
  if(index<0||(!items.includes(event.target)&&!items.includes(next)))return;
  if(next){event.preventDefault();next.focus();}
  else if(!event.shiftKey)last.focus({preventScroll:true});
}
function bindChecklistControls(){
document.addEventListener('keydown',tabThroughDeadlines);
document.addEventListener('change',async event=>{if(event.target.matches('.prepday .checklist input[type="checkbox"]')){await requestCheckToggle(event.target);return;}});
document.addEventListener('click',event=>{if((pendingChecks.size||checklistSaving)&&event.target.closest('.editor-bar')){event.preventDefault();event.stopImmediatePropagation();}},true);
document.addEventListener('click',event=>{
  const filterBtn=event.target.closest('[data-check-filter]');
  if(filterBtn){
    const next=filterBtn.dataset.checkFilter||'all';
    checklistFilter=next;
    refreshChecklistDeadlines();
    $('.prepday [data-check-filter="'+next+'"]')?.focus({preventScroll:true});
    resetInactivityTimer();
    return;
  }
  const sortBtn=event.target.closest('.checklist-sort-btn');
  if(!sortBtn)return;
  checklistSortByDue=!checklistSortByDue;refreshChecklistDeadlines();resetInactivityTimer();
});
$('#checklistAdd').onclick=addChecklistItem;
$('#checklistCancel').onclick=()=>{if(!checklistEditorSaving)closeChecklistEditor();};
if($('#checklistClose'))$('#checklistClose').onclick=()=>{if(!checklistEditorSaving)closeChecklistEditor();};
$('#checklistSave').onclick=()=>void saveChecklistEditor();
$('#checklistDialog').addEventListener('keydown',event=>{
  if(event.isComposing||checklistEditorSaving||$('#checklistDialog').hidden)return;
  if((event.ctrlKey||event.metaKey)&&event.key==='Enter'){event.preventDefault();void saveChecklistEditor();return;}
  const textarea=event.target.closest?.('.checklist-text');
  if(!textarea)return;
  const index=Number(textarea.dataset.checkIndex);
  if(event.key==='Enter'&&!event.shiftKey&&!event.altKey&&!event.ctrlKey&&!event.metaKey){
    event.preventDefault();
    if(index<checklistEditorItems.length-1){
      const next=$('#checklistEditorRows .checklist-text[data-check-index="'+(index+1)+'"]');
      next?.focus();next?.scrollIntoView({block:'nearest'});
    }else addChecklistItem();
    return;
  }
  if(event.altKey&&(event.key==='ArrowUp'||event.key==='ArrowDown')){
    event.preventDefault();
    moveChecklistItem(index,index+(event.key==='ArrowUp'?-1:1),{focusText:true});
  }
});
const updateEditorDue=target=>{
  const index=Number(target.dataset.checkDueIndex);
  if(!checklistEditorItems[index])return;
  const due=parseDue(target.value);
  checklistEditorItems[index].due=due;
  const clearBtn=target.closest('.checklist-due-field')?.querySelector('[data-check-action="clear-due"]');
  if(clearBtn)clearBtn.disabled=!due;
  resetInactivityTimer();
};
$('#checklistEditorRows').addEventListener('input',event=>{
  if(event.target.matches('.checklist-due-input')){updateEditorDue(event.target);return;}
  const textarea=event.target.closest?.('.checklist-text');
  if(!textarea)return;
  const index=Number(textarea.dataset.checkIndex),item=checklistEditorItems[index];
  if(item){
    item.text=textarea.value;
    if(item.text.trim()&&invalidChecklistItemIds.has(item.id)){
      invalidChecklistItemIds.delete(item.id);
      textarea.setAttribute('aria-invalid','false');
      textarea.closest('.checklist-editor-row')?.classList.remove('is-invalid');
      if(!invalidChecklistItemIds.size&&/빈 항목/.test($('#checklistEditorError').textContent||''))$('#checklistEditorError').textContent='';
    }
  }
  syncChecklistTextareaHeight(textarea);
  resetInactivityTimer();
});
$('#checklistEditorRows').addEventListener('change',event=>{if(event.target.matches('.checklist-due-input'))updateEditorDue(event.target);});
$('#checklistEditorRows').addEventListener('click',event=>{
  const button=event.target.closest('[data-check-action]');
  if(!button||button.disabled||checklistEditorSaving)return;
  const index=Number(button.dataset.index),action=button.dataset.checkAction;
  if(action==='clear-due'){
    if(!checklistEditorItems[index])return;
    checklistEditorItems[index].due='';
    const field=button.closest('.checklist-due-field'),input=field?.querySelector('.checklist-due-input');
    if(input){input.value='';input.focus();}
    button.disabled=true;
    resetInactivityTimer();
    return;
  }
  if(action==='delete'){
    const rowsBox=$('#checklistEditorRows'),scrollTop=rowsBox?.scrollTop??0;
    const [removed]=checklistEditorItems.splice(index,1);
    if(removed)invalidChecklistItemIds.delete(removed.id);
    const nextIndex=Math.min(index,checklistEditorItems.length-1);
    renderChecklistEditor({scrollTop,focusSelector:nextIndex>=0?'.checklist-text[data-check-index="'+nextIndex+'"]':'#checklistAdd'});
    resetInactivityTimer();
    return;
  }
  moveChecklistItem(index,index+(action==='up'?-1:1),{focusAction:action});
});
$('#checklistEditorRows').addEventListener('pointerdown',event=>{
  if(checklistEditorSaving)return;
  const handle=event.target.closest('.checklist-drag-handle');
  if(!handle)return;
  const row=handle.closest('.checklist-editor-row');
  if(row)row.draggable=true;
});
document.addEventListener('pointerup',()=>{if(dragFromIndex===null)$$('#checklistEditorRows .checklist-editor-row[draggable="true"]').forEach(row=>{row.draggable=false;});});
document.addEventListener('pointercancel',()=>{if(dragFromIndex===null)$$('#checklistEditorRows .checklist-editor-row[draggable="true"]').forEach(row=>{row.draggable=false;});});
$('#checklistEditorRows').addEventListener('dragstart',event=>{
  const row=event.target.closest('.checklist-editor-row');
  if(!row||!row.draggable||checklistEditorSaving){event.preventDefault();return;}
  dragFromIndex=Number(row.dataset.checkIndex);
  row.classList.add('is-dragging');
  if(event.dataTransfer){event.dataTransfer.effectAllowed='move';event.dataTransfer.setData('text/plain',String(dragFromIndex));}
});
$('#checklistEditorRows').addEventListener('dragover',event=>{
  if(dragFromIndex===null)return;
  event.preventDefault();
  if(event.dataTransfer)event.dataTransfer.dropEffect='move';
  const row=event.target.closest('.checklist-editor-row');
  if(!row)return;
  const rect=row.getBoundingClientRect(),pos=(event.clientY-rect.top)<rect.height/2?'before':'after',idx=Number(row.dataset.checkIndex);
  $$('#checklistEditorRows .checklist-editor-row.drop-before,#checklistEditorRows .checklist-editor-row.drop-after').forEach(el=>el.classList.remove('drop-before','drop-after'));
  if(idx!==dragFromIndex){row.classList.add(pos==='before'?'drop-before':'drop-after');dropTargetIndex=idx;dropPosition=pos;}
  else dropTargetIndex=null;
});
$('#checklistEditorRows').addEventListener('drop',event=>{
  if(dragFromIndex===null)return;
  event.preventDefault();
  const from=dragFromIndex,target=dropTargetIndex,pos=dropPosition;
  clearChecklistDragState();
  if(target===null||target===from)return;
  let insertAt=target;
  if(from<target)insertAt-=1;
  if(pos==='after')insertAt+=1;
  moveChecklistItem(from,insertAt);
});
$('#checklistEditorRows').addEventListener('dragend',clearChecklistDragState);
window.addEventListener('resize',syncChecklistEditorHeights);
document.addEventListener('click',event=>{const retry=event.target.closest('[data-retry-check]');if(!retry)return;const item=checkFeedback.get(retry.dataset.retryCheck);if(item)void authorizeCheck(retry.dataset.retryCheck,item.value);});
}

return Object.freeze({CHECKLIST_SOON_DAYS,classifyChecklistDue,summarizeChecklistItems,sortChecklistEntries,checklistItems,checklistShape,patchCheck,patchChecklist,syncChecklistControls,renderCheckFeedback,refreshChecklistDeadlines,commitChecklistPatch,authorizeCheck,requestCheckToggle,queueCheck,checklistEditorDirty,openChecklistEditor,closeChecklistEditor,renderChecklistEditor,addChecklistItem,saveChecklistEditor,decorateChecklist,pendingCheckCount,pendingCheckBefore,isChecklistSaving,isChecklistEditorSaving,checklistEditorSnapshot,isChecklistSortedByDue,activeChecklistFilter,bindChecklistControls});
}
