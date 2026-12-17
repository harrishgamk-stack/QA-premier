import {test} from "node:test";
import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";
import {getDocument,Util} from "pdfjs-dist/legacy/build/pdf.mjs";
import {extractCoaProduct,importedCoaDraft,readCoaUpload,type CoaPdfText} from "../src/lib/coa-import";
import {createCoaPdf} from "../src/lib/coa-pdf";
import type {CoaCertificate} from "../src/lib/coa-domain";

const certificate:CoaCertificate={id:"fixture",certificate_number:1,product_id:"fixture",description:"SYNTHETIC UPLOAD PRODUCT",product_details:{skuNumber:"UPLOAD-123",packSize:"1.5 L",shelfLife:"24 MONTH",market:"TEST"},batch_details:{manufacturingDate:"2026-12-01",expiryDate:"2028-12-01",batchNo:"OLD-BATCH",lotNo:"OLD-LOT",line:"1",shift:"2",dateIssued:"2026-12-02",status:"PASS"},parameters:[{name:"Appearance",specification:"Clear. Matches the reference specification with wrapped text.",result:"Conform"},{name:"pH (25°C, no air)",specification:"4.2 - 4.8",result:"4.54"},{name:"Odour",specification:"Matches standard.",result:"Conform"}],version:1};
test("Uploading a generated Premier COA recovers exact product and multiline specifications, never old batch results",async()=>{
 const bytes=await createCoaPdf(certificate,await readFile("public/templates/premier-coa-blank.pdf"));
 const task=getDocument({data:bytes,useSystemFonts:true,disableFontFace:true});
 try{
  const pdf=await task.promise,page=await pdf.getPage(1),viewport=page.getViewport({scale:1}),content=await page.getTextContent();
  const items:CoaPdfText[]=content.items.flatMap(item=>{if(!("str"in item))return [];const transform=Util.transform(viewport.transform,item.transform);return [{text:item.str,x:transform[4],y:transform[5],width:item.width,height:item.height}];});
  const imported=extractCoaProduct(items,viewport.width,viewport.height);
  assert.equal(imported.description,certificate.description);assert.deepEqual(imported.productDetails,certificate.product_details);
  assert.deepEqual(imported.parameters,certificate.parameters.map(row=>({...row,result:""})));assert.deepEqual(imported.warnings,[]);
  const draft=importedCoaDraft(imported);assert(Object.values(draft.batchDetails).every(value=>value===""));assert(draft.parameters.every(row=>row.result===""));assert(draft.updateProductDefaults);assert.equal(draft.expectedVersion,0);
  draft.parameters[0].specification="Edited before save";assert.notEqual(imported.parameters[0].specification,draft.parameters[0].specification);
 }finally{await task.destroy();}
});
test("Unreadable or unsupported tables fail explicitly; missing fields are flagged for review",()=>{
 assert.throws(()=>extractCoaProduct([],612,792),/no readable text/);
 assert.throws(()=>extractCoaProduct([{text:"Unrelated PDF",x:10,y:10,width:100,height:10}],612,792),/could not be identified/);
 const item=(text:string,x:number,y:number):CoaPdfText=>({text,x,y,width:30,height:10});
 const imported=extractCoaProduct([item("Item Description:",24,313.37),item("Specification",380,337.73),item("Appearance",42,350.45),item("Matches standard",292,350.45)],612,792);
 assert.equal(imported.parameters.length,1);assert.equal(imported.warnings.length,2);assert.equal(imported.description,"");
});
test("Upload size, extension and signature are checked before PDF parsing",async()=>{
 await assert.rejects(()=>readCoaUpload(new File(["not a pdf"],"coa.pdf")),/not a valid PDF/);
 await assert.rejects(()=>readCoaUpload(new File(["%PDF-"],"coa.txt")),/Choose a PDF/);
 await assert.rejects(()=>readCoaUpload(new File([new Uint8Array(10*1024*1024+1)],"coa.pdf")),/smaller than 10 MB/);
});
