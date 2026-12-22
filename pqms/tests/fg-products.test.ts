import { test } from "node:test";
import assert from "node:assert/strict";
import { fgProductNames, fgProductMatches } from "../src/lib/fg-products";
import type { Actor } from "../src/lib/model";

test("Saved products ignore case/spacing duplicates and skip non-product placeholders", () => {
  assert.deepEqual(fgProductNames([" 4  Sunlight Lime Ecotech ", "4 sunlight lime ecotech", "Sunlight Original", "", "-", "NA", null, 123, { date: "2026-12-21" }]), ["4 Sunlight Lime Ecotech", "Sunlight Original"]);
});

test("Typing s finds Sunlight even behind a pack number and keeps prefix matches first", () => {
  const products = fgProductNames(["4 Sunlight Lime Ecotech", "Sunlight Original", "Eco wash", "2 Sunlight Lemon"]);
  assert.deepEqual(fgProductMatches(products, "s"), ["Sunlight Original", "2 Sunlight Lemon", "4 Sunlight Lime Ecotech", "Eco wash"]);
  assert.deepEqual(fgProductMatches(products, "LIME"), ["4 Sunlight Lime Ecotech"]);
  assert.deepEqual(fgProductMatches(products, "unknown new product"), []);
  assert.deepEqual(fgProductMatches(products, ""), products);
});

test("Suggestions learn saved batches across months and remain available beyond one API page", async () => {
  process.env.NEXT_PUBLIC_PQMS_MODE = "demo";
  let state = { rows: Array.from({length:1005}, (_,index) => ({ cells: ["", "", "", "", `Saved product ${index}`], month: index % 2 ? "2026-12" : "2027-01" })), audit: [], months: [] };
  Object.defineProperty(globalThis,"localStorage",{configurable:true,value:{getItem:()=>JSON.stringify(state)}});
  const { fgRequest } = await import("../src/lib/fg-repository");
  const actor: Actor = { id: "test", name: "Fixture", role: "Finished Goods", plants: [] };
  const first = await fgRequest<{products:string[]}>(actor,"products");
  assert.equal(first.products.length,1005);
  state.rows.push({cells:["", "", "", "", "4 Sunlight Lime Ecotech"],month:"2027-02"});
  assert((await fgRequest<{products:string[]}>(actor,"products")).products.includes("4 Sunlight Lime Ecotech"));
});
