import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { PDFDocument } from "pdf-lib";
import { canUseCoa,coaDescriptionKey,newCoaDraft,validateCoaDraft,type CoaCertificate,type CoaProduct } from "../src/lib/coa-domain";
import { createCoaPdf } from "../src/lib/coa-pdf";
import { visibleState } from "../src/lib/engine";
import { demoActors,emptyState,type Actor } from "../src/lib/model";
const actor:Actor={id:"fixture",name:"Certificate fixture",role:"Certificate of Analysis",plants:[]};
const product:CoaProduct={id:"11111111-2222-4222-8222-111111111111",description:"Synthetic fixture product",description_key:"SYNTHETIC FIXTURE PRODUCT",details:{skuNumber:"FIXTURE-SKU",packSize:"1 L",shelfLife:"24 MONTH",market:"TEST MARKET"},parameters:[{name:"Appearance",specification:"Synthetic reference specification"}],version:1};
const complete=()=>({...newCoaDraft(product),batchDetails:{manufacturingDate:"2026-12-01",expiryDate:"2028-12-01",batchNo:"FIXTURE-1001",lotNo:"NA",line:"NA",shift:"1",dateIssued:"2026-12-03",status:"PASS"},parameters:[{...product.parameters[0],result:"Conform"}]});
test("Repeated descriptions reuse product details and parameters while batch fields and results stay blank",()=>{
 const draft=newCoaDraft(product);assert.equal(coaDescriptionKey(" synthetic  fixture product "),product.description_key);assert.deepEqual(draft.productDetails,product.details);assert.equal(draft.parameters[0].result,"");assert(Object.values(draft.batchDetails).every(value=>value===""));draft.productDetails.skuNumber="CHANGED";assert.equal(product.details.skuNumber,"FIXTURE-SKU");
});
test("COA access and validation reject unrelated roles, missing new results, invalid dates and excess rows",()=>{
 assert(canUseCoa(actor));assert(!canUseCoa(demoActors[3]));assert(canUseCoa({...demoActors[3],certificateOfAnalysis:true}));assert.throws(()=>validateCoaDraft(demoActors[3],complete()),/access is required/);assert.throws(()=>validateCoaDraft(actor,newCoaDraft(product)),/Manufacturing Date/);assert.throws(()=>validateCoaDraft(actor,{...complete(),batchDetails:{...complete().batchDetails,expiryDate:"2025-01-01"}}),/Expired Date/);assert.throws(()=>validateCoaDraft(actor,{...complete(),parameters:Array(16).fill(complete().parameters[0])}),/1–15/);assert.throws(()=>validateCoaDraft(actor,{...complete(),parameters:[{...product.parameters[0],result:""}]}),/Result 1/);assert.throws(()=>validateCoaDraft(actor,{...complete(),id:product.id,expectedVersion:1,reason:""}),/Reason for edit/);
 const state=emptyState();state.specs=[{id:"private-spec"} as never];assert.equal(visibleState(state,actor).specs.length,0);
});
test("Certificate export keeps the original one-page Letter template and rejects text that cannot fit",async()=>{
 const fixture=validateCoaDraft(actor,complete());const certificate:CoaCertificate={id:product.id,certificate_number:1,product_id:product.id,description:fixture.description,product_details:fixture.productDetails,batch_details:fixture.batchDetails,parameters:fixture.parameters,version:1};
 const blank=await readFile("public/templates/premier-coa-blank.pdf"),bytes=await createCoaPdf(certificate,blank),doc=await PDFDocument.load(bytes);assert.equal(doc.getPageCount(),1);assert.equal(doc.getPage(0).getWidth(),612);assert.equal(doc.getPage(0).getHeight(),792);assert(bytes.length>100000);
 await assert.rejects(()=>createCoaPdf({...certificate,parameters:[...Array.from({length:2},(_,index)=>({name:`Parameter ${index}`,specification:"W".repeat(240),result:"Conform"}))]},blank),/too long/);
});
