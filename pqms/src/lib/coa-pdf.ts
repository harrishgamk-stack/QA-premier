import { PDFDocument, StandardFonts, rgb, type PDFFont, type PDFPage } from "pdf-lib";
import layout from "./coa-layout.json";
import type { CoaCertificate } from "./coa-domain";

function linesFor(text: string, font: PDFFont, size: number, width: number) {
  const words = text.trim().split(/\s+/u), lines: string[] = [];
  let line = "";
  for (const word of words) {
    const candidate = line ? `${line} ${word}` : word;
    const limit = width - (lines.length ? 21.24 * size / 9.96 : 0);
    if (font.widthOfTextAtSize(candidate, size) <= limit) line = candidate;
    else { if (!line) return null; lines.push(line); line = word; if (font.widthOfTextAtSize(word, size) > width - 21.24 * size / 9.96) return null; }
  }
  if (line) lines.push(line);
  return lines;
}
function cell(page: PDFPage, font: PDFFont, text: string, x: number, top: number, width: number, height: number, label: string) {
  for (let size = layout.fontSize; size >= 6.5; size -= 0.2) {
    const lines = linesFor(text, font, size, width - 10.8), lineHeight = size * 1.1446;
    if (!lines || lines.length * lineHeight > height - 0.35) continue;
    const firstBaseline = top + (height > 18 ? 9.6 : 9) * size / layout.fontSize;
    lines.forEach((line, index) => page.drawText(line, { x: x + 5.4 + (index ? 21.24 * size / layout.fontSize : 0), y: layout.height - firstBaseline - index * lineHeight, font, size, color: rgb(0,0,0) }));
    return;
  }
  throw new Error(`${label} is too long for its row in the original template. Shorten the wording before downloading.`);
}
export async function createCoaPdf(certificate: CoaCertificate, blankTemplate: Uint8Array | ArrayBuffer) {
  const doc = await PDFDocument.load(blankTemplate);
  if (doc.getPageCount() !== 1 || doc.getPage(0).getWidth() !== 612 || doc.getPage(0).getHeight() !== 792) throw new Error("The original certificate template is unavailable.");
  const page = doc.getPage(0), font = await doc.embedFont(StandardFonts.TimesRoman);
  const values: Record<string,string> = { ...certificate.product_details, ...certificate.batch_details, description: certificate.description };
  for (const key of ["manufacturingDate", "expiryDate", "dateIssued"]) values[key] = values[key].split("-").reverse().join("/");
  try {
    for (const [key, [x, baseline, width]] of Object.entries(layout.fields)) {
      const value = values[key] || "";
      let size = layout.fontSize;
      while (size > 6.5 && font.widthOfTextAtSize(value, size) > width) size -= 0.2;
      if (font.widthOfTextAtSize(value, size) > width) throw new Error(`${key} is too long for the original template.`);
      page.drawText(value, { x, y: layout.height - baseline, size, font, color: rgb(0,0,0) });
    }
    certificate.parameters.forEach((parameter, index) => {
      if (index >= 15) throw new Error("The original template supports fifteen parameters.");
      const top = layout.rowEdges[index], height = layout.rowEdges[index + 1] - top;
      [parameter.name, parameter.specification, parameter.result].forEach((text, column) => cell(page, font, text, layout.columns[column], top, layout.columns[column + 1] - layout.columns[column], height, `${["Parameter", "Specification", "Result"][column]} ${index + 1}`));
    });
  } catch (error) {
    if (error instanceof Error && /WinAnsi cannot encode/.test(error.message)) throw new Error("A character cannot be printed in the original template font. Replace it with a Latin letter or standard symbol.");
    throw error;
  }
  doc.setTitle("Certificate of Analysis"); doc.setAuthor("Premier Centre Services Sdn Bhd"); doc.setSubject(certificate.description);
  return doc.save();
}
