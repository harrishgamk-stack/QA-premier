// Artifact Tool import is unavailable in the bundled runtime (missing @oai/walnut/wasm/dotnet.js).
// Preserve the supplied XLSX using the application's existing ExcelJS writer.
import ExcelJS from "exceljs";
import { mkdir } from "node:fs/promises";
const source = process.argv[2];
if (!source)
  throw new Error("Pass the supplied incoming register workbook path.");
const workbook = new ExcelJS.Workbook();
await workbook.xlsx.readFile(source);
const sheet = workbook.worksheets[0];
if (
  sheet.getCell("A4").text.trim() !== "DATE" ||
  sheet.getCell("B4").text.trim() !== "ANALYSIS NO." ||
  sheet.getCell("AA4").text.trim() !== "EXP"
)
  throw new Error("The original fourteen-field template was not found.");
for (let row = 5; row <= 229; row++)
  for (let column = 1; column <= 28; column++) {
    const cell = sheet.getCell(row, column);
    if (!cell.isMerged || cell.master.address === cell.address)
      cell.value = null;
  }
for (const auxiliary of workbook.worksheets.slice(1))
  if (
    auxiliary.pageSetup.printArea &&
    /NaN|#REF!|^0:0$/.test(auxiliary.pageSetup.printArea)
  )
    auxiliary.pageSetup.printArea = undefined;
workbook.creator = "Premier Centre Group";
workbook.lastModifiedBy = "Premier Centre Group";
workbook.description =
  "Blank raw material incoming register. No records, approvals or sign-offs.";
await mkdir("public/templates", { recursive: true });
await workbook.xlsx.writeFile(
  "public/templates/raw-material-incoming-blank.xlsx",
);
console.log(
  "Original headers, body merges and footer retained; all template-only body values removed.",
);
