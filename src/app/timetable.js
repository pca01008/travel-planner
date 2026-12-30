function createTimetableController({$,$$,DESTINATION_REFERENCE_LABEL,DESTINATION_TIME_ZONE,PREVIEW_NOW,TIMETABLE_KINDS,TRIP_DAYS,body,closeDialog=dialog=>{if(dialog)dialog.hidden=true;},configDateParts,escapeHtml,layoutTimetableEvents,normalizeScheduleZone,parseTimetableTime,showDialog,stripTransient,syncDaySelection=()=>{},timetableKind,timetableWindow,zonedDateKey,zonedParts}) {
const narrowTimetableQuery = window.matchMedia('(max-width:620px)');
let timetableActive = false;
let timetableStart = 0;
let explicitTimetableRange = null;
let timetableRange = narrowTimetableQuery.matches ? '1' : 'all';
let timetableDays = [],clockLayout=null;
let timetableOverviewResizeFrame = 0;
let timetableDayScrollTop = 0;
let syncingDayRadio = false;
  function defaultTimetableRange(){return narrowTimetableQuery.matches?'1':'all';}
  function syncResponsiveRange(){
    if(explicitTimetableRange!==null)return false;
    const next=defaultTimetableRange();
    if(next===timetableRange)return false;
    timetableRange=next;
    return true;
  }

  function timetableClock(minutes){return String(Math.floor(minutes/60)).padStart(2,'0')+':'+String(minutes%60).padStart(2,'0');}
  function timetableDate(index){const parts=configDateParts(TRIP_DAYS[index].date);return parts.month+'/'+parts.day;}
  const zoneFormatter=new Intl.DateTimeFormat('en-US',{timeZone:DESTINATION_TIME_ZONE,timeZoneName:'short'});
  function timetableZoneName(date){return zoneFormatter.formatToParts(new Date(date+'T12:00:00Z')).find(part=>part.type==='timeZoneName')?.value||DESTINATION_TIME_ZONE;}
  function destinationNowInfo(){
    const now=Number.isFinite(PREVIEW_NOW)?new Date(PREVIEW_NOW):new Date();
    const dateKey=typeof zonedDateKey==='function'?zonedDateKey(now,DESTINATION_TIME_ZONE):'';
    const parts=typeof zonedParts==='function'?zonedParts(now,DESTINATION_TIME_ZONE):null;
    const minutes=parts?Number(parts.hour)*60+Number(parts.minute):-1;
    const clock=parts?String(parts.hour).padStart(2,'0')+':'+String(parts.minute).padStart(2,'0'):'';
    return {dateKey,minutes,clock};
  }
  function readScheduleTime(row) {
    const timeNode=row?.querySelector('.time')?.cloneNode(true),smallZone=timeNode?.querySelector('small')?.textContent.trim()||'';
    timeNode?.querySelectorAll('small').forEach(node=>node.remove());
    let time=timeNode?.textContent.replace(/\s+/g,' ').trim()||'미정',zone=smallZone;
    const suffix=time.match(/\s*(KST|JST|WITA|WIB|WIT|PST|PDT|MST|MDT|EST|EDT|UTC|GMT(?:[+-]\d{1,2}(?::\d{2})?)?)$/i);
    if(suffix){zone=zone||suffix[1].toUpperCase();time=time.slice(0,suffix.index).trim();}
    return {time,zone};
  }
  function readTimetableDays() {
    const days=TRIP_DAYS.map((day,dayIndex)=>{
      const panel=$('main .day'+(dayIndex+1)),zoneName=timetableZoneName(day.date);
      const events=Array.from(panel?.querySelectorAll('.timeline-row')||[]).map((row,rowIndex)=>{
        const {time,zone}=readScheduleTime(row);
        const title=row.querySelector('h3')?.textContent.trim()||'제목 없음',parsed=parseTimetableTime(time),foreign=Boolean(normalizeScheduleZone(zone,[DESTINATION_TIME_ZONE,zoneName]));
        return {key:dayIndex+':'+rowIndex,sourceDay:dayIndex,row,title,time,zone,foreign,kind:timetableKind(title,row.querySelector('.chip')?.textContent||'',row.dataset.scheduleKind),start:parsed?.start??null,end:parsed?.end??null,loose:!parsed||foreign,continuation:false};
      });
      return {index:dayIndex,date:day.date,subtitle:panel?.querySelector('.day-head p')?.textContent.trim()||'',events,timed:[],loose:events.filter(event=>event.loose)};
    });
    days.forEach(day=>day.events.filter(event=>!event.loose).forEach(event=>{
      day.timed.push({...event,end:event.end===null?null:Math.min(1440,event.end)});
      if(event.end>1440){const nextDate=new Date(Date.parse(day.date+'T00:00:00Z')+86400000).toISOString().slice(0,10),next=days.find(item=>item.date===nextDate);if(next)next.timed.push({...event,start:0,end:event.end-1440,continuation:true});}
    }));
    return days;
  }
  function timetableEventButton(event,{position='',compact=false,overview=false}={}) {
    const kind=TIMETABLE_KINDS[event.kind],timing=(event.continuation?'전날부터 · ':'')+event.time+(event.zone?' '+event.zone:''),note=event.foreign?'다른 시간대':event.start===null?'시간 미정·종일':event.end===null?'종료 미정':event.conflict?'시간 겹침':'';
    const label=timetableDate(event.sourceDay)+' · '+timing+' · '+event.title+' · '+kind+(note?' · '+note:'');
    return '<button type="button" class="tt-event tt-kind-'+event.kind+(event.end===null&&!event.loose?' tt-point':'')+(compact?' tt-short':'')+(overview?' tt-overview-event':'')+'" data-tt-event="'+event.key+'" aria-haspopup="dialog" aria-label="'+escapeHtml(label)+'" title="'+escapeHtml(label)+'"'+(position?' style="'+position+'"':'')+'><small>'+escapeHtml(timing)+'</small><strong>'+escapeHtml(event.title)+'</strong>'+(!compact&&note?'<span class="tt-event-note">'+escapeHtml(note)+'</span>':'')+'</button>';
  }
  function refreshTimetableClock(){
    if(!timetableActive||!clockLayout)return;
    const {grid,overview,days,startHour,pixelsPerHour}=clockLayout,now=destinationNowInfo();
    const headers=grid.querySelectorAll(overview?'.tt-overview-day':'.tt-day-header');
    const columns=grid.querySelectorAll(overview?'.tt-overview-column':'.tt-day-column');
    const today=days.findIndex(day=>day.date===now.dateKey);
    columns.forEach((column,i)=>{
      headers[i].classList.toggle('is-today',i===today);
      column.classList.toggle('is-today',i===today);
    });
    let line=grid.querySelector('.tt-now-line');
    if(today<0||now.minutes<startHour*60||now.minutes>=1440){line?.remove();return;}
    if(!line){
      line=document.createElement('div');
      line.className=overview?'tt-now-line tt-now-overview':'tt-now-line';
      if(overview)line.setAttribute('aria-hidden','true');
      else line.append(document.createElement('span'));
    }
    if(line.parentElement!==columns[today])columns[today].prepend(line);
    line.style.top=(now.minutes-startHour*60)/60*pixelsPerHour+'px';
    if(!overview){
      line.setAttribute('aria-label','현지 현재 시각 '+now.clock);
      line.firstElementChild.textContent='현재 '+now.clock;
    }
  }
  function dayCount(day){
    const carry=day.timed.filter(event=>event.continuation).length;
    return [day.events.length||!carry?day.events.length+'개 일정':'',carry?'전날부터 '+carry+'개':''].filter(Boolean).join(' · ');
  }
  function renderTimetableOverview(days,startHour,fittedHeight=null) {
    const narrow=window.matchMedia('(max-width:800px)').matches,height=narrow?(24-startHour)*48:fittedHeight??Math.round(Math.max(180,Math.min(420,window.innerHeight*.45))),minutes=(24-startHour)*60,pixelsPerHour=height/(24-startHour),minHeight=narrow?44:20;
    const dayLabel=day=>timetableDate(day.index)+' · DAY '+(day.index+1)+' · '+dayCount(day)+' · 1일 보기 열기';
    let content='<div class="tt-overview-corner">날짜</div>'+days.map(day=>{
      const parts=configDateParts(day.date);
      return '<button type="button" class="tt-overview-day" data-tt-open-day="'+day.index+'" aria-label="'+escapeHtml(dayLabel(day))+'" title="'+escapeHtml(day.subtitle+' · '+dayLabel(day))+'"><strong>'+escapeHtml(timetableDate(day.index))+'</strong><small>'+escapeHtml(parts.weekday.slice(0,1))+' · D'+(day.index+1)+'</small><p>'+escapeHtml(day.subtitle)+'</p></button>';
    }).join('');
    content+='<div class="tt-overview-corner">별도</div>'+days.map(day=>{
      if(!day.loose.length)return '<div class="tt-overview-loose-empty" aria-label="'+escapeHtml(timetableDate(day.index)+' 별도 일정 없음')+'"></div>';
      const label=timetableDate(day.index)+' 시간 미정·종일·다른 시간대 '+day.loose.length+'개 · 1일 보기 열기';
      const items=day.loose.slice(0,2).map(event=>'<span class="tt-overview-loose-item tt-kind-'+event.kind+'" title="'+escapeHtml(event.time+' '+event.zone+' · '+event.title)+'">'+escapeHtml(event.time+(event.zone?' '+event.zone:'')+' · '+event.title)+'</span>').join('')+(day.loose.length>2?'<span class="tt-overview-loose-more">+'+(day.loose.length-2)+'개 더 보기</span>':'');
      return '<button type="button" class="tt-overview-loose" data-tt-open-day="'+day.index+'" aria-label="'+escapeHtml(label)+'">'+items+'</button>';
    }).join('');
    const hours=[];for(let hour=startHour;hour<=24;hour++)if(hour===startHour||hour===24||(hour%2===0&&hour-startHour>=2))hours.push(hour);
    const axis=hours.map(hour=>'<span style="top:'+((hour-startHour)*60/minutes*height)+'px">'+String(hour).padStart(2,'0')+'</span>').join('');
    const lines=hours.map(hour=>'<i class="tt-overview-line" aria-hidden="true" style="top:'+((hour-startHour)*60/minutes*height)+'px"></i>').join('');
    content+='<div class="tt-overview-axis" aria-hidden="true">'+axis+'</div>'+days.map(day=>{
      const events=layoutTimetableEvents(day.timed,{pixelsPerHour,minHeight}).map(event=>{
        const top=(event.start-startHour*60)/minutes*height,blockHeight=Math.max(minHeight,((event.end??event.start)-event.start)/60*pixelsPerHour-2);
        const position='top:'+top+'px;height:'+blockHeight+'px;left:calc('+event.lane/event.lanes*100+'% + 2px);width:calc('+100/event.lanes+'% - 4px)';
        return timetableEventButton(event,{position,compact:true,overview:true});
      }).join('');
      const empty=events?'':'<span class="tt-overview-empty">'+(day.loose.length?'상단 일정<br>확인':'일정 없음')+'</span>';
      return '<div class="tt-overview-column" role="group" aria-label="'+escapeHtml(timetableDate(day.index)+' 시간 일정 요약')+'">'+lines+events+empty+'</div>';
    }).join('');
    content+='<div class="tt-overview-corner">일정</div>'+days.map(day=>'<div class="tt-overview-count"><b>'+dayCount(day)+'</b><span>시간 '+day.timed.length+' · 별도 '+day.loose.length+'</span></div>').join('');
    const grid=$('#timetableOverviewGrid');grid.style.setProperty('--tt-days',String(days.length));grid.style.setProperty('--tt-overview-height',height+'px');grid.innerHTML=content;
    clockLayout={grid,overview:true,days,startHour,pixelsPerHour};refreshTimetableClock();
    $('#timetableOverviewHelp').textContent='점선: 종료 시간 미정';
    if(!narrow&&fittedHeight===null){const fixedHeight=$('#timetableView').getBoundingClientRect().height-height,available=window.innerHeight-$('.tabs').getBoundingClientRect().height-24,target=Math.floor(Math.max(180,Math.min(420,available-fixedHeight)));if(target!==height)renderTimetableOverview(days,startHour,target);}
  }
  function renderTimetable({resetScroll=false}={}) {
    if(!timetableActive)return;
    const scroller=$('#timetableScroll');if(!scroller.hidden)timetableDayScrollTop=scroller.scrollTop;
    timetableDays=readTimetableDays();
    const range=timetableWindow(timetableDays.length,timetableStart,timetableRange);if(timetableRange!=='all')timetableStart=range.start;
    const days=timetableDays.slice(range.start,range.end),timed=days.flatMap(day=>day.timed),startHour=Math.min(6,...timed.map(event=>Math.floor(event.start/60))),endHour=24,hourHeight=64,height=(endHour-startHour)*hourHeight;
    $('#timetableZone').textContent=DESTINATION_REFERENCE_LABEL+' 현지 시간 · 보기 전용';
    $('#timetableStart').innerHTML=timetableDays.map(day=>'<option value="'+day.index+'"'+(day.index===timetableStart?' selected':'')+'>'+escapeHtml(timetableDate(day.index)+' · DAY '+(day.index+1))+'</option>').join('');
    $('#timetableView .tt-nav').hidden=timetableRange==='all';$('#timetableStart').disabled=timetableRange==='all';$('#timetablePrev').disabled=range.start===0;$('#timetableNext').disabled=range.end>=timetableDays.length;
    $$('#timetableView [data-tt-range]').forEach(button=>button.setAttribute('aria-pressed',String(button.dataset.ttRange===timetableRange)));
    const eventCount=days.reduce((sum,day)=>sum+day.events.length,0),looseCount=days.reduce((sum,day)=>sum+day.loose.length,0);
    $('#timetableSummary').textContent=timetableDate(range.start)+' ~ '+timetableDate(range.end-1)+' · '+(timetableRange==='all'?eventCount+'개 일정':dayCount(days[0]))+(looseCount?' · 상단 별도 표시 '+looseCount+'개':'');
    const overview=timetableRange==='all';
    $('#timetableOverview').hidden=!overview;scroller.hidden=overview;$('#timetableHelp').hidden=overview;
    if(overview){renderTimetableOverview(days,startHour);return;}
    let content='<div class="tt-corner">시간</div>'+days.map(day=>{return '<div class="tt-day-header"><strong>'+escapeHtml(timetableDate(day.index))+' <small>'+escapeHtml(configDateParts(day.date).weekday.slice(0,1))+' · D'+(day.index+1)+'</small></strong><p>'+escapeHtml(day.subtitle)+'</p></div>';}).join('');
    content+='<div class="tt-loose-label">시간<br>미정<br>·<br>별도</div>'+days.map(day=>'<div class="tt-loose">'+(day.loose.length?'<details open><summary>미정·종일·다른 시간대 '+day.loose.length+'개</summary><div class="tt-loose-list">'+day.loose.map(event=>timetableEventButton(event)).join('')+'</div></details>':'<p>별도 일정 없음</p>')+'</div>').join('');
    let axis='';for(let hour=startHour;hour<=endHour;hour++)axis+='<span style="top:'+((hour-startHour)*hourHeight)+'px">'+timetableClock(hour*60)+'</span>';
    content+='<div class="tt-axis" style="height:'+(height+58)+'px" aria-hidden="true">'+axis+'</div>'+days.map(day=>{
      const events=layoutTimetableEvents(day.timed).map(event=>{
        const top=(event.start-startHour*60)/60*hourHeight,blockHeight=Math.max(56,((event.end??event.start)-event.start)/60*hourHeight-3);
        const position='top:'+top+'px;height:'+blockHeight+'px;left:calc('+event.lane/event.lanes*100+'% + 4px);width:calc('+100/event.lanes+'% - 8px)';
        return timetableEventButton(event,{position,compact:blockHeight<82});
      }).join('');
      return '<div class="tt-day-column" role="group" aria-label="'+escapeHtml(timetableDate(day.index)+' 시간 일정')+'" style="height:'+(height+58)+'px">'+(events||'<span class="tt-empty-day">'+(day.loose.length?'시간 지정 일정 없음<br>상단 일정을 확인하세요.':'등록된 일정 없음')+'</span>')+'</div>';
    }).join('');
    content+='<div class="tt-footer-label">하루<br>요약</div>'+days.map(day=>{
      const stays=day.events.filter(event=>/체크인|숙박/.test(event.title)),moves=[...day.timed,...day.loose].filter(event=>event.kind==='transit'),known=moves.filter(event=>event.start!==null&&event.end!==null),minutes=known.reduce((sum,event)=>sum+event.end-event.start,0),hours=Math.floor(minutes/60),remainder=minutes%60;
      const movement=moves.length?'이동 '+moves.length+'건 · '+(known.length===moves.length?(hours?hours+'시간 ':'')+(remainder?remainder+'분':''):known.length?'입력된 구간 '+minutes+'분 · 나머지 미정':'소요시간 미정'):'등록된 이동 없음';
      return '<div class="tt-day-footer">'+(stays.length?'체크인·숙박<b>'+stays.map(event=>escapeHtml(event.title)).join('<br>')+'</b>':'체크인·숙박 기록 없음')+'<span>'+escapeHtml(movement)+'</span></div>';
    }).join('');
    $('#timetableGrid').style.setProperty('--tt-days',String(days.length));$('#timetableGrid').innerHTML=content;
    clockLayout={grid:$('#timetableGrid'),overview:false,days,startHour,pixelsPerHour:hourHeight};refreshTimetableClock();
    scroller.scrollTop=resetScroll?0:timetableDayScrollTop;
  }
  function restoreTimetable({timetable,range},dayIndex) {
    if(Number.isInteger(dayIndex)&&dayIndex>=0&&dayIndex<TRIP_DAYS.length)timetableStart=dayIndex;
    explicitTimetableRange=range==='all'||range==='1'?range:null;
    timetableRange=explicitTimetableRange||defaultTimetableRange();
    setScheduleView(timetable===true?'timetable':'list');
  }
  function setScheduleView(mode) {
    timetableActive=mode==='timetable'&&!body.classList.contains('editing');
    if(timetableActive){
      syncResponsiveRange();
      const selected=$('.day-radio:checked')?.id||'';if(/^d\d+$/.test(selected))timetableStart=Number(selected.slice(1))-1;
    }
    syncScheduleView();
  }
  function syncScheduleView() {
    if(body.classList.contains('editing'))timetableActive=false;
    const schedule=/^d\d+$/.test($('.day-radio:checked')?.id||''),showTimetable=schedule&&timetableActive;
    body.classList.toggle('timetable-active',showTimetable);$('main').hidden=showTimetable;$('#timetableView').hidden=!showTimetable;
    $('.tabs').hidden=!schedule;$('#scheduleViewSwitch').hidden=!schedule;
    $('#listViewBtn').setAttribute('aria-pressed',String(!timetableActive));$('#timetableViewBtn').setAttribute('aria-pressed',String(timetableActive));$('#timetableViewBtn').disabled=body.classList.contains('editing');
    $('#scheduleViewHint').hidden=!body.classList.contains('editing');
    $('#scheduleViewHint').textContent=body.classList.contains('editing')?'편집 완료 후 시간표 보기':'';
    renderTimetable();
  }
  function openTimetableDetail(key) {
    const event=timetableDays.flatMap(day=>day.events).find(item=>item.key===key);if(!event)return;
    const card=event.row.querySelector('.card')?.cloneNode(true);if(!card)return;
    stripTransient(card);card.querySelector('h3')?.remove();card.querySelectorAll('[id]').forEach(node=>node.removeAttribute('id'));
    $('#timetableDetailTitle').textContent=event.title;
    $('#timetableDetailMeta').textContent=timetableDate(event.sourceDay)+' · DAY '+(event.sourceDay+1)+' · '+TIMETABLE_KINDS[event.kind];
    $('#timetableDetailTiming').textContent=event.time+' · '+(event.zone||timetableZoneName(TRIP_DAYS[event.sourceDay].date))+(event.end===null&&event.start!==null?' · 종료 시각 미정':'')+(event.end>1440?' · 다음 날까지':'')+(event.foreign?' · 시간축과 다른 시간대로, 입력된 원래 시각입니다.':'');
    $('#timetableDetailContent').replaceChildren(card);showDialog($('#timetableDetail'));
  }
  function syncSelectedDay(dayIndex){
    const clamped=Math.max(0,Math.min(TRIP_DAYS.length-1,dayIndex));
    const id='d'+(clamped+1),radio=document.getElementById(id);
    if(!radio||radio.checked)return;
    syncingDayRadio=true;
    try{radio.checked=true;syncDaySelection(id);}
    finally{syncingDayRadio=false;}
  }
  let listenerController=null;
  function initializeTimetable() {
    if(listenerController)return;listenerController=new AbortController();
    syncResponsiveRange();
    $('#listViewBtn').onclick=()=>setScheduleView('list');$('#timetableViewBtn').onclick=()=>setScheduleView('timetable');
    $('#timetableView').addEventListener('click',event=>{
      const day=event.target.closest('[data-tt-open-day]');if(day){timetableStart=Number(day.dataset.ttOpenDay);explicitTimetableRange='1';timetableRange='1';syncSelectedDay(timetableStart);renderTimetable({resetScroll:true});$('#timetableStart').focus({preventScroll:true});return;}
      const range=event.target.closest('[data-tt-range]');if(range){explicitTimetableRange=range.dataset.ttRange;timetableRange=explicitTimetableRange;renderTimetable({resetScroll:true});return;}
      const item=event.target.closest('[data-tt-event]');if(item)openTimetableDetail(item.dataset.ttEvent);
    },{signal:listenerController.signal});
    $('#timetablePrev').onclick=()=>{timetableStart=Math.max(0,timetableStart-1);syncSelectedDay(timetableStart);renderTimetable({resetScroll:true});};
    $('#timetableNext').onclick=()=>{timetableStart=Math.min(TRIP_DAYS.length-1,timetableStart+1);syncSelectedDay(timetableStart);renderTimetable({resetScroll:true});};
    $('#timetableStart').onchange=event=>{timetableStart=Number(event.target.value);syncSelectedDay(timetableStart);renderTimetable({resetScroll:true});};
    $('#timetableDetailClose').onclick=()=>{closeDialog($('#timetableDetail'));};
    // Files print all days via CSS. Leave focus, scroll, and the live timetable untouched.
    if(!document.documentElement.dataset.artifactType){
      window.addEventListener('beforeprint',()=>{$('main').hidden=false;},{signal:listenerController.signal});
      window.addEventListener('afterprint',syncScheduleView,{signal:listenerController.signal});
    }else{
      // Hiding the toolbar for print can move focus to the document body.
      let beforePrint;
      window.addEventListener('beforeprint',()=>{
        beforePrint={focus:document.activeElement,top:window.scrollY,left:window.scrollX};
      },{signal:listenerController.signal});
      window.addEventListener('afterprint',()=>{
        if(!beforePrint)return;
        const {focus,top,left}=beforePrint;
        beforePrint=null;
        if(focus?.isConnected)focus.focus({preventScroll:true});
        window.scrollTo({top,left,behavior:'instant'});
      },{signal:listenerController.signal});
    }
    const onViewportResize=()=>{
      const changed=syncResponsiveRange();
      if(!timetableActive)return;
      if(changed||timetableRange==='all'){
        cancelAnimationFrame(timetableOverviewResizeFrame);
        timetableOverviewResizeFrame=requestAnimationFrame(()=>renderTimetable({resetScroll:changed}));
      }
    };
    narrowTimetableQuery.addEventListener('change',onViewportResize,{signal:listenerController.signal});
    window.addEventListener('resize',onViewportResize,{signal:listenerController.signal});
    document.addEventListener('change',event=>{if(syncingDayRadio||!event.target.matches('.day-radio')||!timetableActive)return;if(/^d\d+$/.test(event.target.id)){timetableStart=Number(event.target.id.slice(1))-1;if(timetableRange==='all'){explicitTimetableRange='1';timetableRange='1';}renderTimetable({resetScroll:true});}},{signal:listenerController.signal});
  }

function isTimetableActive(){return timetableActive;}

function disposeTimetable(){listenerController?.abort();cancelAnimationFrame(timetableOverviewResizeFrame);}
return Object.freeze({explicitRange:()=>explicitTimetableRange,restoreTimetable,refreshTimetableClock,disposeTimetable,timetableClock,timetableDate,timetableZoneName,readScheduleTime,readTimetableDays,timetableEventButton,renderTimetableOverview,renderTimetable,setScheduleView,syncScheduleView,openTimetableDetail,initializeTimetable,isTimetableActive});
}
