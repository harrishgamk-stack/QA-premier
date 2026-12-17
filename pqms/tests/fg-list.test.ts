import {test} from "node:test";
import assert from "node:assert/strict";
import {fgFilterTrackingRows,fgTestingDate,validateFgDateRange} from "../src/lib/fg-list";
import type {FgCell,FgRow} from "../src/lib/fg-model";
import type {Actor} from "../src/lib/model";
const row=(sequence:number,date:FgCell,month="2026-12"):FgRow=>{const cells:FgCell[]=Array(19).fill("");cells[0]=`BATCH-${sequence}`;cells[3]=date;cells[4]="Synthetic wash";return {id:`fixture-${sequence}-${month}`,month,sequence,cells,version:1};};

test("Testing dates accept typed, ISO, day-first and Excel values without ambiguous date guessing",()=>{
 assert.equal(fgTestingDate({date:"2026-12-17T00:00:00.000Z"}),"2026-12-17");
 assert.equal(fgTestingDate("3/12/2026 12:30"),"2026-12-03");assert.equal(fgTestingDate("17-12-2026"),"2026-12-17");assert.equal(fgTestingDate("17.12.2026"),"2026-12-17");
 const serial=(Date.UTC(2026,11,17)-Date.UTC(1899,11,30))/86400000;
 assert.equal(fgTestingDate(serial+0.5),"2026-12-17");
 for(const invalid of ["31/02/2026","2026-13-01","17/12/26","NA","",null,true,Infinity])assert.equal(fgTestingDate(invalid),"");
 assert.throws(()=>validateFgDateRange({from:"2026-12-18",to:"2026-12-17"}),/From date/);assert.throws(()=>validateFgDateRange({from:"2026-02-30",to:"2026-12-17"}),/valid From/);
});
test("Latest dates sort across the full list before pagination; ties are stable and undated rows last",()=>{
 const rows=Array.from({length:121},(_,i)=>row(i+1,{date:`2026-12-${String(Math.floor(i/5)+1).padStart(2,"0")}T00:00:00.000Z`}));
 rows.push(row(122,"NA"),row(123,""),row(124,{date:"2027-01-02T00:00:00Z"},"2027-01"));
 const before=JSON.stringify(rows),sorted=fgFilterTrackingRows(rows,"2026-12",null,"");
 assert.equal(sorted.length,123);assert.equal(sorted[0].sequence,121);assert.equal(sorted[1].sequence,120);assert.equal(sorted.slice(0,50).length,50);assert.equal(sorted.at(-1)?.sequence,122);assert.equal(JSON.stringify(rows),before);
});
test("Inclusive date search crosses monthly lists, combines product search and excludes undated records",()=>{
 const rows=[row(1,{date:"2026-11-30T23:59:59Z"},"2026-11"),row(2,"1/12/2026"),row(3,"2/12/2026"),row(4,"NA"),row(5,"30/11/2026","2027-01")];
 const filtered=fgFilterTrackingRows(rows,"2026-12",{from:"2026-11-30",to:"2026-12-01"},"wash");
 assert.deepEqual(filtered.map(row=>row.sequence),[2,5,1]);assert.equal(fgFilterTrackingRows(rows,"2026-12",{from:"2026-11-30",to:"2026-12-01"},"BATCH-1").length,1);
 assert.equal(fgFilterTrackingRows(rows,"2026-12",null,"").length,3);
});
test("Tracking reads all API pages before sorting and supports monthly ranges beyond ten years",async()=>{
 process.env.NEXT_PUBLIC_PQMS_MODE="demo";
 const rows=Array.from({length:1005},(_,index)=>row(index+1,index===1004?"31/12/2026":"01/12/2026"));
 rows.push(row(1,"31/12/2026","2015-01"));
 const state={rows,audit:[],months:[{month:"2015-01",template_key:"JAN",count:1},{month:"2026-12",template_key:"DEC",count:1005}]};
 Object.defineProperty(globalThis,"localStorage",{configurable:true,value:{getItem:()=>JSON.stringify(state)}});
 const {fgTrackingListRows}=await import("../src/lib/fg-repository");
 const actor:Actor={id:"fixture",name:"KJ fixture",role:"Finished Goods",plants:[]};
 const monthly=await fgTrackingListRows(actor,"2026-12",false);assert.equal(monthly.length,1005);assert.equal(fgFilterTrackingRows(monthly,"2026-12",null,"")[0].sequence,1005);
 const all=await fgTrackingListRows(actor,"2026-12",true);assert.equal(all.length,1006);assert.equal(fgFilterTrackingRows(all,"2026-12",{from:"2026-12-31",to:"2026-12-31"},"").length,2);
});
