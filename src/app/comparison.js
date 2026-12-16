/** Plain-summary comparison. DOM projection belongs to the document adapter. */
function createComparison({TRIP_DAYS,CURRENCY_CODES,currencyLabel}){
function compareSummaries(before,after){
    const groups=[];
    const addGroup=(title,items)=>{if(items.length)groups.push({title,items});};
    const value=value=>String(value??'').trim()||'없음';
    const scheduleChanges=[];
    after.days.forEach((subtitle,index)=>{if(subtitle!==before.days[index])scheduleChanges.push('DAY '+(index+1)+' 설명: '+value(before.days[index])+' → '+value(subtitle));});
    const beforeSchedules=new Map(before.schedules.map(item=>[item.id,item]));
    const afterSchedules=new Map(after.schedules.map(item=>[item.id,item]));
    before.schedules.forEach(item=>{if(!afterSchedules.has(item.id))scheduleChanges.push(item.key+' 삭제: '+value(item.time)+' · '+value(item.title));});
    after.schedules.forEach(item=>{
      const old=beforeSchedules.get(item.id);
      if(!old){scheduleChanges.push(item.key+' 추가: '+value(item.time)+' · '+value(item.title));return;}
      if(old.dayIndex!==item.dayIndex){const date=event=>TRIP_DAYS[event.dayIndex]?.date||'DAY '+(event.dayIndex+1);scheduleChanges.push(item.key+' 날짜: '+date(old)+' → '+date(item));}
      [['숙박 종료일','stay'],['시간','time'],['제목','title'],['분류','kind'],['상세','detail'],['상세 메모','note'],['주의사항','warning'],['참고 링크','references'],['현장 비용','tourCosts'],['지도 장소','mapName'],['지도 링크','map']].forEach(([label,key])=>{if((old[key]||'')!==(item[key]||''))scheduleChanges.push(item.key+' '+label+': '+value(old[key])+' → '+value(item[key]));});
      const photoMetadata=photos=>photos.map(({id,caption,alt})=>({id,caption,alt}));
      if(JSON.stringify(photoMetadata(old.photos))!==JSON.stringify(photoMetadata(item.photos)))scheduleChanges.push(item.key+' 사진 구성·순서·설명 변경');
      const oldPhotos=new Map(old.photos.map(photo=>[photo.id,photo]));
      if(item.photos.some(photo=>{const previous=oldPhotos.get(photo.id);return previous&&(previous.full!==photo.full||previous.thumb!==photo.thumb);}))scheduleChanges.push(item.key+' 사진 이미지 변경');
    });
    const beforeScheduleOrder=before.schedules.map(item=>item.id),afterScheduleOrder=after.schedules.map(item=>item.id),sameSchedules=beforeScheduleOrder.length===afterScheduleOrder.length&&beforeScheduleOrder.every(id=>afterSchedules.has(id));
    if(sameSchedules&&beforeScheduleOrder.join('|')!==afterScheduleOrder.join('|'))scheduleChanges.push('일정 표시 순서 변경');
    addGroup('일정',scheduleChanges);
    const checkChanges=[],beforeChecks=new Map(before.checks.map(item=>[item.id,item])),afterChecks=new Map(after.checks.map(item=>[item.id,item]));
    before.checks.forEach(item=>{if(!afterChecks.has(item.id))checkChanges.push('항목 삭제: '+value(item.text));});
    after.checks.forEach(item=>{const old=beforeChecks.get(item.id);if(!old)checkChanges.push('항목 추가: '+value(item.text)+(item.due?' (마감 '+item.due+')':''));else{if(old.important!==item.important)checkChanges.push(value(item.text)+' 중요 표시: '+(old.important?'켜짐':'꺼짐')+' → '+(item.important?'켜짐':'꺼짐'));if((old.due||'')!==(item.due||''))checkChanges.push(value(item.text)+' 마감 기한: '+(old.due||'미정')+' → '+(item.due||'미정'));if(old.text!==item.text)checkChanges.push('항목 내용: '+value(old.text)+' → '+value(item.text));if(old.checked!==item.checked)checkChanges.push(value(item.text)+': '+(old.checked?'완료':'미완료')+' → '+(item.checked?'완료':'미완료'));}});
    const beforeCheckOrder=before.checks.map(item=>item.id),afterCheckOrder=after.checks.map(item=>item.id),sameChecks=beforeCheckOrder.length===afterCheckOrder.length&&beforeCheckOrder.every(id=>afterChecks.has(id));
    if(sameChecks&&beforeCheckOrder.join('|')!==afterCheckOrder.join('|'))checkChanges.push('체크리스트 순서 변경');
    addGroup('체크리스트',checkChanges);
    const expenseChanges=[],beforeExpenses=new Map(before.expenses.map(item=>[item.id,item])),afterExpenses=new Map(after.expenses.map(item=>[item.id,item]));
    const expenseCategoryName=(id,list)=>{const category=list.find(item=>item.id===id);return category?category.icon+' '+category.name:id;};
    const expenseAmountText=item=>item.amountKrw+' '+CURRENCY_CODES.base+(item.amountUsd===null||item.amountUsd===undefined?'':' · '+item.amountUsd+' '+CURRENCY_CODES.quote);
    before.expenses.forEach(item=>{if(!afterExpenses.has(item.id))expenseChanges.push('내역 삭제: '+value(item.name)+' · '+expenseAmountText(item));});
    after.expenses.forEach(item=>{const old=beforeExpenses.get(item.id);if(!old){expenseChanges.push('내역 추가: '+value(item.name)+' · '+expenseAmountText(item));return;}const changes=[];if(old.date!==item.date)changes.push('날짜 '+value(old.date)+' → '+value(item.date));if(old.name!==item.name)changes.push('항목 '+value(old.name)+' → '+value(item.name));if(old.categoryId!==item.categoryId)changes.push('카테고리 '+expenseCategoryName(old.categoryId,before.categories)+' → '+expenseCategoryName(item.categoryId,after.categories));for(const [key,label] of [['amountKrw',currencyLabel('krw')],['amountUsd',currencyLabel('usd')],['amountSource','입력 출처'],['appliedExchangeRate','적용 환율']])if(old[key]!==item[key])changes.push(label+' '+value(old[key])+' → '+value(item[key]));if(changes.length)expenseChanges.push('내역 변경 · '+value(item.name)+': '+changes.join(', '));});
    const beforeOrder=before.expenses.map(item=>item.id),afterOrder=after.expenses.map(item=>item.id),sameItems=beforeOrder.length===afterOrder.length&&beforeOrder.every(id=>afterExpenses.has(id));
    if(sameItems&&beforeOrder.join('|')!==afterOrder.join('|'))expenseChanges.push('내역 표시 순서 변경');
    addGroup('가계부 내역',expenseChanges);
    const categoryChanges=[],beforeCategories=new Map(before.categories.map(item=>[item.id,item])),afterCategories=new Map(after.categories.map(item=>[item.id,item]));
    before.categories.forEach(item=>{if(!afterCategories.has(item.id))categoryChanges.push('카테고리 삭제: '+item.icon+' '+item.name);});
    after.categories.forEach(item=>{const old=beforeCategories.get(item.id);if(!old)categoryChanges.push('카테고리 추가: '+item.icon+' '+item.name);else if(old.name!==item.name||old.icon!==item.icon)categoryChanges.push('카테고리 변경: '+old.icon+' '+old.name+' → '+item.icon+' '+item.name);});
    addGroup('가계부 카테고리',categoryChanges);
    if(before.exchangeRate!==after.exchangeRate)addGroup('환율',['1 '+CURRENCY_CODES.quote+' = '+before.exchangeRate+' '+CURRENCY_CODES.base+' → '+after.exchangeRate+' '+CURRENCY_CODES.base]);
    return groups;
  }
  function summarizeDiffAreas(groups, source='manual') {
    const counts={schedule:0,prep:0,ledger:0};
    (groups||[]).forEach(group=>{
      const n=Array.isArray(group?.items)?group.items.length:0;
      if(!n)return;
      if(group.title==='일정')counts.schedule+=n;
      else if(group.title==='체크리스트')counts.prep+=n;
      else if(group.title==='가계부 내역'||group.title==='가계부 카테고리'||group.title==='환율')counts.ledger+=n;
    });
    const areas={};
    for(const key of ['schedule','prep','ledger'])if(counts[key]>0)areas[key]=counts[key];
    const cleanSource=['manual','prep','ai','restore'].includes(source)?source:'manual';
    return {source:cleanSource,areas};
  }
  function normalizeVersionSummary(summary) {
    if(!summary||typeof summary!=='object'||Array.isArray(summary))return null;
    const rawAreas=summary.areas&&typeof summary.areas==='object'&&!Array.isArray(summary.areas)?summary.areas:null;
    if(!rawAreas)return null;
    const areas={};
    for(const key of ['schedule','prep','ledger']){
      const count=Number(rawAreas[key]);
      if(Number.isInteger(count)&&count>0)areas[key]=count;
    }
    const source=['manual','prep','ai','restore'].includes(summary.source)?summary.source:'manual';
    return {source,areas};
  }
  function formatAreaSummary(summary,{empty='요약 없음'}={}) {
    const normalized=normalizeVersionSummary(summary);
    if(!normalized)return empty;
    const labels=[['schedule','일정'],['prep','준비'],['ledger','가계부']];
    const parts=labels.filter(([key])=>normalized.areas[key]>0).map(([key,label])=>label+' '+normalized.areas[key]+'건');
    return parts.length?parts.join(' · '):empty;
  }
  function isAiVersionRecord(version) {
    const normalized=normalizeVersionSummary(version?.summary);
    if(normalized)return normalized.source==='ai';
    return /^AI\s*·/.test(String(version?.note||'').trim());
  }
  function matchesVersionFilter(version,filter='all') {
    if(!filter||filter==='all')return true;
    if(filter==='ai')return isAiVersionRecord(version);
    const normalized=normalizeVersionSummary(version?.summary);
    if(!normalized)return false;
    return Number(normalized.areas[filter])>0;
  }
return Object.freeze({compareSummaries,summarizeDiffAreas,normalizeVersionSummary,formatAreaSummary,isAiVersionRecord,matchesVersionFilter});
}
