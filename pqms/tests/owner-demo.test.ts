import { test } from "node:test";
import assert from "node:assert/strict";
import { demoActors, type Actor } from "../src/lib/model";
import { isOwnerDemoAccount } from "../src/lib/owner-demo";
import type { FgRow } from "../src/lib/fg-model";

test("Temporary demo entry belongs only to Harrish's verified email", () => {
  assert(isOwnerDemoAccount("harrish.g@pc.my"));
  assert(isOwnerDemoAccount("HARRISH.G@PC.MY"));
  assert(!isOwnerDemoAccount("kj@pc.my"));
  assert(!isOwnerDemoAccount(undefined));
});

test("Live-build owner demo routes inspection and Finished Goods edits entirely to local sample data", async () => {
  process.env.NEXT_PUBLIC_PQMS_MODE = "live";
  process.env.NEXT_PUBLIC_SUPABASE_URL = "https://demo-test.invalid";
  process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY = "sb_publishable_fixture";
  const values = new Map<string, string>();
  const storage: Storage = { get length() { return values.size; }, clear: () => values.clear(), getItem: key => values.get(key) ?? null, key: index => [...values.keys()][index] ?? null, removeItem: key => { values.delete(key); }, setItem: (key, value) => { values.set(key, value); } };
  Object.defineProperty(globalThis, "localStorage", { configurable: true, value: storage });
  Object.defineProperty(globalThis, "navigator", { configurable: true, value: {} });
  const repository = await import("../src/lib/repository");
  const tracking = await import("../src/lib/fg-repository");
  assert(repository.isLiveDeployment);
  assert(repository.isLive);
  const client = repository.supabase();
  Object.defineProperty(client.auth, "getUser", { configurable: true, value: async () => ({ data: { user: { email: "kj@pc.my" } }, error: null }) });
  await assert.rejects(() => repository.enableOwnerDemo(), /Sign in as harrish/);
  assert(repository.isLive);
  assert.equal(values.size, 0);
  Object.defineProperty(client.auth, "getUser", { configurable: true, value: async () => ({ data: { user: { email: "harrish.g@pc.my" } }, error: null }) });
  await repository.enableOwnerDemo();
  assert(!repository.isLive);
  let networkCalls = 0;
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () => { networkCalls++; throw new Error("Demo attempted a production request"); };
  try {
    const state = await repository.loadState(demoActors[5]);
    assert.equal(state.lots.length, 74);
    const next = await repository.commit(demoActors[5], { type: "settings", data: { ...state.settings, overdueDays: 5 } }, state.version);
    assert.equal(next.version, state.version + 1);
    assert.equal(next.settings.overdueDays, 5);
    const actor: Actor = { id: "demo-fg-kj", name: "KJ (demo)", role: "Finished Goods", plants: [], finishedGoods: { staffId: "kj", department: "QA", sections: ["intake", "checks", "release"] } };
    const month = new Date().toISOString().slice(0, 7);
    const initial = await tracking.fgRequest<{ rows: FgRow[]; count: number }>(actor, "list", { month });
    assert.equal(initial.count, 5);
    assert(initial.rows.every(row => String(row.cells[0]).startsWith("DEMO-")));
    const row = initial.rows[0];
    await tracking.fgRequest(actor, "update", {}, { id: row.id, month, expectedVersion: row.version, changes: { "5": "Pass" }, reason: "Practice a local demo result", editOtherResults: true });
    const updated = await tracking.fgRequest<{ rows: FgRow[] }>(actor, "list", { month });
    assert.equal(updated.rows[0].cells[5], "Pass");
    assert.equal(networkCalls, 0);
  } finally { globalThis.fetch = originalFetch; }
});
