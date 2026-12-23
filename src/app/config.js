  const CONFIG = window.TRIP_CONFIG;
  if(!CONFIG)throw new Error('trip-config.js를 불러오지 못했습니다.');
  if(![6,7].includes(Number(CONFIG.schemaVersion)))throw new Error('지원하는 설정 schemaVersion은 6 또는 7입니다.');
  if(!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(CONFIG.tripId||''))throw new Error('tripId는 영문 소문자, 숫자, 하이픈만 사용할 수 있습니다.');
  if(!Array.isArray(CONFIG.days)||!CONFIG.days.length)throw new Error('trip-config.js의 days 배열이 비어 있습니다.');
  if(new Set(CONFIG.days.map(day=>day.date)).size!==CONFIG.days.length||CONFIG.days.some(day=>!/^\d{4}-\d{2}-\d{2}$/.test(day.date||'')))throw new Error('여행 날짜는 중복되지 않는 YYYY-MM-DD 형식이어야 합니다.');
  if(CONFIG.days.some((day,index)=>index>0&&day.date<=CONFIG.days[index-1].date))throw new Error('여행 날짜는 과거에서 미래 순서로 입력해야 합니다.');
  if(!Number.isFinite(Date.parse(CONFIG.tripStart))||!Number.isFinite(Date.parse(CONFIG.tripEnd))||Date.parse(CONFIG.tripStart)>=Date.parse(CONFIG.tripEnd))throw new Error('tripStart와 tripEnd를 올바른 ISO 날짜·시간으로 입력해야 합니다.');
  if(!Array.isArray(CONFIG.ledger?.categories)||!CONFIG.ledger.categories.some(item=>item.id==='misc')||!CONFIG.ledger.categories.some(item=>item.id==='deleted'))throw new Error('가계부 categories에는 misc와 deleted 항목이 필요합니다.');
  if(!Number.isFinite(Number(CONFIG.ledger?.defaultExchangeRate))||Number(CONFIG.ledger.defaultExchangeRate)<=0)throw new Error('가계부 defaultExchangeRate는 0보다 큰 숫자여야 합니다.');
  if(!Number.isFinite(Number(CONFIG.ledger?.defaultBudgetKrw??0))||Number(CONFIG.ledger.defaultBudgetKrw??0)<0)throw new Error('가계부 defaultBudgetKrw는 0 이상의 숫자여야 합니다.');
  if(new Set(CONFIG.ledger.categories.map(item=>item.id)).size!==CONFIG.ledger.categories.length||CONFIG.ledger.categories.some(item=>!item.id))throw new Error('가계부 카테고리 id는 비어 있지 않고 서로 달라야 합니다.');
  function isValidHttpsUrl(value){const text=String(value??'');try{const url=new URL(text);return /^https:\/\//i.test(text)&&!/\s/.test(text)&&url.protocol==='https:'&&Boolean(url.hostname);}catch(_){return false;}}
  const CONFIG_EVENTS=CONFIG.days.flatMap(day=>day.events||[]);
  if(CONFIG_EVENTS.some(event=>Object.hasOwn(event,'extraHtml')))throw new Error('일정에는 extraHtml 대신 reference 또는 tourCosts를 사용해야 합니다.');
  if(CONFIG_EVENTS.some(event=>event.map&&!isValidHttpsUrl(event.map.url||'')))throw new Error('일정 지도 링크는 HTTPS 주소여야 합니다.');
  if(CONFIG_EVENTS.some(event=>event.reference&&!isValidHttpsUrl(event.reference.url||'')))throw new Error('일정 참고 링크는 HTTPS 주소여야 합니다.');
  if(CONFIG_EVENTS.some(event=>event.tourCosts&&(!Array.isArray(event.tourCosts.items)||event.tourCosts.items.some(item=>!String(item?.label||'').trim()||!String(item?.amount||'').trim()))))throw new Error('tourCosts에는 label과 amount가 있는 items 배열이 필요합니다.');
  const configuredTimeZones=[CONFIG.clocks?.home?.timeZone,CONFIG.clocks?.destination?.timeZone];
  if(configuredTimeZones.some(zone=>{if(typeof zone!=='string'||!zone.trim())return true;try{new Intl.DateTimeFormat('en-US',{timeZone:zone}).format();return false;}catch(_){return true;}}))throw new Error('clocks의 timeZone은 올바른 IANA 시간대여야 합니다.');

// @include app/currency.js
const {createLedgerCurrencies,currencyMetadata,assertCurrencyPair,currencyLabel,formatCurrencyMinor,LEDGER_CURRENCIES,CURRENCY_CODES} = createCurrencyPolicy(CONFIG);

  const configEscape=value=>String(value??'').replace(/[&<>"']/g,char=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));
  const TRIP_DAYS = CONFIG.days;
  const MONEY_PANEL_HTML = document.querySelector('#moneyPanelTemplate')?.content.firstElementChild?.outerHTML||'';
  if(!MONEY_PANEL_HTML)throw new Error('가계부 화면 템플릿을 찾을 수 없습니다.');
  const configDateParts=configDatePartsFor(CONFIG.locale);
  function renderConfigPhoto(photo){const className=['schedule-photo',photo.className||''].filter(Boolean).join(' '),full=photo.fullUrl||photo.src;return '<figure class="'+configEscape(className)+'" data-photo-id="'+configEscape(photo.id||'photo')+'"><img src="'+configEscape(photo.src||'')+'" data-full-url="'+configEscape(full||'')+'" alt="'+configEscape(photo.alt||photo.caption||'일정 사진')+'" loading="lazy" decoding="async"><figcaption>'+configEscape(photo.caption||'일정 사진')+'</figcaption></figure>';}
  function renderConfigReference(reference){return reference&&isValidHttpsUrl(reference.url||'')?'<a class="reference-link" href="'+configEscape(reference.url)+'" target="_blank" rel="noopener noreferrer">'+configEscape(reference.label||'상세 정보 보기')+'</a>':'';}
  function renderConfigTourCosts(costs){if(!costs||!Array.isArray(costs.items)||!costs.items.length)return'';const items=costs.items.map(item=>'<li><span>'+configEscape(item.label||'비용')+'</span><b>'+configEscape(item.amount||'')+'</b></li>').join('');return '<div class="tour-costs"><strong>'+configEscape(costs.title||'현장 비용')+'</strong><ul>'+items+'</ul>'+(costs.total?'<div class="tour-total">'+configEscape(costs.total)+'</div>':'')+(costs.note?'<small>'+configEscape(costs.note)+'</small>':'')+'</div>';}
  function renderConfigEvent(event,dayIndex,eventIndex){const warnings=(event.warnings||[]).map(text=>'<div class="schedule-warning">'+configEscape(text)+'</div>').join(''),reference=renderConfigReference(event.reference),costs=renderConfigTourCosts(event.tourCosts),map=event.map?'<div class="schedule-map"><a href="'+configEscape(event.map.url)+'" target="_blank" rel="noopener noreferrer" data-place-name="'+configEscape(event.map.name)+'"><span>Google Maps · '+configEscape(event.map.name)+'</span></a></div>':'',photos=(event.photos||[]).length?'<div class="schedule-gallery '+configEscape(event.galleryClass||'')+'">'+event.photos.map(renderConfigPhoto).join('')+'</div>':'',chip=event.chip?'<span class="chip">'+configEscape(event.chip)+'</span>':'';return '<div class="timeline-row" data-row-id="default-'+(dayIndex+1)+'-'+(eventIndex+1)+'"><div class="time">'+configEscape(event.time||'미정')+(event.zone?'<small>'+configEscape(event.zone)+'</small>':'')+'</div><div class="rail"><i class="dot"></i></div><article class="card"><h3 contenteditable="true">'+configEscape(event.title||'새 일정')+'</h3><div class="remark" contenteditable="true">'+configEscape(event.detail||'')+'</div>'+warnings+reference+costs+map+photos+chip+'</article></div>';}
  function formatDateTab(parts,number){
    const dayLabel=document.documentElement.dataset.headerArt?number+'일차':'DAY '+number;
    return parts.month+'/'+parts.day+'<span>'+parts.weekday.slice(0,1)+' · '+dayLabel+'</span>';
  }
  function renderTripScaffold(){
    document.documentElement.dataset.tripId=CONFIG.tripId;document.documentElement.dataset.schemaVersion=String(CONFIG.schemaVersion||4);document.documentElement.dataset.storageKey=(CONFIG.cacheNamespace||CONFIG.tripId)+'_saved';document.title=CONFIG.pageTitle||CONFIG.title||'여행 일정';
    const title=document.querySelector('.hero-copy .title'),kicker=document.querySelector('.hero-kicker'),meta=document.querySelectorAll('.hero-meta-card strong'),clockLabels=document.querySelectorAll('.world-clock small'),clockGroup=document.querySelector('.world-clocks');if(title)title.textContent=CONFIG.title||'여행 일정';if(kicker)kicker.textContent=CONFIG.kicker||'TRIP PLANNER';if(meta[0])meta[0].textContent=CONFIG.travelDatesLabel||'';if(meta[1])meta[1].textContent=CONFIG.routeLabel||'';if(clockLabels[0])clockLabels[0].textContent=CONFIG.clocks?.home?.label||'HOME';if(clockLabels[1])clockLabels[1].textContent=CONFIG.clocks?.destination?.label||'DESTINATION';if(clockGroup)clockGroup.setAttribute('aria-label',(CONFIG.clocks?.home?.label||'HOME')+'과 '+(CONFIG.clocks?.destination?.label||'DESTINATION')+' 현재 시각');
    const sbTitle=document.querySelector('.sidebar-title'),sbDates=document.querySelector('.sidebar-dates'),sbRoute=document.querySelector('.sidebar-route'),schedBadge=document.querySelector('#nav-schedule .nav-badge');
    if(sbTitle)sbTitle.textContent=CONFIG.title||'여행 일정';if(sbDates)sbDates.textContent=CONFIG.travelDatesLabel||'';if(sbRoute)sbRoute.textContent=CONFIG.routeLabel||'';if(schedBadge)schedBadge.textContent=TRIP_DAYS.length+'일';
    const tabs=document.querySelector('.tabs');document.querySelectorAll('body>.day-radio').forEach(radio=>radio.remove());const radios=[['prep',true],['money',false],...TRIP_DAYS.map((_,index)=>['d'+(index+1),false])];radios.forEach(([id,checked])=>{const input=document.createElement('input');input.className='day-radio';input.id=id;input.name='day';input.type='radio';input.tabIndex=-1;input.setAttribute('aria-hidden','true');input.checked=checked;tabs.before(input);});
    tabs.innerHTML='<button class="tab-scroll prev" id="tabsPrev" type="button" aria-label="이전 날짜">‹</button>'+TRIP_DAYS.map((day,index)=>{const parts=configDateParts(day.date);return '<label for="d'+(index+1)+'">'+formatDateTab(parts,index+1)+'</label>';}).join('')+'<button class="tab-scroll next" id="tabsNext" type="button" aria-label="다음 날짜">›</button>';
    const prep=CONFIG.prep||{},prepHtml='<section class="panel day prepday"><div class="day-head"><h2>'+configEscape(prep.title||'PREP')+'</h2><p>'+configEscape(prep.subtitle||'출발 전 체크리스트')+'</p></div><div class="checklist"><h3>'+configEscape(prep.heading||'Checklist')+'</h3>'+(prep.items||[]).map((item,index)=>'<label data-check-id="'+configEscape(item.id||'check-'+(index+1))+'"'+(item.due&&/^\d{4}-\d{2}-\d{2}$/.test(item.due)?' data-check-due="'+configEscape(item.due)+'"':'')+'><input type="checkbox">'+configEscape(item.text||'체크 항목')+'</label>').join('')+'</div></section>';
    const daysHtml=TRIP_DAYS.map((day,index)=>'<section class="panel day day'+(index+1)+'"><div class="day-head"><h2>DAY '+(index+1)+'</h2><p>'+configEscape(day.subtitle||'일정')+'</p></div>'+(day.events||[]).map((event,eventIndex)=>renderConfigEvent(event,index,eventIndex)).join('')+'</section>').join('');
    document.querySelector('main').innerHTML=prepHtml+daysHtml+MONEY_PANEL_HTML;
    tabs.setAttribute('role','tablist');
    tabs.querySelectorAll('label[for]').forEach(label=>{const id=label.htmlFor;label.id='tab-'+id;label.setAttribute('role','tab');label.setAttribute('aria-controls','panel-'+id);label.tabIndex=id==='prep'?0:-1;});
    const panels=[['prep',document.querySelector('.prepday')],['money',document.querySelector('.moneyday')],...TRIP_DAYS.map((_,index)=>['d'+(index+1),document.querySelector('.day'+(index+1))])];
    panels.forEach(([id,panel])=>{if(!panel)return;panel.id='panel-'+id;panel.setAttribute('role','tabpanel');panel.setAttribute('aria-labelledby','tab-'+id);panel.tabIndex=0;});
  }
  renderTripScaffold();
