// Private import preparation. Existing ExcelJS preserves the original template;
// the bundled Artifact Tool runtime cannot load its Walnut WASM dependency.
import ExcelJS from "exceljs";
import { readFile, writeFile, mkdir } from "node:fs/promises";
import { createHash, randomUUID } from "node:crypto";
import { basename } from "node:path";
const path = process.argv[2];
if (!path)
  throw new Error(
    "Pass the original G33-05 workbook. Output stays in ignored tmp/.",
  );
const sourceBytes = await readFile(path),
  source = new ExcelJS.Workbook();
await source.xlsx.load(sourceBytes);
const cellValue = (v) =>
  v == null
    ? ""
    : v instanceof Date
      ? v.toISOString().slice(0, 10)
      : typeof v === "object"
        ? v.richText
          ? v.richText.map((p) => p.text).join("")
          : cellValue(v.result ?? v.text ?? "")
        : String(v);
const text = (c) => cellValue(c.value).trim();
const num = "[+-]?(?:[0-9]+(?:\\.[0-9]+)?|\\.[0-9]+)";
function limits(s) {
  s = s.replace(/\s+/g, " ").trim();
  let m;
  if ((m = s.match(new RegExp(`^(${num})\\s*[-–]\\s*(${num})$`))))
    return { min: +m[1], max: +m[2] };
  if ((m = s.match(new RegExp(`^(?:Min\\.?|>=|≥)\\s*(${num})$`, "i"))))
    return { min: +m[1], max: null };
  if ((m = s.match(new RegExp(`^(?:Max\\.?|<=|≤)\\s*(${num})$`, "i"))))
    return { min: null, max: +m[1] };
  return { min: null, max: null };
}
const rows = [];
for (const s of source.worksheets) {
  if (text(s.getCell("F4")) !== "QA-FO-G33-05") continue;
  let header = 0,
    footer = 0;
  s.eachRow((r, n) => {
    if (text(r.getCell(1)) === "Parameter") header = n;
    if (!footer && text(r.getCell(1)).includes("Specification Prepared"))
      footer = n;
  });
  if (!header || !footer)
    throw new Error(`Cannot locate parameter section: ${s.name}`);
  const parameters = [];
  for (let r = header + 1; r < footer; r++)
    if (text(s.getCell(r, 1)))
      parameters.push({
        id: `p${r}`,
        row: r,
        name: text(s.getCell(r, 1)),
        specification: text(s.getCell(r, 2)),
        reference: text(s.getCell(r, 3)),
        method: text(s.getCell(r, 4)),
        ...limits(text(s.getCell(r, 2))),
      });
  const data = {
    materialName: text(s.getCell("B7")),
    supplierName: text(s.getCell("B8")),
    manufacturer: text(s.getCell("B9")),
    itemCode: text(s.getCell("B10")),
    category: text(s.getCell("E10")),
    precautions: [11, 12, 13]
      .map((r) => text(s.getCell(r, 2)))
      .filter(Boolean)
      .join("\n"),
    formNumber: text(s.getCell("F4")),
    effectiveDate: text(s.getCell("F5")),
    sourceSheet: s.name,
    sourceFile: basename(path),
    reviewNotes: [],
    parameters,
    preparedBy: "",
    preparedPosition: "",
    preparedDate: "",
  };
  const book = new ExcelJS.Workbook(),
    sheet = book.addWorksheet(s.name);
  const model = structuredClone({ ...s.model, media: [] });
  // ExcelJS writes `merges` in its public model but reads `mergeCells` in the setter.
  model.mergeCells = structuredClone(s.model.merges || []);
  sheet.model = model;
  for (const image of s.getImages()) {
    const src = source.getImage(Number(image.imageId));
    const imageId = book.addImage({
      buffer: src.buffer,
      extension: src.extension,
    });
    const anchor = (a) => ({ col: a.col, row: a.row });
    sheet.addImage(imageId, {
      tl: anchor(image.range.tl),
      ...(image.range.br
        ? { br: anchor(image.range.br) }
        : { ext: image.range.ext }),
      editAs: image.range.editAs,
    });
  }
  book.creator = "Premier Centre Group";
  book.lastModifiedBy = "Premier Centre Group";
  const bytes = await book.xlsx.writeBuffer();
  const templateId = createHash("sha256")
    .update(sourceBytes)
    .update(s.name)
    .digest("hex");
  rows.push({
    id: randomUUID(),
    templateId,
    template: { xlsx: Buffer.from(bytes).toString("base64"), sheet: s.name },
    data,
  });
}
for (const row of rows) {
  const same = rows.filter(
    (x) => x.data.itemCode === row.data.itemCode && x.id !== row.id,
  );
  if (same.length)
    row.data.reviewNotes.push(
      `Item code ${row.data.itemCode} also appears in: ${same.map((x) => x.data.sourceSheet).join(", ")}. Confirm mapping and limits.`,
    );
  if (row.data.parameters.some((p) => !p.specification))
    row.data.reviewNotes.push(
      "Some specifications are blank in the source. Use the stated reference when checking conformity.",
    );
}
await mkdir("tmp/rm-inspection", { recursive: true });
await writeFile("tmp/rm-inspection/import.json", JSON.stringify(rows));
const quote = (x) => `'${JSON.stringify(x).replaceAll("'", "''")}'::jsonb`;
const sql = rows
  .map(
    (row) =>
      `insert into public.rm_form_templates(id,data) values('${row.templateId}',${quote(row.template)}) on conflict do nothing;\ninsert into public.rm_specifications(id,template_id,status,data) select '${row.id}','${row.templateId}','Template',${quote(row.data)} where not exists(select 1 from public.rm_specifications where template_id='${row.templateId}');`,
  )
  .join("\n");
await writeFile("tmp/rm-inspection/import.sql", `begin;\n${sql}\ncommit;`);
for (let offset = 0; offset < rows.length; offset += 8) {
  const part = rows.slice(offset, offset + 8);
  const statements = part
    .map(
      (row) =>
        `insert into public.rm_form_templates(id,data) values('${row.templateId}',${quote(row.template)}) on conflict do nothing;\ninsert into public.rm_specifications(id,template_id,status,data) select '${row.id}','${row.templateId}','Template',${quote(row.data)} where not exists(select 1 from public.rm_specifications where template_id='${row.templateId}');`,
    )
    .join("\n");
  await writeFile(
    `tmp/rm-inspection/import-${Math.floor(offset / 8) + 1}.sql`,
    `begin;\n${statements}\ncommit;\nselect count(*) as imported_drafts from public.rm_specifications;`,
  );
}
console.log(
  JSON.stringify({
    drafts: rows.length,
    flagged: rows.filter((x) => x.data.reviewNotes.length).length,
    bytes: sql.length,
  }),
);
