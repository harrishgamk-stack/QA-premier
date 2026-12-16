import test from "node:test";
import assert from "node:assert/strict";
import {
  execute,
  activeAttempt,
  evaluate,
  measurementSummary,
  visibleState,
} from "../src/lib/engine";
import { emptyState, demoActors, State, Actor } from "../src/lib/model";
import { seedState } from "../src/lib/seed";
import {
  parseCsv,
  previewImport,
  defaultMapping,
  importFields,
  csvEscape,
} from "../src/lib/imports";
const manager = demoActors[0],
  inspector = demoActors[1],
  lab = demoActors[2],
  warehouse = demoActors[3],
  plantManager = demoActors[4],
  admin = demoActors[5];
export const incoming = {
  grn: "QA-TEST-GRN",
  line: "10",
  po: "",
  deliveryOrder: "QA-TEST-DO",
  code: "RM-1001",
  name: "Glycerin USP",
  category: "RM",
  packagingType: "",
  supplier: "Demo Chem Industries",
  batch: "QA-TEST-BATCH",
  quantity: 100,
  uom: "kg",
  received: "2026-12-09",
  manufactured: "2026-11-01",
  expires: "",
  plant: "Plant A",
  coa: true,
  sds: true,
};
function initial() {
  const s = emptyState();
  s.specs = structuredClone(seedState().specs);
  return s;
}
function registered(raw: Record<string, unknown> = incoming) {
  return execute(initial(), warehouse, { type: "register", data: raw });
}
function verified(s = registered()) {
  const l = s.lots[0];
  return execute(s, inspector, {
    type: "verify",
    id: l.id,
    data: { checks: l.documents.map((d) => ({ ...d, result: "Verified" })) },
  });
}
function results(s: State) {
  const l = s.lots[0];
  return activeAttempt(l).spec!.parameters.map((p) => ({
    parameterId: p.id,
    values: Array.from({ length: p.samples }, () =>
      p.kind === "number"
        ? String(((p.min || 0) + (p.max || 0)) / 2)
        : p.kind === "passfail"
          ? "Pass"
          : "Matches COA",
    ),
    equipment: "CAL-001",
    remarks: "Compared against approved reference",
    conformity: "Conform" as const,
  }));
}
function submitted() {
  let s = verified();
  const id = s.lots[0].id;
  s = execute(s, inspector, { type: "start", id });
  s = execute(s, inspector, {
    type: "save-results",
    id,
    data: { readings: results(s), defects: [], attributeChecked: true },
  });
  return execute(s, inspector, { type: "submit", id });
}
function approved() {
  const s = submitted();
  return execute(s, inspector, {
    type: "disposition",
    id: s.lots[0].id,
    data: { disposition: "Approved", acceptedQuantity: 100 },
  });
}

test("receipt identity preserves multiple lines and batches per GRN", () => {
  let s = registered();
  s = execute(s, warehouse, {
    type: "register",
    data: { ...incoming, line: "20", batch: "OTHER-BATCH", code: "RM-1002" },
  });
  assert.equal(s.lots.length, 2);
  assert.equal(new Set(s.lots.map((l) => l.grn)).size, 1);
});
test("duplicate registration is rejected without modifying original state", () => {
  const s = registered();
  assert.throws(
    () => execute(s, warehouse, { type: "register", data: incoming }),
    /Duplicate/,
  );
  assert.equal(s.lots.length, 1);
  assert.equal(s.version, 1);
});
test("repeated imports skip duplicates and do not create duplicate inspections", () => {
  let s = execute(initial(), warehouse, {
    type: "import",
    data: { rows: [incoming, incoming], name: "test.csv" },
  });
  assert.equal(s.lots.length, 1);
  assert.equal(s.imports[0].duplicates, 1);
  s = execute(s, warehouse, {
    type: "import",
    data: { rows: [incoming], name: "repeat.csv" },
  });
  assert.equal(s.lots.length, 1);
  assert.equal(s.imports[0].imported, 0);
});
test("invalid import rolls back whole batch", () => {
  const s = initial();
  assert.throws(
    () =>
      execute(s, warehouse, {
        type: "import",
        data: {
          rows: [incoming, { ...incoming, quantity: -1 }],
          name: "bad.csv",
        },
      }),
    /quantity/,
  );
  assert.equal(s.lots.length, 0);
});
test("missing specification blocks verification and does not partially save checks", () => {
  const s = registered();
  s.specs = [];
  assert.throws(() => verified(s), /No approved/);
  assert(s.lots[0].documents.every((d) => d.result === "Pending"));
});
test("document failure quarantines and creates NCR under G11", () => {
  const s = registered();
  const l = s.lots[0];
  const n = execute(s, inspector, {
    type: "verify",
    id: l.id,
    data: {
      checks: l.documents.map((d, i) => ({
        ...d,
        result: i === 0 ? "Failed" : "Verified",
      })),
      reason: "GRN batch mismatch",
    },
  });
  assert.equal(n.lots[0].status, "Quarantined");
  assert.equal(n.ncrs.length, 1);
  assert.throws(
    () =>
      execute(n, warehouse, {
        type: "sap-release",
        id: l.id,
        data: { reference: "SAP-1", evidence: "Checked" },
      }),
    /approval/,
  );
});
test("approved specification is copied and history unaffected by later edits", () => {
  const s = verified();
  const pinned = activeAttempt(s.lots[0]).spec!;
  s.specs[0].parameters[0].min = -999;
  assert.notEqual(pinned.parameters[0].min, -999);
});
test("individual OOS fails despite an acceptable average", () => {
  const p = {
    id: "w",
    name: "Weight",
    kind: "number" as const,
    group: "Variable" as const,
    unit: "g",
    min: 9,
    max: 11,
    required: true,
    samples: 10,
    method: "Scale",
    reference: "Test",
  };
  const values = ["8", "12", "10", "10", "10", "10", "10", "10", "10", "10"];
  const m = measurementSummary(values, p);
  assert.equal(m.average, 10);
  assert.equal(m.outOfSpec, 2);
  const s = verified();
  const a = activeAttempt(s.lots[0]);
  a.spec!.parameters = [p];
  a.readings = [{ parameterId: "w", values, equipment: "EQ-1", remarks: "" }];
  assert.equal(evaluate(s.lots[0]).result, "Not Conform");
});
test("missing numerical limits never produces conforming result", () => {
  const s = verified();
  const a = activeAttempt(s.lots[0]);
  a.readings = results(s);
  a.spec!.parameters[0].min = undefined;
  a.spec!.parameters[0].max = undefined;
  assert.equal(evaluate(s.lots[0]).result, "Blocked");
});
test("blank strings do not count as zero measurements", () => {
  const s = verified();
  const a = activeAttempt(s.lots[0]);
  a.readings = results(s);
  a.readings[0].values = [""];
  assert.equal(evaluate(s.lots[0]).result, "Blocked");
});
test("PM acceptance is blocked without approved AQL reference", () => {
  const spec = initial().specs.find((s) => s.category === "PM")!;
  let s = verified(
    registered({
      ...incoming,
      code: spec.code,
      name: spec.name,
      category: "PM",
      supplier: spec.supplier,
      packagingType: spec.packagingType,
    }),
  );
  const id = s.lots[0].id;
  s = execute(s, inspector, { type: "start", id });
  s = execute(s, inspector, {
    type: "save-results",
    id,
    data: { readings: results(s), defects: [], attributeChecked: true },
  });
  assert.equal(evaluate(s.lots[0]).result, "Blocked");
  assert.throws(() => execute(s, inspector, { type: "submit", id }), /ISO/);
});
test("unauthorized approvals and administrative privilege escalation are rejected", () => {
  const s = submitted(),
    id = s.lots[0].id;
  for (const a of [warehouse, lab, plantManager, admin])
    assert.throws(
      () =>
        execute(s, a, {
          type: "disposition",
          id,
          data: { disposition: "Approved", acceptedQuantity: 100 },
        }),
      /role cannot/,
    );
  assert.throws(
    () =>
      execute(s, inspector, {
        type: "settings",
        data: { overdueDays: 2, stickerWidth: 100, stickerHeight: 70 },
      }),
    /role cannot/,
  );
});
test("result entry from unassigned laboratory account is rejected", () => {
  let s = verified();
  assert.throws(
    () => execute(s, lab, { type: "start", id: s.lots[0].id }),
    /not assigned/,
  );
  s = execute(s, inspector, {
    type: "assign",
    id: s.lots[0].id,
    data: { assigned: lab.id },
  });
  s = execute(s, lab, { type: "start", id: s.lots[0].id });
  assert.equal(s.lots[0].status, "Testing in progress");
});
test("completed results are immutable", () => {
  const s = approved();
  assert.throws(
    () =>
      execute(s, inspector, {
        type: "save-results",
        id: s.lots[0].id,
        data: { readings: [], defects: [] },
      }),
    /cannot be changed/,
  );
});
test("justified re-sampling requires manager and preserves original attempt", () => {
  const s = submitted(),
    id = s.lots[0].id;
  const data = {
    disposition: "Re-sampling",
    reason: "Damaged inspection sample",
    verifier: manager.name,
  };
  assert.throws(
    () => execute(s, inspector, { type: "disposition", id, data }),
    /role cannot/,
  );
  const v = execute(s, manager, { type: "verify-exception", id });
  const next = execute(v, manager, { type: "disposition", id, data });
  assert.equal(next.lots[0].attempts.length, 2);
  assert.equal(activeAttempt(next.lots[0]).parentId, s.lots[0].attempts[0].id);
  assert.deepEqual(
    next.lots[0].attempts[0].readings,
    s.lots[0].attempts[0].readings,
  );
  assert.equal(next.lots[0].status, "Re-sampling");
});
test("premature sticker, SAP and warehouse releases are blocked", () => {
  const s = submitted(),
    id = s.lots[0].id;
  assert.throws(
    () =>
      execute(s, inspector, {
        type: "issue-stickers",
        id,
        data: { count: 1, unit: "Drum" },
      }),
    /approval/,
  );
  assert.throws(
    () =>
      execute(s, warehouse, {
        type: "warehouse-release",
        id,
        data: { reference: "WH-1" },
      }),
    /SAP/,
  );
  const n = approved();
  assert.throws(
    () =>
      execute(n, warehouse, {
        type: "sap-release",
        id: n.lots[0].id,
        data: { reference: "SAP-1", evidence: "Checked" },
      }),
    /sticker/,
  );
});
test("complete release sequence keeps QA approval separate from SAP", () => {
  let s = approved();
  const id = s.lots[0].id;
  assert.equal(s.lots[0].sap, undefined);
  s = execute(s, inspector, {
    type: "issue-stickers",
    id,
    data: { count: 2, unit: "Drum" },
  });
  s = execute(s, inspector, { type: "apply-stickers", id });
  s = execute(s, warehouse, {
    type: "sap-release",
    id,
    data: {
      reference: "SAP-MANUAL-1",
      evidence: "Warehouse verified release in SAP",
    },
  });
  assert.equal(s.lots[0].warehouse, undefined);
  s = execute(s, warehouse, {
    type: "warehouse-release",
    id,
    data: { reference: "WH-ACK-1" },
  });
  assert.equal(s.lots[0].warehouse?.by, warehouse.name);
  assert.equal(s.stickers.length, 2);
  assert.throws(
    () =>
      execute(s, manager, {
        type: "void-sticker",
        id: s.stickers[0].id,
        data: { reason: "Retest" },
      }),
    /after release/,
  );
});
test("reprinting needs reason and records every print", () => {
  let s = approved();
  s = execute(s, inspector, {
    type: "issue-stickers",
    id: s.lots[0].id,
    data: { count: 1, unit: "Drum" },
  });
  const id = s.stickers[0].id;
  s = execute(s, inspector, { type: "print-sticker", id });
  assert.throws(
    () => execute(s, inspector, { type: "print-sticker", id }),
    /Reason/,
  );
  s = execute(s, inspector, {
    type: "print-sticker",
    id,
    data: { reason: "Damaged printed label" },
  });
  assert.equal(s.stickers[0].prints.length, 2);
});
test("plant grants apply to reads and command writes", () => {
  const actor: Actor = { ...inspector, plants: ["Plant C"] };
  const s = registered();
  assert.equal(visibleState(s, actor).lots.length, 0);
  assert.throws(
    () => execute(s, actor, { type: "start", id: s.lots[0].id }),
    /outside your scope/,
  );
});
test("read-only management and warehouse responses redact laboratory results and audit payloads", () => {
  const s = approved();
  for (const actor of [warehouse, plantManager]) {
    const v = visibleState(s, actor);
    assert.equal(v.lots[0].attempts[0].readings.length, 0);
    assert.equal(v.audit[0].before, null);
    assert.equal(v.audit[0].after, null);
  }
});
test("specification lifecycle requires manager approval; history remains pinned", () => {
  let s = initial();
  const old = s.specs[0],
    id = old.id;
  s = execute(s, inspector, {
    type: "revise-spec",
    id,
    data: { ...old, reference: "New approved reference" },
  });
  const draft = s.specs[0];
  assert.equal(draft.status, "Draft");
  s = execute(s, inspector, { type: "submit-spec", id: draft.id });
  assert.throws(
    () => execute(s, inspector, { type: "approve-spec", id: draft.id }),
    /role cannot/,
  );
  s = execute(s, manager, { type: "approve-spec", id: draft.id });
  assert.equal(s.specs.find((x) => x.id === id)?.status, "Superseded");
  assert.equal(s.specs[0].status, "Approved");
});
test("invalid dates, non-finite quantities and required N/A justification are rejected", () => {
  assert.throws(
    () => registered({ ...incoming, received: "2026-02-30" }),
    /valid/,
  );
  assert.throws(
    () => registered({ ...incoming, quantity: Infinity }),
    /quantity/,
  );
  let s = verified();
  s = execute(s, inspector, { type: "start", id: s.lots[0].id });
  const readings = results(s);
  assert.throws(
    () =>
      execute(s, inspector, {
        type: "save-results",
        id: s.lots[0].id,
        data: {
          readings: readings.map((r) => ({ ...r, naReason: "" })),
          defects: [],
        },
      }),
    /justification/,
  );
});
test("CSV quoted cells and formula-injection protection", () => {
  assert.deepEqual(parseCsv('a,b\r\n"one,two","a""b"\r\n'), [
    ["a", "b"],
    ["one,two", 'a"b'],
  ]);
  assert.throws(() => parseCsv('"unclosed'), /unclosed/);
  assert.equal(csvEscape("=SUM(A1)"), `"'=SUM(A1)"`);
});
test("AQL library rejects overlap and invalid Ac/Re pairs", () => {
  const s = initial(),
    data = {
      minLot: 50,
      maxLot: 150,
      code: "TEST-ONLY",
      samples: 5,
      criticalAc: 0,
      criticalRe: 1,
      majorAc: 1,
      majorRe: 2,
      minorAc: 2,
      minorRe: 3,
      reference: "SYNTHETIC TEST FIXTURE - NOT ISO VALUES",
    };
  const next = execute(s, manager, { type: "add-aql", data });
  assert.throws(
    () => execute(next, manager, { type: "add-aql", data }),
    /overlap/,
  );
  assert.throws(
    () =>
      execute(s, manager, {
        type: "add-aql",
        data: { ...data, criticalAc: 1, criticalRe: 1 },
      }),
    /Ac\/Re/,
  );
});

test("receiving corrections retain receipt identity and lock after verification", () => {
  let s = registered();
  const id = s.lots[0].id;
  s = execute(s, warehouse, {
    type: "update-receipt",
    id,
    data: { quantity: 120, grn: "ignored-identity-change" },
  });
  assert.equal(s.lots[0].quantity, 120);
  assert.equal(s.lots[0].grn, incoming.grn);
  assert.equal(s.audit[0].lotId, id);
  assert.equal((s.audit[0].before as { quantity: number }).quantity, 100);
  s = verified(s);
  assert.throws(
    () =>
      execute(s, warehouse, {
        type: "update-receipt",
        id,
        data: { quantity: 200 },
      }),
    /locked/,
  );
});
test("draft specifications may be edited and approved versions cannot", () => {
  let s = initial();
  const old = s.specs[0];
  s = execute(s, inspector, {
    type: "revise-spec",
    id: old.id,
    data: { ...old },
  });
  const id = s.specs[0].id;
  s = execute(s, inspector, {
    type: "update-spec",
    id,
    data: { name: "Revised draft" },
  });
  assert.equal(s.specs[0].name, "Revised draft");
  assert.equal(s.specs[0].id, id);
  assert.throws(
    () =>
      execute(s, inspector, {
        type: "update-spec",
        id: old.id,
        data: { name: "Tamper" },
      }),
    /Only draft/,
  );
});
test("text comparisons require an explicit conformity decision", () => {
  const s = verified(),
    a = activeAttempt(s.lots[0]);
  a.readings = results(s);
  delete a.readings[1].conformity;
  assert.equal(evaluate(s.lots[0]).result, "Blocked");
  a.readings[1].conformity = "Not Conform";
  assert.equal(evaluate(s.lots[0]).result, "Not Conform");
});
test("exception verification records the second QA identity", () => {
  const s = submitted(),
    id = s.lots[0].id;
  assert.throws(
    () => execute(s, inspector, { type: "verify-exception", id }),
    /second authorized/,
  );
  const next = execute(s, manager, { type: "verify-exception", id });
  assert.equal(activeAttempt(next.lots[0]).verifiedBy, manager.name);
});
test("bulk label prints commit atomically and a reprint needs a reason", () => {
  let s = approved(),
    id = s.lots[0].id;
  s = execute(s, inspector, {
    type: "issue-stickers",
    id,
    data: { count: 3, unit: "Drum" },
  });
  const ids = s.stickers.map((st) => st.id);
  s = execute(s, inspector, { type: "print-stickers", id, data: { ids } });
  assert(s.stickers.every((st) => st.prints.length === 1));
  assert.throws(
    () => execute(s, inspector, { type: "print-stickers", id, data: { ids } }),
    /Reason/,
  );
  assert(s.stickers.every((st) => st.prints.length === 1));
});
