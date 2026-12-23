// Prepare private, append-only layout metadata; never publish company source files.
import {readFile,writeFile,mkdir} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {basename} from 'node:path';
import Excel from 'exceljs';
import {rmFormLayoutId,rmFormMerges} from '../src/lib/rm-form-layout';
const sourcePath=process.argv[2],actorEmail=process.argv[3];
if(!sourcePath||!actorEmail||!/^\S+@\S+\.\S+$/.test(actorEmail))throw Error('Pass the original workbook and the authorising administrator email.');
const bytes=await readFile(sourcePath),book=new Excel.Workbook();await book.xlsx.load(bytes as any);
const templates:Record<string,{sheet:string;merges:string[];printArea:string|null}>={};
for(const sheet of book.worksheets){
 if(sheet.getCell('F4').value==null||sheet.getCell('F4').text.trim()!=='QA-FO-G33-05')continue;
 const id=createHash('sha256').update(bytes).update(sheet.name).digest('hex');
 templates[id]={sheet:sheet.name,merges:rmFormMerges(sheet.model.merges),printArea:sheet.pageSetup.printArea||null};
}
if(Object.keys(templates).length!==46)throw Error('Expected the 46 supplied G33-05 forms.');
const metadata={kind:'original-form-layout',version:1,sourceFile:basename(sourcePath),sourceHash:createHash('sha256').update(bytes).digest('hex'),templates};
const q=(value:string)=>"'"+value.replaceAll("'","''")+"'";
const sql=`begin;
do $layout$ declare person public.profiles; added text; begin
 select p.* into person from public.profiles p join auth.users u on u.id=p.id where lower(u.email)=lower(${q(actorEmail)}) and p.active and p.role_id='Administrator';
 if person.id is null then raise exception 'An active authorising administrator is required'; end if;
 insert into public.rm_form_templates(id,data) values(${q(rmFormLayoutId)},${q(JSON.stringify(metadata))}::jsonb) on conflict do nothing returning id into added;
 if added is not null then
  insert into public.rm_audit(entity_type,entity_id,action,actor_id,actor_name,reason,before_data,after_data) values('form-layout',added,'Original report layout restored',person.id,person.display_name,'Restore original merged-cell geometry for G33-05 downloads; delivery records and specification limits remain unchanged',null,jsonb_build_object('source_file',${q(metadata.sourceFile)},'source_hash',${q(metadata.sourceHash)},'form_count',46,'version',1));
 end if;
end $layout$;
commit;
select id,(select count(*) from jsonb_object_keys(data->'templates')) as original_form_layouts from public.rm_form_templates where id=${q(rmFormLayoutId)};
`;
await mkdir('tmp/farez-live',{recursive:true});
await writeFile('tmp/farez-live/original-layout.json',JSON.stringify(metadata));
await writeFile('tmp/farez-live/original-layout.sql',sql);
console.log(JSON.stringify({forms:46,sqlBytes:Buffer.byteLength(sql),dataChanges:'one private append-only layout manifest and audit entry; no delivery edits'}));
