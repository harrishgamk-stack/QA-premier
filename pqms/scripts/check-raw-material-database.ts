import type { PGlite } from "@electric-sql/pglite";
import assert from "node:assert/strict";
import { execute } from "../src/lib/engine";
import type { Actor, State } from "../src/lib/model";
import { rmNewDraft, type RmDraft, type RmRecord } from "../src/lib/rm-domain";
export async function checkRawMaterialDatabase(db: PGlite) {
  await db.exec("reset role");
  const admin: Actor = {
      id: crypto.randomUUID(),
      name: "RM fixture administrator",
      role: "Administrator",
      plants: ["Plant A", "Plant C"],
    },
    qa: Actor = {
      id: crypto.randomUUID(),
      name: "RM fixture inspector",
      role: "QA Inspector",
      plants: ["Plant A"],
    },
    qa2: Actor = {
      id: crypto.randomUUID(),
      name: "RM fixture inspector two",
      role: "QA Inspector",
      plants: ["Plant A"],
    },
    outsider: Actor = {
      id: crypto.randomUUID(),
      name: "RM fixture warehouse",
      role: "Warehouse",
      plants: ["Plant C"],
    };
  for (const actor of [admin, qa, qa2, outsider]) {
    await db.query("insert into auth.users values($1)", [actor.id]);
    await db.query(
      "insert into public.profiles(id,display_name,role_id)values($1,$2,$3)",
      [actor.id, actor.name, actor.role],
    );
    for (const plant of actor.plants)
      await db.query("insert into public.user_plant_access values($1,$2)", [
        actor.id,
        plant === "Plant A" ? "A" : "C",
      ]);
  }
  await db.exec("set role authenticated");
  await assert.rejects(
    () => db.query("select * from public.rm_records"),
    /permission denied/,
  );
  await assert.rejects(
    () => db.query("select public.rm_bootstrap($1)", [qa.id]),
    /permission denied/,
  );
  await db.exec("reset role");
  await db.exec("set role service_role");
  const rpc = async <T>(name: string, actor: Actor, args: unknown[] = []) => {
    const values = [actor.id, ...args],
      query = `select public.${name}(${values.map((_, i) => `$${i + 1}`).join(",")}) as value`;
    return (await db.query<{ value: T }>(query, values)).rows[0].value;
  };
  const supplier = {
    id: crypto.randomUUID(),
    code: "SYN-RM-S1",
    name: "Synthetic supplier one",
    contact: "",
    approval: "Approved",
    active: true,
    version: 0,
  };
  const alternate = {
    ...supplier,
    id: crypto.randomUUID(),
    code: "SYN-RM-S2",
    name: "Synthetic alternative supplier",
  };
  const rejected = {
    ...supplier,
    id: crypto.randomUUID(),
    code: "SYN-RM-S3",
    name: "Synthetic rejected supplier",
    approval: "Rejected",
  };
  for (const item of [supplier, alternate, rejected])
    await rpc("rm_write_master", admin, ["supplier", JSON.stringify(item)]);
  const material = {
    id: crypto.randomUUID(),
    code: "SYN-RM-M1",
    name: "Synthetic register material",
    default_supplier_id: supplier.id,
    suppliers: [supplier.id, alternate.id, rejected.id],
    default_plant: "GMP",
    uom: "drum",
    kg_factor: 5,
    active: true,
    version: 0,
  };
  await rpc("rm_write_master", admin, ["material", JSON.stringify(material)]);
  await assert.rejects(
    () =>
      rpc("rm_write_master", qa, [
        "material",
        JSON.stringify({
          ...material,
          id: crypto.randomUUID(),
          code: "FORBIDDEN",
        }),
      ]),
    /QA administrator/,
  );
  const draft = (index: number): RmDraft => ({
    ...rmNewDraft(),
    materialId: material.id,
    supplierId: alternate.id,
    plant: "GMP",
    date: "2026-12-18",
    deliveryOrder: `SYN-DO-${index}`,
    lotNumber: `SYN-LOT-${index}`,
    quantity: 2,
    qtyKg: 999,
    coa: "Pending verification",
  });
  await assert.rejects(
    () => rpc("rm_save_record", qa, [JSON.stringify(draft(0))]),
    /mapping/,
  );
  const config = {
    prefix: "TEST/",
    suffix: "/R",
    width: 4,
    next_number: 900,
    version: 1,
    gmp: "A",
    ld: "C",
    reason: "Synthetic numbering fixture; not company configuration",
  };
  await assert.rejects(
    () => rpc("rm_configure", qa, [JSON.stringify(config)]),
    /Administrator setup/,
  );
  await rpc("rm_configure", admin, [JSON.stringify(config)]);
  const entries = await Promise.all(
    Array.from({ length: 8 }, (_, i) =>
      rpc<RmRecord>("rm_save_record", i % 2 ? qa : qa2, [
        JSON.stringify({
          ...draft(i),
          sign: "FORGED SIGN",
          status: "Approved",
        }),
      ]),
    ),
  );
  assert.equal(new Set(entries.map((row) => row.analysis_no)).size, 8);
  assert.deepEqual(
    entries.map((row) => row.analysis_no).sort(),
    Array.from({ length: 8 }, (_, i) => `TEST/0${900 + i}/R`),
  );
  assert(
    entries.every(
      (row) => row.data.qtyKg === 10 && row.data.sign !== "FORGED SIGN",
    ),
  );
  const defaultSupplier = await db.query<{ default_supplier_id: string }>(
    "select default_supplier_id from public.rm_materials where id=$1",
    [material.id],
  );
  assert.equal(defaultSupplier.rows[0].default_supplier_id, supplier.id);
  const list = await rpc<{ rows: RmRecord[]; count: number }>(
    "rm_read_register",
    qa,
    [JSON.stringify({ size: 50 })],
  );
  assert.equal(list.count, 8);
  assert(
    list.rows.every(
      (row) =>
        row.status === "Pending inspection" &&
        row.coa === "Pending verification",
    ),
  );
  const outsiderList = await rpc<{ count: number }>(
    "rm_read_register",
    outsider,
    [JSON.stringify({})],
  );
  assert.equal(outsiderList.count, 0);
  await assert.rejects(
    () => rpc("rm_save_record", outsider, [JSON.stringify(draft(50))]),
    /QA sign-off/,
  );
  const beforeFailure = await rpc<{ next_number: number }>(
    "rm_bootstrap",
    admin,
  ).then(
    (value) =>
      (value as unknown as { numbering: { next_number: number } }).numbering
        .next_number,
  );
  await assert.rejects(
    () =>
      rpc("rm_save_record", qa, [
        JSON.stringify({ ...draft(20), supplierId: rejected.id }),
      ]),
    /approved supplier/,
  );
  await assert.rejects(
    () =>
      rpc("rm_save_record", qa, [
        JSON.stringify({ ...draft(21), quantity: 0 }),
      ]),
    /Quantity/,
  );
  await assert.rejects(
    () =>
      rpc("rm_save_record", qa, [
        JSON.stringify({ ...draft(22), quantity: null }),
      ]),
    /Incomplete/,
  );
  await assert.rejects(
    () =>
      rpc("rm_save_record", qa, [
        JSON.stringify({
          ...draft(23),
          coa: "Verified",
          coaPresent: false,
          coaReason: "Paper review",
        }),
      ]),
    /present/,
  );
  await assert.rejects(
    () =>
      rpc("rm_save_record", qa, [
        JSON.stringify({ ...draft(24), lotNumber: "SYN-LOT-0" }),
      ]),
    /Potential repeated/,
  );
  const afterFailure = (
    await rpc<{ numbering: { next_number: number } }>("rm_bootstrap", admin)
  ).numbering.next_number;
  assert.equal(beforeFailure, afterFailure);
  const repeat = await rpc<RmRecord>("rm_save_record", qa, [
    JSON.stringify({
      ...draft(24),
      lotNumber: "SYN-LOT-0",
      duplicateReason: "Separate legitimate repeat delivery",
    }),
  ]);
  await rpc("rm_void_record", qa, [
    repeat.id,
    repeat.version,
    "Synthetic cancelled delivery",
  ]);
  const afterVoid = await rpc<RmRecord>("rm_save_record", qa, [
    JSON.stringify(draft(25)),
  ]);
  assert.notEqual(afterVoid.analysis_no, repeat.analysis_no);
  await assert.rejects(
    () =>
      rpc("rm_configure", admin, [
        JSON.stringify({ ...config, version: 2, next_number: 900 }),
      ]),
    /cannot move backwards/,
  );
  const old = entries[0],
    changed = {
      ...old.data,
      version: old.version,
      remarks: "Synthetic correction",
      reason: "Correct the intake remark",
    };
  const corrected = await rpc<RmRecord>("rm_save_record", qa, [
    JSON.stringify(changed),
  ]);
  assert.equal(corrected.analysis_no, old.analysis_no);
  assert.equal(corrected.version, 2);
  await rpc("rm_write_master", admin, [
    "material",
    JSON.stringify({
      ...material,
      version: 1,
      kg_factor: 100,
      reason: "Synthetic future delivery conversion update",
    }),
  ]);
  const snapshotCorrection = await rpc<RmRecord>("rm_save_record", qa, [
    JSON.stringify({
      ...corrected.data,
      version: corrected.version,
      reason: "Correct a note after master change",
    }),
  ]);
  assert.equal(snapshotCorrection.data.qtyKg, 10);
  assert.equal(snapshotCorrection.data.material.kg_factor, 5);
  await assert.rejects(
    () => rpc("rm_save_record", qa, [JSON.stringify(changed)]),
    /Record changed/,
  );
  await assert.rejects(
    () =>
      rpc("rm_save_record", qa, [
        JSON.stringify({
          ...corrected.data,
          version: null,
          reason: "Invalid null version",
        }),
      ]),
    /Incomplete/,
  );
  await assert.rejects(
    () =>
      rpc("rm_save_record", qa, [
        JSON.stringify({
          ...snapshotCorrection.data,
          version: snapshotCorrection.version,
          reason: "",
        }),
      ]),
    /Reason for correction/,
  );
  const oldCount = (
    await rpc<{ count: number }>("rm_read_register", qa, ["{}"])
  ).count;
  const historical = {
    draft: { ...draft(100), duplicateReason: "Historical fixture delivery" },
    historical: {
      analysisNo: "TEST/9999/R",
      coa: "OK",
      sign: "Legacy source person",
      row: 10,
    },
  };
  const invalid = {
    draft: { ...draft(101), quantity: -1 },
    historical: { analysisNo: "SYN-INVALID", coa: "", sign: "", row: 11 },
  };
  await assert.rejects(
    () =>
      rpc("rm_import_records", qa, [
        JSON.stringify([historical, invalid]),
        "a".repeat(64),
        "Synthetic fixture.xlsx",
      ]),
    /Quantity/,
  );
  assert.equal(
    (await rpc<{ count: number }>("rm_read_register", qa, ["{}"])).count,
    oldCount,
  );
  const imported = await rpc<{ imported: number; duplicates: number }>(
    "rm_import_records",
    qa,
    [JSON.stringify([historical]), "a".repeat(64), "Synthetic fixture.xlsx"],
  );
  assert.equal(imported.imported, 1);
  const replay = await rpc<{ duplicates: number }>("rm_import_records", qa, [
    JSON.stringify([historical]),
    "a".repeat(64),
    "Synthetic fixture.xlsx",
  ]);
  assert.equal(replay.duplicates, 1);
  const historicalRow = (
    await rpc<{ rows: RmRecord[] }>("rm_read_register", qa, [
      JSON.stringify({ search: "TEST/9999/R" }),
    ])
  ).rows[0];
  assert.equal(historicalRow.coa, "Pending verification");
  assert.equal(historicalRow.data.historical?.sign, "Legacy source person");
  assert.equal(historicalRow.data.sign, qa.name);
  assert.equal(historicalRow.data.qtyKg, 999);
  assert.equal(historicalRow.data.material.kg_factor, null);
  const next = await rpc<RmRecord>("rm_save_record", qa, [
    JSON.stringify(draft(102)),
  ]);
  assert.equal(next.analysis_no, "TEST/10000/R");
  const workflow = (
    await db.query<{ version: number; state: State }>(
      "select version,state from public.workflow_state where id=1",
    )
  ).rows[0];
  const nextState = execute(workflow.state, qa, {
    type: "register-raw-inspection",
    data: {
      rawRegisterId: next.id,
      analysisNumber: next.analysis_no,
      grn: "SYN-RM-GRN",
      line: "1",
      deliveryOrder: next.data.deliveryOrder,
      code: material.code,
      name: material.name,
      supplier: alternate.name,
      batch: next.data.lotNumber,
      quantity: 2,
      uom: "drum",
      received: next.received_date,
      manufactured: "",
      expires: "",
      plant: "Plant A",
      coa: false,
    },
  });
  const lot = nextState.lots.find((row) => row.rawRegisterId === next.id)!;
  assert(lot.documents.every((doc) => doc.result === "Pending"));
  await rpc("rm_link_inspection", qa, [
    next.id,
    next.version,
    workflow.version,
    JSON.stringify(nextState),
    lot.id,
  ]);
  const linked = (
    await rpc<{ rows: RmRecord[] }>("rm_read_register", qa, [
      JSON.stringify({ search: next.analysis_no }),
    ])
  ).rows[0];
  assert.equal(linked.lot_id, lot.id);
  await assert.rejects(
    () =>
      rpc("rm_save_record", qa, [
        JSON.stringify({
          ...linked.data,
          version: linked.version,
          quantity: 3,
          reason: "Try changing linked quantity",
        }),
      ]),
    /existing Incoming QA/,
  );
  await rpc("rm_save_record", qa, [
    JSON.stringify({
      ...linked.data,
      version: linked.version,
      remarks: "Linked intake remark corrected",
      reason: "Document an allowed intake correction",
    }),
  ]);
  await assert.rejects(
    () => db.query("update public.rm_audit set reason='tamper'"),
    /permission denied/,
  );
  await assert.rejects(
    () => db.query("delete from public.rm_number_ledger"),
    /permission denied/,
  );
  await db.exec("reset role");
  await db.query("update public.profiles set active=false where id=$1", [
    qa2.id,
  ]);
  await db.exec("set role service_role");
  await assert.rejects(() => rpc("rm_bootstrap", qa2), /Incoming QA access/);
  const configuration = (
    await rpc<{ numbering: { version: number } }>("rm_bootstrap", admin)
  ).numbering;
  await rpc("rm_configure", admin, [
    JSON.stringify({
      ...config,
      mode: "monthly",
      prefix: "R{Y}{MM}",
      suffix: "",
      width: 3,
      next_number: 1,
      version: configuration.version,
      gmp: "",
      ld: "",
      reason: "Explicit monthly numbering fixture",
    }),
  ]);
  const november = {
    ...draft(300),
    plant: "A",
    date: "2026-11-27",
    quantity: 50,
    quantityText: "50 X 25KG",
    qtyKg: 1000,
  };
  await rpc("rm_import_records", qa, [
    JSON.stringify([
      {
        draft: november,
        historical: {
          analysisNo: "R611249",
          coa: "OK",
          sign: "Source inspector",
          row: 5,
        },
      },
    ]),
    "b".repeat(64),
    "Synthetic monthly source.xlsx",
  ]);
  const missing = {
    ...draft(301),
    plant: "A",
    date: "2026-11-27",
    quantity: null,
    qtyKg: null,
    deliveryOrder: "",
  };
  await rpc("rm_import_records", qa, [
    JSON.stringify([
      {
        draft: missing,
        historical: {
          analysisNo: "R611248",
          coa: "OK",
          sign: "Source inspector",
          row: 6,
        },
      },
    ]),
    "b".repeat(64),
    "Synthetic monthly source.xlsx",
  ]);
  const historicalMissing = (
    await rpc<{ rows: RmRecord[] }>("rm_read_register", qa, [
      JSON.stringify({ search: "R611248" }),
    ])
  ).rows[0];
  assert.equal(historicalMissing.data.quantity, null);
  assert.equal(historicalMissing.data.deliveryOrder, "");
  await assert.rejects(
    () =>
      rpc("rm_save_record", qa, [
        JSON.stringify({ ...missing, id: crypto.randomUUID() }),
      ]),
    /Quantity is required/,
  );
  const monthly = await Promise.all(
    Array.from({ length: 6 }, (_, i) =>
      rpc<RmRecord>("rm_save_record", qa, [
        JSON.stringify({
          ...draft(310 + i),
          plant: "A",
          quantity: 25,
          quantityText: "25 X 20KG",
          qtyKg: 1,
        }),
      ]),
    ),
  );
  assert.deepEqual(
    monthly.map((r) => r.analysis_no).sort(),
    Array.from({ length: 6 }, (_, i) => `R61200${i + 1}`),
  );
  assert(monthly.every((r) => r.data.qtyKg === 500));
  const backdated = await rpc<RmRecord>("rm_save_record", qa, [
    JSON.stringify({ ...draft(320), plant: "A", date: "2026-11-27" }),
  ]);
  assert.equal(backdated.analysis_no, "R611250");
  const january = await rpc<RmRecord>("rm_save_record", qa, [
    JSON.stringify({
      ...draft(321),
      plant: "A",
      date: "2027-01-02",
      quantity: 0.05,
      quantityText: "50GM",
    }),
  ]);
  assert.equal(january.analysis_no, "R701001");
  assert.equal(january.data.qtyKg, 0.05);
  await rpc("rm_void_record", qa, [
    monthly[0].id,
    monthly[0].version,
    "Synthetic monthly void",
  ]);
  const monthlyAfterVoid = await rpc<RmRecord>("rm_save_record", qa, [
    JSON.stringify({ ...draft(322), plant: "A" }),
  ]);
  assert.equal(monthlyAfterVoid.analysis_no, "R612007");
  const originalMismatch = (
    await rpc<{ rows: RmRecord[] }>("rm_read_register", qa, [
      JSON.stringify({ search: "R611249" }),
    ])
  ).rows[0];
  assert.equal(originalMismatch.data.qtyKg, 1000);
  const correctedNote = await rpc<RmRecord>("rm_save_record", qa, [
    JSON.stringify({
      ...originalMismatch.data,
      version: originalMismatch.version,
      remarks: "Keep source weight pending review",
      reason: "Historical discrepancy remains uncorrected",
    }),
  ]);
  assert.equal(correctedNote.data.qtyKg, 1000);
  await assert.rejects(
    () =>
      rpc("rm_save_record", qa, [
        JSON.stringify({
          ...draft(323),
          plant: "A",
          quantity: 2,
          quantityText: "25 X 20KG",
        }),
      ]),
    /does not match/,
  );
  const setState = await rpc<{ version: number; nextAnalysis: string }>(
    "rm_number_state",
    qa,
    ["2026-12-18"],
  );
  assert.equal(setState.nextAnalysis, "R612008");
  await assert.rejects(
    () =>
      rpc("rm_set_next_number", qa, [
        "2026-12-18",
        "R612050",
        setState.version,
        "Operator sequence correction",
      ]),
    /access is required/,
  );
  await db.exec("reset role");
  await db.query(
    "insert into public.user_permissions values($1,'rm-set-number',true)",
    [qa.id],
  );
  await db.exec("set role service_role");
  assert.equal(
    (await rpc<{ canSetNumber: boolean }>("rm_bootstrap", qa)).canSetNumber,
    true,
  );
  await assert.rejects(
    () =>
      rpc("rm_set_next_number", qa, [
        "2026-12-18",
        "R612050",
        null,
        "Operator sequence correction",
      ]),
    /changed/,
  );
  await assert.rejects(
    () =>
      rpc("rm_set_next_number", qa, [
        "2026-12-18",
        "R612050",
        setState.version,
        "",
      ]),
    /reason/,
  );
  await assert.rejects(
    () =>
      rpc("rm_set_next_number", qa, [
        "2026-12-18",
        "R611050",
        setState.version,
        "Operator sequence correction",
      ]),
    /configured format/,
  );
  await assert.rejects(
    () =>
      rpc("rm_set_next_number", qa, [
        "2026-12-18",
        "R612001",
        setState.version,
        "Operator sequence correction",
      ]),
    /reserved/,
  );
  const ledgerBefore = (
    await db.query<{ count: number }>(
      "select count(*)::int as count from public.rm_number_ledger",
    )
  ).rows[0].count;
  const setResult = await rpc<{ nextAnalysis: string; version: number }>(
    "rm_set_next_number",
    qa,
    [
      "2026-12-18",
      "R612050",
      setState.version,
      "Operator confirmed next number in source register",
    ],
  );
  assert.equal(setResult.nextAnalysis, "R612050");
  assert.equal(
    (
      await db.query<{ count: number }>(
        "select count(*)::int as count from public.rm_number_ledger",
      )
    ).rows[0].count,
    ledgerBefore,
  );
  const afterSet = await Promise.all(
    [330, 331].map((i) =>
      rpc<RmRecord>("rm_save_record", qa, [
        JSON.stringify({ ...draft(i), plant: "A" }),
      ]),
    ),
  );
  assert.deepEqual(afterSet.map((r) => r.analysis_no).sort(), [
    "R612050",
    "R612051",
  ]);
  assert.equal(
    (await rpc<{ nextAnalysis: string }>("rm_number_state", qa, ["2027-01-02"]))
      .nextAnalysis,
    "R701002",
  );
  assert.equal(
    (await rpc<{ nextAnalysis: string }>("rm_number_state", qa, ["2026-11-27"]))
      .nextAnalysis,
    "R611251",
  );
  await assert.rejects(
    () =>
      rpc("rm_set_next_number", qa, [
        "2026-12-18",
        "R612050",
        setResult.version,
        "Attempt to reuse assigned number",
      ]),
    /reserved/,
  );
  await db.exec("reset role");
  await db.query(
    "update public.user_permissions set allowed=false where user_id=$1 and permission='rm-set-number'",
    [qa.id],
  );
  await db.exec("set role service_role");
  await assert.rejects(
    () =>
      rpc("rm_set_next_number", qa, [
        "2026-12-18",
        "R612070",
        setResult.version,
        "Access was explicitly revoked",
      ]),
    /access is required/,
  );
  console.log(
    "PASS: delegated number setting is audited, checks active permission/version/format/reservations, consumes no number, continues after Set and preserves other months.",
  );
  await assert.rejects(
    () =>
      rpc("rm_write_master", qa, [
        "supplier",
        JSON.stringify({
          ...supplier,
          id: crypto.randomUUID(),
          code: "SYN-NEW-SUP",
          approval: "Pending",
        }),
      ]),
    /QA administrator/,
  );
  await db.exec("reset role");
  await db.query(
    "insert into public.user_permissions values($1,'rm-add-masters',true)",
    [qa.id],
  );
  await db.exec("set role service_role");
  assert.equal(
    (await rpc<{ canAddMasters: boolean }>("rm_bootstrap", qa)).canAddMasters,
    true,
  );
  const freshSupplier = {
    ...supplier,
    id: crypto.randomUUID(),
    code: "SYN-NEW-SUP",
    name: "Synthetic new supplier",
    approval: "Pending",
  };
  const savedSupplier = await rpc<{ version: number; approval: string }>(
    "rm_write_master",
    qa,
    ["supplier", JSON.stringify(freshSupplier)],
  );
  assert.equal(savedSupplier.approval, "Pending");
  assert.equal(savedSupplier.version, 1);
  await assert.rejects(
    () =>
      rpc("rm_write_master", qa, [
        "supplier",
        JSON.stringify({
          ...freshSupplier,
          id: crypto.randomUUID(),
          code: "SYN-FORGE-SUP",
          approval: "Approved",
        }),
      ]),
    /must start Pending/,
  );
  await assert.rejects(
    () =>
      rpc("rm_write_master", qa, [
        "supplier",
        JSON.stringify({
          ...freshSupplier,
          id: crypto.randomUUID(),
          code: "SYN-DUP-SUP",
          name: "  SYNTHETIC   NEW SUPPLIER ",
        }),
      ]),
    /already listed/,
  );
  const freshMaterial = {
    ...material,
    id: crypto.randomUUID(),
    code: "SYN-NEW-MAT",
    name: "Synthetic new material",
    default_supplier_id: freshSupplier.id,
    suppliers: [freshSupplier.id],
    default_plant: "A",
  };
  const savedMaterial = await rpc<{ version: number }>("rm_write_master", qa, [
    "material",
    JSON.stringify(freshMaterial),
  ]);
  assert.equal(savedMaterial.version, 1);
  await assert.rejects(
    () =>
      rpc("rm_write_master", qa, [
        "material",
        JSON.stringify({
          ...freshMaterial,
          version: 1,
          name: "Unauthorized edit",
          reason: "Attempt to alter existing master",
        }),
      ]),
    /QA administrator/,
  );
  await assert.rejects(
    () =>
      rpc("rm_write_master", qa, [
        "supplier",
        JSON.stringify({
          ...freshSupplier,
          version: 1,
          approval: "Approved",
          reason: "Attempt to approve supplier",
        }),
      ]),
    /QA administrator/,
  );
  const masterAudit = await db.query<{ actor_id: string; actor_name: string }>(
    "select actor_id,actor_name from public.rm_audit where entity_id=$1",
    [freshMaterial.id],
  );
  assert.equal(masterAudit.rows[0].actor_id, qa.id);
  assert.equal(masterAudit.rows[0].actor_name, qa.name);
  await db.exec("reset role");
  await db.query(
    "insert into public.user_permissions values($1,'settings',false)",
    [qa.id],
  );
  await db.exec("set role service_role");
  assert.equal(
    (await rpc<{ canAddMasters: boolean }>("rm_bootstrap", qa)).canAddMasters,
    false,
  );
  await db.exec("reset role");
  await db.query(
    "delete from public.user_permissions where user_id=$1 and permission='settings'",
    [qa.id],
  );
  await db.query(
    "update public.user_permissions set allowed=false where user_id=$1 and permission='rm-add-masters'",
    [qa.id],
  );
  await db.exec("set role service_role");
  await assert.rejects(
    () =>
      rpc("rm_write_master", qa, [
        "material",
        JSON.stringify({
          ...freshMaterial,
          id: crypto.randomUUID(),
          code: "SYN-REVOKED-MAT",
          name: "Synthetic revoked material",
        }),
      ]),
    /QA administrator/,
  );
  console.log(
    "PASS: delegated operators can add new materials and pending suppliers with real audit identity, but cannot approve suppliers, edit existing masters, add duplicate names or retain revoked access.",
  );
  const intake: Actor = {
    id: crypto.randomUUID(),
    name: "Synthetic incoming-only operator",
    role: "Incoming Materials",
    plants: ["Plant A", "Plant C"],
  };
  await db.exec("reset role");
  await db.query("insert into auth.users values($1)", [intake.id]);
  await db.query(
    "insert into public.profiles(id,display_name,role_id,can_manage_users) values($1,$2,'Incoming Materials',true)",
    [intake.id, intake.name],
  );
  await db.query(
    "insert into public.user_plant_access values($1,'A'),($1,'C')",
    [intake.id],
  );
  await db.query(
    "insert into public.user_permissions values($1,'rm-add-masters',true),($1,'rm-set-number',true),($1,'rm-approve-suppliers',true),($1,'coa',true)",
    [intake.id],
  );
  await db.exec("set role service_role");
  const scopedBootstrap = await rpc<{
    canAddMasters: boolean;
    canSetNumber: boolean;
    canApproveSuppliers: boolean;
  }>("rm_bootstrap", intake);
  assert(
    scopedBootstrap.canAddMasters &&
      scopedBootstrap.canSetNumber &&
      scopedBootstrap.canApproveSuppliers,
  );
  const newPending = {
    ...supplier,
    id: crypto.randomUUID(),
    code: "SYN-SCOPE-S1",
    name: "Synthetic scoped supplier",
    approval: "Pending",
  };
  await rpc("rm_write_master", intake, [
    "supplier",
    JSON.stringify(newPending),
  ]);
  const currentMat = (
    await db.query<{ version: number }>(
      "select version from public.rm_materials where id=$1",
      [material.id],
    )
  ).rows[0];
  await assert.rejects(
    () =>
      rpc("rm_link_material_supplier", intake, [
        material.id,
        newPending.id,
        currentMat.version,
        "Pending supplier cannot be linked",
      ]),
    /approved active supplier/,
  );
  await assert.rejects(
    () =>
      rpc("rm_approve_supplier", qa, [
        newPending.id,
        1,
        "Unassigned staff cannot approve",
      ]),
    /approval access/,
  );
  await assert.rejects(
    () =>
      rpc("rm_approve_supplier", intake, [
        newPending.id,
        null,
        "Missing version must be rejected",
      ]),
    /changed/,
  );
  const approvedSupplier = await rpc<{ approval: string; version: number }>(
    "rm_approve_supplier",
    intake,
    [
      newPending.id,
      1,
      "Verified supplier documents and approved for incoming deliveries",
    ],
  );
  assert.equal(approvedSupplier.approval, "Approved");
  assert.equal(approvedSupplier.version, 2);
  await assert.rejects(
    () =>
      rpc("rm_approve_supplier", intake, [
        newPending.id,
        1,
        "Stale approval must be rejected",
      ]),
    /changed/,
  );
  const linkedMaterial = await rpc<{
    version: number;
    suppliers: string[];
    default_supplier_id: string;
  }>("rm_link_material_supplier", intake, [
    material.id,
    newPending.id,
    currentMat.version,
    "Verified alternative supplier for this material",
  ]);
  assert(linkedMaterial.suppliers.includes(newPending.id));
  assert.equal(
    linkedMaterial.default_supplier_id,
    material.default_supplier_id,
  );
  const immediateUse = await rpc<RmRecord>("rm_save_record", intake, [
    JSON.stringify({
      ...draft(390),
      date: "2026-12-21",
      plant: "A",
      supplierId: newPending.id,
    }),
  ]);
  assert.equal(immediateUse.data.supplier.id, newPending.id);
  assert.equal(immediateUse.data.coa, "Pending verification");
  const directApproved = {
    ...newPending,
    id: crypto.randomUUID(),
    code: "SYN-SCOPE-S2",
    name: "Synthetic explicitly approved supplier",
    approval: "Approved",
  };
  assert.equal(
    (
      await rpc<{ approval: string }>("rm_write_master", intake, [
        "supplier",
        JSON.stringify(directApproved),
      ])
    ).approval,
    "Approved",
  );
  const approvalHistory = await db.query<{
    actor_id: string;
    before_data: { approval: string };
    after_data: { approval: string };
  }>(
    "select actor_id,before_data,after_data from public.rm_audit where entity_id=$1 and action='Supplier approved'",
    [newPending.id],
  );
  assert.equal(approvalHistory.rows[0].actor_id, intake.id);
  assert.equal(approvalHistory.rows[0].before_data.approval, "Pending");
  assert.equal(approvalHistory.rows[0].after_data.approval, "Approved");
  assert.equal(
    (
      await db.query<{ allowed: boolean }>(
        "select private.can_use_coa($1) allowed",
        [intake.id],
      )
    ).rows[0].allowed,
    false,
  );
  await db.query("select set_config('request.jwt.claim.sub',$1,false)", [
    intake.id,
  ]);
  assert.equal(
    (
      await db.query<{ allowed: boolean }>(
        "select private.can_access_plant('A') allowed",
      )
    ).rows[0].allowed,
    false,
  );
  await assert.rejects(
    () =>
      rpc("pqms_update_user_access", intake, [
        JSON.stringify({
          id: qa.id,
          version: 1,
          role: "QA Inspector",
          active: true,
          canManageUsers: false,
          plants: ["A"],
          deniedCommands: [],
          finishedGoods: null,
          certificateOfAnalysis: false,
          reason: "Stale manager flag must not grant access",
        }),
      ]),
    /User Access permission/,
  );
  await db.exec("reset role");
  await db.query(
    "update public.user_permissions set allowed=false where user_id=$1 and permission='rm-approve-suppliers'",
    [intake.id],
  );
  await db.exec("set role service_role");
  await assert.rejects(
    () =>
      rpc("rm_write_master", intake, [
        "supplier",
        JSON.stringify({
          ...directApproved,
          id: crypto.randomUUID(),
          code: "SYN-SCOPE-DENIED",
          name: "Synthetic revoked approval",
        }),
      ]),
    /Pending unless/,
  );

  // The extra workspace is a protected, audited grant; RM permissions are preserved.
  const accessVersion=(await db.query<{access_version:number}>("select access_version from public.profiles where id=$1",[intake.id])).rows[0].access_version;
  const dualChange={id:intake.id,version:accessVersion,role:"Incoming Materials",active:true,canManageUsers:false,plants:["A"],deniedCommands:[],finishedGoods:null,certificateOfAnalysis:false,incomingMaterials:true,reason:"Authorise incoming receiving alongside raw materials"};
  await rpc("pqms_update_user_access",admin,[JSON.stringify(dualChange)]);
  assert.equal((await db.query<{allowed:boolean}>("select private.can_access_plant('A') allowed")).rows[0].allowed,true);
  assert.equal((await db.query<{allowed:boolean}>("select private.can_access_plant('C') allowed")).rows[0].allowed,false);
  assert.equal((await db.query<{allowed:boolean}>("select allowed from public.user_permissions where user_id=$1 and permission='rm-add-masters'",[intake.id])).rows[0].allowed,true);
  assert.equal((await db.query<{allowed:boolean}>("select private.can_use_coa($1) allowed",[intake.id])).rows[0].allowed,false);
  await assert.rejects(()=>rpc("pqms_update_user_access",admin,[JSON.stringify(dualChange)]),/changed/);
  await db.exec("reset role;set role authenticated");
  await db.query("insert into storage.objects(bucket_id,name) values('qa-documents','A/dual-workspace.pdf')");
  await assert.rejects(()=>db.query("insert into storage.objects(bucket_id,name) values('qa-documents','C/dual-workspace.pdf')"),/row-level security/);
  await db.exec("reset role;set role service_role");
  const {incomingMaterials:ignored,...unrelatedChange}=dualChange;
  void ignored;
  await rpc("pqms_update_user_access",admin,[JSON.stringify({...unrelatedChange,version:accessVersion+1})]);
  assert.equal((await db.query<{allowed:boolean}>("select private.can_access_plant('A') allowed")).rows[0].allowed,true);
  await rpc("pqms_update_user_access",admin,[JSON.stringify({...dualChange,version:accessVersion+2,incomingMaterials:false})]);
  assert.equal((await db.query<{allowed:boolean}>("select private.can_access_plant('A') allowed")).rows[0].allowed,false);
  const audit=(await db.query<{count:number}>("select count(*)::int count from public.user_access_audit where target_id=$1",[intake.id])).rows[0].count;
  assert(audit>=3);
  console.log("PASS: explicit incoming receiving grant and revocation are versioned/audited, preserve RM grants, enforce assigned-plant storage and exclude main COA.");
  console.log(
    "PASS: Incoming Materials role approves suppliers and links approved alternatives for immediate intake; immutable identity audit, stale/revoked access and outside-module/storage denial remain enforced.",
  );
  console.log(
    "PASS: monthly counters start independently, continue historical months, preserve void reservations, validate pack expressions and retain incomplete/discrepant historical values.",
  );
  console.log(
    "PASS: raw register enforces private scope, audited masters/configuration, unique save-time numbering, counter rollback, void reservation, duplicate justification, historical provenance/import rollback, immutable history and existing pending inspection linkage.",
  );
}
