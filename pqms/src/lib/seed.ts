import { State, Specification, Lot, demoActors, emptyState } from "./model";
import { makeLot, activeAttempt } from "./engine";
export function seedState(): State {
  const s = emptyState();
  const catalog = [
    ["RM-1001", "Glycerin USP", "RM", "", "Demo Chem Industries"],
    ["RM-1002", "Citric acid monohydrate", "RM", "", "Demo Chemical Supply"],
    [
      "PM-2001",
      "HDPE bottle · 500 ml",
      "PM",
      "Bottle",
      "Demo Packaging Industries",
    ],
    ["PM-2002", "Closure cap · 28 mm", "PM", "Cap", "Demo Precision Plastics"],
    [
      "PM-2003",
      "Printed carton · 12 units",
      "PM",
      "Carton",
      "Demo Print & Pack",
    ],
    [
      "PM-2004",
      "Product information leaflet",
      "PM",
      "Leaflet",
      "Demo Print & Pack",
    ],
    ["RM-1003", "Sodium laureth sulfate", "RM", "", "Demo Chem Industries"],
    [
      "PM-2005",
      "Dispensing pump · 24 mm",
      "PM",
      "Pump",
      "Demo Precision Plastics",
    ],
  ];
  s.specs = catalog.map(
    (x, i) =>
      ({
        id: `spec-demo-${i}`,
        code: x[0],
        name: x[1],
        category: x[2] as "RM" | "PM",
        packagingType: x[3],
        supplier: x[4],
        revision: 1,
        status: "Approved",
        effective: "2026-01-01",
        precautions:
          "Synthetic specification for software demonstration only. Replace with a QA-approved company specification.",
        parameters:
          x[2] === "RM"
            ? [
                {
                  id: "ph",
                  name: "pH",
                  group: "Laboratory",
                  kind: "number",
                  unit: "pH",
                  min: 6,
                  max: 8,
                  required: true,
                  samples: 1,
                  method: "Calibrated pH meter",
                  reference: "SYNTHETIC DEMO LIMITS",
                },
                {
                  id: "appearance",
                  name: "Appearance / COA comparison",
                  group: "Laboratory",
                  kind: "text",
                  unit: "",
                  required: true,
                  samples: 1,
                  method: "Visual and COA comparison",
                  reference: "Synthetic approved sample",
                },
              ]
            : [
                {
                  id: "weight",
                  name: "Weight",
                  group: "Variable",
                  kind: "number",
                  unit: "g",
                  min: i === 3 ? 8 : 24,
                  max: i === 3 ? 9 : 26,
                  required: true,
                  samples: 10,
                  method: "Digital weighing scale",
                  reference: "SYNTHETIC DEMO LIMITS",
                },
                {
                  id: "height",
                  name: "Height / length",
                  group: "Variable",
                  kind: "number",
                  unit: "mm",
                  min: 99,
                  max: 101,
                  required: true,
                  samples: 10,
                  method: "Vernier caliper",
                  reference: "SYNTHETIC DEMO LIMITS",
                },
                ...(x[3] === "Leaflet"
                  ? []
                  : [
                      {
                        id: "function",
                        name:
                          x[3] === "Pump"
                            ? "Pump operation"
                            : x[3] === "Carton"
                              ? "Assembly / folding"
                              : "Closure fit",
                        group: "Functional" as const,
                        kind: "passfail" as const,
                        unit: "",
                        required: true,
                        samples: 5,
                        method: "Manual functional test",
                        reference: "Synthetic approved sample",
                      },
                    ]),
              ],
        documents: ["GRN", "Delivery order", "COA / COC"],
        author: "Demo QA Inspector",
        approvedBy: "Demo QA Manager",
        approvedAt: "2026-01-01T09:00:00+08:00",
        reference:
          "SYNTHETIC DEMONSTRATION — not an approved company specification",
        synthetic: true,
      }) as Specification,
  );
  const base = Date.parse("2026-12-09T08:00:00+08:00");
  for (let i = 0; i < 74; i++) {
    const c = catalog[i % catalog.length];
    const day = i < 14 ? i % 7 : 15 + (i - 14) * 2.55;
    const received = new Date(base - day * 86400000).toISOString().slice(0, 10);
    const l = makeLot(
      {
        grn: `5000${String(14000 + Math.floor(i / 2)).padStart(5, "0")}`,
        line: String(((i % 2) + 1) * 10),
        po: `4500${24000 + i}`,
        deliveryOrder: `DEMO-DO-${8000 + i}`,
        code: c[0],
        name: c[1],
        category: c[2],
        packagingType: c[3],
        supplier: c[4],
        batch: `DEMO-${received.replaceAll("-", "")}-${String(i + 1).padStart(3, "0")}`,
        quantity: c[2] === "RM" ? 1000 + (i % 4) * 250 : 2400 + (i % 5) * 1200,
        uom: c[2] === "RM" ? "kg" : "pcs",
        received,
        manufactured: new Date(Date.parse(received) - 30 * 86400000)
          .toISOString()
          .slice(0, 10),
        expires: c[2] === "RM" ? "2027-12-01" : "",
        plant: i % 3 === 0 ? "Plant C" : "Plant A",
        coa: i !== 0,
        sds: c[2] === "RM",
        priority: i < 3 ? "High" : "Normal",
        assigned: i % 3 === 0 ? demoActors[2].id : demoActors[1].id,
      },
      demoActors[3],
    );
    l.id = `lot-demo-${i}`;
    l.createdAt = received + "T08:00:00+08:00";
    const a = activeAttempt(l);
    a.id = `attempt-demo-${i}`;
    a.createdAt = l.createdAt;
    const status =
      i < 3
        ? "Document verification"
        : i < 6
          ? "Pending testing"
          : i < 9
            ? "Testing in progress"
            : i < 12
              ? "Awaiting review"
              : i === 12
                ? "Quarantined"
                : i === 13
                  ? "Re-sampling"
                  : i % 13 === 0
                    ? "Rejected"
                    : "Approved";
    l.status = status;
    if (status !== "Document verification") {
      l.documents.forEach((d) =>
        Object.assign(d, {
          result: "Verified",
          by: "Demo QA Inspector",
          at: l.createdAt,
        }),
      );
      a.spec = structuredClone(s.specs.find((x) => x.code === l.code)!);
    }
    if (
      !["Document verification", "Pending testing", "Re-sampling"].includes(
        status,
      )
    ) {
      a.startedAt = l.createdAt;
      a.readings = a.spec!.parameters.map((p) => ({
        parameterId: p.id,
        values: Array.from({ length: p.samples }, (_, j) =>
          p.kind === "number"
            ? String(
                Number(
                  (
                    ((p.min || 0) + (p.max || 0)) / 2 +
                    ((j % 3) - 1) * 0.03
                  ).toFixed(2),
                ),
              )
            : p.kind === "passfail"
              ? "Pass"
              : "Matches synthetic COA",
        ),
        equipment: p.kind === "number" ? "DEMO-EQ-01" : "Manual",
        remarks: "Synthetic historical result fixture",
        conformity: "Conform",
      }));
      a.attributeChecked = true;
    }
    if (
      ["Approved", "Rejected", "Quarantined", "Awaiting review"].includes(
        status,
      )
    ) {
      a.submittedBy = demoActors[1].id;
      a.submittedAt = new Date(Date.parse(received) + 86400000).toISOString();
      l.conformity = ["Rejected", "Quarantined"].includes(status)
        ? "Not Conform"
        : "Conform";
      a.summary = {
        result: l.conformity,
        blockers: [],
        failures:
          l.conformity === "Not Conform" ? ["Synthetic defect fixture"] : [],
      };
      if (status !== "Awaiting review") {
        a.closedAt = a.submittedAt;
        a.reviewedBy = "Demo QA Inspector";
        a.reviewReason =
          "Synthetic historical fixture. PM reference not supplied; cannot be re-evaluated or newly approved without controlled AQL values.";
        l.disposition = status;
      }
    }
    if (status === "Approved") {
      l.approvedAt = a.submittedAt;
      l.approvedBy = "Demo QA Inspector";
      l.acceptedQuantity = l.quantity;
      if (i > 17) {
        const sticker = {
          id: `sticker-demo-${i}`,
          reference: `PQ-${l.plant === "Plant A" ? "A" : "C"}-D${String(i).padStart(5, "0")}`,
          lotId: l.id,
          unit: l.category === "RM" ? "Drum" : "Pallet",
          issuedBy: "Demo QA Inspector",
          issuedAt: l.approvedAt!,
          prints: [
            {
              at: l.approvedAt!,
              by: "Demo QA Inspector",
              reason: "Synthetic historical print",
            },
          ],
        };
        s.stickers.push(sticker);
        l.stickerAppliedAt = l.approvedAt;
        l.stickerAppliedBy = "Demo QA Inspector";
      }
      if (i > 21)
        l.sap = {
          by: "Demo Warehouse Officer",
          at: l.approvedAt!,
          reference: `DEMO-SAP-${i}`,
          evidence:
            "Synthetic manual confirmation fixture; no live SAP connection",
        };
      if (i > 25)
        l.warehouse = {
          by: "Demo Warehouse Officer",
          at: l.approvedAt!,
          reference: `DEMO-WH-${i}`,
        };
    }
    if (["Rejected", "Quarantined"].includes(status))
      s.ncrs.push({
        id: `ncr-demo-${i}`,
        reference: `NCR-DEMO-${String(i).padStart(3, "0")}`,
        lotId: l.id,
        attemptId: a.id,
        classification: i === 12 ? "Major" : "Minor",
        description:
          i === 12
            ? "Damaged outer packaging observed during incoming inspection."
            : "Synthetic dimensional nonconformance.",
        affected: l.quantity,
        assigned: "Demo QA Inspector",
        status: i === 12 ? "Open" : "In progress",
        action: "Awaiting supplier response.",
        disposition: status,
        createdAt: l.createdAt,
      });
    s.lots.push(l);
    s.audit.push({
      id: `audit-demo-${i}`,
      lotId: l.id,
      actor: "Demonstration seed",
      actorId: "demo-seed",
      role: "QA Manager",
      at: l.createdAt,
      action: "Synthetic record created",
      reason:
        "Demonstration fixture only; no actual SAP activity or company approval.",
      before: null,
      after: { status: l.status, grn: l.grn },
    });
  }
  return s;
}
