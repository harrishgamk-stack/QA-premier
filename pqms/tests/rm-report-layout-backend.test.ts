import {test} from 'node:test';
import assert from 'node:assert/strict';
import {rmFormLayoutId} from '../src/lib/rm-form-layout';
const {handleRawMaterials}=await import(new URL('../supabase/functions/pqms/rm.ts',import.meta.url).href);
const actor={id:'11111111-1111-4111-8111-111111111111',role:'Incoming Materials',name:'Synthetic raw operator',plants:['Plant A']};
const request=new Request('https://example.test/?action=report-template&id=22222222-2222-4222-8222-222222222222');
const respond=(body:unknown,status=200)=>new Response(JSON.stringify(body),{status});
function fixture(sheet='Synthetic form',missing=false){const reads:unknown[]=[];return{reads,db:{rpc:async(name:string,input:any)=>{assert.equal(name,'rm_read_report');assert.equal(input.p_actor,actor.id);return{data:{report:{specification_id:'saved-spec'}},error:null};},from:(table:string)=>{let id:string;const q:any={select:()=>q,eq:(_key:string,value:string)=>{id=value;reads.push([table,id]);return q;},single:async()=>({data:table==='rm_specifications'?{template_id:'source-template'}:{data:{xlsx:'private source bytes',sheet:'Synthetic form'}},error:null}),maybeSingle:async()=>({data:missing?null:{data:{templates:{'source-template':{sheet,merges:['A4:D5','B7:E7']}}}},error:null})};return q;}}};}
test('Report download combines its saved specification template with only the matching private original geometry',async()=>{
 const f=fixture();const response=await handleRawMaterials(request,f.db,actor,respond);assert.equal(response.status,200);
 assert.deepEqual(await response.json(),{xlsx:'private source bytes',sheet:'Synthetic form',merges:['A4:D5','B7:E7']});
 assert.deepEqual(f.reads,[['rm_specifications','saved-spec'],['rm_form_templates','source-template'],['rm_form_templates',rmFormLayoutId]]);
});
test('A mismatched original worksheet cannot supply geometry for another report; absence stays explicit for legacy clients',async()=>{
 const mismatch=fixture('Wrong sheet');await assert.rejects(()=>handleRawMaterials(request,mismatch.db,actor,respond),/does not match/);
 const missing=fixture('Synthetic form',true);const response=await handleRawMaterials(request,missing.db,actor,respond);assert(!('merges' in await response.json()));
});
