import { test } from 'node:test';
import assert from 'node:assert/strict';
import { validateDeletionRequest } from '../src/lib/record-deletion';
import { fgCanDelete } from '../src/lib/fg-model';
import type { Actor } from '../src/lib/model';
const { handleCoa }=await import(new URL('../supabase/functions/pqms/coa.ts',import.meta.url).href);
const { handleFinishedGoods }=await import(new URL('../supabase/functions/pqms/fg.ts',import.meta.url).href);
const id='11111111-1111-4111-8111-111111111111';
const actor:Actor={id,name:'Synthetic QA',role:'Finished Goods',plants:[],finishedGoods:{staffId:'kj',department:'QA',sections:['intake','checks','release']}};
const coa:Actor={...actor,role:'Certificate of Analysis'};
const respond=(body:unknown,status=200)=>new Response(JSON.stringify(body),{status});
function fixture(error:unknown=null){
 const calls:unknown[][]=[];
 const query:Record<string,unknown>={};
 for(const key of ['select','is','not','eq','or','order','range','gte','lte'])query[key]=(...args:unknown[])=>{calls.push([key,...args]);return query;};
 query.then=(done:(data:unknown)=>unknown)=>Promise.resolve(done({data:[],error:null,count:0}));
 const db={from:(table:string)=>{calls.push(['from',table]);return query;},rpc:async(name:string,data:unknown)=>{calls.push(['rpc',name,data]);return{data:{id},error};}};
 return{db,calls};
}
test('delete access requires full QA row authority; malformed lifecycle requests are rejected',()=>{
 assert(fgCanDelete(actor));assert(fgCanDelete({...actor,role:'Administrator',finishedGoods:undefined}));
 for(const sections of [[],['warehouse'],['intake'],['release']] as const)assert(!fgCanDelete({...actor,finishedGoods:{...actor.finishedGoods!,sections:[...sections]}}));
 assert(!fgCanDelete({...actor,role:'Incoming Materials'}));
 for(const data of [null,{}, {id,expectedVersion:0,reason:'valid reason'},{id,expectedVersion:1,reason:'x'},{id:'bad',expectedVersion:1,reason:'valid reason'}])assert.throws(()=>validateDeletionRequest(data));
});
test('active COA and FG list/export queries exclude deleted records; Deleted is explicit and restricted',async()=>{
 for(const [handler,user,module] of [[handleCoa,coa,'coa'],[handleFinishedGoods,actor,'fg']] as const){
  for(const deleted of [false,true]){
   const {db,calls}=fixture();
   const res=await handler(new Request(`https://example.test/?module=${module}&action=${module==='fg'?'export':'list'}&from=2026-12&to=2026-12&deleted=${deleted}`),db,user,respond);
   assert.equal(res.status,200);
   assert(calls.some(call=>call[0]===(deleted?'not':'is')&&call[1]==='deleted_at'));
  }
 }
 const {db,calls}=fixture();
 assert.equal((await handleFinishedGoods(new Request('https://example.test/?action=list&deleted=true'),db,{...actor,finishedGoods:{...actor.finishedGoods!,sections:['warehouse']}},respond)).status,403);
 assert(!calls.some(call=>call[0]==='from'));
});
test('lifecycle endpoints use the signed-in actor and surface version conflicts',async()=>{
 for(const [handler,user,module] of [[handleCoa,coa,'coa'],[handleFinishedGoods,actor,'fg']] as const){
  for(const action of ['delete','restore']){
   const {db,calls}=fixture();
   const res=await handler(new Request(`https://example.test/?action=${action}`,{method:'POST',body:JSON.stringify({id,expectedVersion:3,reason:'Duplicate record entered',actor:'forged identity'})}),db,user,respond);
   assert.equal(res.status,200);
   assert.deepEqual(calls.find(call=>call[0]==='rpc'),['rpc','pqms_set_record_deleted',{p_module:module,p_actor:user.id,p_id:id,p_expected:3,p_deleted:action==='delete',p_reason:'Duplicate record entered'}]);
  }
  const {db}=fixture({code:'40001',message:'Record changed; refresh'});
  assert.equal((await handler(new Request('https://example.test/?action=delete',{method:'POST',body:JSON.stringify({id,expectedVersion:1,reason:'Valid delete reason'})}),db,user,respond)).status,409);
 }
});
test('unassigned/incoming users cannot reach delete RPCs',async()=>{
 for(const [handler,user] of [[handleCoa,{...actor,role:'Incoming Materials'}],[handleFinishedGoods,{...actor,finishedGoods:{...actor.finishedGoods!,sections:['intake']}}]] as const){
  const {db,calls}=fixture();
  assert.equal((await handler(new Request('https://example.test/?action=delete',{method:'POST',body:JSON.stringify({id,expectedVersion:1,reason:'Valid delete reason'})}),db,user,respond)).status,403);
  assert(!calls.some(call=>call[0]==='rpc'));
 }
});
