import { PGlite } from "@electric-sql/pglite";
import { readFile, readdir } from "node:fs/promises";
import assert from "node:assert/strict";
import { execute } from "../src/lib/engine";
import { emptyState, Actor } from "../src/lib/model";
import { checkRawMaterialDatabase } from "./check-raw-material-database";
import { checkRmInspectionDatabase } from './check-rm-inspection-database';
async function main() {
  const db = new PGlite();
  await db.exec(`create role anon nologin;create role authenticated nologin;create role service_role nologin bypassrls;
create schema auth;create table auth.users(id uuid primary key);create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
create schema storage;create table storage.buckets(id text primary key,name text,public boolean,file_size_limit bigint,allowed_mime_types text[]);create table storage.objects(id uuid primary key default gen_random_uuid(),bucket_id text,name text);alter table storage.objects enable row level security;
create function storage.foldername(text) returns text[] language sql immutable as $$ select string_to_array(regexp_replace($1,'/[^/]+$',''),'/') $$;
grant usage on schema public,auth,storage to authenticated,anon,service_role;grant select,insert on storage.objects to authenticated;`);
  const files = (await readdir("supabase/migrations"))
    .filter((x) => x.endsWith(".sql"))
    .sort();
  for (const f of files)
    await db.exec(await readFile(`supabase/migrations/${f}`, "utf8"));
  console.log("PASS: migration applies on PostgreSQL (PGlite).");
  const tables = await db.query<{ tablename: string; rowsecurity: boolean }>(
    `select tablename,rowsecurity from pg_tables where schemaname='public'`,
  );
  assert(tables.rows.length >= 35);
  assert(tables.rows.every((t) => t.rowsecurity));
  console.log(
    `PASS: RLS enabled on all ${tables.rows.length} application tables.`,
  );
  const actor: Actor = {
    id: "11111111-1111-4111-8111-111111111111",
    name: "Database Test Warehouse",
    role: "Warehouse",
    plants: ["Plant A"],
  };
  await db.query(`insert into auth.users values($1);`, [actor.id]);
  await db.query(
    `insert into public.profiles(id,display_name,role_id) values($1,$2,$3)`,
    [actor.id, actor.name, actor.role],
  );
  await db.query(`insert into public.user_plant_access values($1,'A')`, [
    actor.id,
  ]);
  await db.exec("set role authenticated");
  await assert.rejects(
    () => db.query("select * from public.workflow_state"),
    /permission denied/,
  );
  await assert.rejects(
    () => db.query(`select public.pqms_commit(0,'{}',$1)`, [actor.id]),
    /permission denied/,
  );
  await db.exec("reset role");
  console.log(
    "PASS: authenticated clients cannot read raw repository state or invoke privileged writes.",
  );
  const s = execute(emptyState(), actor, {
    type: "register",
    data: {
      grn: "DB-TEST-GRN",
      line: "10",
      deliveryOrder: "DB-TEST-DO",
      code: "DB-MAT",
      name: "Database fixture",
      category: "RM",
      supplier: "Database fixture supplier",
      batch: "DB-BATCH",
      quantity: 100,
      uom: "kg",
      received: "2026-12-09",
      manufactured: "2026-12-01",
      plant: "Plant A",
      coa: true,
    },
  });
  await db.exec("set role service_role");
  await db.query("select public.pqms_commit($1,$2,$3)", [
    0,
    JSON.stringify(s),
    actor.id,
  ]);
  let rows = await db.query<{ count: number }>(
    "select count(*)::int as count from public.inspection_lots",
  );
  assert.equal(rows.rows[0].count, 1);
  rows = await db.query<{ count: number }>(
    "select count(*)::int as count from public.audit_logs",
  );
  assert.equal(rows.rows[0].count, 1);
  console.log(
    "PASS: atomic command projects receipt, line, batch, inspection, attempt and audit records.",
  );
  await assert.rejects(
    () =>
      db.query("select public.pqms_commit($1,$2,$3)", [
        0,
        JSON.stringify(s),
        actor.id,
      ]),
    /Workspace changed/,
  );
  await assert.rejects(
    () => db.query(`update public.audit_logs set reason='tamper'`),
    /append-only/,
  );
  console.log(
    "PASS: stale concurrent writes and audit tampering are rejected.",
  );
  await db.exec("reset role");
  await db.query(`select set_config('request.jwt.claim.sub',$1,false)`, [
    actor.id,
  ]);
  await db.exec("set role authenticated");
  const grants = await db.query<{ a: boolean; c: boolean }>(
    `select private.can_access_plant('A') a,private.can_access_plant('C') c`,
  );
  assert.equal(grants.rows[0].a, true);
  assert.equal(grants.rows[0].c, false);
  await db.query(
    `insert into storage.objects(bucket_id,name) values('qa-documents','A/test-file')`,
  );
  await assert.rejects(
    () =>
      db.query(
        `insert into storage.objects(bucket_id,name) values('qa-documents','C/test-file')`,
      ),
    /row-level security/,
  );
  console.log("PASS: private storage enforces plant upload restrictions.");
  await db.exec("reset role");
  const manager: Actor = {
    ...actor,
    id: "22222222-2222-4222-8222-222222222222",
    name: "Database Test QA Manager",
    role: "QA Manager",
  };
  const inspector: Actor = {
    ...actor,
    id: "33333333-3333-4333-8333-333333333333",
    name: "Database Test QA Inspector",
    role: "QA Inspector",
  };
  for (const user of [manager, inspector]) {
    await db.query("insert into auth.users values($1)", [user.id]);
    await db.query(
      "insert into public.profiles(id,display_name,role_id) values($1,$2,$3)",
      [user.id, user.name, user.role],
    );
    await db.query(`insert into public.user_plant_access values($1,'A')`, [
      user.id,
    ]);
  }
  let live = s;
  async function command(
    user: Actor,
    type: string,
    id?: string,
    data?: Record<string, unknown>,
  ) {
    const next = execute(live, user, { type, id, data });
    await db.exec("set role service_role");
    await db.query("select public.pqms_commit($1,$2,$3)", [
      live.version,
      JSON.stringify(next),
      user.id,
    ]);
    await db.exec("reset role");
    live = next;
  }
  await command(inspector, "create-spec", undefined, {
    code: "DB-MAT",
    name: "Database fixture",
    supplier: "Database fixture supplier",
    category: "RM",
    effective: "2026-01-01",
    reference: "Database test fixture only",
    parameters: [
      {
        id: "ph",
        name: "pH",
        group: "Laboratory",
        kind: "number",
        min: 6,
        max: 8,
        samples: 1,
        unit: "pH",
        required: true,
        method: "Meter",
        reference: "SYNTHETIC TEST",
      },
    ],
  });
  const specId = live.specs[0].id,
    lotId = live.lots[0].id;
  await command(inspector, "submit-spec", specId);
  await command(manager, "approve-spec", specId);
  await command(inspector, "verify", lotId, {
    checks: live.lots[0].documents.map((d) => ({ ...d, result: "Verified" })),
  });
  await command(inspector, "start", lotId);
  await command(inspector, "save-results", lotId, {
    readings: [
      {
        parameterId: "ph",
        values: ["7"],
        equipment: "DB-EQ-1",
        remarks: "Test fixture",
      },
    ],
    defects: [],
    attributeChecked: false,
  });
  await command(inspector, "submit", lotId);
  await command(inspector, "disposition", lotId, {
    disposition: "Approved",
    acceptedQuantity: 100,
  });
  await command(inspector, "issue-stickers", lotId, { count: 2, unit: "Drum" });
  await command(inspector, "apply-stickers", lotId);
  await command(actor, "sap-release", lotId, {
    reference: "DB-TEST-SAP",
    evidence: "Synthetic manual confirmation",
  });
  await command(actor, "warehouse-release", lotId, { reference: "DB-TEST-WH" });
  const normalized = await db.query<{
    measurements: number;
    reviews: number;
    dispositions: number;
    stickers: number;
    sap: number;
    warehouse: number;
  }>(
    `select (select count(*) from public.sample_measurements where is_current)::int measurements,(select count(*) from public.inspection_reviews)::int reviews,(select count(*) from public.material_dispositions)::int dispositions,(select count(*) from public.approved_stickers)::int stickers,(select count(*) from public.sap_release_records)::int sap,(select count(*) from public.warehouse_release_records)::int warehouse`,
  );
  assert.deepEqual(normalized.rows[0], {
    measurements: 1,
    reviews: 1,
    dispositions: 1,
    stickers: 2,
    sap: 1,
    warehouse: 1,
  });
  console.log(
    "PASS: full RM workflow persists approved specifications, measurements, review, stickers, SAP and warehouse release.",
  );
  await db.exec("set role service_role");
  await assert.rejects(
    () =>
      db.query(
        `update public.inspection_attempts set payload=jsonb_set(payload,'{reason}','"tampered"')`,
      ),
    /immutable/,
  );
  await assert.rejects(
    () =>
      db.query(
        `update public.specification_versions set payload=jsonb_set(payload,'{name}','"tampered"')`,
      ),
    /immutable/,
  );
  console.log(
    "PASS: PostgreSQL blocks changes to completed attempts and approved specification content.",
  );
  await db.exec("reset role");
  const kjId = "aaaaaaaa-2222-4222-8222-222222222222", iraId = "bbbbbbbb-3333-4333-8333-333333333333", fgId = "cccccccc-4444-4444-8444-444444444444";
  await db.query("insert into auth.users values($1),($2)", [kjId, iraId]);
  await db.query("insert into public.profiles(id,display_name,role_id) values($1,'KJ','Finished Goods'),($2,'Ira','Finished Goods')", [kjId, iraId]);
  await db.query("update public.fg_staff set user_id=$1 where staff_id='kj'", [kjId]);
  await db.query("update public.fg_staff set user_id=$1 where staff_id='ira'", [iraId]);
  const fgCells = Array(19).fill(""); fgCells[0] = "FG-DATABASE-TEST"; fgCells[4] = "Synthetic database test product";
  for (const column of [5, 6, 7, 8]) fgCells[column] = "-";
  await db.exec("set role authenticated");
  await assert.rejects(() => db.query("select cells from public.fg_tracking_rows"), /permission denied/);
  await assert.rejects(() => db.query("select public.fg_write_row($1,'2027-01',$2::jsonb,0,$3,'Create')", [fgId, JSON.stringify(fgCells), kjId]), /permission denied/);
  await db.exec("set role service_role");
  await db.query("select public.fg_write_row($1,'2027-01',$2::jsonb,0,$3,'Create')", [fgId, JSON.stringify(fgCells), kjId]);
  const warehouse = [...fgCells]; warehouse[16] = "D";
  await assert.rejects(() => db.query("select public.fg_write_row($1,'2027-01',$2::jsonb,1,$3,'Dispatch')", [fgId, JSON.stringify(warehouse), kjId]), /another department/);
  await assert.rejects(() => db.query("select public.fg_write_row($1,'2027-01',$2::jsonb,1,$3,'Dispatch')", [fgId, JSON.stringify(warehouse), iraId]), /QA release/);
  const approved = [...fgCells]; approved[14] = "Y"; approved[15] = "KJ";
  await db.query("select public.fg_write_row($1,'2027-01',$2::jsonb,1,$3,'Reviewed by KJ')", [fgId, JSON.stringify(approved), kjId]);
  const dispatched = [...approved]; dispatched[16] = "D"; dispatched[18] = "DO-FG-TEST";
  await db.query("select public.fg_write_row($1,'2027-01',$2::jsonb,2,$3,'Warehouse dispatch')", [fgId, JSON.stringify(dispatched), iraId]);
  await assert.rejects(() => db.query("select public.fg_write_row($1,'2027-01',$2::jsonb,2,$3,'Stale dispatch')", [fgId, JSON.stringify(dispatched), iraId]), /changed/);
  await assert.rejects(() => db.query("update public.fg_tracking_audit set reason='tampered'"), /permission denied/);
  const fgResult = await db.query<{ cells: unknown[]; version: number }>("select cells,version from public.fg_tracking_rows where id=$1", [fgId]);
  assert.equal(fgResult.rows[0].cells[15], "KJ"); assert.equal(fgResult.rows[0].version, 3);
  console.log("PASS: Finished Goods enforces named section boundaries, signed release, warehouse release order, optimistic concurrency and private append-only audit.");
  const testingId = "cccccccc-4444-4444-8444-555555555555";
  const writeTesting = (cells: unknown[], version: number, who = kjId) => db.query<{ row: { cells: unknown[]; version: number } }>("select public.fg_write_row($1,'2027-02',$2::jsonb,$3,$4,'Testing rule verification') as row", [testingId, JSON.stringify(cells), version, who]);
  const pending = await writeTesting(fgCells, 0);
  assert.deepEqual(pending.rows[0].row.cells.slice(5,9), ["-", "-", "-", "-"]);
  const iffTests = [...fgCells]; iffTests[4] = "Artificial Rose Pink Colour"; iffTests[8] = "Pass";
  const iff = await writeTesting(iffTests, 1);
  assert.equal(iff.rows[0].row.cells[5], "-");
  assert.equal(iff.rows[0].row.cells[8], "Pass");
  const unauthorized = [...iffTests]; unauthorized[8] = "Fail";
  await assert.rejects(() => writeTesting(unauthorized, 2, iraId), /another department/);
  const savedProduct = [...iffTests]; savedProduct[4] = "  4 Sunlight   Lime Ecotech  ";
  await writeTesting(savedProduct, 2);
  const productNames = await db.query<{ names: string[] }>("select public.fg_product_names() as names");
  assert(productNames.rows[0].names.includes("4 Sunlight Lime Ecotech"));
  assert.equal(productNames.rows[0].names.filter(name => name === fgCells[4]).length, 1);
  await db.exec("set role authenticated");
  await assert.rejects(() => db.query("select public.fg_product_names()"), /permission denied/);
  await db.exec("set role service_role");
  console.log("PASS: Product-specific tests can save independently of Celsis; existing section grants remain enforced.");
  console.log("PASS: Saved product suggestions span months, normalize duplicates and remain private to the authorized repository.");
  await db.exec("reset role");
  const fgAdminId = "dddddddd-5555-4555-8555-555555555555";
  await db.query("insert into auth.users values($1)", [fgAdminId]);
  await db.query("insert into public.profiles(id,display_name,role_id) values($1,'FG Test Administrator','Administrator')", [fgAdminId]);
  await db.exec("set role service_role");
  const legacyBlank = [...fgCells]; legacyBlank[0] = "";
  const legacyNumber = [...fgCells]; legacyNumber[0] = 2026121601;
  const importFixture = [{ sequence: 1, source_row: 10, cells: legacyBlank }, { sequence: 2, source_row: 11, cells: legacyNumber }];
  await db.query("select public.fg_import_rows($1,'2026-12',$2::jsonb,$3,'synthetic.xlsx','DEC',2)", [fgAdminId, JSON.stringify(importFixture), "0".repeat(64)]);
  const legacyRows = await db.query<{ id: string; cells: unknown[] }>("select id,cells from public.fg_tracking_rows where month='2026-12' order by sequence");
  for (const row of legacyRows.rows) {
    const changed = [...row.cells]; changed[16] = "ND";
    await db.query("select public.fg_write_row($1,'2026-12',$2::jsonb,1,$3,'Warehouse tracking')", [row.id, JSON.stringify(changed), iraId]);
  }
  const preserved = await db.query<{ cells: unknown[] }>("select cells from public.fg_tracking_rows where month='2026-12' order by sequence");
  assert.equal(preserved.rows[0].cells[0], ""); assert.equal(preserved.rows[1].cells[0], 2026121601);
  const retry = await db.query<{ result: { imported: number } }>("select public.fg_import_rows($1,'2026-12',$2::jsonb,$3,'synthetic.xlsx','DEC',2) as result", [fgAdminId, JSON.stringify(importFixture), "0".repeat(64)]);
  assert.equal(retry.rows[0].result.imported, 0);
  console.log("PASS: historical blank/numeric batch identifiers remain unchanged during warehouse edits and import retries do not overwrite updates.");
  await db.exec("reset role");
  await db.query("update public.profiles set can_manage_users=true where id=$1", [kjId]);
  const accessChange = { id: iraId, role: "Finished Goods", active: true, canManageUsers: false, plants: [], deniedCommands: [], version: 1, finishedGoods: { department: "Warehouse", sections: [] }, reason: "Make warehouse view only" };
  await db.exec("set role authenticated");
  await assert.rejects(() => db.query("select public.pqms_update_user_access($1,$2::jsonb)", [kjId, JSON.stringify(accessChange)]), /permission denied/);
  await db.exec("set role service_role");
  await assert.rejects(() => db.query("select public.pqms_update_user_access($1,$2::jsonb)", [iraId, JSON.stringify({ ...accessChange, id: kjId })]), /User Access permission/);
  await assert.rejects(() => db.query("select public.pqms_update_user_access($1,$2::jsonb)", [kjId, JSON.stringify({ ...accessChange, role: "Administrator", plants: ["A"] })]), /Only an Administrator/);
  await assert.rejects(() => db.query("select public.pqms_update_user_access($1,$2::jsonb)", [kjId, JSON.stringify({ ...accessChange, id: kjId })]), /own permissions/);
  await db.query("select public.pqms_update_user_access($1,$2::jsonb)", [kjId, JSON.stringify(accessChange)]);
  await assert.rejects(() => db.query("select public.pqms_update_user_access($1,$2::jsonb)", [kjId, JSON.stringify(accessChange)]), /changed/);
  const revoked = [...dispatched]; revoked[18] = "DENIED-DO";
  await assert.rejects(() => db.query("select public.fg_write_row($1,'2027-01',$2::jsonb,3,$3,'Revoked warehouse access')", [fgId, JSON.stringify(revoked), iraId]), /another department/);
  const accessRows = await db.query<{ count: number }>("select count(*)::int as count from public.user_access_audit");
  assert.equal(accessRows.rows[0].count, 1);
  await assert.rejects(() => db.query("update public.user_access_audit set reason='tampered'"), /permission denied/);
  await db.query("select public.pqms_update_user_access($1,$2::jsonb)", [fgAdminId, JSON.stringify({ ...accessChange, version: 2, role: "QA Inspector", plants: ["A"], deniedCommands: ["verify"], canManageUsers: true, reason: "Assign incoming QA with restrictions" })]);
  const roleChange = await db.query<{ role_id: string; access_version: number; can_manage_users: boolean }>("select role_id,access_version,can_manage_users from public.profiles where id=$1", [iraId]);
  assert.deepEqual(roleChange.rows[0], { role_id: "QA Inspector", access_version: 3, can_manage_users: true });
  const deniedOperation = await db.query<{ allowed: boolean }>("select allowed from public.user_permissions where user_id=$1 and permission='verify'", [iraId]);
  assert.equal(deniedOperation.rows[0].allowed, false);
  console.log("PASS: User Access enforces delegation, Administrator boundaries, self-change protection, atomic updates, immediate section revocation, operation restrictions, stale-edit rejection and private immutable history.");
  await db.exec("reset role");
  const coaUserId="eeeeeeee-6666-4666-8666-666666666666",coaId1="ffffffff-7777-4777-8777-777777777777",coaId2="abababab-8888-4888-8888-888888888888";
  await db.query("insert into auth.users values($1)",[coaUserId]);
  await db.query("insert into public.profiles(id,display_name,role_id) values($1,'Certificate fixture','Certificate of Analysis')",[coaUserId]);
  const coaInput={expectedVersion:0,description:"Synthetic COA Fixture",productDetails:{skuNumber:"FIXTURE-SKU",packSize:"1 L",shelfLife:"24 MONTH",market:"TEST"},batchDetails:{manufacturingDate:"2026-12-01",expiryDate:"2028-12-01",batchNo:"FIXTURE-ONE",lotNo:"NA",line:"NA",shift:"1",dateIssued:"2026-12-03",status:"PASS"},parameters:[{name:"Appearance",specification:"Original synthetic specification",result:"Conform"}],updateProductDefaults:true,reason:"Certificate created"};
  await db.exec("set role authenticated");
  await assert.rejects(()=>db.query("select * from public.coa_certificates"),/permission denied/);
  await assert.rejects(()=>db.query("select public.coa_write_certificate($1,$2,$3::jsonb)",[coaUserId,coaId1,JSON.stringify(coaInput)]),/permission denied/);
  await db.exec("set role service_role");
  await assert.rejects(()=>db.query("select public.coa_write_certificate($1,$2,$3::jsonb)",[kjId,coaId1,JSON.stringify(coaInput)]),/access is required/);
  const coaFirst=await db.query<{row:{product_id:string;version:number}}>("select to_jsonb(public.coa_write_certificate($1,$2,$3::jsonb)) as row",[coaUserId,coaId1,JSON.stringify(coaInput)]);
  const coaProductId=coaFirst.rows[0].row.product_id;
  await db.query("select public.coa_write_certificate($1,$2,$3::jsonb)",[coaUserId,coaId2,JSON.stringify({...coaInput,description:"  synthetic   coa fixture  ",productId:coaProductId,productVersion:1,updateProductDefaults:false,batchDetails:{...coaInput.batchDetails,batchNo:"FIXTURE-TWO"},parameters:[{...coaInput.parameters[0],result:"Fresh batch result"}]})]);
  const productCount=await db.query<{count:number}>("select count(*)::int as count from public.coa_products");assert.equal(productCount.rows[0].count,1);
  const changedCoa={...coaInput,expectedVersion:1,productId:coaProductId,productVersion:1,reason:"Correct the specification for future batches",parameters:[{...coaInput.parameters[0],specification:"Updated synthetic specification"}]};
  await db.query("select public.coa_write_certificate($1,$2,$3::jsonb)",[coaUserId,coaId1,JSON.stringify(changedCoa)]);
  await assert.rejects(()=>db.query("select public.coa_write_certificate($1,$2,$3::jsonb)",[coaUserId,coaId1,JSON.stringify(changedCoa)]),/changed/);
  const snapshot=await db.query<{parameters:{specification:string;result:string}[]}>("select parameters from public.coa_certificates where id=$1",[coaId2]);assert.equal(snapshot.rows[0].parameters[0].specification,"Original synthetic specification");assert.equal(snapshot.rows[0].parameters[0].result,"Fresh batch result");
  await assert.rejects(()=>db.query("update public.coa_audit set reason='tampered'"),/permission denied/);
  await db.query("select public.pqms_update_user_access($1,$2::jsonb)",[fgAdminId,JSON.stringify({id:kjId,role:"Finished Goods",active:true,canManageUsers:true,plants:[],version:1,deniedCommands:[],finishedGoods:{department:"QA",sections:["intake","checks","release"]},certificateOfAnalysis:true,reason:"Delegate Certificate of Analysis access"})]);
  const coaGrant=await db.query<{allowed:boolean}>("select private.can_use_coa($1) as allowed",[kjId]);assert.equal(coaGrant.rows[0].allowed,true);
  console.log("PASS: COA enforces private access, normalized product reuse, saved details and parameter snapshots, fresh batch results, audited edits, stale-write rejection and delegated module access.");
  const deletion=(module:string,id:string,version:number,deleted:boolean,user=kjId,reason='Synthetic record lifecycle test')=>db.query<{row:{version:number;deleted_at:string|null;deleted_by:string|null}}>('select public.pqms_set_record_deleted($1,$2,$3,$4,$5,$6) as row',[module,user,id,version,deleted,reason]);
  await db.exec('set role authenticated');
  await assert.rejects(()=>deletion('coa',coaId1,2,true,coaUserId),/permission denied/);
  await db.exec('set role service_role');
  await assert.rejects(()=>deletion('fg',fgId,3,true,coaUserId),/approval tracking staff access/);
  await assert.rejects(()=>deletion('coa',coaId1,2,true,iraId),/access is required/);
  await assert.rejects(()=>deletion('coa',coaId1,2,true,coaUserId,'bad'),/reason/);
  await assert.rejects(()=>deletion('coa',coaId1,1,true,coaUserId),/changed/);
  const deletedCoa=(await deletion('coa',coaId1,2,true,coaUserId)).rows[0].row;
  assert.equal(deletedCoa.version,3);assert(deletedCoa.deleted_at);assert.equal(deletedCoa.deleted_by,coaUserId);
  await assert.rejects(()=>db.query('select public.coa_write_certificate($1,$2,$3::jsonb)',[coaUserId,coaId1,JSON.stringify({...changedCoa,expectedVersion:3,updateProductDefaults:false})]),/Restore the deleted record/);
  assert.equal((await db.query<{count:number}>('select count(*)::int as count from public.coa_certificates where deleted_at is null')).rows[0].count,1);
  assert.equal((await db.query<{count:number}>('select count(*)::int as count from public.coa_products')).rows[0].count,1);
  const restoredCoa=(await deletion('coa',coaId1,3,false,coaUserId)).rows[0].row;
  assert.equal(restoredCoa.version,4);assert.equal(restoredCoa.deleted_at,null);
  await assert.rejects(()=>deletion('coa',coaId1,3,true,coaUserId),/changed/);
  const lifecycleAudit=await db.query<{reason:string;before_certificate:{version:number};after_certificate:{version:number}}>('select reason,before_certificate,after_certificate from public.coa_audit where certificate_id=$1 order by created_at desc',[coaId1]);
  assert.match(lifecycleAudit.rows[0].reason,/Record restored/);assert.equal(lifecycleAudit.rows[0].before_certificate.version,3);assert.equal(lifecycleAudit.rows[0].after_certificate.version,4);
  const deletedFg=(await deletion('fg',fgId,3,true)).rows[0].row;assert.equal(deletedFg.version,4);
  await assert.rejects(()=>db.query("select public.fg_write_row($1,'2027-01',$2::jsonb,4,$3,'Attempt deleted edit')",[fgId,JSON.stringify(dispatched),kjId]),/Restore the deleted record/);
  await assert.rejects(()=>deletion('fg',fgId,3,false),/changed/);
  await db.exec('reset role');
  await db.query("update public.fg_staff set sections=array[]::text[] where user_id=$1",[kjId]);
  await db.exec('set role service_role');
  await assert.rejects(()=>deletion('fg',fgId,4,false),/approval tracking staff access/);
  await db.exec('reset role');
  await db.query("update public.fg_staff set sections=array['intake','checks','release'] where user_id=$1",[kjId]);
  await db.exec('set role service_role');
  await deletion('fg',fgId,4,false);
  let staffDeletionVersion=5;
  for(const section of ['intake','checks','release','warehouse']){
    await db.exec('reset role');
    await db.query("update public.fg_staff set sections=array[$2]::text[] where user_id=$1",[kjId,section]);
    await db.exec('set role service_role');
    const deletedByStaff=(await deletion('fg',fgId,staffDeletionVersion++,true)).rows[0].row;
    assert.equal(deletedByStaff.deleted_by,kjId);
    const namedDeletion=await db.query<{actor_name:string;actor_id:string;reason:string;detail:{after:{deleted_by:string}}}>("select actor_name,actor_id,reason,detail from public.fg_tracking_audit where row_id=$1 and action='Record deleted' order by created_at desc,id desc limit 1",[fgId]);
    assert.equal(namedDeletion.rows[0].actor_name,'KJ');assert.equal(namedDeletion.rows[0].actor_id,kjId);assert.equal(namedDeletion.rows[0].detail.after.deleted_by,kjId);
    await deletion('fg',fgId,staffDeletionVersion++,false);
  }
  await db.exec('reset role');
  await db.query("update public.fg_staff set sections=array['intake','checks','release'] where user_id=$1",[kjId]);
  await db.exec('set role service_role');
  const legacyId=legacyRows.rows[0].id;
  await deletion('fg',legacyId,2,true,fgAdminId);
  const deletedRetry=await db.query<{result:{imported:number;complete:boolean}}>("select public.fg_import_rows($1,'2026-12',$2::jsonb,$3,'synthetic.xlsx','DEC',2) as result",[fgAdminId,JSON.stringify(importFixture),'0'.repeat(64)]);
  assert.equal(deletedRetry.rows[0].result.imported,0);assert.equal(deletedRetry.rows[0].result.complete,true);
  assert((await db.query<{deleted_at:string}>('select deleted_at from public.fg_tracking_rows where id=$1',[legacyId])).rows[0].deleted_at);
  await deletion('fg',legacyId,3,false,fgAdminId);
  const restoredLegacy=(await db.query<{cells:unknown[];source_row:number;sequence:number}>('select cells,source_row,sequence from public.fg_tracking_rows where id=$1',[legacyId])).rows[0];
  assert.equal(restoredLegacy.cells[0],'');assert.equal(restoredLegacy.source_row,10);assert.equal(restoredLegacy.sequence,1);
  await db.exec('reset role');
  await db.query("update public.profiles set active=false where id=$1",[coaUserId]);
  await db.exec('set role service_role');
  await assert.rejects(()=>deletion('coa',coaId1,4,true,coaUserId),/No active access/);
  console.log('PASS: recoverable COA/FG deletion enforces active module/section access, reasons, version conflicts, edit guards, immutable history, preserved defaults/source keys, safe import retries and exact restoration.');
  await checkRawMaterialDatabase(db);
  await checkRmInspectionDatabase(db);
  await db.close();
}
main().catch((e) => {
  console.error(e.message);
  console.error({
    code: e.code,
    position: e.position,
    where: e.where,
    detail: e.detail,
  });
  if (e.query && e.position) {
    const at = Number(e.position);
    console.error(e.query.slice(Math.max(0, at - 150), at + 150));
  }
  process.exitCode = 1;
});
