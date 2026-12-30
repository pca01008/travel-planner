import assert from 'node:assert/strict';
import test from 'node:test';
import { loadFactory } from './helpers/factories.mjs';

const api=loadFactory('comparison',{
  TRIP_DAYS:[{date:'2027-01-21'},{date:'2027-01-22'}],
  CURRENCY_CODES:{base:'KRW',quote:'USD'},currencyLabel:slot=>slot==='krw'?'원화':'달러'
});
const event=(id,dayIndex=0)=>({id,key:id,dayIndex,index:0,stay:'',kind:'기타',time:'09:00',title:id,detail:'',warning:'',mapName:'',map:'',photos:[]});
const summary=schedules=>({days:['first','second'],schedules,checks:[],expenses:[],categories:[],exchangeRate:1450});

test('date-only moves remain visible even when flattened event order is unchanged',()=>{
  const before=summary([event('a'),event('b',1)]),after=structuredClone(before);
  after.schedules[0].dayIndex=1;
  const groups=api.compareSummaries(before,after);
  assert.equal(groups.length,1);
  assert.equal(groups[0].items.length,1);
  assert.match(groups[0].items[0],/2027-01-21 → 2027-01-22/);
  assert.equal(before.schedules[0].dayIndex,0);
});

test('date moves, within-day order and metadata are independent comparison dimensions',()=>{
  const before=summary([event('a'),event('b')]);
  const after=summary([event('b'),{...event('a',1),title:'changed'}]);
  const changes=api.compareSummaries(before,after).flatMap(group=>group.items);
  assert.equal(changes.length,3);
  assert.ok(changes.some(text=>text.includes('날짜:')));
  assert.ok(changes.some(text=>text.includes('제목:')));
  assert.ok(changes.some(text=>text.includes('표시 순서 변경')));
  assert.equal(api.compareSummaries(before,structuredClone(before)).length,0);
});

for(const [field, make, order] of [
  ['schedules',id=>event(id),'일정 표시 순서 변경'],
  ['checks',id=>({id,text:id,checked:false}),'체크리스트 순서 변경'],
  ['expenses',id=>({id,name:id,amountKrw:1000}),'내역 표시 순서 변경']
])test(field+' compare the relative order of surviving IDs alongside additions and deletions',()=>{
  const state=ids=>({...summary([]),[field]:ids.map(make)});
  const before=state(['a','retired','b']);
  const changes=ids=>Array.from(api.compareSummaries(before,state(ids))[0].items);
  assert.deepEqual(changes(['b','new','a']).filter(item=>item.includes('순서 변경')),[order]);
  assert.equal(changes(['new','a','b']).includes(order),false);
  assert.equal(changes(['a']).includes(order),false);
  assert.equal(changes(['b','a']).includes(order),true);
});

test('same-ID photo resource changes produce concise entries without image data',()=>{
  const before=summary([{...event('a'),photos:[{id:'photo',caption:'same',alt:'same',full:'sha256:old',thumb:'sha256:thumb'}]}]);
  for(const slot of ['full','thumb']){
    const after=structuredClone(before);after.schedules[0].photos[0][slot]='data:image/webp;base64,'+'a'.repeat(10000);
    const changes=api.compareSummaries(before,after).flatMap(group=>group.items);
    assert.deepEqual(Array.from(changes),['a 사진 이미지 변경']);
  }
  assert.equal(api.compareSummaries(before,structuredClone(before)).length,0);
});

test('photo captions, alt text, order, additions and deletions remain visible',()=>{
  const photo=id=>({id,caption:id,alt:id,full:'sha256:'+id,thumb:'sha256:thumb'});
  const before=summary([{...event('a'),photos:[photo('one'),photo('two')]}]);
  const variants=[photos=>{photos[0].caption='changed';},photos=>{photos[0].alt='changed';},photos=>photos.reverse(),photos=>photos.pop(),photos=>photos.push(photo('three'))];
  for(const mutate of variants){
    const after=structuredClone(before);mutate(after.schedules[0].photos);
    assert.deepEqual(Array.from(api.compareSummaries(before,after)[0].items),['a 사진 구성·순서·설명 변경']);
  }
});

test('unused legacy budgetKrw metadata is intentionally omitted from comparison diffs',()=>{
  const before={...summary([]),budgetKrw:1000000},after={...summary([]),budgetKrw:2000000};
  assert.deepEqual(Array.from(api.compareSummaries(before,after)),[]);
});

test('category order alone is a restorable ledger change',()=>{
  const state=ids=>({...summary([]),categories:ids.map(id=>({id,name:id,icon:'📦'}))});
  const before=state(['food','transit','misc']);
  const changes=api.compareSummaries(before,state(['transit','food','misc']));
  assert.equal(changes.length,1);
  assert.equal(changes[0].title,'가계부 카테고리');
  assert.deepEqual(Array.from(changes[0].items),['카테고리 표시 순서 변경']);
  assert.equal(api.summarizeDiffAreas(changes).areas.ledger,1);
  assert.equal(api.compareSummaries(before,state(['food','new','transit','misc']))[0].items.length,1);
  assert.equal(api.compareSummaries(before,structuredClone(before)).length,0);
});

test('ledger comparison omits null quote on base-only expenses and reports quote transitions',()=>{
  const krwOnly={id:'e1',name:'공항 리무진',date:'2027-01-21',categoryId:'misc',amountKrw:17000,amountUsd:null,amountSource:'krw',appliedExchangeRate:null};
  const withUsd={...krwOnly,amountUsd:12,amountSource:'both'};
  const empty=summary([]);
  const added=api.compareSummaries(empty,{...empty,expenses:[krwOnly]}).flatMap(g=>g.items);
  assert.deepEqual(Array.from(added),['내역 추가: 공항 리무진 · 17000 KRW']);
  const removed=api.compareSummaries({...empty,expenses:[krwOnly]},empty).flatMap(g=>g.items);
  assert.deepEqual(Array.from(removed),['내역 삭제: 공항 리무진 · 17000 KRW']);
  const updated=api.compareSummaries({...empty,expenses:[krwOnly]},{...empty,expenses:[withUsd]}).flatMap(g=>g.items);
  assert.ok(updated.some(line=>line.includes('달러 없음 → 12')));
  const cleared=api.compareSummaries({...empty,expenses:[withUsd]},{...empty,expenses:[krwOnly]}).flatMap(g=>g.items);
  assert.ok(cleared.some(line=>line.includes('달러 12 → 없음')));
});

test('checklist due-date additions, changes and clears appear in comparison diffs',()=>{
  const base={days:['first','second'],schedules:[],checks:[{id:'c1',text:'여권 확인',important:false,due:'',checked:false}],expenses:[],categories:[],exchangeRate:1450};
  const dated=structuredClone(base);dated.checks[0].due='2026-12-15';
  const added=structuredClone(dated);added.checks.push({id:'c2',text:'ESTA 신청',important:false,due:'2026-12-20',checked:false});
  assert.deepEqual(Array.from(api.compareSummaries(base,dated)[0].items),['여권 확인 마감 기한: 미정 → 2026-12-15']);
  assert.deepEqual(Array.from(api.compareSummaries(dated,base)[0].items),['여권 확인 마감 기한: 2026-12-15 → 미정']);
  assert.deepEqual(Array.from(api.compareSummaries(dated,added)[0].items),['항목 추가: ESTA 신청 (마감 2026-12-20)']);
  assert.equal(api.compareSummaries(dated,structuredClone(dated)).length,0);
});

test('detail notes, reference links and legacy tour costs appear in schedule comparison diffs',()=>{
  const before=summary([{...event('tour'),note:'',references:'투어 상품 상세 보기 (https://example.test/old)',tourCosts:'현장 비용 $292'}]);
  const converted=summary([{...event('tour'),note:'현장 비용\n- 입장료: $81',references:'새 투어 안내 (https://example.test/new)',tourCosts:''}]);
  const items=api.compareSummaries(before,converted).flatMap(g=>g.items);
  assert.equal(items.length,3);
  assert.ok(items.some(text=>text.includes('상세 메모: 없음 → 현장 비용')));
  assert.ok(items.some(text=>text.includes('참고 링크: 투어 상품 상세 보기 (https://example.test/old) → 새 투어 안내 (https://example.test/new)')));
  assert.ok(items.some(text=>text.includes('현장 비용: 현장 비용 $292 → 없음')));
  assert.equal(api.compareSummaries(converted,structuredClone(converted)).length,0);
});

test('version area summaries and filters map schedule, prep, ledger, AI and legacy notes',()=>{
  const groups=[
    {title:'일정',items:['a','b']},
    {title:'체크리스트',items:['c']},
    {title:'가계부 내역',items:['d']},
    {title:'환율',items:['e']}
  ];
  const multi=api.summarizeDiffAreas(groups,'manual');
  assert.deepEqual(JSON.parse(JSON.stringify(multi)),{source:'manual',areas:{schedule:2,prep:1,ledger:2}});
  assert.equal(api.formatAreaSummary(multi),'일정 2건 · 준비 1건 · 가계부 2건');
  assert.equal(api.formatAreaSummary(null),'요약 없음');

  const multiRow={id:10,note:'복합 수정',summary:multi};
  for(const f of ['all','schedule','prep','ledger'])assert.equal(api.matchesVersionFilter(multiRow,f),true);
  assert.equal(api.matchesVersionFilter(multiRow,'ai'),false);

  const aiRow={id:11,note:'AI · 1월 24일 18:00 저녁 추가',summary:{source:'ai',areas:{schedule:1}}};
  assert.equal(api.matchesVersionFilter(aiRow,'ai'),true);
  assert.equal(api.matchesVersionFilter(aiRow,'schedule'),true);
  assert.equal(api.matchesVersionFilter(aiRow,'prep'),false);

  const legacyAi={id:12,note:'AI · 1월 24일 18:00 기존 추가',summary:null};
  assert.equal(api.matchesVersionFilter(legacyAi,'all'),true);
  assert.equal(api.matchesVersionFilter(legacyAi,'ai'),true);
  assert.equal(api.matchesVersionFilter(legacyAi,'schedule'),false);

  const legacyGeneric={id:13,note:'편집 완료',summary:null};
  assert.equal(api.matchesVersionFilter(legacyGeneric,'all'),true);
  for(const f of ['schedule','prep','ledger','ai'])assert.equal(api.matchesVersionFilter(legacyGeneric,f),false);
});
