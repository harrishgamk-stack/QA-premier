import type { RmParameter, RmSpecificationData } from "./rm-inspection-domain";
import { rmCoaNumericLimits } from "./rm-coa-domain";

export type CoaWord = {
  text: string;
  x: number;
  y: number;
  width: number;
  height: number;
};
export type SupplierCoaPage = {
  words: CoaWord[];
  width: number;
  height: number;
};
export type SupplierCoaExtraction = {
  details: Pick<
    RmSpecificationData,
    | "materialName"
    | "supplierName"
    | "manufacturer"
    | "itemCode"
    | "category"
    | "precautions"
  >;
  parameters: RmParameter[];
  warnings: string[];
  text: string;
  method: "PDF text" | "OCR" | "Mixed";
};
const clean = (s: string) => s.replace(/\s+/g, " ").trim();
function lines(words: CoaWord[]) {
  const result: { y: number; words: CoaWord[] }[] = [];
  for (const w of words
    .filter((w) => w.text.trim())
    .sort((a, b) => a.y - b.y || a.x - b.x)) {
    const row = [...result]
      .reverse()
      .find(
        (r) =>
          Math.abs(r.y - w.y) <=
          Math.max(3, Math.min(w.height || 10, 14) * 0.55),
      );
    if (row) row.words.push(w);
    else result.push({ y: w.y, words: [w] });
  }
  return result.map((r) => ({
    ...r,
    words: r.words.sort((a, b) => a.x - b.x),
    text: clean(r.words.map((w) => w.text).join(" ")),
  }));
}
const fields = {
  materialName:
    /^(?:(?:item|material|product|article|trade)\s*(?:description|name)?|description)\s*[:：-]\s*(.*)$/i,
  supplierName:
    /^(?:supplier|vendor|seller|supplied\s+by)(?:\s+name)?\s*[:：-]\s*(.*)$/i,
  manufacturer:
    /^(?:manufacturer(?:\s+name)?|manufactured\s+by)\s*[:：-]\s*(.*)$/i,
  itemCode:
    /^(?:(?:item|product|material|article)\s*(?:code|no\.?|number)|code)\s*[:：-]\s*(.*)$/i,
  category: /^(?:category|material\s+category)\s*[:：-]\s*(.*)$/i,
  precautions:
    /^(?:storage(?:\s+conditions)?|special\s+precautions|precautions)\s*[:：-]\s*(.*)$/i,
};
type Column = "name" | "spec" | "result" | "unit" | "method" | "min" | "max";
const column = (text: string): Column | undefined => {
  const s = text.replace(/[.:]/g, "").toLowerCase();
  if (
    /^(?:parameters?|tests?|items?|description|characteristics?|properties|property|analysis|characteristic|test\s+items?)$/.test(
      s,
    )
  )
    return "name";
  if (/^(?:specifications?|limits?|requirements?|standards?(?:\s+values?)?)$/.test(s))
    return "spec";
  if (/^(?:(?:test\s+)?results?|actual|observed|values?)$/.test(s)) return "result";
  if (/^(?:units?|uom)$/.test(s)) return "unit";
  if (/^(?:methods?|test\s+method)$/.test(s)) return "method";
  if (/^(?:min|minimum)$/.test(s)) return "min";
  if (/^(?:max|maximum)$/.test(s)) return "max";
};
function headerTokens(words: CoaWord[]) {
  return words.flatMap((w) => {
    if (column(w.text)) return [w];
    const split = w.text.split(/\s+/),
      total = Math.max(1, w.text.length);
    let offset = 0;
    return split.map((text) => {
      const token = {
        ...w,
        text,
        x: w.x + (offset * w.width) / total,
        width: (text.length * w.width) / total,
      };
      offset += text.length + 1;
      return token;
    });
  });
}
/** Parses only visible field text. It never executes instructions, scripts, links or attachments in a COA. */
export function extractSupplierCoa(
  pages: SupplierCoaPage[],
  method: SupplierCoaExtraction["method"] = "PDF text",
): SupplierCoaExtraction {
  const details = {
    materialName: "",
    supplierName: "",
    manufacturer: "",
    itemCode: "",
    category: "",
    precautions: "",
  };
  const warnings: string[] = [],
    parameters: RmParameter[] = [];
  const allText: string[] = [];
  const names = new Set<string>();
  for (const page of pages) {
    const rows = lines(page.words);
    allText.push(rows.map((r) => r.text).join("\n"));
    for (let i = 0; i < rows.length; i++)
      for (const key of Object.keys(fields) as (keyof typeof fields)[]) {
        const row = rows[i],
          m = row.text.match(fields[key]);
        if (!m) continue;
        let value = clean(m[1] || "");
        if (
          !value &&
          rows[i + 1] &&
          !Object.values(fields).some((p) => p.test(rows[i + 1].text)) &&
          !/specification|parameter|result/i.test(rows[i + 1].text)
        )
          value = rows[i + 1].text;
        value = value
          .split(
            /\s+(?:batch|lot|expiry|manufactur(?:ing|e)\s+date|date|product\s+code|item\s+code)\s*[:：]/i,
          )[0]
          .trim();
        if (key === "materialName" && value) names.add(value.toLowerCase());
        if (!details[key])
          details[key] = value.slice(
            0,
            key === "precautions" || key === "manufacturer" ? 2000 : 300,
          );
      }
    let columns: { kind: Column; x: number; center: number }[] = [];
    for (const row of rows) {
      const found = headerTokens(row.words).flatMap((w) => {
        const kind = column(w.text);
        return kind ? [{ kind, x: w.x, center: w.x + w.width / 2 }] : [];
      });
      if (
        found.some((c) => c.kind === "name") &&
        found.some((c) => ["spec", "min", "max"].includes(c.kind))
      ) {
        columns = found
          .filter((c, i) => found.findIndex((x) => x.kind === c.kind) === i)
          .sort((a, b) => a.center - b.center);
        continue;
      }
      if (!columns.length) continue;
      if (
        /^(?:remarks?|notes?|approved|signed|authorized|prepared|conclusion|end\s+of|this\s+(?:is|document)|page\s+\d)/i.test(
          row.text,
        )
      ) {
        columns = [];
        continue;
      }
      if (Object.values(fields).some((p) => p.test(row.text))) continue;
      const cells: Partial<Record<Column, string[]>> = {};
      for (const word of row.words) {
        const center = word.x + Math.min(word.width / 2, 12);
        let index = 0;
        while (
          index < columns.length - 1 &&
          center > (columns[index].center + columns[index + 1].center) / 2
        )
          index++;
        const kind = columns[index].kind;
        (cells[kind] ??= []).push(word.text);
      }
      const get = (c: Column) => clean((cells[c] || []).join(" "));
      let name = get("name").replace(/^\d{1,3}[.)]?\s+/, ""),
        specification = get("spec");
      const unit = get("unit");
      if (!specification && (get("min") || get("max"))) {
        const lo = get("min"),
          hi = get("max");
        specification =
          lo && hi ? `${lo} - ${hi}` : lo ? `Min ${lo}` : `Max ${hi}`;
      }
      if (!name && specification && parameters.length) {
        parameters.at(-1)!.specification += " " + specification;
        Object.assign(
          parameters.at(-1)!,
          rmCoaNumericLimits(parameters.at(-1)!.specification),
        );
        continue;
      }
      if (!name || (!specification && !get("result"))) continue;
      if (
        /^(?:parameter|test|characteristic|specification|certificate\s+of\s+analysis)$/i.test(
          name,
        )
      )
        continue;
      if (
        unit &&
        !/^[-–]$/.test(unit) &&
        !name.toLowerCase().includes(unit.toLowerCase())
      )
        name += ` (${unit})`;
      parameters.push({
        id: `p${23 + parameters.length}`,
        row: 23 + parameters.length,
        name,
        specification,
        reference: "Supplier COA",
        method: get("method") || "As per COA supplier",
        ...rmCoaNumericLimits(specification),
      });
    }
  }
  if (names.size > 1)
    throw new Error(
      "This file appears to contain different material names. Upload one material COA at a time.",
    );
  if (parameters.length > 100)
    throw new Error(
      "This file contains more than 100 parameter rows. Upload one material COA at a time.",
    );
  if (!parameters.length)
    warnings.push(
      "The specification table could not be separated reliably. Add or correct its parameter rows below before saving.",
    );
  if (!details.materialName)
    warnings.push(
      "Material name was not found. Confirm the delivery material name below.",
    );
  if (!details.manufacturer)
    warnings.push(
      "Manufacturer was not found. Enter it if shown on the supplier COA.",
    );
  if (parameters.some((p) => !p.specification))
    warnings.push(
      "Some specification cells are blank. Supplier batch results are not used as specifications; complete the missing limits.",
    );
  if (method !== "PDF text")
    warnings.push(
      "Scanned text was read with OCR. Check names, units, decimal points and every specification against the original.",
    );
  if (
    new Set(parameters.map((p) => p.name.toLowerCase())).size <
    parameters.length
  )
    warnings.push(
      "Repeated parameter names were found. Check for repeated page headers or duplicate rows.",
    );
  return {
    details,
    parameters,
    warnings,
    text: allText.join("\n\n").slice(0, 60000),
    method,
  };
}

export function rmOcrWords(tsv: string): CoaWord[] {
  return tsv
    .split(/\r?\n/)
    .slice(1)
    .flatMap((line) => {
      const cells = line.split("\t");
      if (cells[0] !== "5" || !cells.slice(11).join("\t").trim()) return [];
      return [
        {
          text: cells.slice(11).join("\t"),
          x: Number(cells[6]),
          y: Number(cells[7]),
          width: Number(cells[8]),
          height: Number(cells[9]),
        },
      ];
    });
}

export async function readSupplierCoa(
  file: File,
  progress: (message: string) => void = () => {},
  signal?: AbortSignal,
): Promise<SupplierCoaExtraction> {
  if (!file.size || file.size > 10485760)
    throw new Error("Choose a supplier COA up to 10 MB.");
  const bytes = new Uint8Array(await file.arrayBuffer());
  const pdf = new TextDecoder().decode(bytes.slice(0, 5)) === "%PDF-";
  const image =
    (bytes[0] === 137 &&
      bytes[1] === 80 &&
      bytes[2] === 78 &&
      bytes[3] === 71) ||
    (bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255);
  if (!pdf && !image)
    throw new Error("Upload a PDF, PNG or JPEG supplier COA.");
  if (
    (pdf && !/\.pdf$/i.test(file.name)) ||
    (image && !/\.(?:png|jpe?g)$/i.test(file.name))
  )
    throw new Error("The file extension does not match its contents.");
  let worker: import("tesseract.js").Worker | undefined,
    task: import("pdfjs-dist").PDFDocumentLoadingTask | undefined;
  const abort = () => {
    void worker?.terminate();
    void task?.destroy();
  };
  signal?.addEventListener("abort", abort, { once: true });
  const pages: SupplierCoaPage[] = [];
  let ocrPages = 0;
  const check = () => {
    if (signal?.aborted) throw new Error("COA extraction cancelled.");
  };
  const recognize = async (canvas: HTMLCanvasElement) => {
    check();
    if (!worker) {
      progress("Preparing scanned COA reader…");
      const { createWorker } = await import("tesseract.js");
      worker = await createWorker("eng", 1, {
        workerPath: "/vendor/tesseract-7/worker.min.js",
        corePath: "/vendor/tesseract-7/core",
        langPath: "/vendor/tesseract-7/lang",
        logger: (m) => {
          if (m.status === "recognizing text")
            progress(`Reading scanned text · ${Math.round(m.progress * 100)}%`);
        },
      });
      await worker.setParameters({ preserve_interword_spaces: "1" });
    }
    check();
    const { data } = await worker.recognize(
      canvas,
      {},
      { text: true, tsv: true },
    );
    check();
    ocrPages++;
    return rmOcrWords(data.tsv || "");
  };
  let timer: ReturnType<typeof setTimeout> | undefined;
  const run = async () => {
    if (pdf) {
      const pdfjs = await import("pdfjs-dist");
      pdfjs.GlobalWorkerOptions.workerSrc =
        "/vendor/pdfjs-6.5.438/pdf.worker.min.mjs";
      task = pdfjs.getDocument({
        data: bytes,
        stopAtErrors: true,
        disableFontFace: true,
        useSystemFonts: true,
      });
      let passwordReject: (error: Error) => void = () => {};
      const locked = new Promise<never>((_, reject) => {
        passwordReject = reject;
      });
      task.onPassword = () =>
        passwordReject(new Error("Upload an unlocked supplier COA PDF."));
      const document = await Promise.race([task.promise, locked]);
      if (document.numPages > 5)
        throw new Error("Upload one material COA with at most five pages.");
      for (let index = 1; index <= document.numPages; index++) {
        check();
        progress(`Reading COA page ${index} of ${document.numPages}`);
        const page = await document.getPage(index),
          view = page.getViewport({ scale: 1 }),
          content = await page.getTextContent();
        let words: CoaWord[] = content.items.flatMap((item) => {
          if (!("str" in item)) return [];
          const t = pdfjs.Util.transform(view.transform, item.transform);
          return [
            {
              text: item.str,
              x: t[4],
              y: t[5],
              width: item.width,
              height: item.height,
            },
          ];
        });
        if (words.reduce((n, w) => n + w.text.trim().length, 0) < 30) {
          const scale = Math.min(
              2.5,
              Math.sqrt(5000000 / (view.width * view.height)),
            ),
            viewport = page.getViewport({ scale }),
            canvas = globalThis.document.createElement("canvas");
          canvas.width = Math.ceil(viewport.width);
          canvas.height = Math.ceil(viewport.height);
          await page.render({ canvas, viewport }).promise;
          const recognized = await recognize(canvas);
          words = recognized.map((w) => ({
            ...w,
            x: w.x / scale,
            y: w.y / scale,
            width: w.width / scale,
            height: w.height / scale,
          }));
          canvas.width = canvas.height = 0;
        }
        pages.push({ words, width: view.width, height: view.height });
        page.cleanup();
      }
    } else {
      const bitmap = await createImageBitmap(file);
      if (bitmap.width * bitmap.height > 30000000) {
        bitmap.close();
        throw new Error("Choose a smaller image (up to 30 megapixels).");
      }
      const scale = Math.min(
          1,
          Math.sqrt(5000000 / (bitmap.width * bitmap.height)),
        ),
        canvas = document.createElement("canvas");
      canvas.width = Math.ceil(bitmap.width * scale);
      canvas.height = Math.ceil(bitmap.height * scale);
      canvas
        .getContext("2d")!
        .drawImage(bitmap, 0, 0, canvas.width, canvas.height);
      bitmap.close();
      pages.push({
        words: await recognize(canvas),
        width: canvas.width,
        height: canvas.height,
      });
      canvas.width = canvas.height = 0;
    }
    check();
    return extractSupplierCoa(
      pages,
      ocrPages === 0 ? "PDF text" : ocrPages === pages.length ? "OCR" : "Mixed",
    );
  };
  try {
    return await Promise.race([
      run(),
      new Promise<never>((_, reject) => {
        timer = setTimeout(
          () =>
            reject(
              new Error(
                "COA extraction took too long. Try a clearer or smaller file.",
              ),
            ),
          180000,
        );
      }),
    ]);
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener("abort", abort);
    await worker?.terminate();
    await task?.destroy();
  }
}
