import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fgCanEditResult, fgHasOtherResultChanges, fgResultRoute, fgResultRoutes } from '../src/lib/fg-result-routing';
import { fgStaffSeed, type FgRow } from '../src/lib/fg-model';
import type { Actor } from '../src/lib/model';
import { applyFgChanges } from '../src/lib/fg-domain';
const person=(id:string):Actor=>{const staff=fgStaffSeed.find(staff=>staff.staff_id===id)!;return {id,name:staff.name,role:'Finished Goods',plants:[],finishedGoods:{staffId:id,department:staff.department,sections:staff.sections}};};
test('every supplied product selects its assigned result field, independent of case and punctuation',()=>{
 for(const route of fgResultRoutes)for(const product of route.products){
  assert.equal(fgResultRoute(`  ${product.toUpperCase()}  `).column,route.column,product);
  assert.equal(fgResultRoute(`${product.replaceAll(' ','-')} / batch variant`).column,route.column,product);
 }
 assert.equal(fgResultRoute('Lifebuoy Total 10').column,5);
 assert.equal(fgResultRoute('Lifebouy Charcoal').column,5);
 assert.equal(fgResultRoute('001 - Lux Shower Gel').column,5);
 assert.equal(fgResultRoute('Luxe Shampoo').column,7);
 assert.equal(fgResultRoute('Harpic Powder Regular 1kg').column,6);
 assert.equal(fgResultRoute('Artificial Rose Pink Colour').column,8);
 assert.equal(fgResultRoute('Artificial Sunlight Fragrance').column,8);
});
test('every listed product can save its assigned test without filling other results',()=>{
 for(const route of fgResultRoutes)for(const product of route.products){
  const cells=Array(19).fill('');
  const row:FgRow={id:'fixture',month:'2026-12',sequence:1,version:0,cells};
  const saved=applyFgChanges(row,person('sabrina'),{0:'TEST-BATCH',4:product,[route.column]:'Pass'},'',true);
  for(const column of [5,6,7,8])assert.equal(saved[column],column===route.column?'Pass':'-',product);
 }
});
test('backend requires a boolean override for other results and never expands role access',()=>{
 const cells=Array(19).fill('');cells[0]='TEST';cells[4]='Lifebuoy';
 const row:FgRow={id:'fixture',month:'2026-12',sequence:1,version:1,cells};
 for(const column of [6,7,8]){
  assert.throws(()=>applyFgChanges(row,person('sabrina'),{[column]:'Pass'},'Extra test'),/Edit others too/);
  assert.equal(applyFgChanges(row,person('sabrina'),{[column]:'Pass'},'Extra test',false,true)[column],'Pass');
 }
 assert.throws(()=>applyFgChanges(row,person('sabrina'),{7:'Pass'},'Extra test',false,'yes' as unknown as boolean),/valid Edit others too/);
 for(const name of ['rapidah','fatimah','aireen','masitah','ira','renuka','dines'])assert.throws(()=>applyFgChanges(row,person(name),{7:'Pass'},'Extra test',false,true),/another department/);
 assert.throws(()=>applyFgChanges(row,person('sabrina'),{4:'Fruiser',5:'Pass'},'Change product'),/Edit others too/);
 assert.equal(applyFgChanges(row,person('sabrina'),{4:'Fruiser',5:'Pass'},'Change product',false,true)[5],'Pass');
 const unknown={...row,cells:[...cells]};unknown.cells[4]='Unknown product';
 assert.throws(()=>applyFgChanges(unknown,person('sabrina'),{5:'Pass'},'Choose result'),/Edit others too/);
 assert.equal(applyFgChanges(unknown,person('sabrina'),{5:'Pass'},'Choose result',false,true)[5],'Pass');
});
test('unmatched, ambiguous and partial brand names require the explicit other-results option',()=>{
 for(const product of ['',null,'Unknown wash','Luxury cream','Superlifebuoy','Artificially coloured','Rose Artificial Colour','Harpic Liquid'])assert.equal(fgResultRoute(product).status,'unknown',String(product));
 assert.equal(fgResultRoute('Lifebuoy / Fruiser').status,'ambiguous');
 assert.equal(fgResultRoute('Lifebuoy / Fruiser').column,null);
 assert(!fgCanEditResult(person('sabrina'),5,'Unknown wash',false));
 assert(fgCanEditResult(person('sabrina'),7,'Unknown wash',true));
});
test('other-results checkbox never expands section or role access',()=>{
 for(const name of ['sabrina','dee','kj']){
  assert(fgCanEditResult(person(name),5,'Lifebuoy Total 10',false));
  for(const column of [6,7,8]){assert(!fgCanEditResult(person(name),column,'Lifebuoy',false));assert(fgCanEditResult(person(name),column,'Lifebuoy',true));}
  for(const column of [0,4,9,10,14,15,16])assert(!fgCanEditResult(person(name),column,'Lifebuoy',true));
 }
 for(const name of ['rapidah','fatimah','aireen','masitah','ira','renuka','dines'])for(const column of [5,6,7,8])assert(!fgCanEditResult(person(name),column,'Lifebuoy',true));
 assert(!fgCanEditResult({...person('kj'),role:'Incoming Materials'},5,'Lifebuoy',true));
});
test('changed product or unticked override cannot silently save pending other-result edits; saved values are preserved',()=>{
 assert(!fgHasOtherResultChanges({'5':'Pass'},'Lifebuoy'));
 assert(fgHasOtherResultChanges({'5':'Pass'},'Fruiser'));
 assert(fgHasOtherResultChanges({'7':'Fail'},'Lifebuoy'));
 assert(!fgHasOtherResultChanges({'4':'Fruiser','9':{date:'2026-12-22T00:00:00Z'}},'Fruiser'));
 const cells=Array(19).fill('');cells[0]='BATCH-FIXTURE';cells[4]='Lifebuoy';cells[6]='Historic plate count';cells[7]='Fail';cells[8]='Historic IFF';
 const row:FgRow={id:'fixture',month:'2026-12',sequence:1,version:1,cells};
 const saved=applyFgChanges(row,person('sabrina'),{'5':'Pass'},'Result entered');
 assert.equal(saved[5],'Pass');for(const column of [6,7,8])assert.equal(saved[column],cells[column]);
 assert.throws(()=>applyFgChanges(row,person('ira'),{'5':'Pass'},'Attempt outside role'),/another department/);
});
