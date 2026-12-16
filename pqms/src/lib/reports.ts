import { createExportWorkbook } from "./workbook";
import { jsPDF } from "jspdf";
import QRCode from "qrcode";
import type { Lot, State, Sticker } from "./model";
import { activeAttempt, measurementSummary } from "./engine";
import { downloadBlob } from "./imports";
export type ReportKind =
  | "Master report"
  | "Attribute inspection"
  | "Variable testing"
  | "Functional testing"
  | "Traceability history";
export function createInspectionPdf(lot: Lot, kind: ReportKind, state: State) {
  const landscape = kind === "Variable testing";
  const doc = new jsPDF({ orientation: landscape ? "landscape" : "portrait" });
  const w = doc.internal.pageSize.getWidth(),
    h = doc.internal.pageSize.getHeight(),
    margin = 14;
  let y = 14;
  const a = activeAttempt(lot);
  const codes: Record<ReportKind, string> = {
    "Master report": lot.category === "RM" ? "PQMS-RM" : "QA-FO-G27",
    "Attribute inspection": "QA-FO-G30",
    "Variable testing": "QA-FO-G32",
    "Functional testing": "QA-FO-G28",
    "Traceability history": "PQMS-TRACE",
  };
  const pageHeader = () => {
    doc.setFont("helvetica", "bold");
    doc.setTextColor(18, 36, 57);
    doc.setFontSize(12);
    doc.text("PREMIER CENTRE GROUP", margin, y);
    y += 6;
    doc.setFontSize(10);
    doc.text(`${codes[kind]} - ${kind.toUpperCase()}`, margin, y);
    y += 6;
    doc.setFont("helvetica", "normal");
    doc.setTextColor(110);
    doc.setFontSize(8);
    doc.text(
      "DIGITAL WORKING COPY - form layout pending QA approval",
      margin,
      y,
    );
    y += 5;
    doc.text(
      `${state.lots.some((l) => l.batch.startsWith("DEMO-")) ? "DEMONSTRATION DATA | " : ""}Generated ${new Date().toISOString()}`,
      margin,
      y,
    );
    y += 8;
    doc.setTextColor(30);
  };
  pageHeader();
  const line = (label: string, value: unknown) => {
    if (y > h - 23) {
      doc.addPage();
      y = 14;
      pageHeader();
    }
    doc.setFontSize(9);
    doc.setFont("helvetica", "bold");
    doc.text(label, margin, y);
    doc.setFont("helvetica", "normal");
    const text = doc.splitTextToSize(String(value ?? "-"), w - margin * 2 - 48);
    doc.text(text, margin + 48, y);
    y += Math.max(6, text.length * 4.2);
  };
  const table = (headers: string[], rows: unknown[][], widths?: number[]) => {
    const widthsFinal =
      widths || headers.map(() => (w - 2 * margin) / headers.length);
    const row = (cells: unknown[], head = false) => {
      doc.setFontSize(8);
      const lines = cells.map((c, i) =>
        doc.splitTextToSize(String(c ?? "-"), widthsFinal[i] - 4),
      );
      const rh = Math.max(8, ...lines.map((l) => l.length * 4 + 4));
      if (y + rh > h - 20) {
        doc.addPage();
        y = 14;
        pageHeader();
        row(headers, true);
      }
      let x = margin;
      for (let i = 0; i < cells.length; i++) {
        if (head) {
          doc.setFillColor(232, 237, 242);
          doc.rect(x, y, widthsFinal[i], rh, "F");
        }
        doc.setDrawColor(180);
        doc.rect(x, y, widthsFinal[i], rh);
        doc.setFont("helvetica", head ? "bold" : "normal");
        doc.text(lines[i], x + 2, y + 5);
        x += widthsFinal[i];
      }
      y += rh;
    };
    row(headers, true);
    rows.forEach((r) => row(r));
    y += 6;
  };
  line("Material", `${lot.code} - ${lot.name}`);
  line("Supplier", lot.supplier);
  line(
    "Packaging type / plant",
    `${lot.packagingType || "Raw material"} / ${lot.plant}`,
  );
  line("GRN / line / batch", `${lot.grn} / ${lot.line} / ${lot.batch}`);
  line("DO / quantity", `${lot.deliveryOrder} / ${lot.quantity} ${lot.uom}`);
  line(
    "Manufactured / received",
    `${lot.manufactured || "-"} / ${lot.received}`,
  );
  line(
    "Specification / attempt",
    `${a.spec?.id || "Not pinned"}, revision ${a.spec?.revision ?? "-"} / ${a.number}`,
  );
  if (kind === "Master report") {
    line("COA / COC available", lot.coa ? "Yes" : "No");
    line("Special precautions", a.spec?.precautions);
    table(
      [
        "Parameter",
        "Approved specification / reference",
        "Inspection method",
        "Results / conformity",
      ],
      (a.spec?.parameters || []).map((p) => {
        const r = a.readings.find((r) => r.parameterId === p.id);
        return [
          p.name,
          p.kind === "number"
            ? `${p.min ?? "-"} to ${p.max ?? "-"} ${p.unit}; ${p.reference}`
            : p.reference,
          p.method,
          r?.naReason
            ? `N/A: ${r.naReason}`
            : r?.values.join(", ") || "Not recorded",
        ];
      }),
    );
    table(
      ["Document", "Result", "Verified by / date"],
      lot.documents.map((d) => [
        d.name,
        d.result,
        `${d.by || "-"} / ${d.at ? new Date(d.at).toLocaleDateString("en-GB", { timeZone: "Asia/Kuala_Lumpur" }) : "-"}`,
      ]),
    );
    line("Specification approved by", a.spec?.approvedBy);
    line("Final disposition", lot.disposition || "Pending");
    line("Inspection conformity", lot.conformity || "Pending");
    line("Quantity accepted", lot.acceptedQuantity ?? "Pending");
    line("Inspector / reviewer", a.reviewedBy);
    line("Inspection remarks", a.reviewReason);
    line("Exceptional verifier", a.verifier || "Not required / not recorded");
  } else if (kind === "Attribute inspection") {
    line("Sampling method", "ISO 2859-1, single / normal / S-4");
    line(
      "AQL critical / major / minor",
      "1.0 / 2.5 / 4.0 (unless approved exception)",
    );
    line(
      "Approved sampling source",
      a.aql?.reference ||
        "UNAVAILABLE - automated attribute acceptance is BLOCKED",
    );
    line(
      "Code / sample size",
      a.aql ? `${a.aql.code} / ${a.aql.samples}` : "Not available",
    );
    table(
      ["Category", "Description", "Classification", "Defect count"],
      a.defects.length
        ? a.defects.map((d) => [
            d.category,
            d.description,
            d.classification,
            d.count,
          ])
        : [
            [
              "No defects recorded",
              "Attribute check " +
                (a.attributeChecked ? "acknowledged" : "pending"),
              "-",
              0,
            ],
          ],
    );
    table(
      ["Classification", "Found", "Ac / Re"],
      (["Critical", "Major", "Minor"] as const).map((c) => {
        const k = c.toLowerCase() as "critical" | "major" | "minor";
        return [
          c,
          a.defects
            .filter((d) => d.classification === c)
            .reduce((n, d) => n + d.count, 0),
          a.aql
            ? `${a.aql[`${k}Ac`]} / ${a.aql[`${k}Re`]}`
            : "Missing approved reference",
        ];
      }),
    );
  } else if (kind === "Variable testing") {
    for (const p of a.spec?.parameters.filter((p) => p.group === "Variable") ||
      []) {
      line("Testing parameter", p.name);
      line("Specification", `${p.min ?? "-"} to ${p.max ?? "-"} ${p.unit}`);
      const r = a.readings.find((r) => r.parameterId === p.id);
      const m = measurementSummary(r?.values || [], p);
      table(
        [
          "Sample",
          ...Array.from({ length: p.samples }, (_, i) => String(i + 1)),
        ],
        [
          [
            "Reading",
            ...Array.from({ length: p.samples }, (_, i) => r?.values[i] || "-"),
          ],
          [
            "Comparison",
            ...Array.from({ length: p.samples }, (_, i) => {
              const v = r?.values[i];
              return !v
                ? "Pending"
                : (p.min !== undefined && Number(v) < p.min) ||
                    (p.max !== undefined && Number(v) > p.max)
                  ? "OOS"
                  : "In spec";
            }),
          ],
        ],
      );
      line(
        "Summary",
        `Total ${m.total ?? "-"} / Average ${m.average?.toFixed(4) ?? "-"} / Min ${m.min ?? "-"} / Max ${m.max ?? "-"} / Individual OOS ${m.outOfSpec}`,
      );
      line(
        "Equipment / remarks",
        `${r?.equipment || "-"} / ${r?.remarks || "-"}`,
      );
    }
  } else if (kind === "Functional testing") {
    const ps = a.spec?.parameters.filter((p) => p.group === "Functional") || [];
    if (!ps.length)
      line("Applicability", "Not applicable under the pinned specification.");
    else
      table(
        [
          "Testing parameter",
          "Reference",
          "Sample results",
          "Equipment / remarks",
        ],
        ps.map((p) => {
          const r = a.readings.find((r) => r.parameterId === p.id);
          return [
            p.name,
            p.reference,
            r?.naReason
              ? `N/A: ${r.naReason}`
              : r?.values.map((v, i) => `${i + 1}: ${v}`).join("; ") ||
                "Pending",
            `${r?.equipment || "-"} / ${r?.remarks || "-"}`,
          ];
        }),
      );
  } else {
    table(
      ["Action", "Actor", "Timestamp", "Reason"],
      state.audit
        .filter((x) => x.lotId === lot.id)
        .map((x) => [x.action, x.actor, x.at, x.reason]),
    );
    for (const attempt of lot.attempts) {
      line(
        `Attempt ${attempt.number}`,
        `${attempt.summary?.result || "Open"} / ${attempt.reviewedBy || "-"} / ${attempt.reason || ""}`,
      );
    }
    line(
      "SAP confirmation",
      lot.sap
        ? `${lot.sap.reference} / ${lot.sap.by} / ${lot.sap.at}`
        : "Not confirmed",
    );
    line(
      "Warehouse release",
      lot.warehouse
        ? `${lot.warehouse.reference} / ${lot.warehouse.by} / ${lot.warehouse.at}`
        : "Not released",
    );
  }
  for (let i = 1; i <= doc.getNumberOfPages(); i++) {
    doc.setPage(i);
    doc.setFontSize(8);
    doc.setTextColor(110);
    doc.text(
      `${lot.grn} / ${lot.line} - ${codes[kind]} - Page ${i} of ${doc.getNumberOfPages()}`,
      margin,
      h - 10,
    );
  }
  return doc;
}
export function exportInspection(lot: Lot, kind: ReportKind, s: State) {
  createInspectionPdf(lot, kind, s).save(
    `${lot.grn}-${lot.line}-${kind.replaceAll(" ", "-")}.pdf`,
  );
}
export async function exportExcel(s: State, lots: Lot[]) {
  const wb = await createExportWorkbook(s, lots);
  downloadBlob(
    new Blob([(await wb.xlsx.writeBuffer()) as ArrayBuffer], {
      type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    }),
    "PQMS-inspection-export.xlsx",
  );
}
export async function stickerPdf(
  lot: Lot,
  stickers: Sticker[],
  width: number,
  height: number,
) {
  const doc = new jsPDF({
    unit: "mm",
    format: [width, height],
    orientation: width > height ? "landscape" : "portrait",
  });
  for (let i = 0; i < stickers.length; i++) {
    if (i)
      doc.addPage([width, height], width > height ? "landscape" : "portrait");
    const st = stickers[i];
    doc.setDrawColor(20, 90, 65);
    doc.setLineWidth(0.7);
    doc.rect(2, 2, width - 4, height - 4);
    doc.setFontSize(Math.min(10, width / 10));
    doc.setFont("helvetica", "bold");
    doc.text("PREMIER CENTRE GROUP", 5, 9);
    doc.setTextColor(16, 120, 75);
    doc.setFontSize(Math.min(19, width / 5));
    doc.text("APPROVED", 5, 17);
    doc.setTextColor(20);
    doc.setFont("helvetica", "normal");
    doc.setFontSize(Math.min(8, width / 12));
    const lines = [
      lot.name,
      `${lot.code} / ${lot.plant}`,
      `GRN ${lot.grn} / ${lot.line}`,
      `Batch ${lot.batch}`,
      `Approved ${lot.approvedAt?.slice(0, 10) || "-"}`,
      `By ${lot.approvedBy || "-"}`,
      `Retest ${lot.expires || "N/A"}`,
      st.reference,
    ];
    let y = 23;
    for (const line of lines) {
      const wrapped = doc.splitTextToSize(
        line,
        width - 10 - (y < height - 15 ? 24 : 0),
      );
      doc.text(wrapped, 5, y);
      y += wrapped.length * 3.5;
    }
    const qr = await QRCode.toDataURL(
      `${window.location.origin}/?trace=${encodeURIComponent(st.reference)}`,
      { margin: 1, width: 180 },
    );
    doc.addImage(qr, "PNG", width - 27, height - 27, 22, 22);
    doc.setFontSize(6);
    doc.text(
      process.env.NEXT_PUBLIC_PQMS_MODE === "live"
        ? "CONTROLLED APPROVED LABEL"
        : "DEMO - NOT FOR MATERIAL RELEASE",
      5,
      height - 5,
    );
  }
  return doc;
}
