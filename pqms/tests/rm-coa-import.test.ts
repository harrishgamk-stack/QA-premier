import { test } from "node:test";
import assert from "node:assert/strict";
import {
  extractSupplierCoa,
  rmOcrWords,
  readSupplierCoa,
  type CoaWord,
} from "../src/lib/rm-coa-import";
import {
  validateRmCoaInput,
  rmCoaNumericLimits,
} from "../src/lib/rm-coa-domain";
const w = (text: string, x: number, y: number, width = 80): CoaWord => ({
  text,
  x,
  y,
  width,
  height: 10,
});
const page = (words: CoaWord[]) => ({ words, width: 600, height: 800 });
test("Supplier COA extracts material details and unnumbered parameter/specification rows without remembering batch results", () => {
  const parsed = extractSupplierCoa([
    page([
      w("Product Name: Synthetic acid", 30, 30, 200),
      w("Supplier: Synthetic Chemicals", 30, 45, 240),
      w("Manufacturer: Synthetic Factory", 30, 60, 240),
      w("Product Code: 00125", 30, 75, 180),
      w("Parameter", 30, 100),
      w("Specification", 250, 100, 100),
      w("Result", 450, 100),
      w("Appearance", 30, 125),
      w("Clear liquid", 250, 125, 100),
      w("Clear", 450, 125),
      w("Assay (%)", 30, 145),
      w("Min 99.5", 250, 145, 100),
      w("99.9", 450, 145),
      w("pH", 30, 165),
      w("8.0 - 8.6", 250, 165, 100),
      w("8.3", 450, 165),
      w("Approved by: Synthetic QA", 30, 190, 220),
    ]),
  ]);
  assert.equal(parsed.details.materialName, "Synthetic acid");
  assert.equal(parsed.details.itemCode, "00125");
  assert.equal(parsed.details.manufacturer, "Synthetic Factory");
  assert.equal(parsed.parameters.length, 3);
  assert.equal(parsed.parameters[1].specification, "Min 99.5");
  assert.equal(parsed.parameters[1].min, 99.5);
  assert.equal(parsed.parameters[2].max, 8.6);
  assert(parsed.parameters.every((p) => !("result" in p) && !("actual" in p)));
  assert(!JSON.stringify(parsed.parameters).includes("99.9"));
});
test("Reordered result/specification columns and min/max/unit tables preserve the specifications", () => {
  const reversed = extractSupplierCoa([
    page([
      w("Test", 30, 100),
      w("Result", 250, 100),
      w("Specification", 450, 100, 110),
      w("Colour", 30, 125),
      w("Yellow", 250, 125),
      w("Pale yellow", 450, 125, 100),
    ]),
  ]);
  assert.equal(reversed.parameters[0].specification, "Pale yellow");
  const range = extractSupplierCoa([
    page([
      w("Property", 20, 100, 60),
      w("Min", 200, 100, 30),
      w("Max", 300, 100, 30),
      w("Unit", 400, 100, 30),
      w("Result", 500, 100, 50),
      w("Moisture", 20, 125, 70),
      w("0.0", 200, 125, 30),
      w("0.5", 300, 125, 30),
      w("%", 400, 125, 15),
      w("0.2", 500, 125, 30),
    ]),
  ]);
  assert.equal(range.parameters[0].name, "Moisture (%)");
  assert.equal(range.parameters[0].max, 0.5);
  assert.equal(range.parameters[0].specification, "0.0 - 0.5");
});
test("Wrapped specifications and OCR token coordinates remain editable, and missing specifications never become supplier results", () => {
  const parsed = extractSupplierCoa(
    [
      page([
        w("Tests", 30, 100),
        w("Specification", 250, 100, 100),
        w("Result", 450, 100),
        w("Appearance", 30, 125),
        w("Clear", 250, 125),
        w("Pass", 450, 125),
        w("colourless liquid", 250, 140, 120),
        w("Odour", 30, 160),
        w("Typical", 450, 160),
      ]),
    ],
    "OCR",
  );
  assert.equal(parsed.parameters[0].specification, "Clear colourless liquid");
  assert.equal(parsed.parameters[1].specification, "");
  assert(parsed.warnings.some((w) => w.includes("OCR")));
  assert(parsed.warnings.some((w) => w.includes("blank")));
  const words = rmOcrWords(
    "level\tpage_num\tblock_num\tpar_num\tline_num\tword_num\tleft\ttop\twidth\theight\tconf\ttext\n5\t1\t1\t1\t1\t1\t10\t20\t30\t10\t96\tSynthetic",
  );
  assert.deepEqual(words, [w("Synthetic", 10, 20, 30)]);
});
test("Missing tables produce explicit review warnings; multiple materials are not silently combined", () => {
  assert.equal(
    extractSupplierCoa([page([w("Unrecognized layout", 30, 30)])]).parameters
      .length,
    0,
  );
  assert.throws(
    () =>
      extractSupplierCoa([
        page([w("Product Name: Material one", 30, 30, 200)]),
        page([w("Product Name: Material two", 30, 30, 200)]),
      ]),
    /different material names/,
  );
});
test("Reviewed template validation discards no required limits and blocks old batch results, missing rows and unreviewed extraction", () => {
  const input = {
    reviewed: true,
    details: {
      materialName: "Synthetic material",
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
        reference: "Supplier COA",
        method: "As per COA supplier",
      },
    ],
  };
  const validated = validateRmCoaInput(input);
  assert.equal(validated.parameters[0].min, 99.5);
  assert.equal(validated.parameters[0].row, 23);
  assert.throws(
    () => validateRmCoaInput({ ...input, reviewed: false }),
    /Check the extracted/,
  );
  assert.throws(
    () =>
      validateRmCoaInput({
        ...input,
        parameters: [{ ...input.parameters[0], result: "99.9" }],
      }),
    /Batch results/,
  );
  assert.throws(
    () =>
      validateRmCoaInput({
        ...input,
        parameters: [{ ...input.parameters[0], specification: "" }],
      }),
    /Specification 1/,
  );
  assert.throws(
    () => validateRmCoaInput({ ...input, parameters: [] }),
    /1 and 100/,
  );
  assert.throws(
    () =>
      validateRmCoaInput({
        ...input,
        parameters: [{ ...input.parameters[0], specification: "8.6 - 8.0" }],
      }),
    /minimum exceeds/,
  );
  assert.deepEqual(rmCoaNumericLimits("< 0.5"), { min: null, max: null });
  assert.deepEqual(rmCoaNumericLimits("<= 0.5"), { min: null, max: 0.5 });
});
test("Supplier upload rejects invalid file signatures and oversize files before loading PDF/OCR code", async () => {
  await assert.rejects(
    () =>
      readSupplierCoa(
        new File(["not a PDF"], "bad.pdf", { type: "application/pdf" }),
      ),
    /PDF, PNG or JPEG/,
  );
  await assert.rejects(
    () => readSupplierCoa(new File([new Uint8Array(10485761)], "large.pdf")),
    /10 MB/,
  );
});
