import type { Lot, State } from "./model";
export async function createExportWorkbook(state: State, lots: Lot[]) {
  const ExcelJS = (await import("exceljs/dist/exceljs.min.js")).default;
  const wb = new ExcelJS.Workbook();
  wb.creator = "Premier Quality Management System";
  const ids = new Set(lots.map((l) => l.id));
  const sheet = (name: string, headers: string[], rows: unknown[][]) => {
    const ws = wb.addWorksheet(name);
    ws.addRow(headers);
    for (const row of rows) ws.addRow(row);
    ws.getRow(1).font = { bold: true, color: { argb: "FFFFFFFF" } };
    ws.getRow(1).fill = {
      type: "pattern",
      pattern: "solid",
      fgColor: { argb: "FF152B45" },
    };
    ws.views = [{ state: "frozen", ySplit: 1 }];
    ws.columns.forEach((c, i) => {
      c.width = Math.min(45, Math.max(15, headers[i].length + 4));
    });
    ws.autoFilter = {
      from: { row: 1, column: 1 },
      to: { row: 1, column: headers.length },
    };
    return ws;
  };
  sheet(
    "Incoming inspections",
    [
      "GRN",
      "Line",
      "Material code",
      "Material",
      "Supplier",
      "Supplier batch",
      "Category",
      "Plant",
      "Received date",
      "Quantity",
      "Unit",
      "Status",
      "Conformity",
      "Disposition",
      "QA approved by",
      "QA approved at",
      "SAP confirmed at",
      "Warehouse released at",
    ],
    lots.map((l) => [
      l.grn,
      l.line,
      l.code,
      l.name,
      l.supplier,
      l.batch,
      l.category,
      l.plant,
      l.received,
      l.quantity,
      l.uom,
      l.status,
      l.conformity || "",
      l.disposition || "",
      l.approvedBy || "",
      l.approvedAt || "",
      l.sap?.at || "",
      l.warehouse?.at || "",
    ]),
  );
  const months = [...new Set(lots.map((l) => l.received.slice(0, 7)))].sort();
  sheet(
    "Monthly summary",
    [
      "Received month",
      "Incoming lots",
      "RM",
      "PM",
      "Approved",
      "Rejected",
      "Quarantined",
      "Released to production",
    ],
    months.map((month) => {
      const group = lots.filter((l) => l.received.startsWith(month));
      return [
        month,
        group.length,
        group.filter((l) => l.category === "RM").length,
        group.filter((l) => l.category === "PM").length,
        group.filter((l) => l.status === "Approved").length,
        group.filter((l) => l.status === "Rejected").length,
        group.filter((l) => l.status === "Quarantined").length,
        group.filter((l) => l.warehouse).length,
      ];
    }),
  );
  sheet(
    "Supplier performance",
    ["Supplier", "Received lots", "Approved", "Rejected", "Rejection rate"],
    [...new Set(lots.map((l) => l.supplier))].sort().map((supplier) => {
      const group = lots.filter((l) => l.supplier === supplier),
        rejected = group.filter((l) => l.status === "Rejected").length;
      return [
        supplier,
        group.length,
        group.filter((l) => l.status === "Approved").length,
        rejected,
        rejected / group.length,
      ];
    }),
  );
  wb.getWorksheet("Supplier performance")!.getColumn(5).numFmt = "0.0%";
  sheet(
    "Inspection attempts",
    [
      "GRN",
      "Line",
      "Batch",
      "Attempt",
      "Attempt ID",
      "Parent attempt",
      "Specification version",
      "Revision",
      "Started",
      "Submitted",
      "Conformity",
      "Reviewer",
      "Review reason",
      "Exceptional verifier",
    ],
    lots.flatMap((l) =>
      l.attempts.map((a) => [
        l.grn,
        l.line,
        l.batch,
        a.number,
        a.id,
        a.parentId || "",
        a.spec?.id || "",
        a.spec?.revision ?? "",
        a.startedAt || "",
        a.submittedAt || "",
        a.summary?.result || "",
        a.reviewedBy || "",
        a.reviewReason || "",
        a.verifier || "",
      ]),
    ),
  );
  sheet(
    "Individual test results",
    [
      "GRN",
      "Line",
      "Attempt",
      "Parameter",
      "Group",
      "Min",
      "Max",
      "Unit",
      "Sample number",
      "Reading",
      "Equipment",
      "Comparison result",
      "Remarks",
      "N/A justification",
    ],
    lots.flatMap((l) =>
      l.attempts.flatMap((a) =>
        a.readings.flatMap((r) => {
          const p = a.spec?.parameters.find((p) => p.id === r.parameterId);
          return r.values.map((value, i) => [
            l.grn,
            l.line,
            a.number,
            p?.name || r.parameterId,
            p?.group || "",
            p?.min ?? "",
            p?.max ?? "",
            p?.unit || "",
            i + 1,
            p?.kind === "number" &&
            value.trim() !== "" &&
            Number.isFinite(Number(value))
              ? Number(value)
              : value,
            r.equipment,
            r.conformity || "",
            r.remarks,
            r.naReason || "",
          ]);
        }),
      ),
    ),
  );
  sheet(
    "Nonconformance",
    [
      "NCR reference",
      "Material lot ID",
      "Classification",
      "Description",
      "Affected quantity",
      "Responsible person",
      "Status",
      "Corrective action",
      "Authorized disposition",
      "Created",
      "Closed",
      "Closed by",
    ],
    state.ncrs
      .filter((n) => ids.has(n.lotId))
      .map((n) => [
        n.reference,
        n.lotId,
        n.classification,
        n.description,
        n.affected,
        n.assigned,
        n.status,
        n.action,
        n.disposition,
        n.createdAt,
        n.closedAt || "",
        n.closedBy || "",
      ]),
  );
  const stickers = state.stickers.filter((st) => ids.has(st.lotId));
  sheet(
    "Sticker issuance",
    [
      "Reference",
      "Material lot ID",
      "Unit",
      "Issued by",
      "Issued at",
      "Print count",
      "Voided at",
      "Void reason",
      "Replaces",
    ],
    stickers.map((st) => [
      st.reference,
      st.lotId,
      st.unit,
      st.issuedBy,
      st.issuedAt,
      st.prints.length,
      st.voidedAt || "",
      st.voidReason || "",
      st.replaces || "",
    ]),
  );
  sheet(
    "Sticker print history",
    ["Reference", "Printed at", "Printed by", "Reason"],
    stickers.flatMap((st) =>
      st.prints.map((p) => [st.reference, p.at, p.by, p.reason]),
    ),
  );
  sheet(
    "Release confirmations",
    [
      "GRN",
      "Line",
      "Batch",
      "Stickers applied by",
      "Stickers applied at",
      "SAP confirmed by",
      "SAP confirmed at",
      "SAP reference",
      "SAP evidence",
      "Warehouse released by",
      "Warehouse released at",
      "Warehouse reference",
    ],
    lots.map((l) => [
      l.grn,
      l.line,
      l.batch,
      l.stickerAppliedBy || "",
      l.stickerAppliedAt || "",
      l.sap?.by || "",
      l.sap?.at || "",
      l.sap?.reference || "",
      l.sap?.evidence || "",
      l.warehouse?.by || "",
      l.warehouse?.at || "",
      l.warehouse?.reference || "",
    ]),
  );
  sheet(
    "Audit history",
    ["Action", "Actor", "Role", "Timestamp", "Reason"],
    state.audit
      .filter((a) => a.lotId && ids.has(a.lotId))
      .map((a) => [a.action, a.actor, a.role, a.at, a.reason]),
  );
  return wb;
}
