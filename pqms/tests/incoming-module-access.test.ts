import { test } from "node:test";
import assert from "node:assert/strict";
import {
  canAccessApiModule,
  canAccessWorkspaceModule,
  isRawMaterialsOnly,
  roleLabel,
} from "../src/lib/module-access";
import { execute, visibleState } from "../src/lib/engine";
import { seedState } from "../src/lib/seed";
import { canManageAccess } from "../src/lib/access-domain";
import { canUseCoa } from "../src/lib/coa-domain";
import { fgCanEdit } from "../src/lib/fg-model";
import { rmCanRead, rmCanWrite, rmCanManage } from "../src/lib/rm-domain";
import type { Actor } from "../src/lib/model";
const incoming: Actor = {
  id: "incoming-scope-fixture",
  name: "Incoming operator",
  role: "Incoming Materials",
  plants: ["Plant A", "Plant C"],
  canManageUsers: true,
  certificateOfAnalysis: true,
  finishedGoods: {
    staffId: "stale-grant",
    department: "QA",
    sections: ["intake", "checks", "release", "warehouse"],
  },
};
test("Raw-material job opens its separate workspace and API, including when old optional grants exist", () => {
  assert(isRawMaterialsOnly(incoming));
  assert.equal(roleLabel(incoming.role), 'Raw Materials');
  assert.equal(roleLabel('QA Inspector'), 'QA Inspector');
  assert(canAccessWorkspaceModule(incoming, "Raw materials"));
  for (const module of [
    "Incoming materials",
    "Overview",
    "Laboratory testing",
    "Approval center",
    "Administration",
    "User access",
    "Material specifications",
    "Certificate of Analysis",
    "Approval tracking list",
  ])
    assert(!canAccessWorkspaceModule(incoming, module));
  assert(canAccessApiModule(incoming, "", "GET"));
  assert(canAccessApiModule(incoming, "rm", "GET"));
  assert(canAccessApiModule(incoming, "rm", "POST"));
  for (const module of ["coa", "access", "fg", "unknown"])
    for (const method of ["GET", "POST"])
      assert(!canAccessApiModule(incoming, module, method));
  assert(!canAccessApiModule(incoming, "", "POST"));
  assert(!canManageAccess(incoming));
  assert(!canUseCoa(incoming));
  assert(!fgCanEdit(incoming, 0));
  assert(rmCanRead(incoming));
  assert(rmCanWrite(incoming));
  assert(!rmCanManage(incoming));
  assert(
    canAccessApiModule({ ...incoming, role: "Administrator" }, "coa", "GET"),
  );
});
test("Raw-material-only accounts receive no general quality state and cannot execute outside commands", () => {
  const state = seedState(),
    view = visibleState(state, incoming);
  assert.equal(view.lots.length, 0);
  assert.equal(view.specs.length, 0);
  assert.equal(view.audit.length, 0);
  assert.equal(view.attachments.length, 0);
  assert.equal(view.stickers.length, 0);
  assert.equal(view.ncrs.length, 0);
  for (const type of [
    "register",
    "save-results",
    "disposition",
    "settings",
    "assign",
    "create-spec",
    "warehouse-release",
  ])
    assert.throws(
      () => execute(state, incoming, { type, data: {} }),
      /Incoming materials access only/,
    );
  const next = execute(state, incoming, {
    type: "register-raw-inspection",
    data: {
      rawRegisterId: "fixture-register",
      analysisNumber: "SYN-RM-001",
      grn: "SYN-GRN-INCOMING",
      line: "1",
      deliveryOrder: "SYN-DO-INCOMING",
      code: "SYN-MAT",
      name: "Synthetic incoming material",
      category: "RM",
      supplier: "Synthetic supplier",
      batch: "SYN-BATCH",
      quantity: 1,
      uom: "kg",
      received: "2026-12-21",
      manufactured: "",
      expires: "",
      plant: "Plant A",
      coa: false,
      sds: false,
    },
  });
  const lot = next.lots.find((l) => l.rawRegisterId === "fixture-register")!;
  assert(lot);
  assert.equal(lot.status, "Document verification");
  assert(lot.documents.every((d) => d.result === "Pending"));
});
