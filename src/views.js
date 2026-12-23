// Shared by the app and single-file exports. No session, storage or document startup.
const tripViews = (() => {
  'use strict';

// @include app/timetable-core.js
// @include app/timetable.js
// @include app/trip-clock.js
// @include app/navigation.js
// @include app/dialogs.js
// @include app/checklist-view.js

  const TIMETABLE_KINDS={activity:'관광',food:'식사',transit:'이동',stay:'숙소·휴식',other:'기타'};

  function configDatePartsFor(locale){
    const formatter=new Intl.DateTimeFormat(locale||'ko-KR',{timeZone:'UTC',month:'numeric',day:'numeric',weekday:'long'});
    return date=>Object.fromEntries(formatter.formatToParts(new Date(date+'T12:00:00Z'))
      .filter(part=>part.type!=='literal').map(part=>[part.type,part.value]));
  }

  function createTripControls({$, $$, body, CONFIG, TRIP_DAYS, PREVIEW_NOW=NaN, VISITOR_TIME_ZONE,
      configDateParts, escapeHtml, dialogs, core, stripTransient, refreshChecklistDeadlines,
      iconSvg, isOperationBusy=()=>false, onLeaveScheduleEditing}){
    const {home,destination,differenceLabel,homeReferenceLabel}=CONFIG.clocks;
    const zoneOptions={
      HOME_TIME_ZONE:home.timeZone,DESTINATION_TIME_ZONE:destination.timeZone,
      HOME_REFERENCE_LABEL:homeReferenceLabel||home.label||'HOME',
      DESTINATION_REFERENCE_LABEL:differenceLabel||destination.label||'DESTINATION'
    };
    const navigationController=createNavigationController({
      $, $$, body, iconSvg, isOperationBusy, onLeaveScheduleEditing,
      isTimetableActive:()=>timetableController.isTimetableActive(),
      syncScheduleView:()=>timetableController.syncScheduleView()
    });
    const clocksController=createClocksController({
      $, CONFIG, TRIP_DAYS, PREVIEW_NOW, VISITOR_TIME_ZONE, ...zoneOptions, configEscape:escapeHtml,
      TRIP_START:Date.parse(CONFIG.tripStart), TRIP_END:Date.parse(CONFIG.tripEnd),
      TRIP_FIRST_DATE:TRIP_DAYS[0].date, TRIP_LAST_DATE:TRIP_DAYS.at(-1).date,
      rememberScheduleDay:navigationController.rememberScheduleDay,
      onProgressTick:()=>{refreshChecklistDeadlines();timetableController.refreshTimetableClock();}
    });
    const timetableController=createTimetableController({
      $, $$, body, TRIP_DAYS, PREVIEW_NOW, TIMETABLE_KINDS, configDateParts, escapeHtml, stripTransient,
      ...zoneOptions, ...core, showDialog:dialogs.showDialog, closeDialog:dialogs.closeDialog,
      zonedDateKey:clocksController.zonedDateKey, zonedParts:clocksController.zonedParts,
      syncDaySelection:id=>{
        navigationController.rememberScheduleDay(id);
        navigationController.syncSelectedPanel();
        navigationController.revealSelectedTab('auto');
      }
    });
    return {navigationController,clocksController,timetableController};
  }

  function bindPhotoViewer({$,body,showDialog,closeDialog,isOperationBusy=()=>false}){
    const viewer=$('#photoViewer');
    $('#photoViewerClose').onclick=()=>closeDialog(viewer);
    viewer.addEventListener('click',event=>{if(event.target===viewer)closeDialog(viewer);});
    document.addEventListener('click',event=>{
      const photo=event.target.closest('.schedule-photo:not(.map-capture) img');
      if(!photo||isOperationBusy()||body.classList.contains('editing'))return;
      photo.focus({preventScroll:true});
      $('#photoViewerImage').src=photo.dataset.fullUrl||photo.src;
      $('#photoViewerImage').alt=photo.alt||'일정 사진';
      showDialog(viewer);
    });
    document.addEventListener('keydown',event=>{
      const photo=event.target.closest?.('.schedule-photo img[role="button"]');
      if(photo&&!body.classList.contains('editing')&&(event.key==='Enter'||event.key===' ')){
        event.preventDefault();photo.click();
      }
    });
  }

  function restoreExportView(navigation,timetable,checklist){
    const root=document.documentElement;
    if(!root.dataset.exportView)return;
    let view;
    try{view=JSON.parse(root.dataset.exportView);}catch{return;}
    const radios=Array.from(document.querySelectorAll('body > .day-radio'));
    const selected=radios.find(radio=>radio.id===view?.panel);
    if(!selected)return;
    const day=radios.find(radio=>radio.id===view.day&&/^d\d+$/.test(radio.id));
    if(day)navigation.rememberScheduleDay(day.id);
    selected.checked=true;
    checklist.restoreChecklistView(view);
    timetable.restoreTimetable(view,day?Number(day.id.slice(1))-1:0);
    navigation.updateContextControls();
    navigation.revealSelectedTab('auto');
  }

  function openReader(settings){
    const $=selector=>document.querySelector(selector), $$=selector=>Array.from(document.querySelectorAll(selector));
    const body=document.body, CONFIG=JSON.parse(settings.textContent);
    const escapeHtml=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
    const dialogs=createDialogs({$, $$, body, hideBackground:true});
    const checklist=createChecklistView({$, HOME_TIME_ZONE:CONFIG.clocks.home.timeZone, escapeHtml});
    const {navigationController:nav,timetableController:table,clocksController:clocks}=createTripControls({
      $, $$, body, CONFIG, TRIP_DAYS:CONFIG.days, VISITOR_TIME_ZONE:Intl.DateTimeFormat().resolvedOptions().timeZone,
      configDateParts:configDatePartsFor(CONFIG.locale), escapeHtml, dialogs, core:createTimetableCore(),
      stripTransient:card=>card.querySelector('.schedule-kind-badge')?.remove(),
      refreshChecklistDeadlines:checklist.refreshChecklistDeadlines
    });
    $('#readerPrint').onclick=()=>window.print();
    dialogs.initializeDialogAccessibility();
    bindPhotoViewer({$,body,showDialog:dialogs.showDialog,closeDialog:dialogs.closeDialog});
    nav.bindNavigationControls();
    table.initializeTimetable();
    checklist.bindChecklistView();
    clocks.selectInitialTab();
    nav.updateContextControls();
    restoreExportView(nav,table,checklist);
    clocks.updateTripProgress();
    clocks.updateWorldClocks();
    clocks.startTripClocks();
    body.classList.add('reader-ready');
    nav.observeStickyBars();
    nav.revealSelectedTab('auto');
  }

  const settings=document.getElementById('readerSettings');
  if(settings&&document.documentElement.dataset.artifactType==='readonly')openReader(settings);
  return {createTimetableCore,createDialogs,createChecklistView,createTripControls,bindPhotoViewer,
    restoreExportView,configDatePartsFor,TIMETABLE_KINDS};
})();
