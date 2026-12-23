import { test } from 'node:test';
import assert from 'node:assert/strict';
import { validateDeletionRequest } from '../src/lib/record-deletion';
import { fgCanDelete, fgStaffSeed } from '../src/lib/fg-model';
import type { Actor } from '../src/lib/model';
const { handleCoa }=await import(new URL('../supabase/functions/pqms/coa.ts',import.meta.url).href);
const { handleFinishedGoods }=await import(new URL('../supabase/functions/pqms/fg.ts',import.meta.url).href);
const id='11111111-1111-4111-8111-111111111111';
const actor:Actor={id,name:'Synthetic QA',role:'Finished Goods',plants:[],finishedGoods:{staffId:'kj',department:'QA',sections:['intake','checks','release']}};
const coa:Actor={...actor,role:'Certificate of Analysis'};
const respond=(body:unknown,status=200)=>new Response(JSON.stringify(body),{status});
function fixture(error:unknown=null, rows:unknown[]=[]){
 const calls:unknown[][]=[];
 const query:Record<string,unknown>={};
 for(const key of ['select','is','not','eq','or','order','range','gte','lte','in','limit'])query[key]=(...args:unknown[])=>{calls.push([key,...args]);return query;};
 query.then=(done:(data:unknown)=>unknown)=>Promise.resolve(done({data:rows,error:null,count:rows.length}));
 const db={from:(table:string)=>{calls.push(['from',table]);return query;},rpc:async(name:string,data:unknown)=>{calls.push(['rpc',name,data]);return{data:{id},error};}};
 return{db,calls};
}
test('every assigned QA and warehouse staff member can delete; unassigned users and malformed requests are rejected',()=>{
 assert(fgCanDelete(actor));assert(fgCanDelete({...actor,role:'Administrator',finishedGoods:undefined}));
 for(const staff of fgStaffSeed)assert(fgCanDelete({...actor,finishedGoods:{staffId:staff.staff_id,department:staff.department,sections:staff.sections}}),staff.name);
 assert(!fgCanDelete({...actor,finishedGoods:{...actor.finishedGoods!,sections:[]}}));
 assert(!fgCanDelete({...actor,finishedGoods:undefined}));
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
 assert.equal((await handleFinishedGoods(new Request('https://example.test/?action=list&deleted=true'),db,{...actor,finishedGoods:{...actor.finishedGoods!,sections:[]}},respond)).status,403);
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
 for(const [handler,user] of [[handleCoa,{...actor,role:'Incoming Materials'}],[handleFinishedGoods,{...actor,finishedGoods:{...actor.finishedGoods!,sections:[]}}]] as const){
  const {db,calls}=fixture();
  assert.equal((await handler(new Request('https://example.test/?action=delete',{method:'POST',body:JSON.stringify({id,expectedVersion:1,reason:'Valid delete reason'})}),db,user,respond)).status,403);
  assert(!calls.some(call=>call[0]==='rpc'));
 }
});

test('all tracking staff can delete and restore using their signed-in identity',async()=>{
 for(const staff of fgStaffSeed)for(const action of ['delete','restore']){
  const user={...actor,finishedGoods:{staffId:staff.staff_id,department:staff.department,sections:staff.sections}};
  const {db,calls}=fixture();
  assert.equal((await handleFinishedGoods(new Request(`https://example.test/?action=${action}`,{method:'POST',body:JSON.stringify({id,expectedVersion:1,reason:'Duplicate batch entered',actor:'forged user'})}),db,user,respond)).status,200,staff.name);
  assert.equal((calls.find(call=>call[0]==='rpc')?.[2] as {p_actor:string}).p_actor,actor.id);
 }
});

test('shared deletion activity exposes real audit names and Deleted rows include who deleted them',async()=>{
 const events=[{id:'event',row_id:id,actor_name:'Sabrina',action:'Record deleted',reason:'Duplicate batch entered',before_cells:['BATCH-001'],created_at:'2026-12-23T00:00:00Z'}];
 const activity=fixture(null,events);
 const response=await handleFinishedGoods(new Request('https://example.test/?action=deletion-activity'),activity.db,actor,respond);
 assert.deepEqual((await response.json()).events,events);
 assert(activity.calls.some(call=>call[0]==='in'&&call[1]==='action'));
 assert(activity.calls.some(call=>call[0]==='limit'&&call[1]===20));
 const deleted=fixture(null,[{id,deleted_at:'2026-12-23T00:00:00Z',deleted_actor:{display_name:'Sabrina'}}]);
 const list=await handleFinishedGoods(new Request('https://example.test/?action=list&month=2026-12&deleted=true'),deleted.db,{...actor,finishedGoods:{...actor.finishedGoods!,sections:['warehouse']}},respond);
 assert.equal(list.status,200);const row=(await list.json()).rows[0];assert.equal(row.deleted_by_name,'Sabrina');assert(!('deleted_actor' in row));
});
