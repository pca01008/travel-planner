function createScheduleController({$,$$,DESTINATION_TIME_ZONE='',TIMETABLE_KINDS,TRIP_DAYS,body,checkpointPendingHistory,closeDialog,configDateParts,decorateButtonIcons,editScheduleClock,escapeHtml,focusAndSelect,formatDateTab,hashText,iconSvg,isOperationBusy,isValidHttpsUrl,mapPlaceName,normalizeScheduleZone=(zone='')=>String(zone||'').trim().toUpperCase(),openMapDialog,parseTimetableTime,prefersReducedMotion,readScheduleTime,recordHistory,resetInactivityTimer,scheduleClockMask,scheduleClockValue,scheduleInsertIndex=()=>null,scheduleKindMode,scheduleTimeValue,selectActiveScheduleRow,setFieldError,showDialog,syncStickyOffsets=()=>0,timetableClock,timetableKind,timetableZoneName=()=>'',uid}) {
let scheduleTimeTarget = null;
let referenceTarget = null;
  function addTimeRow(){const id=$('.day-radio:checked')?.id||'';if(!/^d\d+$/.test(id))return;openScheduleTimeDialog(null,$('.day'+id.slice(1)));}
  function closeScheduleTimeDialog(){scheduleTimeTarget=null;closeDialog($('#scheduleTimeDialog'));}
  function openScheduleTimeDialog(row,panel=row?.closest('.day')) {
    if(!body.classList.contains('editing')||!panel)return;
    checkpointPendingHistory();
    scheduleTimeTarget={row,panel};
    const {time,zone}=readScheduleTime(row),parsed=parseTimetableTime(time);
    $('#scheduleTimeTitle').textContent=row?'일정 시간 설정':'새 일정 시간';
    $('#scheduleTimeContext').textContent=row?.querySelector('h3')?.textContent.trim()||panel.querySelector('.day-head h2')?.textContent.trim()||'새 일정';
    $('#scheduleTimeSave').textContent=row?'적용':'일정 추가';
    $('#scheduleTimeMode').value=parsed||!row?'exact':'label';
    setScheduleClock($('#scheduleTimeStart'),parsed?timetableClock(parsed.start):'');
    setScheduleClock($('#scheduleTimeEnd'),parsed?.end!=null?timetableClock(parsed.end>1440?parsed.end-1440:parsed.end):'');
    $('#scheduleTimeLabel').value=row?time:'';
    $('#scheduleTimeZone').value=zone;
    updateScheduleTimePreview();showDialog($('#scheduleTimeDialog'));
    const initialInput=$(parsed||!row?'#scheduleTimeStart':'#scheduleTimeLabel');initialInput.focus();if(initialInput.id==='scheduleTimeLabel')initialInput.select();
  }
  function scheduleTimeFormValue(){return scheduleTimeValue({mode:$('#scheduleTimeMode').value,start:scheduleClockValue($('#scheduleTimeStart').value),end:scheduleClockValue($('#scheduleTimeEnd').value),label:$('#scheduleTimeLabel').value});}
  const scheduleClockHistory=new WeakMap();
  function renderScheduleClock(input){const mask=scheduleClockMask(input.value);input.nextElementSibling.innerHTML=mask.split('').map((char,index)=>'<span'+(char==='_'?' class="clock-placeholder"':'')+'>'+escapeHtml(char==='_'?input.placeholder[index]:char)+'</span>').join('');}
  function setScheduleClock(input,value){input.value=scheduleClockValue(value);scheduleClockHistory.set(input,{items:[{value:input.value,caret:0}],index:0});renderScheduleClock(input);}
  function changeScheduleClock(input,type,text=''){
    const result=editScheduleClock(input.value,input.selectionStart??0,input.selectionEnd??0,type,text),history=scheduleClockHistory.get(input);result.value=scheduleClockValue(result.value);
    if(history&&result.value!==input.value){history.items[history.index].caret=input.selectionStart??0;history.items=history.items.slice(0,history.index+1);history.items.push(result);history.index++;}
    input.value=result.value;input.setSelectionRange(result.caret,result.caret);renderScheduleClock(input);updateScheduleTimePreview();
  }
  function undoScheduleClock(input,direction){const history=scheduleClockHistory.get(input),index=(history?.index??0)+direction;if(!history||index<0||index>=history.items.length)return;history.index=index;const result=history.items[index];input.value=result.value;input.setSelectionRange(result.caret,result.caret);renderScheduleClock(input);updateScheduleTimePreview();}
  function initializeScheduleClocks(){
    ['#scheduleTimeStart','#scheduleTimeEnd'].forEach(selector=>{
      const input=$(selector);let pendingNativeEdit=null;setScheduleClock(input,'');
      input.addEventListener('focus',()=>input.setSelectionRange(0,0));
      input.addEventListener('click',()=>{if(!/\d/.test(input.value))input.setSelectionRange(0,0);});
      input.addEventListener('beforeinput',event=>{
        pendingNativeEdit=null;
        if(!event.cancelable){pendingNativeEdit={value:input.value,start:input.selectionStart,end:input.selectionEnd,type:event.inputType,text:event.data};return;}event.preventDefault();
        if(event.inputType==='historyUndo'||event.inputType==='historyRedo'){undoScheduleClock(input,event.inputType==='historyUndo'?-1:1);return;}
        if(event.inputType.startsWith('delete'))changeScheduleClock(input,event.inputType);
        else if(event.data)changeScheduleClock(input,'insertText',event.data);
      });
      input.addEventListener('paste',event=>{event.preventDefault();changeScheduleClock(input,'insertText',event.clipboardData?.getData('text/plain')||'');});
      input.addEventListener('cut',event=>{const start=input.selectionStart,end=input.selectionEnd;if(start===end)return;event.preventDefault();event.clipboardData?.setData('text/plain',input.value.slice(start,end));changeScheduleClock(input,'deleteByCut');});
      input.addEventListener('keydown',event=>{
        if((event.ctrlKey||event.metaKey)&&['z','y'].includes(event.key.toLowerCase())){event.preventDefault();undoScheduleClock(input,event.key.toLowerCase()==='y'||event.shiftKey?1:-1);}
        else if(event.key==='Backspace'||event.key==='Delete'){event.preventDefault();changeScheduleClock(input,event.key==='Backspace'?'deleteContentBackward':'deleteContentForward');}
      });
      input.addEventListener('input',()=>{
        const pending=pendingNativeEdit;pendingNativeEdit=null;
        if(pending&&(pending.type.startsWith('delete')||pending.type==='insertText'&&pending.text!==null)){
          input.value=pending.value;input.setSelectionRange(pending.start,pending.end);changeScheduleClock(input,pending.type,pending.text||'');return;
        }
        // Autofill/replacement events may not expose beforeinput data.
        const value=scheduleClockValue(input.value),caret=input.selectionStart??value.length,history=scheduleClockHistory.get(input);
        input.value=value;input.setSelectionRange(caret,caret);
        if(history&&history.items[history.index].value!==value){history.items=history.items.slice(0,history.index+1);history.items.push({value,caret});history.index++;}
        renderScheduleClock(input);updateScheduleTimePreview();
      });
    });
  }
  function updateScheduleTimePreview() {
    const exact=$('#scheduleTimeMode').value==='exact',result=scheduleTimeFormValue(),zone=$('#scheduleTimeZone').value.trim();
    $('#scheduleTimeExact').hidden=!exact;$('#scheduleTimeLabelField').hidden=exact;
    $('#scheduleTimeError').hidden=true;$('#scheduleTimeError').textContent='';
    ['#scheduleTimeStart','#scheduleTimeEnd'].forEach(id=>$(id).removeAttribute('aria-invalid'));
    $('#scheduleTimePreview').textContent=result.error?'':result.time+(zone?' · '+zone:'')+(result.overnight?' · 다음 날 종료':'');
  }
  function panelLocalZones(panel) {
    const zones=[];
    if(DESTINATION_TIME_ZONE)zones.push(DESTINATION_TIME_ZONE);
    const dayClass=Array.from(panel?.classList||[]).find(name=>/^day\d+$/.test(name));
    const day=dayClass?TRIP_DAYS[Number(dayClass.slice(3))-1]:null;
    if(day?.date){const name=timetableZoneName(day.date);if(name)zones.push(name);}
    return zones;
  }
  function insertScheduleRowAt(panel,row,otherRows,targetIndex) {
    if(targetIndex!==null&&targetIndex>=0&&targetIndex<otherRows.length){otherRows[targetIndex].before(row);return;}
    const addButton=panel.querySelector(':scope > .day-add-row-btn');
    if(addButton)addButton.before(row);else panel.appendChild(row);
  }
  function scrollScheduleRowIntoView(row) {
    if(!row?.isConnected)return;
    const safeTop=(typeof syncStickyOffsets==='function'?syncStickyOffsets():0)+12;
    const nav=$('.bottom-nav'),navRect=nav?nav.getBoundingClientRect():null;
    const visibleBottom=navRect&&navRect.height>0&&navRect.top>window.innerHeight/2?navRect.top-12:window.innerHeight-12;
    const rect=row.getBoundingClientRect();
    if(rect.top>=safeTop&&rect.bottom<=visibleBottom)return;
    const available=Math.max(0,visibleBottom-safeTop),rowTop=rect.top+window.scrollY;
    const desiredTop=rect.height>=available*0.7?rowTop-safeTop:rowTop-safeTop-Math.max(0,(available-rect.height)/2);
    const maxScroll=Math.max(0,document.documentElement.scrollHeight-window.innerHeight);
    window.scrollTo({top:Math.max(0,Math.min(maxScroll,Math.round(desiredTop))),behavior:prefersReducedMotion()?'auto':'smooth'});
  }
  function highlightScheduleRow(row) {
    if(prefersReducedMotion())return;
    const card=row?.querySelector('.card');
    if(typeof card?.animate==='function')card.animate([{boxShadow:'0 0 0 3px var(--focus)'},{boxShadow:'0 0 0 0 transparent'}],{duration:900,easing:'ease-out'});
  }
  function saveScheduleTime() {
    if(!body.classList.contains('editing')||!scheduleTimeTarget)return;
    const result=scheduleTimeFormValue();
    if(result.error){$('#scheduleTimeError').textContent=result.error;$('#scheduleTimeError').hidden=false;const input=$(result.field==='end'?'#scheduleTimeEnd':'#scheduleTimeStart');input.setAttribute('aria-invalid','true');input.focus();return;}
    const {panel}=scheduleTimeTarget;let {row}=scheduleTimeTarget;const isNew=!row,zone=$('#scheduleTimeZone').value.trim();
    if(!panel.isConnected||row&&!row.isConnected){closeScheduleTimeDialog();return;}
    const localZones=panelLocalZones(panel),nextParsed=parseTimetableTime(result.time);
    // Release the background before inserting editable fields. Linux WebKit
    // can focus a field created under inert yet fail to insert typed text.
    closeScheduleTimeDialog();
    let moved=false;
    if(isNew){
      const existingRows=Array.from(panel.querySelectorAll(':scope > .timeline-row'));
      const targetIndex=scheduleInsertIndex(existingRows.map(readScheduleTime),{time:result.time,zone},{localZones});
      row=document.createElement('div');row.className='timeline-row';row.dataset.rowId=uid('row');row.innerHTML='<div class="time" contenteditable="false"></div><div class="rail"><i class="dot"></i></div><article class="card"><h3></h3><div class="remark"></div></article>';
      insertScheduleRowAt(panel,row,existingRows,targetIndex);
      row.querySelectorAll(SCHEDULE_FIELD_SELECTOR).forEach(field=>setScheduleFieldEditing(field,true));
    }
    const original=readScheduleTime(row),originalParsed=parseTimetableTime(original.time);
    if(isNew||original.time!==result.time||original.zone!==zone){
      const timeNode=row.querySelector('.time');
      if(nextParsed?.end!=null){const [,start,end]=result.time.match(/^(\d{1,2}:\d{2})(.*)$/);timeNode.innerHTML=escapeHtml(start)+'<span class="schedule-time-end">'+escapeHtml(end)+'</span>';}
      else timeNode.textContent=result.time;
      if(zone){const small=document.createElement('small');small.textContent=zone;timeNode.appendChild(small);}
      setScheduleTimeEditing(timeNode,true);
    }
    if(!isNew&&nextParsed&&(originalParsed?.start!==nextParsed.start||normalizeScheduleZone(original.zone,localZones)!==normalizeScheduleZone(zone,localZones))){
      const allRows=Array.from(panel.querySelectorAll(':scope > .timeline-row')),currentIndex=allRows.indexOf(row),otherRows=allRows.filter(item=>item!==row);
      const targetIndex=scheduleInsertIndex(otherRows.map(readScheduleTime),{time:result.time,zone},{localZones});
      if(targetIndex!==null&&targetIndex!==currentIndex){
        const focusedInside=row.contains(document.activeElement)?document.activeElement:null;
        insertScheduleRowAt(panel,row,otherRows,targetIndex);
        if(focusedInside?.isConnected&&document.activeElement!==focusedInside)focusedInside.focus({preventScroll:true});
        moved=true;
      }
    }
    decorateScheduleRows();recordHistory();resetInactivityTimer();
    // Finish the handoff before another keyboard event can change the selection.
    if(isNew)queueMicrotask(()=>{
      if(row.isConnected&&body.classList.contains('editing')){
        focusAndSelect(row.querySelector('h3'),{preventScroll:true});
        scrollScheduleRowIntoView(row);
        highlightScheduleRow(row);
      }
    });
    else if(moved){scrollScheduleRowIntoView(row);highlightScheduleRow(row);}
  }
  function addScheduleWarning(row){
    const card=row?.querySelector('.card');if(!card)return;
    checkpointPendingHistory();
    const warning=document.createElement('div');warning.className='schedule-warning';
    warning.innerHTML='<span class="schedule-warning-text"></span><button class="warning-delete" type="button">삭제</button>';
    card.insertBefore(warning,card.querySelector('.schedule-media-tools'));
    const field=warning.querySelector('.schedule-warning-text');
    setScheduleFieldEditing(field,true);decorateEditablePlaceholders(card);field.focus();recordHistory();resetInactivityTimer();
  }
  function addScheduleNote(row){
    const card=row?.querySelector('.card');if(!card)return;
    checkpointPendingHistory();
    const note=document.createElement('div');note.className='schedule-note';
    note.innerHTML='<span class="schedule-note-text"></span><button class="note-delete" type="button">삭제</button>';
    card.insertBefore(note,card.querySelector('.schedule-media-tools'));
    const field=note.querySelector('.schedule-note-text');
    setScheduleFieldEditing(field,true);decorateEditablePlaceholders(card);field.focus();recordHistory();resetInactivityTimer();
  }
  function tourCostsToText(box){
    const clone=box.cloneNode(true);
    clone.querySelectorAll('.tour-costs-actions').forEach(el=>el.remove());
    const lines=[];
    const heading=clone.querySelector('strong')?.textContent.trim();
    if(heading)lines.push(heading);
    Array.from(clone.querySelectorAll('li')).forEach(item=>{
      const label=item.querySelector('span')?.textContent.trim(),amount=item.querySelector('b')?.textContent.trim();
      const text=label&&amount?'- '+label+': '+amount:(item.textContent||'').replace(/\s+/g,' ').trim();
      if(text)lines.push(text);
    });
    const total=clone.querySelector('.tour-total')?.textContent.trim();
    if(total)lines.push(total);
    const note=clone.querySelector('small')?.textContent.trim();
    if(note)lines.push(note);
    return lines.length?lines.join('\n'):(clone.textContent||'').replace(/\s+/g,' ').trim();
  }
  function convertTourCostsToNote(box){
    const card=box?.closest('.card');if(!body.classList.contains('editing')||!card)return;
    checkpointPendingHistory();
    const note=document.createElement('div');note.className='schedule-note';
    note.innerHTML='<span class="schedule-note-text"></span><button class="note-delete" type="button">삭제</button>';
    const field=note.querySelector('.schedule-note-text');
    field.textContent=tourCostsToText(box);
    box.replaceWith(note);
    setScheduleFieldEditing(field,true);decorateEditablePlaceholders(card);field.focus();recordHistory();resetInactivityTimer();
  }
  function closeReferenceDialog(){referenceTarget=null;closeDialog($('#referenceDialog'));}
  function openReferenceDialog(row,link=null){
    if(!body.classList.contains('editing')||!row)return;
    referenceTarget={row,link};
    $('#referenceTitle').textContent=link?'참고 링크 수정':'참고 링크 추가';
    $('#referenceSave').textContent=link?'적용':'추가';
    $('#referenceLabel').value=link?link.textContent.trim():'';
    $('#referenceUrl').value=link?(link.getAttribute('href')||''):'';
    setFieldError('referenceLabel');setFieldError('referenceUrl');
    showDialog($('#referenceDialog'));
    const input=$('#referenceLabel');input.focus();if(link)input.select();
  }
  function saveReference(){
    if(!body.classList.contains('editing')||!referenceTarget)return;
    const label=$('#referenceLabel').value.trim(),url=$('#referenceUrl').value.trim();
    setFieldError('referenceLabel',label?'':'링크 이름을 입력해 주세요.');
    setFieldError('referenceUrl',isValidHttpsUrl(url)?'':'https 참고 링크를 입력해 주세요.');
    if(!label||!isValidHttpsUrl(url)){$(label?'#referenceUrl':'#referenceLabel').focus();return;}
    const {row,link}=referenceTarget,card=row?.querySelector('.card');
    if(!card?.isConnected||(link&&!link.isConnected)){closeReferenceDialog();return;}
    checkpointPendingHistory();
    if(link){
      link.setAttribute('href',url);link.target='_blank';link.rel='noopener noreferrer';link.textContent=label;
    }else{
      const anchor=document.createElement('a');anchor.className='reference-link';anchor.setAttribute('href',url);anchor.target='_blank';anchor.rel='noopener noreferrer';anchor.textContent=label;
      const before=card.querySelector('.schedule-map,.schedule-gallery,.chip,.schedule-media-tools');
      if(before)before.before(anchor);else card.appendChild(anchor);
    }
    closeReferenceDialog();decorateScheduleRows();recordHistory();resetInactivityTimer();
  }
  function moveScheduleRow(row,direction){if(!body.classList.contains('editing')||!row)return;const panel=row.parentElement,rows=Array.from(panel.querySelectorAll(':scope > .timeline-row')),index=rows.indexOf(row),next=index+direction;if(index<0||next<0||next>=rows.length)return;checkpointPendingHistory();if(direction<0)rows[next].before(row);else rows[next].after(row);updateScheduleMoveButtons();recordHistory();row.scrollIntoView({block:'nearest',behavior:prefersReducedMotion()?'auto':'smooth'});}




function decorateDates() {
    TRIP_DAYS.forEach((day,index)=>{
      const number=index+1,parts=configDateParts(day.date),head=$('.day'+number+' .day-head h2'),tab=$('label[for="d'+number+'"]');
      if(head) head.innerHTML=parts.month+'/'+parts.day+'<span>'+parts.weekday+' · DAY '+number+'</span>';
      if(tab) tab.innerHTML=formatDateTab(parts,number);
    });
  }

function decorateMapLink(map) {
    const anchor=map?.querySelector('a');if(!anchor)return;
    const place=mapPlaceName(anchor);anchor.dataset.placeName=place;anchor.className='map-link';
    anchor.setAttribute('aria-label','Google Maps · '+place+' (새 창)');
    anchor.innerHTML=iconSvg('map')+'<span class="map-link-label">Google Maps · '+escapeHtml(place)+'</span><span class="map-link-arrow" aria-hidden="true">↗</span>';
  }

function updatePhotoMoveButtons(gallery){if(!gallery)return;const figures=Array.from(gallery.querySelectorAll(':scope > .schedule-photo'));figures.forEach((figure,index)=>{const buttons=figure.querySelectorAll('[data-move-photo]');if(buttons[0])buttons[0].disabled=index===0;if(buttons[1])buttons[1].disabled=index===figures.length-1;});}

function decoratePhotoFigure(figure,seenPhotoIds=null){
    if(!figure.dataset.photoId||seenPhotoIds?.has(figure.dataset.photoId))figure.dataset.photoId=uid('photo');seenPhotoIds?.add(figure.dataset.photoId);
    const img=figure.querySelector('img');if(!img)return;img.loading='lazy';img.decoding='async';img.fetchPriority='low';
    let caption=figure.querySelector('figcaption');if(!caption){caption=document.createElement('figcaption');caption.textContent=img.alt||'일정 사진';figure.appendChild(caption);}
    if(!figure.classList.contains('map-capture')){img.tabIndex=0;img.setAttribute('role','button');img.setAttribute('aria-label',(caption.textContent.trim()||img.alt||'일정 사진')+' 크게 보기');}
    figure.querySelector(':scope > .photo-delete')?.remove();
    let actions=figure.querySelector(':scope > .photo-actions');
    if(!actions){actions=document.createElement('span');actions.className='photo-actions';actions.innerHTML='<button class="photo-action" data-icon="up" data-move-photo="-1" type="button" aria-label="사진을 앞으로 이동"></button><button class="photo-action" data-icon="down" data-move-photo="1" type="button" aria-label="사진을 뒤로 이동"></button><button class="photo-action" data-icon="edit" data-edit-photo type="button" aria-label="사진 정보 편집"></button><button class="photo-action delete" data-delete-photo type="button" aria-label="사진 삭제">×</button>';figure.appendChild(actions);decorateButtonIcons(actions);}
  }

function updateScheduleMoveButtons(){$$('main .day:not(.prepday):not(.moneyday)').forEach(panel=>{const rows=Array.from(panel.querySelectorAll(':scope > .timeline-row'));rows.forEach((row,index)=>{const buttons=row.querySelectorAll('[data-move-row]');if(buttons[0])buttons[0].disabled=index===0;if(buttons[1])buttons[1].disabled=index===rows.length-1;});});}

function updateScheduleKindControl(row){
    const select=row.querySelector('.schedule-kind-select'),card=row.querySelector('.card');if(!select||!card)return;
    const mode=scheduleKindMode(row.dataset.scheduleKind),title=row.querySelector('h3')?.textContent||'',chip=row.querySelector('.chip')?.textContent||'',automatic=timetableKind(title,chip),effective=timetableKind(title,chip,mode);
    select.value=mode;select.options[0].textContent='자동 ('+TIMETABLE_KINDS[automatic]+')';
    select.closest('.schedule-kind-control').className='schedule-kind-control tt-kind-'+effective;
    let badge=card.querySelector(':scope > .schedule-kind-badge');
    if(!badge){badge=document.createElement('span');const titleNode=card.querySelector(':scope > h3');if(titleNode)titleNode.before(badge);else card.prepend(badge);}
    badge.className='schedule-kind-badge tt-kind-'+effective;
    badge.textContent=TIMETABLE_KINDS[effective];
  }

function changeScheduleKind(select){
    const row=select.closest('.timeline-row');if(!row)return;
    if(!body.classList.contains('editing')){updateScheduleKindControl(row);return;}
    checkpointPendingHistory();
    const mode=scheduleKindMode(select.value);if(mode==='auto')delete row.dataset.scheduleKind;else row.dataset.scheduleKind=mode;
    updateScheduleKindControl(row);recordHistory();resetInactivityTimer();
  }

function updateEditableEmpty(element){element.dataset.empty=String(!element.textContent.trim());}

function decorateEditablePlaceholders(root){
    [['h3','일정 제목'],['.remark','장소 또는 메모'],['.schedule-note-text','상세 메모'],['.schedule-warning-text','주의사항']].forEach(([selector,label])=>{
      root.querySelectorAll(selector).forEach(element=>{element.dataset.placeholder=label;updateEditableEmpty(element);});
    });
  }

function decorateScheduleRows() {
    const seenRowIds=new Set(),seenPhotoIds=new Set();
    $$('.timeline-row').forEach((row,index)=>{
      if(!row.dataset.rowId||seenRowIds.has(row.dataset.rowId))row.dataset.rowId='row-'+hashText((row.closest('.day')?.className||'')+'-'+index+'-'+row.textContent+'-'+uid());seenRowIds.add(row.dataset.rowId);
      const card=row.querySelector('.card');if(!card)return;
      row.querySelector(':scope > .row-delete')?.remove();
      row.querySelector(':scope > .row-actions')?.remove();
      let rowActions=card.querySelector(':scope > .row-actions');
      if(!rowActions){rowActions=document.createElement('span');rowActions.className='row-actions';rowActions.innerHTML='<button class="row-action" data-icon="up" data-move-row="-1" type="button" aria-label="일정을 위로 이동"></button><button class="row-action" data-icon="down" data-move-row="1" type="button" aria-label="일정을 아래로 이동"></button><button class="row-action delete" data-delete-row type="button" aria-label="일정 삭제">×</button>';card.prepend(rowActions);decorateButtonIcons(rowActions);}
      if(!card.querySelector('.schedule-media-tools')){const tools=document.createElement('div');tools.className='schedule-media-tools';tools.innerHTML='<details class="schedule-more"><summary>더보기 · 분류, 메모, 사진, 지도</summary><div class="schedule-more-body"><button data-media="note" data-icon="note" type="button">상세 메모</button><button data-media="reference" data-icon="link" type="button">참고 링크</button><button data-media="photo" data-icon="photo" type="button">사진 첨부</button><button data-media="map" data-icon="map" type="button">지도 첨부</button><button data-media="warning" data-icon="alert" type="button">주의사항 추가</button></div></details>';card.appendChild(tools);decorateButtonIcons(tools);}
      const mediaTools=card.querySelector('.schedule-media-tools'),moreBody=mediaTools.querySelector('.schedule-more-body')||mediaTools;
      if(!mediaTools.querySelector('.schedule-kind-control')){const label=document.createElement('label');label.className='schedule-kind-control';label.innerHTML='<span>일정 분류</span><i aria-hidden="true"></i><select class="schedule-kind-select" aria-label="일정 분류"><option value="auto">자동</option>'+Object.entries(TIMETABLE_KINDS).map(([value,name])=>'<option value="'+value+'">'+name+'</option>').join('')+'</select>';moreBody.prepend(label);}
      updateScheduleKindControl(row);
      card.querySelectorAll('.schedule-note').forEach(note=>{let text=note.querySelector('.schedule-note-text');if(!text){const value=note.textContent.trim();note.textContent='';text=document.createElement('span');text.className='schedule-note-text';text.textContent=value;note.appendChild(text);}if(!note.querySelector('.note-delete')){const button=document.createElement('button');button.className='note-delete';button.type='button';button.textContent='삭제';note.appendChild(button);}});
      card.querySelectorAll('.schedule-warning').forEach(warning=>{let text=warning.querySelector('.schedule-warning-text');if(!text){const value=warning.textContent.trim();warning.textContent='';text=document.createElement('span');text.className='schedule-warning-text';text.textContent=value;warning.appendChild(text);}if(!warning.querySelector('.warning-delete')){const button=document.createElement('button');button.className='warning-delete';button.type='button';button.textContent='삭제';warning.appendChild(button);}});
      card.querySelectorAll('.tour-costs').forEach(box=>{if(!box.querySelector(':scope > .tour-costs-actions')){const actions=document.createElement('div');actions.className='tour-costs-actions';actions.innerHTML='<button class="tour-costs-convert" data-convert-tour-costs type="button">메모로 변환</button><button class="tour-costs-delete" data-delete-tour-costs type="button">삭제</button>';box.prepend(actions);}});
      card.querySelectorAll('.reference-link-actions').forEach(actions=>{if(!actions.previousElementSibling?.matches('a.reference-link'))actions.remove();});
      card.querySelectorAll('a.reference-link').forEach(link=>{if(!link.nextElementSibling?.classList.contains('reference-link-actions')){const actions=document.createElement('span');actions.className='reference-link-actions';actions.innerHTML='<button class="reference-link-edit" data-edit-reference type="button">수정</button><button class="reference-link-delete" data-delete-reference type="button">삭제</button>';link.after(actions);}});
      decorateEditablePlaceholders(card);
      card.querySelectorAll('.schedule-photo').forEach(figure=>decoratePhotoFigure(figure,seenPhotoIds));
      card.querySelectorAll('.schedule-gallery').forEach(updatePhotoMoveButtons);
      const map=card.querySelector('.schedule-map');if(map){decorateMapLink(map);if(!map.querySelector('.schedule-map-delete')){const button=document.createElement('button');button.className='schedule-map-delete';button.type='button';button.textContent='삭제';map.appendChild(button);}}
    });
    $$('main .day:not(.prepday):not(.moneyday)').forEach(panel=>{
      let addButton=panel.querySelector(':scope > .day-add-row-btn');
      if(!addButton){addButton=document.createElement('button');addButton.className='day-add-row-btn';addButton.type='button';addButton.dataset.icon='plus';addButton.dataset.addDayRow='';addButton.textContent='이 날짜에 일정 추가';panel.appendChild(addButton);decorateButtonIcons(panel);}
      else if(panel.lastElementChild!==addButton)panel.appendChild(addButton);
    });
    updateScheduleMoveButtons();
  }
function bindScheduleControls(){
$('#addTimeBtn').onclick=addTimeRow;
document.addEventListener('keydown',event=>{
  if(event.isComposing||event.repeat||!['Enter',' '].includes(event.key))return;
  if(!event.target.matches('.timeline-row > .time[role="button"]'))return;
  event.preventDefault();
  event.target.click();
});
document.addEventListener('click',event=>{if(isOperationBusy())return;
if(event.target.closest('[data-add-day-row]')&&body.classList.contains('editing')){addTimeRow();return;}
const timeClick=event.target.closest('.timeline-row > .time');
if(timeClick&&body.classList.contains('editing')){
  timeClick.focus({preventScroll:true});
  openScheduleTimeDialog(timeClick.closest('.timeline-row'));
  return;
}
const media=event.target.closest('[data-media]');if(media&&body.classList.contains('editing')){const row=media.closest('.timeline-row');selectActiveScheduleRow(row);if(media.dataset.media==='note')addScheduleNote(row);else if(media.dataset.media==='reference')openReferenceDialog(row);else if(media.dataset.media==='photo')$('#photoInput').click();else if(media.dataset.media==='map')openMapDialog(row);else if(media.dataset.media==='warning')addScheduleWarning(row);return;}
const rowMove=event.target.closest('[data-move-row]');if(rowMove&&!rowMove.disabled){moveScheduleRow(rowMove.closest('.timeline-row'),Number(rowMove.dataset.moveRow));return;}
if(event.target.closest('[data-delete-row]')&&body.classList.contains('editing')){checkpointPendingHistory();event.target.closest('.timeline-row')?.remove();updateScheduleMoveButtons();recordHistory();return;}
if(event.target.classList.contains('warning-delete')&&body.classList.contains('editing')){checkpointPendingHistory();event.target.closest('.schedule-warning')?.remove();recordHistory();resetInactivityTimer();return;}
if(event.target.classList.contains('note-delete')&&body.classList.contains('editing')){checkpointPendingHistory();event.target.closest('.schedule-note')?.remove();recordHistory();resetInactivityTimer();return;}
if(event.target.closest('[data-convert-tour-costs]')&&body.classList.contains('editing')){convertTourCostsToNote(event.target.closest('.tour-costs'));return;}
if(event.target.closest('[data-delete-tour-costs]')&&body.classList.contains('editing')){checkpointPendingHistory();event.target.closest('.tour-costs')?.remove();recordHistory();resetInactivityTimer();return;}
if(event.target.closest('[data-edit-reference]')&&body.classList.contains('editing')){const actions=event.target.closest('.reference-link-actions'),link=actions?.previousElementSibling;if(link?.matches('a.reference-link'))openReferenceDialog(actions.closest('.timeline-row'),link);return;}
if(event.target.closest('[data-delete-reference]')&&body.classList.contains('editing')){const actions=event.target.closest('.reference-link-actions'),link=actions?.previousElementSibling;if(link?.matches('a.reference-link')){checkpointPendingHistory();link.remove();actions.remove();recordHistory();resetInactivityTimer();}return;}
});
$('#scheduleTimeCancel').onclick=closeScheduleTimeDialog;
$('#scheduleTimeSave').onclick=saveScheduleTime;
['referenceLabel','referenceUrl'].forEach(id=>$('#'+id).addEventListener('input',()=>setFieldError(id)));
$('#referenceCancel').onclick=closeReferenceDialog;
$('#referenceSave').onclick=saveReference;
$('#referenceDialog').addEventListener('keydown',event=>{if(event.key==='Enter'&&!event.isComposing&&event.target.matches('input')){event.preventDefault();saveReference();}});
initializeScheduleClocks();
document.addEventListener('change',event=>{if(event.target.matches('.schedule-kind-select'))changeScheduleKind(event.target);});
document.addEventListener('input',event=>{const row=event.target.closest('.timeline-row');if(row&&event.target.closest('h3,.chip'))updateScheduleKindControl(row);});
$('#scheduleTimeDialog').addEventListener('input',updateScheduleTimePreview);
$('#scheduleTimeMode').onchange=updateScheduleTimePreview;
$('#scheduleTimeDialog').addEventListener('keydown',event=>{if(event.key==='Enter'&&!event.isComposing&&event.target.matches('input')){event.preventDefault();saveScheduleTime();}});
}



return Object.freeze({addTimeRow,closeScheduleTimeDialog,openScheduleTimeDialog,closeReferenceDialog,openReferenceDialog,saveReference,scheduleTimeFormValue,renderScheduleClock,setScheduleClock,changeScheduleClock,undoScheduleClock,initializeScheduleClocks,updateScheduleTimePreview,saveScheduleTime,addScheduleWarning,addScheduleNote,convertTourCostsToNote,moveScheduleRow,decorateDates,decorateMapLink,updatePhotoMoveButtons,decoratePhotoFigure,updateScheduleMoveButtons,updateScheduleKindControl,changeScheduleKind,updateEditableEmpty,decorateEditablePlaceholders,decorateScheduleRows,bindScheduleControls});
}
const SCHEDULE_FIELD_LABELS = [
  ['main > .day:not(.prepday):not(.moneyday) .day-head > p','하루 요약'],
  ['.timeline-row .card > h3','일정 제목'],
  ['.timeline-row .card > .remark','장소 또는 메모'],
  ['.timeline-row .schedule-note-text','상세 메모'],
  ['.timeline-row .schedule-warning-text','주의사항'],
];
const SCHEDULE_FIELD_SELECTOR = SCHEDULE_FIELD_LABELS.map(([selector])=>selector).join(',');

function setScheduleFieldEditing(field,on){
  field.contentEditable=on?'true':'false';
  if(on){
    field.setAttribute('role','textbox');
    field.setAttribute('aria-label',SCHEDULE_FIELD_LABELS.find(([selector])=>field.matches(selector))[1]);
    field.setAttribute('aria-multiline','true');
  }else{
    for(const attribute of ['role','aria-label','aria-multiline'])field.removeAttribute(attribute);
  }
}

function setScheduleTimeEditing(cell,on){
  if(on){
    cell.tabIndex=0;
    cell.setAttribute('role','button');
    cell.setAttribute('aria-haspopup','dialog');
    cell.setAttribute('aria-label',(cell.textContent.trim()||'미정')+' 시간 수정');
  }else{
    for(const attribute of ['tabindex','role','aria-haspopup','aria-label'])cell.removeAttribute(attribute);
  }
}

function stripScheduleFieldEditing(root){
  // Snapshots have no main ancestor. Only editor roles are transient.
  root.querySelectorAll('[contenteditable][role="textbox"]').forEach(field=>setScheduleFieldEditing(field,false));
  root.querySelectorAll('.timeline-row > .time[role="button"]').forEach(cell=>setScheduleTimeEditing(cell,false));
}
