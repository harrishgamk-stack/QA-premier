import type { PGlite } from "@electric-sql/pglite";
import assert from "node:assert/strict";
export async function checkRmInspectionDatabase(db: PGlite) {
  await db.exec("reset role");
  const qa = crypto.randomUUID(),
    farez = crypto.randomUUID(),
    other = crypto.randomUUID(),
    material = crypto.randomUUID(),
    supplier = crypto.randomUUID(),
    record = crypto.randomUUID(),
    specId = crypto.randomUUID();
  for (const [id, name, role, plant] of [
    [qa, "Synthetic QA", "QA Manager", "A"],
    [farez, "Synthetic incoming", "Incoming Materials", "A"],
    [other, "Synthetic outside", "Incoming Materials", "C"],
  ]) {
    await db.query("insert into auth.users values($1)", [id]);
    await db.query(
      "insert into profiles(id,display_name,role_id)values($1,$2,$3)",
      [id, name, role],
    );
    await db.query("insert into user_plant_access values($1,$2)", [id, plant]);
  }
  await db.query(
    "insert into rm_suppliers(id,code,name,approval)values($1,'SYN-REPORT-S','Synthetic report supplier','Approved')",
    [supplier],
  );
  await db.query(
    "insert into rm_materials(id,code,name,default_supplier_id,uom)values($1,'SYN-REPORT-M','Synthetic report material',$2,'kg')",
    [material, supplier],
  );
  await db.query("insert into rm_material_suppliers values($1,$2,true)", [
    material,
    supplier,
  ]);
  await db.query(
    "insert into rm_form_templates values('synthetic-report-template','{}')",
  );
  const parameter = {
    id: "p23",
    name: "pH",
    specification: "8.0 - 8.6",
    reference: "Synthetic",
    method: "As per COA supplier",
    min: 8,
    max: 8.6,
    row: 23,
  };
  const specData = {
    materialName: "Synthetic report material",
    supplierName: "Synthetic report supplier",
    manufacturer: "Synthetic manufacturer",
    itemCode: "SYN-ITEM",
    parameters: [parameter],
    sourceSheet: "Synthetic",
    sourceFile: "Synthetic.xlsx",
    formNumber: "QA-FO-G33-05",
    effectiveDate: "2026-07-21",
  };
  await db.query(
    "insert into rm_specifications(id,template_id,data)values($1,'synthetic-report-template',$2)",
    [specId, JSON.stringify(specData)],
  );
  const draft = {
    date: "2026-12-21",
    materialId: material,
    supplierId: supplier,
    plant: "A",
    deliveryOrder: "SYN-REPORT-DO",
    quantity: 10,
    qtyKg: 10,
    lotNumber: "SYN-REPORT-LOT",
    coa: "Pending verification",
    coaPresent: false,
    coaReason: "",
    remarks: "",
    sta: "",
    expiry: "",
    material: { name: "Synthetic report material", uom: "kg" },
    supplier: { name: "Synthetic report supplier" },
  };
  await db.query(
    "insert into rm_records(id,analysis_no,received_date,material_id,supplier_id,business_plant,plant_id,data,created_by)values($1,'SYN-REPORT-001','2026-12-21',$2,$3,'A','A',$4,$5)",
    [record, material, supplier, JSON.stringify(draft), farez],
  );
  await db.exec("set role service_role");
  const rpc = async (name: string, actor: string, payload: unknown) =>
    (
      await db.query<{ v: any }>(`select public.${name}($1,$2) v`, [
        actor,
        typeof payload === "string" ? payload : JSON.stringify(payload),
      ])
    ).rows[0].v;
  const specChange = {
    id: specId,
    version: 1,
    materialId: material,
    supplierId: supplier,
    data: specData,
    operation: "approve",
    reason: "Synthetic specification reviewed",
  };
  await assert.rejects(
    () => rpc("rm_save_specification", farez, specChange),
    /administrator/,
  );
  await rpc("rm_save_specification", qa, specChange);
  const data = {
    samplingSize: "100 g",
    coaReceived: true,
    coaVerified: true,
    coaReference: "SYN-COA",
    remarks: "",
    allConformUsed: true,
    results: { p23: { actual: "", conformity: "Conform" } },
  };
  const change = {
    recordId: record,
    recordVersion: 1,
    version: 0,
    specificationId: specId,
    data,
    operation: "release",
  };
  await assert.rejects(
    () => rpc("rm_save_report", farez, change),
    /release access/,
  );
  await db.exec("reset role");
  await db.query("insert into user_permissions values($1,'rm-release',true)", [
    farez,
  ]);
  await db.exec("set role service_role");
  await assert.rejects(
    () => rpc("rm_save_report", other, change),
    /outside your access/,
  );
  await assert.rejects(
    () =>
      rpc("rm_save_report", farez, {
        ...change,
        data: { ...data, results: {} },
      }),
    /Every parameter/,
  );
  await assert.rejects(
    () =>
      rpc("rm_save_report", farez, {
        ...change,
        data: {
          ...data,
          results: { p23: { actual: "9", conformity: "Conform" } },
        },
      }),
    /Out-of-spec/,
  );
  await assert.rejects(
    () =>
      rpc("rm_save_report", farez, {
        ...change,
        data: { ...data, coaVerified: false },
      }),
    /Verify the supplier COA/,
  );
  await assert.rejects(
    () =>
      rpc("rm_save_report", farez, {
        ...change,
        data: { ...data, samplingSize: "" },
      }),
    /Sampling size/,
  );
  const saved = await rpc("rm_save_report", farez, {
    ...change,
    operation: "save",
  });
  assert.equal(saved.status, "Draft");
  assert.equal(saved.data.results.p23.actual, "");
  await assert.rejects(
    () => rpc("rm_save_report", farez, change),
    /Report changed/,
  );
  const released = await rpc("rm_save_report", farez, {
    ...change,
    version: 1,
  });
  assert.equal(released.status, "Approved");
  assert.equal(released.released_by, "Synthetic incoming");
  assert.equal(
    (
      await db.query<{ status: string }>(
        "select status from rm_register_view where id=$1",
        [record],
      )
    ).rows[0].status,
    "Approved",
  );
  await assert.rejects(
    () =>
      rpc("rm_save_report", farez, {
        ...change,
        version: 2,
        operation: "save",
      }),
    /Reopen/,
  );
  await assert.rejects(
    () =>
      db.query(
        "update rm_records set data=jsonb_set(data,'{lotNumber}','\"FORGED\"') where id=$1",
        [record],
      ),
    /preserves these delivery/,
  );
  const revision = await rpc("rm_save_specification", qa, {
    ...specChange,
    version: 2,
    operation: "revise",
  });
  await rpc("rm_save_specification", qa, {
    ...specChange,
    id: revision.id,
    version: 1,
    data: { ...specData, parameters: [{ ...parameter, max: 8.5 }] },
  });
  const reopened = await rpc("rm_save_report", farez, {
    ...change,
    version: 2,
    operation: "reopen",
    reason: "Synthetic correction reference",
  });
  assert.equal(reopened.status, "Draft");
  const corrected = await rpc("rm_save_report", farez, {
    ...change,
    version: 3,
    data: {
      ...data,
      results: { p23: { actual: "8.6", conformity: "Conform" } },
    },
  });
  assert.equal(corrected.specification.data.parameters[0].max, 8.6);
  const audit = await db.query<{ n: number }>(
    "select count(*)::int n from rm_audit where entity_type='inspection-report' and entity_id=$1",
    [record],
  );
  assert.equal(audit.rows[0].n, 4);
  const directTemplate = crypto.randomUUID(),
    directRecord = crypto.randomUUID();
  await db.query(
    "insert into rm_specifications(id,template_id,status,data)values($1,'synthetic-report-template','Template',$2)",
    [directTemplate, JSON.stringify(specData)],
  );
  await db.query(
    "insert into rm_records(id,analysis_no,received_date,material_id,supplier_id,business_plant,plant_id,data,created_by)values($1,'SYN-DIRECT-002','2026-12-21',$2,$3,'A','A',$4,$5)",
    [
      directRecord,
      material,
      supplier,
      JSON.stringify({
        ...draft,
        deliveryOrder: "SYN-DIRECT-DO",
        lotNumber: "SYN-DIRECT-LOT",
      }),
      farez,
    ],
  );
  const direct = await rpc("rm_save_report", farez, {
    ...change,
    recordId: directRecord,
    specificationId: directTemplate,
    operation: "save",
  });
  assert.equal(direct.status, "Draft");
  assert.equal(direct.specification.status, "Template");
  assert.equal(direct.specification.approved_by, null);
  const directRelease = await rpc("rm_save_report", farez, {
    ...change,
    recordId: directRecord,
    specificationId: directTemplate,
    version: 1,
  });
  assert.equal(directRelease.status, "Approved");
  assert.equal(directRelease.released_by, "Synthetic incoming");
  const remembered = await rpc("rm_read_report", farez, record);
  assert.equal(remembered.suggestedSpecificationId, directTemplate);
  await assert.rejects(
    () => rpc("rm_read_report", other, directRecord),
    /outside your access/,
  );
  const coaRecord = crypto.randomUUID();
  await db.query(
    "insert into rm_records(id,analysis_no,received_date,material_id,supplier_id,business_plant,plant_id,data,created_by)values($1,'SYN-COA-003','2026-12-21',$2,$3,'A','A',$4,$5)",
    [
      coaRecord,
      material,
      supplier,
      JSON.stringify({
        ...draft,
        deliveryOrder: "SYN-COA-DO",
        lotNumber: "SYN-COA-LOT",
      }),
      farez,
    ],
  );
  const coaInput = {
    reviewed: true,
    details: {
      materialName: "Synthetic extracted material",
      supplierName: "Synthetic report supplier",
      manufacturer: "Synthetic COA manufacturer",
      itemCode: "00125",
      category: "",
      precautions: "Store dry",
    },
    parameters: [parameter],
    source: {
      path: `A/rm-${coaRecord}/${crypto.randomUUID()}`,
      name: "Synthetic supplier COA.pdf",
      mime: "application/pdf",
      size: 100,
      fileHash: "a".repeat(64),
      method: "PDF text",
      reviewedBy: "FORGED",
    },
  };
  const createCoa = async (actor: string, input: unknown) =>
    (
      await db.query<{ v: any }>(
        "select public.rm_create_coa_template($1,$2,$3) v",
        [actor, coaRecord, JSON.stringify(input)],
      )
    ).rows[0].v;
  await assert.rejects(() => createCoa(other, coaInput), /outside your access/);
  await assert.rejects(
    () => createCoa(farez, { ...coaInput, reviewed: false }),
    /Review the extracted/,
  );
  await assert.rejects(
    () =>
      createCoa(farez, {
        ...coaInput,
        source: {
          ...coaInput.source,
          path: `C/rm-${coaRecord}/${crypto.randomUUID()}`,
        },
      }),
    /original supplier COA/,
  );
  await assert.rejects(
    () =>
      createCoa(farez, {
        ...coaInput,
        parameters: [{ ...parameter, result: "8.3" }],
      }),
    /batch results/,
  );
  const imported = await createCoa(farez, coaInput),
    repeated = await createCoa(farez, coaInput);
  assert.equal(imported.id, repeated.id);
  assert.equal(imported.status, "Template");
  assert.equal(imported.material_id, material);
  assert.equal(imported.supplier_id, supplier);
  assert.equal(imported.approved_by, null);
  assert.equal(imported.data.parameters[0].min, 8);
  assert.equal(imported.data.exportBaseParameterCount, 1);
  assert.equal(imported.data.coaSource.reviewedBy, "Synthetic incoming");
  assert(!("result" in imported.data.parameters[0]));
  const prepared = await rpc("rm_save_report", farez, {
    ...change,
    recordId: coaRecord,
    specificationId: imported.id,
    operation: "save",
  });
  assert.equal(
    prepared.specification.data.coaSource.name,
    "Synthetic supplier COA.pdf",
  );
  const wrongMaterial = crypto.randomUUID(),
    wrongRecord = crypto.randomUUID();
  await db.query(
    "insert into rm_materials(id,code,name,default_supplier_id,uom)values($1,'SYN-WRONG-COA','Other synthetic material',$2,'kg')",
    [wrongMaterial, supplier],
  );
  await db.query(
    "insert into rm_records(id,analysis_no,received_date,material_id,supplier_id,business_plant,plant_id,data,created_by)values($1,'SYN-WRONG-COA','2026-12-21',$2,$3,'A','A',$4,$5)",
    [wrongRecord, wrongMaterial, supplier, JSON.stringify(draft), farez],
  );
  await assert.rejects(
    () =>
      rpc("rm_save_report", farez, {
        ...change,
        recordId: wrongRecord,
        specificationId: imported.id,
        operation: "save",
      }),
    /supplied material report template/,
  );
  await db.query("insert into user_permissions values($1,'register',false)", [
    farez,
  ]);
  await assert.rejects(() => createCoa(farez, coaInput), /restricted/);
  await db.query(
    "delete from user_permissions where user_id=$1 and permission='register'",
    [farez],
  );
  console.log(
    "PASS: Farez creates scoped, reusable supplier COA templates without manager approval; source identity, deduplication, reviewed limits, rejected batch results, plant boundaries and revoked access are enforced.",
  );
  await db.exec("reset role");
  await db.exec("set role authenticated");
  await assert.rejects(
    () => db.query("select * from rm_inspection_reports"),
    /permission denied/,
  );
  await assert.rejects(
    () => rpc("rm_save_report", farez, change),
    /permission denied/,
  );
  await assert.rejects(() => createCoa(farez, coaInput), /permission denied/);
  await db.exec("reset role");
  console.log(
    "PASS: supplied G33-05 templates save, download and release without manager approval; repeated materials reuse the selected template, while plant/release permissions, conformity, COA, stale edits and original snapshots remain enforced.",
  );
}
