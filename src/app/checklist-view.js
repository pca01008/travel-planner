// Only the display depends on order and filtering. Saved check values stay positional.
function createChecklistView({$,HOME_TIME_ZONE,PREVIEW_NOW,normalizeCheckDue,dateKeyNumber,zonedDateKey,escapeHtml,resetInactivityTimer=()=>{}}) {
const CHECKLIST_SOON_DAYS = 7;
let checklistSortByDue = false;
let checklistFilter = 'all';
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
function isChecklistSortedByDue(){return checklistSortByDue;}
function activeChecklistFilter(){return checklistFilter;}
function restoreChecklistView({filter,sorted}) {
  checklistFilter=['all','overdue','soon','ok','tbd','done'].includes(filter)?filter:'all';
  checklistSortByDue=sorted===true;
  refreshChecklistDeadlines();
}
function bindChecklistView(){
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
}
return Object.freeze({CHECKLIST_SOON_DAYS,classifyChecklistDue,summarizeChecklistItems,sortChecklistEntries,parseDue,refreshChecklistDeadlines,isChecklistSortedByDue,activeChecklistFilter,bindChecklistView,restoreChecklistView});
}
