import assert from 'node:assert/strict';
import test from 'node:test';
import { loadFactory } from './helpers/factories.mjs';

test('repository preserves SDK save results, conflict identity and abort signal', async () => {
  const signal = new AbortController().signal;
  const conflict = {code:'40001',status:409,message:'Revision conflict'};
  const response = {error:conflict,status:409};
  let call;
  const api = loadFactory('repository', {tripId:'fixture',client:{
    rpc(name, args) { call={name,args}; return {abortSignal(value) {assert.equal(value,signal);return response;}}; }
  }});
  assert.equal(await api.saveDocument({html:'draft'},7,'note',signal),response);
  assert.equal(call.name,'save_trip_document');
  assert.deepEqual(JSON.parse(JSON.stringify(call.args)),{
    p_trip_id:'fixture',p_content:{html:'draft'},p_expected_revision:7,p_version_note:'note'
  });
  assert.equal(response.error,conflict);
});

test('published read throws original SDK error and clears its timeout', async () => {
  const error={code:'PGRST301',status:401,message:'token expired'};
  let cleared=false;
  const query={select(){return this;},eq(){return this;},abortSignal(){return this;},maybeSingle:async()=>({error})};
  const api=loadFactory('repository',{tripId:'fixture',client:{from:()=>query}},{
    AbortController,setTimeout:()=>1,clearTimeout:()=>{cleared=true;}
  });
  await assert.rejects(api.fetchPublishedState(),caught=>caught===error);
  assert.equal(cleared,true);
});

test('version list reads only metadata; selected content has an ID and the same signal', async () => {
  const calls=[],orders=[],signal=new AbortController().signal;
  const query={
    select(columns){calls.push(['select',columns]);return this;},
    eq(key,value){calls.push(['eq',key,value]);return this;},
    abortSignal(value){assert.equal(value,signal);return this;},
    order(key,options){orders.push([key,options.ascending]);return this;},
    limit(count){assert.equal(count,50);return {data:[]};},single(){return {data:{content:{html:'selected'}}};}
  };
  const api=loadFactory('repository',{tripId:'fixture',client:{from(table){assert.equal(table,'trip_document_versions');return query;}}});
  await api.readVersionMetadata(signal);
  assert.deepEqual(calls,[['select','id,note,content_size,created_at,revision,summary'],['eq','trip_id','fixture']]);
  assert.deepEqual(orders,[['created_at',false],['id',false]]);
  calls.length=0;
  await api.readVersionContent(17,signal);
  assert.deepEqual(calls,[['select','content'],['eq','trip_id','fixture'],['eq','id',17]]);
});

test('repository falls back cleanly to legacy 4-column metadata and 4-arg save on older deployments', async () => {
  const selected=[],rpcCalls=[],signal=new AbortController().signal;
  const query={
    select(columns){this._columns=columns;selected.push(columns);return this;},
    eq(){return this;},abortSignal(){return this;},order(){return this;},
    limit(){
      if(this._columns.includes('revision'))return {error:{code:'42703',message:'column trip_document_versions.revision does not exist'}};
      return {data:[{id:1,note:'legacy',content_size:10,created_at:'2026-12-16T00:00:00Z'}]};
    }
  };
  const api=loadFactory('repository',{tripId:'fixture',client:{
    from:()=>query,
    rpc(name,args){
      rpcCalls.push(JSON.parse(JSON.stringify(args)));
      return {abortSignal:()=>args.p_version_summary?{error:{code:'PGRST202',message:'Could not find function'}}:{data:{version_id:2,revision:2}}};
    }
  }});
  const meta=await api.readVersionMetadata(signal);
  assert.deepEqual(selected,['id,note,content_size,created_at,revision,summary','id,note,content_size,created_at']);
  assert.equal(meta.data.length,1);
  selected.length=0;
  await api.readVersionMetadata(signal);
  assert.deepEqual(selected,['id,note,content_size,created_at']);
  const saved=await api.saveDocument({html:'<main/>'},1,'note',signal,{source:'manual',areas:{schedule:1}});
  assert.equal(saved.data.version_id,2);
  assert.equal(rpcCalls.length,2);
  assert.equal(Object.hasOwn(rpcCalls[0],'p_version_summary'),true);
  assert.equal(Object.hasOwn(rpcCalls[1],'p_version_summary'),false);
});
