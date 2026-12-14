import assert from 'node:assert/strict';
import test from 'node:test';
import { loadFactory } from './helpers/factories.mjs';

const clone=structuredClone;
const row=(revision,html='Revision '+revision)=>({revision,updated_at:'time '+revision,content:{html}});
function deferred(){let resolve,reject;const promise=new Promise((yes,no)=>{resolve=yes;reject=no;});return {promise,resolve,reject};}

function fixture({seedPublished=true,cached=null}={}){
  let current={html:seedPublished?'Revision 10':'Default'};
  let remote,onStatus,progressTicks=0,clockTicks=0;
  const classes=new Set(),reads=[],cache=[],statuses=[],errors=[],checklist={saving:false},docListeners=new Map(),winListeners=new Map();
  const session=loadFactory('documentSession',{clone,normalize:clone,fingerprint:JSON.stringify});
  if(seedPublished){session.acceptPublished(row(10),current);session.initializeHistory(current);}
  else{session.establishBaseline(current);}
  const controller=loadFactory('documentWorkflow',{
    OFFLINE_MODE:false,client:{},documentSession:session,body:{classList:{contains:key=>classes.has(key),add:key=>classes.add(key),remove:key=>classes.delete(key)}},
    $:()=>({hidden:true}),clone,normalizeState:clone,migratePublishedState:state=>{if(state.unsupported)throw Error('Unsupported');return clone(state);},fingerprint:JSON.stringify,
    captureState:()=>clone(current),applyState:state=>{current=clone(state);},applyStatePreservingInputs:state=>{current=clone(state);},
    fetchPublishedState:()=>{const read=deferred();reads.push(read);return read.promise;},
    readPublicCache:async()=>cached?clone(cached):null,
    draftStorage:{writePublicCache:(state,metadata)=>{cache.push({state:clone(state),...metadata});return Promise.resolve(true);}},
    initializeHistory:()=>session.initializeHistory(current),setStatus:message=>statuses.push(message),blockUnsupportedDocument:error=>{if(error?.message==='Unsupported'){errors.push(error.message);return true;}return false;},
    isChecklistSaving:()=>checklist.saving,isChecklistEditorSaving:()=>false,checklistEditorDirty:()=>false,isDirty:()=>false,isSaveInFlight:()=>false,pendingCheckCount:()=>0,updateDirtyState:()=>session.updateDirty(current),
    recoverOnlineDraft:async()=>{},finishHydration:()=>{},flushDraftPersistence:async()=>{},getEditorSession:async()=>{},setEditingUI:()=>{},resetInactivityTimer:()=>{},
    updateTripProgress:()=>{progressTicks++;},updateWorldClocks:()=>{clockTicks++;},
    tripRepository:{subscribe:(callback,statusCallback)=>{remote=callback;onStatus=statusCallback;},dispose:()=>{}},
    sessionService:{dispose:()=>{}},dialogs:{dispose:()=>{}},disposeTimetable:()=>{},disposeTripClocks:()=>{},cancelTabScrollRelease:()=>{}
  },{
    navigator:{onLine:true},console:{warn:()=>{}},
    window:{addEventListener:(type,fn)=>winListeners.set(type,fn)},
    document:{visibilityState:'visible',addEventListener:(type,fn)=>docListeners.set(type,fn)}
  });
  const controls=new Map();
  const editor=loadFactory('editing',{
    $:selector=>{if(!controls.has(selector))controls.set(selector,{});return controls.get(selector);},
    $$:()=>[],body:{classList:{contains:key=>classes.has(key),toggle:(key,on)=>on?classes.add(key):classes.delete(key)}},
    documentSession:session,sessionService:{current:()=>({})},
    fetchPublishedState:()=>{const read=deferred();reads.push(read);return read.promise;},
    receivePublishedState:controller.receivePublishedState,captureState:()=>clone(current),
    setStatus:()=>{},resetInactivityTimer:()=>{},syncChecklistControls:()=>{},syncScheduleFieldEditing:()=>{},updateContextControls:()=>{}
  });
  return {controller,editor,session,classes,reads,cache,statuses,errors,checklist,current:()=>clone(current),
    emit:value=>remote({new:value}),emitStatus:status=>onStatus?.(status),
    triggerVisibility:()=>docListeners.get('visibilitychange')?.(),
    ticks:()=>({progressTicks,clockTicks}),
    async hydrate(){const task=controller.hydrate();reads.at(-1).resolve(row(10));await task;cache.length=0;statuses.length=0;}};
}
function assertPublished(f,revision){
  assert.deepEqual(f.current(),row(revision).content);
  assert.equal(f.session.snapshot().publishedRevision,revision);
  assert.deepEqual(f.session.snapshot().lastSavedState,row(revision).content);
  assert.equal(f.cache.at(-1).revision,revision);
  assert.deepEqual(f.cache.at(-1).state,row(revision).content);
}

test('reversed refresh completions retain the newer display, baseline and cache',async()=>{
  const f=fixture(),first=f.controller.refreshPublishedState(),second=f.controller.refreshPublishedState();
  f.reads[1].resolve(row(12));await second;f.reads[0].resolve(row(11));await first;
  assertPublished(f,12);assert.deepEqual(f.cache.map(item=>item.revision),[12]);
});

test('starting another refresh invalidates the earlier response even before the newer read finishes',async()=>{
  const f=fixture(),first=f.controller.refreshPublishedState(),second=f.controller.refreshPublishedState();
  f.reads[0].resolve(row(11));await first;assert.equal(f.current().html,'Revision 10');assert.equal(f.cache.length,0);
  f.reads[1].resolve(row(12));await second;assertPublished(f,12);
});

test('a refresh finishing after newer Realtime cannot regress the document',async()=>{
  const f=fixture();await f.hydrate();const task=f.controller.refreshPublishedState();
  f.emit(row(12));f.reads.at(-1).resolve(row(11));await task;assertPublished(f,12);
});

test('duplicate and older notifications do not reset history, rewrite cache or report changes',async()=>{
  const f=fixture();await f.hydrate();f.emit(row(12));const before=f.session.snapshot(),statusCount=f.statuses.length;
  f.emit(row(12,'Duplicate content must be ignored'));f.emit(row(11));
  const task=f.controller.refreshPublishedState();f.reads.at(-1).resolve(row(12));await task;
  assert.deepEqual(f.session.snapshot(),before);assertPublished(f,12);assert.equal(f.cache.length,1);assert.equal(f.statuses.length,statusCount);
});

test('ordinary refresh never adopts a revision older than the current publication',async()=>{
  const f=fixture(),task=f.controller.refreshPublishedState('reconnect');f.reads[0].resolve(row(9));await task;
  assert.equal(f.current().html,'Revision 10');assert.equal(f.session.snapshot().publishedRevision,10);assert.equal(f.cache.length,0);
});

for(const mode of ['editing','dirty','previewing','checklist'])test('out-of-order remote candidates preserve '+mode+' and keep the newest pending revision',async()=>{
  const f=fixture();await f.hydrate();
  if(mode==='dirty')f.session.updateDirty({html:'Local draft'});
  else if(mode==='previewing')f.controller.enterHistoricalPreview({html:'Historical revision 3'});
  else if(mode==='checklist')f.checklist.saving=true;
  else f.classes.add(mode);
  const before=f.current(),task=f.controller.refreshPublishedState('reconnect');f.emit(row(12));f.emit(row(11));f.emit(row(12));
  f.reads.at(-1).resolve(row(11));await task;
  assert.deepEqual(f.current(),before);assert.equal(f.session.snapshot().publishedRevision,10);assert.equal(f.session.snapshot().lastSavedState.html,'Revision 10');
  assert.equal(f.session.snapshot().pendingRemoteState.row.revision,12);assert.equal(f.session.snapshot().pendingRemoteState.state.html,'Revision 12');assert.equal(f.cache.length,0);
  assert.equal(f.statuses.filter(message=>message.includes('새 공유')).length,1);
  if(mode==='previewing'){f.controller.closePreview();assert.deepEqual(f.current(),row(10).content);}
});

test('superseded errors and unsupported responses cannot replace the latest status or block editing',async()=>{
  const f=fixture(),first=f.controller.refreshPublishedState(),second=f.controller.refreshPublishedState();
  f.reads[1].resolve(row(12));await second;const before=f.statuses.length;f.reads[0].reject(Error('Old request failed'));await first;
  const third=f.controller.refreshPublishedState(),fourth=f.controller.refreshPublishedState();
  f.reads[3].resolve(row(13));await fourth;f.reads[2].resolve({...row(11),content:{html:'Old',unsupported:true}});await third;
  assertPublished(f,13);assert.equal(f.statuses.length,before+1);assert.deepEqual(f.errors,[]);
});

test('a deferred revision can be adopted by refresh after closing historical preview',async()=>{
  const f=fixture();await f.hydrate();f.controller.enterHistoricalPreview({html:'Historical revision 3'});f.emit(row(12));
  f.controller.closePreview();const task=f.controller.refreshPublishedState('reconnect');f.reads.at(-1).resolve(row(12));await task;
  assertPublished(f,12);assert.equal(f.session.snapshot().pendingRemoteState,null);
});

for(const source of ['refresh','Realtime'])for(const latestFirst of [true,false]){
  test(`editor entry versus ${source} (newer response ${latestFirst?'first':'last'})`,async()=>{
    const f=fixture();await f.hydrate();
    const entry=f.editor.beginEditing(),read=f.reads.at(-1);
    async function deliverLatest(){
      if(source==='Realtime'){f.emit(row(12));return;}
      const refresh=f.controller.refreshPublishedState();f.reads.at(-1).resolve(row(12));await refresh;
    }
    if(latestFirst)await deliverLatest();
    read.resolve(row(11));await entry;
    if(!latestFirst)await deliverLatest();
    assertPublished(f,latestFirst?12:11);
    assert.deepEqual(f.cache.map(item=>item.revision),[latestFirst?12:11]);
    assert.equal(f.session.snapshot().pendingRemoteState?.row.revision,latestFirst?undefined:12);
    assert.equal(f.classes.has('editing'),true);
  });
}

test('editor entry skips an equal revision and a revision older than a pending candidate',async()=>{
  const f=fixture();await f.hydrate();
  f.session.rememberRemote(row(12),row(12).content);
  for(const response of [row(10,'Same revision with different text'),row(11)]){
    const entry=f.editor.beginEditing();f.reads.at(-1).resolve(response);await entry;
    assert.deepEqual(f.current(),row(10).content);
    assert.equal(f.session.snapshot().pendingRemoteState.row.revision,12);
    assert.equal(f.cache.length,0);
    f.classes.delete('editing');
  }
  const entry=f.editor.beginEditing();f.reads.at(-1).resolve(row(12));await entry;
  assertPublished(f,12);
});

for(const refreshFirst of [true,false]){
  test(`startup read versus visibility refresh keeps revision 12 (${refreshFirst?'refresh':'startup'} finishes first)`,async()=>{
    const f=fixture({seedPublished:false});
    const startup=f.controller.hydrate();
    const initialRead=f.reads[0];
    const refresh=f.controller.refreshPublishedState('visible');
    const refreshRead=f.reads[1];
    if(refreshFirst){
      refreshRead.resolve(row(12));await refresh;
      initialRead.resolve(row(11));await startup;
      assertPublished(f,12);
      assert.deepEqual(f.cache.map(item=>item.revision),[12]);
    }else{
      initialRead.resolve(row(12));await startup;
      refreshRead.resolve(row(11));await refresh;
      assertPublished(f,12);
      assert.deepEqual(f.cache.map(item=>item.revision),[12]);
    }
  });
}

test('failed startup read does not fall back to stale cache or clobber status after a newer refresh succeeded',async()=>{
  const f=fixture({seedPublished:false,cached:{state:{html:'Cached 9'},revision:9,updatedAt:'time 9',cachedAt:'2026-12-12T00:00:00Z'}});
  const startup=f.controller.hydrate();
  const refresh=f.controller.refreshPublishedState('visible');
  f.reads[1].resolve(row(12));await refresh;
  f.reads[0].reject(new Error('slow startup failed'));await startup;
  assertPublished(f,12);
  assert.deepEqual(f.cache.map(item=>item.revision),[12]);
  assert.ok(!f.statuses.some(message=>/오프라인 캐시|연결 실패/.test(message)));
});

test('startup accepts an initial revision 0 publication or legacy cache before locking to newer revisions',async()=>{
  const online=fixture({seedPublished:false});
  const onlineTask=online.controller.hydrate();
  online.reads[0].resolve(row(0));await onlineTask;
  assertPublished(online,0);
  const duplicate=online.controller.refreshPublishedState();
  online.reads.at(-1).resolve(row(0,'Must ignore duplicate 0'));await duplicate;
  assert.equal(online.current().html,'Revision 0');

  const cached=fixture({seedPublished:false,cached:{state:{html:'Legacy 0'},revision:0,updatedAt:'',cachedAt:'2026-12-12T00:00:00Z'}});
  const cacheTask=cached.controller.hydrate();
  cached.reads[0].reject(new Error('offline'));await cacheTask;
  assert.equal(cached.current().html,'Legacy 0');
  assert.equal(cached.session.snapshot().publishedRevision,0);
  assert.equal(cached.session.snapshot().hasPublishedSnapshot,true);
});

test('SUBSCRIBED reconciles saves made in the startup gap without flashing reconnect copy on clean start',async()=>{
  const flush=()=>new Promise(resolve=>setTimeout(resolve,0));
  const clean=fixture({seedPublished:false});
  const startup=clean.controller.hydrate();clean.reads[0].resolve(row(10));await startup;
  clean.statuses.length=0;
  clean.emitStatus('SUBSCRIBED');
  assert.equal(clean.reads.length,2,'first SUBSCRIBED triggers a bounded read');
  clean.reads[1].resolve(row(10));await flush();
  assert.ok(!clean.statuses.some(message=>message.includes('연결 복구')));

  // Socket-only reconnect after normal startup fetches missed revision 11.
  clean.emitStatus('SUBSCRIBED');
  assert.equal(clean.reads.length,3);
  clean.reads[2].resolve(row(11));await flush();
  assertPublished(clean,11);
  assert.ok(clean.statuses.some(message=>message.includes('연결 복구')));
});

test('SUBSCRIBED adopts a gap save on a clean tab, defers on a dirty tab, and recovers after a no-cache startup failure',async()=>{
  const flush=()=>new Promise(resolve=>setTimeout(resolve,0));
  const dirty=fixture({seedPublished:false});
  const startup=dirty.controller.hydrate();dirty.reads[0].resolve(row(10));await startup;
  dirty.session.updateDirty({html:'Local edits'});
  dirty.emitStatus('SUBSCRIBED');
  dirty.reads.at(-1).resolve(row(11));await flush();
  assert.equal(dirty.current().html,'Revision 10');
  assert.equal(dirty.session.snapshot().pendingRemoteState.row.revision,11);

  const noCache=fixture({seedPublished:false,cached:null});
  const failedStartup=noCache.controller.hydrate();noCache.reads[0].reject(new Error('temporary outage'));await failedStartup;
  noCache.emitStatus('SUBSCRIBED');
  assert.equal(noCache.reads.length,2,'first-visit failure without cache still reconciles on SUBSCRIBED');
  noCache.reads[1].resolve(row(11));await flush();
  assertPublished(noCache,11);
});

test('returning to foreground refreshes trip progress and world clocks alongside published state',async()=>{
  const f=fixture();f.controller.bindDocumentControls();
  f.triggerVisibility();
  assert.deepEqual(f.ticks(),{progressTicks:1,clockTicks:1});
  f.reads.at(-1).resolve(row(10));await Promise.resolve();
});
