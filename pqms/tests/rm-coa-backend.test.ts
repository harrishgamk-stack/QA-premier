import { test } from "node:test";
import assert from "node:assert/strict";
// Execute the Edge handler with tsx; its Deno npm: imports are outside the app compiler.
const edgeUrl = new URL("../supabase/functions/pqms/rm.ts", import.meta.url)
  .href;
const { handleRawMaterials } = await import(edgeUrl);
import type { Actor } from "../src/lib/model";
const actor: Actor = {
  id: "11111111-1111-4111-8111-111111111111",
  name: "Synthetic incoming",
  role: "Incoming Materials",
  plants: ["Plant A"],
};
const recordId = "22222222-2222-4222-8222-222222222222",
  path = `A/rm-${recordId}/33333333-3333-4333-8333-333333333333`;
const blob = new Blob(["%PDF- synthetic evidence"], {
  type: "application/pdf",
});
const body = {
  recordId,
  input: {
    reviewed: true,
    details: {
      materialName: "Synthetic raw material",
      supplierName: "Synthetic supplier",
      manufacturer: "",
      itemCode: "001",
      category: "",
      precautions: "",
    },
    parameters: [
      {
        name: "Assay",
        specification: "Min 99.5",
        method: "As per COA supplier",
        reference: "Supplier COA",
      },
    ],
  },
  source: {
    path,
    name: "Synthetic COA.pdf",
    size: blob.size,
    mime: "application/pdf",
    method: "PDF text",
    fileHash: "FORGED",
  },
};
const respond = (data: unknown, status = 200) =>
  new Response(JSON.stringify(data), {
    status,
    headers: { "content-type": "application/json" },
  });
function fixture() {
  let downloads = 0,
    write: any;
  const db = {
    rpc: async (name: string, data: any) => {
      assert.equal(data.p_actor, actor.id);
      if (name === "rm_read_report")
        return {
          data: { record: { id: recordId, plant_id: "A" } },
          error: null,
        };
      assert.equal(name, "rm_create_coa_template");
      write = data;
      return { data: { id: "saved-template", ...data.p_data }, error: null };
    },
    storage: {
      from: (bucket: string) => {
        assert.equal(bucket, "qa-documents");
        return {
          download: async () => {
            downloads++;
            return { data: blob, error: null };
          },
        };
      },
    },
  };
  return {
    db,
    get downloads() {
      return downloads;
    },
    get write() {
      return write;
    },
  };
}
const request = (data: unknown) =>
  new Request(
    "https://example.test/pqms?module=rm&action=coa-template-create",
    { method: "POST", body: JSON.stringify(data) },
  );
test("Supplier template backend verifies the uploaded evidence, computes its real hash and derives reviewed limits", async () => {
  const f = fixture();
  const response = await handleRawMaterials(
    request(body),
    f.db as any,
    actor,
    respond,
  );
  assert.equal(response.status, 200);
  assert.equal(f.downloads, 1);
  assert.equal(f.write.p_data.parameters[0].min, 99.5);
  assert.equal(f.write.p_data.parameters[0].row, 23);
  assert.equal(
    f.write.p_data.source.fileHash,
    Array.from(
      new Uint8Array(
        await crypto.subtle.digest("SHA-256", await blob.arrayBuffer()),
      ),
      (n) => n.toString(16).padStart(2, "0"),
    ).join(""),
  );
  assert(!("result" in f.write.p_data.parameters[0]));
});
test("Unreviewed or incomplete extraction never uploads or writes a reusable template", async () => {
  for (const input of [
    { ...body.input, reviewed: false },
    {
      ...body.input,
      parameters: [{ ...body.input.parameters[0], specification: "" }],
    },
  ]) {
    const f = fixture();
    await assert.rejects(() =>
      handleRawMaterials(
        request({ ...body, input }),
        f.db as any,
        actor,
        respond,
      ),
    );
    assert.equal(f.downloads, 0);
    assert.equal(f.write, undefined);
  }
});
test("Cross-delivery paths and mismatched document metadata are rejected before a template write", async () => {
  for (const source of [
    { ...body.source, path: path.replace("A/", "C/") },
    { ...body.source, size: blob.size + 1 },
    { ...body.source, mime: "image/png" },
  ]) {
    const f = fixture();
    await assert.rejects(
      () =>
        handleRawMaterials(
          request({ ...body, source }),
          f.db as any,
          actor,
          respond,
        ),
      /Invalid report document|metadata does not match/,
    );
    assert.equal(f.write, undefined);
  }
});
test("Read-only incoming users cannot create templates through the backend", async () => {
  const f = fixture();
  const response = await handleRawMaterials(
    request(body),
    f.db as any,
    { ...actor, role: "Warehouse" },
    respond,
  );
  assert.equal(response.status, 403);
  assert.equal(f.downloads, 0);
  assert.equal(f.write, undefined);
});
