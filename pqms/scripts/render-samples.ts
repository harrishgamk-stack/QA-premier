import { mkdir, writeFile } from "node:fs/promises";
import { seedState } from "../src/lib/seed";
import { createInspectionPdf } from "../src/lib/reports";
const s = seedState(),
  lot = s.lots.find((l) => l.category === "PM" && l.status === "Approved")!;
await mkdir("tmp/reports", { recursive: true });
for (const kind of [
  "Master report",
  "Attribute inspection",
  "Variable testing",
  "Functional testing",
] as const) {
  const doc = createInspectionPdf(lot, kind, s);
  await writeFile(
    `tmp/reports/${kind.replaceAll(" ", "-")}.pdf`,
    new Uint8Array(doc.output("arraybuffer")),
  );
}
console.log("Generated working-copy form samples for visual verification.");
