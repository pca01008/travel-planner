import assert from 'node:assert/strict';
import test from 'node:test';
import { loadFactory } from './helpers/factories.mjs';

const clone=value=>JSON.parse(JSON.stringify(value));

function fixture() {
  let now=0,sequence=0,current={html:'Original'},cleanups=0,captures=0,preservedApplies=0,destructiveApplies=0;
  const timers=new Map(),controls=new Map(),drafts=[],flushed=[];
  const globals={
    setTimeout(callback,delay){const id=++sequence;timers.set(id,{at:now+delay,callback});return id;},
    clearTimeout(id){timers.delete(id);}
  };
  const session=loadFactory('documentSession',{clone,normalize:clone,fingerprint:JSON.stringify},globals);
  session.establishBaseline(current);
  const editor=loadFactory('editing',{
    $:selector=>{if(!controls.has(selector))controls.set(selector,{});return controls.get(selector);},
    body:{classList:{contains:name=>name==='editing'}},
    captureState:()=>{captures++;return clone(current);},
    applyState:state=>{destructiveApplies++;current=clone(state);},
    applyStatePreservingInputs:state=>{preservedApplies++;current=clone(state);},
    documentAdapter:{isApplying:()=>false},documentSession:session,fingerprint:JSON.stringify,
    queueDraftPersistence:()=>drafts.push(clone(current)),flushDraftPersistence:async state=>flushed.push(clone(state)),
    clearCleanDraft:()=>{cleanups++;},syncChecklistControls:()=>{},
    setStatus:()=>{},resetInactivityTimer:()=>{}
  });
  editor.initializeHistory();
  function tick(ms) {
    now+=ms;
    for(const [id,timer] of timers)if(timer.at<=now){timers.delete(id);timer.callback();}
  }
  return {editor,session,tick,controls,drafts,flushed,captures:()=>captures,
    input(text){current={html:text};editor.queueHistory();},
    text:()=>current.html,cleanups:()=>cleanups,timers:()=>timers.size,
    applies:()=>({preserved:preservedApplies,destructive:destructiveApplies})};
}

for(const delay of [0,1,199,399,400])test(`Undo/Redo retains the latest input at ${delay}ms`,()=>{
  const f=fixture();
  f.input('Recorded edit');f.tick(400);
  assert.equal(f.controls.get('#undoBtn').disabled,false);
  f.input('Fast second edit');f.tick(delay);
  f.editor.moveHistory(-1);
  assert.equal(f.text(),'Recorded edit');
  assert.equal(f.session.dirty({html:f.text()}),true);
  assert.equal(f.timers(),0,'Undo cancels the pending history callback');
  f.tick(1000);
  assert.equal(f.text(),'Recorded edit','The old timer must not change the undone state');
  f.editor.moveHistory(1);
  assert.equal(f.text(),'Fast second edit');
  assert.equal(f.drafts.at(-1).html,'Fast second edit');
  assert.equal(f.session.snapshot().historyLength,3,'No duplicate snapshot on Redo');
  assert.deepEqual(f.applies(),{preserved:2,destructive:0});
});

test('continuous input remains one pending edit and can undo to a clean baseline',()=>{
  const f=fixture();
  f.input('A');f.tick(100);f.input('AB');f.tick(100);f.input('ABC');f.tick(399);
  f.editor.moveHistory(-1);
  assert.equal(f.text(),'Original');
  assert.equal(f.session.dirty({html:f.text()}),false);
  assert.equal(f.cleanups(),1);
  f.tick(1000);
  assert.equal(f.session.snapshot().historyLength,2);
  f.editor.moveHistory(1);
  assert.equal(f.text(),'ABC');
  assert.equal(f.drafts.at(-1).html,'ABC');
  f.editor.moveHistory(-1);f.editor.moveHistory(1);
  assert.equal(f.text(),'ABC');
  assert.equal(f.session.snapshot().historyLength,2);
});

test('new input after Undo replaces the redo branch without losing the new text',()=>{
  const f=fixture();
  f.input('First');f.tick(400);f.input('Second');f.tick(400);
  f.editor.moveHistory(-1);assert.equal(f.text(),'First');
  f.input('Replacement');
  f.editor.moveHistory(1);
  assert.equal(f.text(),'Replacement','Redo cannot restore the abandoned branch');
  assert.equal(f.controls.get('#redoBtn').disabled,true);
  f.editor.moveHistory(-1);assert.equal(f.text(),'First');
  f.editor.moveHistory(1);assert.equal(f.text(),'Replacement');
  assert.equal(f.session.snapshot().historyLength,3);
});

test('input uses one capture and immediately sends it to draft persistence',()=>{
  const f=fixture(),before=f.captures();
  f.input('First input');
  assert.equal(f.captures()-before,1);
  assert.deepEqual(f.flushed,[{html:'First input'}]);
  assert.equal(f.session.snapshot().historyLength,1);
  f.tick(400);
  assert.equal(f.session.snapshot().historyLength,2);
});

test('pauseScheduleEditing checkpoints pending input and preserves Undo history across PREP reconciliation',async()=>{
  let current={html:'Original',checks:[false]},activeTab='d1',sequence=0;
  const classes=new Set(['editing']),controls=new Map(),timers=new Map();
  const globals={setTimeout:(callback)=>{const id=++sequence;timers.set(id,callback);return id;},clearTimeout:id=>{timers.delete(id);}};
  const session=loadFactory('documentSession',{clone,normalize:clone,fingerprint:JSON.stringify},globals);
  session.establishBaseline(current);
  const editor=loadFactory('editing',{
    $:selector=>{
      if(selector==='.day-radio:checked')return {id:activeTab};
      if(!controls.has(selector))controls.set(selector,{});
      return controls.get(selector);
    },
    $$:()=>[],
    OFFLINE_MODE:true,
    body:{classList:{contains:name=>classes.has(name),toggle:(name,on)=>on?classes.add(name):classes.delete(name)}},
    captureState:()=>clone(current),
    applyState:state=>{current=clone(state);},
    applyStatePreservingInputs:state=>{current=clone(state);},
    documentAdapter:{isApplying:()=>false},documentSession:session,fingerprint:JSON.stringify,
    queueDraftPersistence:()=>{},flushDraftPersistence:async()=>{},clearCleanDraft:()=>{},
    closeScheduleTimeDialog:()=>{},
    syncChecklistControls:()=>{},syncScheduleFieldEditing:()=>{},updateContextControls:()=>{},
    setStatus:()=>{},resetInactivityTimer:()=>{}
  });
  editor.initializeHistory();
  current={html:'Edited schedule',checks:[false]};
  editor.queueHistory();
  editor.pauseScheduleEditing();
  assert.equal(classes.has('editing'),false);
  assert.equal(session.snapshot().historyLength,2,'Pending input is checkpointed before leaving schedule editing');

  // Reconcile a PREP toggle while paused, then re-enter editing on d1.
  const patch=state=>({...state,checks:[true]});
  current=patch(current);
  session.reconcileHistory(patch);
  activeTab='prep';
  await editor.beginEditing();
  assert.equal(classes.has('editing'),false,'beginEditing does not activate editing on a non-schedule tab');

  activeTab='d1';
  await editor.beginEditing();
  assert.equal(classes.has('editing'),true);
  assert.equal(controls.get('#undoBtn').disabled,false,'Undo history survives switching to PREP and back');
  editor.moveHistory(-1);
  assert.deepEqual(current,{html:'Original',checks:[true]},'Undo reverts only the schedule edit while keeping PREP change');

  // An unrelated mutation outside schedule editing resets history on re-entry.
  editor.pauseScheduleEditing();
  current={html:'Edited outside schedule',checks:[true]};
  await editor.beginEditing();
  assert.equal(controls.get('#undoBtn').disabled,true,'History resets when state changed outside schedule editing');
});
