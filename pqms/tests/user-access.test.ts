import { test } from "node:test";
import assert from "node:assert/strict";
import { validateAccessChange, canManageAccess, canResetStaffPassword, resetStaffPassword, type AccessUser } from "../src/lib/access-domain";
import type { Actor } from "../src/lib/model";
const owner: Actor = { id: "owner", name: "Harrish", role: "Administrator", plants: ["Plant A", "Plant C"] };
const kj: Actor = { id: "kj", name: "KJ", role: "Finished Goods", plants: [], canManageUsers: true };
const staff: AccessUser = { id: "ira", name: "Ira", email: "ira@pc.my", role: "Finished Goods", active: true, canManageUsers: false, plants: [], deniedCommands: [], version: 1, finishedGoods: { department: "Warehouse", sections: ["warehouse"] } };
test("KJ can assign staff roles and section permissions without acquiring Administrator privileges", () => {
  const change = { ...staff, reason: "Assign the approval checks", finishedGoods: { department: "QA" as const, sections: ["checks" as const] } };
  assert.equal(validateAccessChange(kj, staff, change).finishedGoods?.sections[0], "checks");
  assert.throws(() => validateAccessChange(kj, staff, { ...change, role: "Administrator", plants: ["A"] }), /Only an Administrator/);
  assert.throws(() => validateAccessChange(kj, staff, { ...change, canManageUsers: true }), /Only an Administrator/);
  assert.equal(validateAccessChange(owner, staff, { ...change, canManageUsers: true }).canManageUsers, true);
});

test("Staff password resets follow manager and Administrator boundaries", () => {
  assert(canResetStaffPassword(kj, staff));
  assert(canResetStaffPassword(owner, { ...staff, id: kj.id, canManageUsers: true }));
  assert(!canResetStaffPassword(kj, { ...staff, id: kj.id, canManageUsers: true }));
  assert(!canResetStaffPassword(kj, { ...staff, id: owner.id, role: "Administrator" }));
  assert(!canResetStaffPassword(kj, { ...staff, canManageUsers: true }));
  assert(!canResetStaffPassword(kj, { ...staff, active: false }));
  assert(!canResetStaffPassword({ ...kj, canManageUsers: false }, staff));
});
test("Successful password reset records identity and status without logging the credential", async () => {
  const audit: unknown[] = [], changes: unknown[] = [];
  await resetStaffPassword(kj, staff, { id: staff.id, version: 1, password: "Fixture!9", reason: " Staff forgot password " }, {
    record: async (status, reason) => { audit.push({ status, reason }); },
    updatePassword: async (id, password) => { changes.push({ id, password }); },
  });
  assert.deepEqual(audit, [{ status: "requested", reason: "Staff forgot password" }, { status: "completed", reason: "Staff forgot password" }]);
  assert.deepEqual(changes, [{ id: staff.id, password: "Fixture!9" }]);
  assert(!JSON.stringify(audit).includes("Fixture!9"));
});
test("Invalid, stale and unauthorized password resets never reach Auth or audit writes", async () => {
  const input = { id: staff.id, version: 1, password: "Fixture!9", reason: "Staff forgot password" };
  const operations = { record: async () => { assert.fail("Unexpected audit write"); }, updatePassword: async () => { assert.fail("Unexpected Auth write"); } };
  await assert.rejects(() => resetStaffPassword(kj, staff, { ...input, version: 0 }, operations), /changed/);
  await assert.rejects(() => resetStaffPassword(kj, staff, { ...input, password: "short" }, operations), /temporary password/);
  await assert.rejects(() => resetStaffPassword(kj, staff, { ...input, reason: "" }, operations), /reason/);
  await assert.rejects(() => resetStaffPassword({ ...kj, canManageUsers: false }, staff, input, operations), /cannot reset/);
});
test("Password reset fails closed on missing audit and records Auth failure without claiming completion", async () => {
  const input = { id: staff.id, version: 1, password: "Fixture!9", reason: "Staff forgot password" };
  await assert.rejects(() => resetStaffPassword(kj, staff, input, { record: async () => { throw Error("Audit unavailable"); }, updatePassword: async () => assert.fail("Auth must not run") }), /Audit unavailable/);
  const states: string[] = [];
  await assert.rejects(() => resetStaffPassword(kj, staff, input, { record: async state => { states.push(state); }, updatePassword: async () => { throw Error("Auth unavailable"); } }), /Auth unavailable/);
  assert.deepEqual(states, ["requested", "failed"]);
});
test("User access rejects unauthorized managers, self changes, stale edits and invalid scope", () => {
  const input = { ...staff, reason: "Update staff permissions" };
  assert(!canManageAccess({ ...kj, canManageUsers: false }));
  assert.throws(() => validateAccessChange({ ...kj, canManageUsers: false }, staff, input), /permission is required/);
  assert.throws(() => validateAccessChange({ ...owner, id: staff.id }, staff, input), /own permissions/);
  assert.throws(() => validateAccessChange(kj, staff, { ...input, version: 0 }), /changed/);
  assert.throws(() => validateAccessChange(kj, staff, { ...input, role: "QA Inspector", plants: [] }), /at least one plant/);
  assert.throws(() => validateAccessChange(kj, staff, { ...input, deniedCommands: ["grant-admin"] }), /valid operation/);
  assert.throws(() => validateAccessChange(kj, staff, { ...input, reason: "" }), /reason/);
});

test("Receiving grant is explicit, preserved on unrelated saves and limited to the raw-material role",()=>{
 const target:AccessUser={...staff,id:"raw-fixture",role:"Incoming Materials",finishedGoods:null,plants:["A"],incomingMaterials:true};
 const change={...target,reason:"Keep receiving and raw material access"};
 assert.equal(validateAccessChange(kj,target,{...change,incomingMaterials:undefined}).incomingMaterials,true);
 assert.equal(validateAccessChange(kj,target,{...change,incomingMaterials:false}).incomingMaterials,false);
 assert.throws(()=>validateAccessChange(kj,target,{...change,role:"Warehouse"}),/additional permission/);
 assert.throws(()=>validateAccessChange({...kj,id:target.id},target,change),/own permissions/);
});
