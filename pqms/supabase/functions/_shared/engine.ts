import { hasIncomingMaterialsAccess, incomingMaterialCommands } from "./module-access.ts";
import {
  Actor,
  AqlPlan,
  Attempt,
  Command,
  Defect,
  Evaluation,
  Lot,
  Parameter,
  Reading,
  Specification,
  State,
  demoActors,
  defectCategories,
  packagingTypes,
  emptyState,
} from "./model.ts";

const uid = () => crypto.randomUUID();
const stamp = () => new Date().toISOString();
const qa = ["QA Manager", "QA Inspector"];
function requireRole(actor: Actor, allowed: string[]) {
  if (!allowed.includes(actor.role))
    throw new Error(`Your ${actor.role} role cannot perform this action.`);
}
function text(v: unknown, label: string, required = true): string {
  if (typeof v !== "string" || (required && !v.trim()) || v.length > 5000)
    throw new Error(`${label} is required and must be valid text.`);
  return v.trim();
}
function number(v: unknown, label: string, min = 0, integer = false): number {
  if (
    typeof v !== "number" ||
    !Number.isFinite(v) ||
    v < min ||
    (integer && !Number.isInteger(v))
  )
    throw new Error(
      `${label} must be ${integer ? "a whole number" : "a number"} of at least ${min}.`,
    );
  return v;
}
export function isoDate(v: unknown, label: string, required = true): string {
  if (!required && !v) return "";
  const s = text(v, label);
  if (
    !/^\d{4}-\d{2}-\d{2}$/.test(s) ||
    Number.isNaN(Date.parse(s)) ||
    new Date(s + "T00:00:00Z").toISOString().slice(0, 10) !== s
  )
    throw new Error(`${label} must be a valid YYYY-MM-DD date.`);
  return s;
}
export function duplicateKey(
  lot: Pick<Lot, "plant" | "grn" | "line" | "batch">,
) {
  return [lot.plant, lot.grn, lot.line, lot.batch]
    .map((x) => x.trim().toUpperCase())
    .join("|");
}
export function activeAttempt(lot: Lot): Attempt {
  return lot.attempts[lot.attempts.length - 1];
}
export function currentSpec(s: State, code: string, supplier?: string) {
  return s.specs
    .filter(
      (x) =>
        x.code === code &&
        x.status === "Approved" &&
        (!supplier || x.supplier === supplier),
    )
    .sort((a, b) => b.revision - a.revision)[0];
}
export function functionalApplicable(type: string) {
  return !["Insert", "Leaflet"].includes(type);
}
export function measurementSummary(values: string[], p: Parameter) {
  const parsed = values.filter((v) => v.trim() !== "").map(Number);
  const invalid = parsed.some((v) => !Number.isFinite(v));
  return {
    count: parsed.length,
    total: invalid || !parsed.length ? null : parsed.reduce((a, b) => a + b, 0),
    average:
      invalid || !parsed.length
        ? null
        : parsed.reduce((a, b) => a + b, 0) / parsed.length,
    min: invalid || !parsed.length ? null : Math.min(...parsed),
    max: invalid || !parsed.length ? null : Math.max(...parsed),
    outOfSpec: parsed.filter(
      (v) =>
        (p.min !== undefined && v < p.min) ||
        (p.max !== undefined && v > p.max),
    ).length,
    invalid,
  };
}
export function evaluate(lot: Lot): Evaluation {
  const a = activeAttempt(lot),
    blockers: string[] = [],
    failures: string[] = [];
  if (!a?.spec)
    return {
      result: "Blocked",
      blockers: ["An approved specification must be pinned to the inspection."],
      failures,
    };
  for (const p of a.spec.parameters) {
    const r = a.readings.find((x) => x.parameterId === p.id);
    if (r?.naReason !== undefined) {
      if (!r.naReason.trim())
        blockers.push(`${p.name}: N/A justification required.`);
      continue;
    }
    if (!r || !r.values.some((v) => v.trim())) {
      if (p.required) blockers.push(`${p.name}: results are missing.`);
      continue;
    }
    if (r.values.length !== p.samples || r.values.some((v) => !v.trim())) {
      blockers.push(`${p.name}: ${p.samples} completed readings required.`);
      continue;
    }
    if (!r.equipment.trim() && p.kind === "number")
      blockers.push(`${p.name}: equipment identification required.`);
    if (p.kind === "number") {
      const m = measurementSummary(r.values, p);
      if (m.invalid) blockers.push(`${p.name}: a reading is not numeric.`);
      if (p.min === undefined && p.max === undefined)
        blockers.push(`${p.name}: no approved numerical limits.`);
      if (m.outOfSpec)
        failures.push(
          `${p.name}: ${m.outOfSpec} individual reading(s) outside specification.`,
        );
    }
    if (p.kind === "passfail") {
      if (r.values.some((v) => !["Pass", "Fail"].includes(v)))
        blockers.push(`${p.name}: choose Pass or Fail for every sample.`);
      if (r.values.includes("Fail"))
        failures.push(`${p.name}: a sample failed.`);
    }
    if (p.kind === "text") {
      if (!r.remarks.trim() || !r.conformity)
        blockers.push(
          `${p.name}: explicitly record conformity and the reference comparison in remarks.`,
        );
      if (r.conformity === "Not Conform")
        failures.push(
          `${p.name}: inspector recorded a nonconforming text result.`,
        );
    }
  }
  if (lot.category === "PM") {
    if (!a.attributeChecked)
      blockers.push("Complete the attribute inspection acknowledgment.");
    if (!a.aql)
      blockers.push(
        "Approved ISO 2859-1 S-4 sample/code/Ac/Re reference unavailable.",
      );
    else
      for (const c of ["Critical", "Major", "Minor"] as const) {
        const count = a.defects
          .filter((d) => d.classification === c)
          .reduce((n, d) => n + d.count, 0);
        const k = c.toLowerCase() as "critical" | "major" | "minor";
        if (count >= a.aql[`${k}Re`])
          failures.push(
            `${c} defects (${count}) reach rejection number ${a.aql[`${k}Re`]}.`,
          );
        else if (count > a.aql[`${k}Ac`])
          blockers.push(`${c} defect count requires manual reference review.`);
      }
  }
  return {
    result: failures.length
      ? "Not Conform"
      : blockers.length
        ? "Blocked"
        : "Conform",
    blockers,
    failures,
  };
}
export function makeLot(raw: Record<string, unknown>, actor: Actor): Lot {
  const category = text(raw.category, "Category");
  if (!["RM", "PM"].includes(category))
    throw new Error("Category must be RM or PM.");
  const plant = text(raw.plant, "Plant");
  if (
    !["Plant A", "Plant C"].includes(plant) ||
    !actor.plants.includes(plant as Lot["plant"])
  )
    throw new Error("Plant is not in your access scope.");
  const received = isoDate(raw.received, "Received date"),
    manufactured = isoDate(raw.manufactured, "Manufacturing date", false),
    expires = isoDate(raw.expires, "Expiry/retest date", false);
  if (manufactured && manufactured > received)
    throw new Error("Manufacturing date must not follow received date.");
  if (expires && manufactured && expires < manufactured)
    throw new Error("Expiry/retest date precedes manufacture.");
  const packagingType =
    category === "PM" ? text(raw.packagingType, "Packaging type") : "";
  if (category === "PM" && !packagingTypes.includes(packagingType))
    throw new Error("Choose a supported packaging type.");
  const at = stamp();
  return {
    id: uid(),
    grn: text(raw.grn, "GRN"),
    line: text(raw.line, "Material line"),
    po: String(raw.po || ""),
    deliveryOrder: text(raw.deliveryOrder, "Delivery order"),
    code: text(raw.code, "Material code"),
    name: text(raw.name, "Material name"),
    category: category as Lot["category"],
    packagingType,
    supplier: text(raw.supplier, "Supplier"),
    batch: text(raw.batch, "Supplier batch"),
    quantity: number(raw.quantity, "Received quantity", 0.000001),
    uom: text(raw.uom, "Unit of measurement"),
    manufactured,
    expires,
    received,
    plant: plant as Lot["plant"],
    coa: raw.coa === true,
    sds: raw.sds === true,
    priority: ["Normal", "High", "Urgent"].includes(String(raw.priority))
      ? (raw.priority as Lot["priority"])
      : "Normal",
    assigned: typeof raw.assigned === "string" ? raw.assigned : "",
    status: "Document verification",
    createdAt: at,
    documents: [
      "GRN",
      "Delivery order",
      "COA / COC",
      "Material identification",
      "Supplier and batch",
      "Manufacturing date",
      "Approved specification",
      ...(raw.sds === true ? ["SDS"] : []),
    ].map((name) => ({ name, result: "Pending" })),
    attempts: [
      {
        id: uid(),
        number: 1,
        createdAt: at,
        readings: [],
        defects: [],
        attributeChecked: false,
      },
    ],
  };
}
function validateSpec(
  raw: Record<string, unknown>,
  actor: Actor,
): Specification {
  const category = text(raw.category, "Category");
  if (!["RM", "PM"].includes(category)) throw new Error("Invalid category.");
  const parameters = raw.parameters as Parameter[];
  if (!Array.isArray(parameters) || !parameters.length)
    throw new Error("At least one test parameter is required.");
  const ids = new Set();
  for (const p of parameters) {
    text(p.id, "Parameter ID");
    if (ids.has(p.id)) throw new Error("Parameter IDs must be unique.");
    ids.add(p.id);
    text(p.name, "Parameter name");
    if (
      !["Laboratory", "Variable", "Functional"].includes(p.group) ||
      !["number", "text", "passfail"].includes(p.kind)
    )
      throw new Error("Invalid parameter type.");
    number(p.samples, "Sample count", 1, true);
    if (p.samples > 100) throw new Error("Maximum 100 readings per parameter.");
    if (p.min !== undefined) {
      if (typeof p.min !== "number" || !Number.isFinite(p.min))
        throw new Error("Invalid lower limit.");
    }
    if (p.max !== undefined) {
      if (typeof p.max !== "number" || !Number.isFinite(p.max))
        throw new Error("Invalid upper limit.");
    }
    if (p.min !== undefined && p.max !== undefined && p.min > p.max)
      throw new Error("Lower limit exceeds upper limit.");
    text(p.method, "Inspection method");
    text(p.reference, "Acceptance reference");
    if (
      category === "PM" &&
      ["Insert", "Leaflet"].includes(String(raw.packagingType)) &&
      p.group === "Functional"
    )
      throw new Error(
        "Functional testing is excluded for inserts and leaflets by the supplied matrix.",
      );
  }
  return {
    id: uid(),
    code: text(raw.code, "Material code"),
    name: text(raw.name, "Material name"),
    supplier: text(raw.supplier, "Supplier"),
    category: category as Specification["category"],
    packagingType:
      category === "PM" ? text(raw.packagingType, "Packaging type") : "",
    revision: 0,
    status: "Draft",
    effective: isoDate(raw.effective, "Effective date"),
    precautions: String(raw.precautions || ""),
    parameters: structuredClone(parameters),
    documents: Array.isArray(raw.documents)
      ? raw.documents.map((x) => text(x, "Document name"))
      : ["GRN", "Delivery order", "COA / COC"],
    author: actor.name,
    reference: text(raw.reference, "Specification source"),
    synthetic: raw.synthetic === true,
  };
}
export function execute(
  original: State,
  actor: Actor,
  command: Command,
): State {
  const s = structuredClone(original),
    d = command.data || {},
    at = stamp();
  if (!actor?.id || !actor.plants.length)
    throw new Error("An authorized account is required.");
  if (actor.role === "Incoming Materials" && command.type !== "register-raw-inspection" && !(hasIncomingMaterialsAccess(actor) && (incomingMaterialCommands as readonly string[]).includes(command.type)))
    throw new Error("This account has Incoming materials access only.");
  const lot = command.id ? s.lots.find((l) => l.id === command.id) : undefined;
  const entityBefore =
    lot ||
    s.specs.find((x) => x.id === command.id) ||
    s.ncrs.find((x) => x.id === command.id) ||
    s.stickers.find((x) => x.id === command.id) ||
    (command.type === "settings" ? s.settings : null);
  const before = entityBefore ? structuredClone(entityBefore) : null;
  if (lot && !actor.plants.includes(lot.plant))
    throw new Error("This record belongs to a plant outside your scope.");
  const needLot = () => {
    if (!lot) throw new Error("Material record not found.");
    return lot;
  };
  const editable = () => {
    const l = needLot();
    if (
      !["Pending testing", "Testing in progress", "Re-sampling"].includes(
        l.status,
      )
    )
      throw new Error(
        "Completed or unverified inspection results cannot be changed.",
      );
    if (actor.role === "Laboratory" && l.assigned !== actor.id)
      throw new Error(
        "This inspection is not assigned to your laboratory account.",
      );
    return l;
  };
  const reason = () => text(d.reason, "Reason");
  switch (command.type) {
    case "register-raw-inspection": {
      requireRole(actor,["Administrator","QA Manager","QA Inspector","Incoming Materials"]);
      const next=makeLot({...d,category:"RM"},actor);
      next.rawRegisterId=text(d.rawRegisterId,"Incoming register reference");
      next.analysisNumber=text(d.analysisNumber,"Analysis number");
      if(s.lots.some(existing=>existing.rawRegisterId===next.rawRegisterId||duplicateKey(existing)===duplicateKey(next)))throw new Error("This register entry or receipt already has an inspection.");
      s.lots.unshift(next);
      break;
    }
    case "register": {
      requireRole(actor, ["Warehouse", "Incoming Materials"]);
      const next = makeLot(d, actor);
      if (s.lots.some((x) => duplicateKey(x) === duplicateKey(next)))
        throw new Error(
          "Duplicate GRN, line and supplier batch for this plant.",
        );
      s.lots.unshift(next);
      break;
    }
    case "update-receipt": {
      requireRole(actor, ["Warehouse", "Incoming Materials"]);
      const l = needLot();
      if (l.status !== "Document verification")
        throw new Error(
          "Receiving corrections are locked after document verification.",
        );
      const corrected = makeLot(
        {
          ...l,
          ...d,
          grn: l.grn,
          line: l.line,
          batch: l.batch,
          plant: l.plant,
          code: l.code,
          name: l.name,
          category: l.category,
          supplier: l.supplier,
          packagingType: l.packagingType,
          received: l.received,
        },
        actor,
      );
      Object.assign(l, corrected, {
        id: l.id,
        createdAt: l.createdAt,
        attempts: l.attempts,
      });
      break;
    }
    case "import": {
      requireRole(actor, ["Warehouse", "Incoming Materials"]);
      const rows = d.rows;
      if (!Array.isArray(rows) || !rows.length || rows.length > 2000)
        throw new Error("Import requires 1–2,000 validated rows.");
      let dup = 0;
      for (const row of rows) {
        const next = makeLot(row, actor);
        if (s.lots.some((x) => duplicateKey(x) === duplicateKey(next))) {
          dup++;
          continue;
        }
        s.lots.unshift(next);
      }
      s.imports.unshift({
        id: uid(),
        name: text(d.name, "Import filename"),
        by: actor.name,
        at,
        imported: rows.length - dup,
        duplicates: dup,
        invalid: 0,
      });
      break;
    }
    case "verify": {
      requireRole(actor, [...qa,"Incoming Materials"]);
      const l = needLot();
      if (l.status !== "Document verification")
        throw new Error("Document verification is already completed.");
      const results = d.checks as {
        name: string;
        result: string;
        remarks?: string;
      }[];
      if (
        !Array.isArray(results) ||
        l.documents.some(
          (x) =>
            !results.find(
              (r) =>
                r.name === x.name && ["Verified", "Failed"].includes(r.result),
            ),
        )
      )
        throw new Error("Verify every mandatory document before proceeding.");
      l.documents = l.documents.map((x) => {
        const r = results.find((r) => r.name === x.name)!;
        return {
          ...x,
          result: r.result as "Verified" | "Failed",
          remarks: r.remarks || "",
          by: actor.name,
          at,
        };
      });
      if (l.documents.some((x) => x.result === "Failed")) {
        l.status = "Quarantined";
        l.disposition = "Quarantined";
        l.conformity = "Not Conform";
        s.ncrs.unshift({
          id: uid(),
          reference: `NCR-${String(s.ncrs.length + 1).padStart(4, "0")}`,
          lotId: l.id,
          attemptId: activeAttempt(l).id,
          classification: "Major",
          description: reason(),
          affected: l.quantity,
          assigned: actor.name,
          status: "Open",
          action: "",
          disposition: "Quarantined",
          createdAt: at,
        });
      } else {
        const spec = currentSpec(s, l.code, l.supplier);
        if (!spec)
          throw new Error(
            "No approved material specification exists for this material and supplier.",
          );
        l.status = "Pending testing";
        activeAttempt(l).spec = structuredClone(spec);
      }
      break;
    }
    case "assign": {
      requireRole(actor, qa);
      const l = needLot();
      if (["Approved", "Rejected"].includes(l.status))
        throw new Error("Closed records cannot be reassigned.");
      l.assigned = text(d.assigned, "Assigned account");
      break;
    }
    case "start": {
      requireRole(actor, [...qa, "Laboratory"]);
      const l = editable();
      if (!activeAttempt(l).spec)
        throw new Error("An approved specification is required.");
      l.status = "Testing in progress";
      activeAttempt(l).startedAt ||= at;
      break;
    }
    case "save-results": {
      requireRole(actor, [...qa, "Laboratory"]);
      const l = editable();
      const a = activeAttempt(l);
      if (!a.startedAt)
        throw new Error("Start the inspection before entering results.");
      const readings = d.readings as Reading[];
      const defects = d.defects as Defect[];
      if (!Array.isArray(readings) || !Array.isArray(defects))
        throw new Error("Invalid inspection results.");
      const pids = new Set();
      for (const r of readings) {
        if (
          pids.has(r.parameterId) ||
          !a.spec?.parameters.some((p) => p.id === r.parameterId)
        )
          throw new Error("Unknown or duplicate test parameter.");
        pids.add(r.parameterId);
        if (
          !Array.isArray(r.values) ||
          r.values.length > 100 ||
          r.values.some((v) => typeof v !== "string" || v.length > 2000) ||
          typeof r.equipment !== "string" ||
          typeof r.remarks !== "string"
        )
          throw new Error("Invalid reading.");
        if (r.naReason !== undefined) text(r.naReason, "N/A justification");
      }
      for (const x of defects) {
        if (
          !defectCategories.includes(x.category) ||
          !["Critical", "Major", "Minor"].includes(x.classification)
        )
          throw new Error("Invalid defect classification.");
        number(x.count, "Defect count", 1, true);
        text(x.description, "Defect description");
      }
      a.readings = structuredClone(readings);
      a.defects = structuredClone(defects);
      a.attributeChecked = d.attributeChecked === true;
      a.aql ||= structuredClone(
        s.plans.find((p) => l.quantity >= p.minLot && l.quantity <= p.maxLot),
      );
      break;
    }
    case "submit": {
      requireRole(actor, [...qa, "Laboratory"]);
      const l = editable();
      const a = activeAttempt(l);
      if (!a.startedAt) throw new Error("Start inspection first.");
      a.aql ||= structuredClone(
        s.plans.find((p) => l.quantity >= p.minLot && l.quantity <= p.maxLot),
      );
      const result = evaluate(l);
      if (result.blockers.length) throw new Error(result.blockers.join(" "));
      a.summary = result;
      a.submittedAt = at;
      a.submittedBy = actor.id;
      l.conformity = result.result as Lot["conformity"];
      l.status = "Awaiting review";
      break;
    }
    case "verify-exception": {
      requireRole(actor, qa);
      const l = needLot(),
        a = activeAttempt(l);
      if (l.status !== "Awaiting review")
        throw new Error("Submit inspection for review first.");
      if (a.submittedBy === actor.id)
        throw new Error(
          "A second authorized QA account must verify the exceptional result.",
        );
      a.verifiedBy = actor.name;
      a.verifiedAt = at;
      break;
    }
    case "disposition": {
      requireRole(actor, qa);
      const l = needLot();
      if (l.status !== "Awaiting review")
        throw new Error("Inspection must be submitted for review first.");
      const disposition = text(d.disposition, "Disposition");
      if (
        !["Approved", "Quarantined", "Rejected", "Re-sampling"].includes(
          disposition,
        )
      )
        throw new Error("Invalid final disposition.");
      const a = activeAttempt(l),
        result = evaluate(l);
      if (
        disposition === "Approved" &&
        (result.result !== "Conform" ||
          s.ncrs.some((n) => n.lotId === l.id && n.status !== "Closed"))
      )
        throw new Error(
          "Approval requires conforming results and resolved nonconformances.",
        );
      if (disposition !== "Approved") {
        reason();
        if (disposition === "Re-sampling") requireRole(actor, ["QA Manager"]);
        if (!a.verifiedBy)
          throw new Error(
            "A second QA account must record exceptional-case verification before this disposition.",
          );
      }
      a.closedAt = at;
      a.reviewedBy = actor.name;
      a.reviewReason = String(d.reason || "Routine conforming review");
      a.verifier = a.verifiedBy || "";
      l.status = disposition as Lot["status"];
      l.disposition = disposition;
      l.conformity = result.result === "Conform" ? "Conform" : "Not Conform";
      if (disposition === "Approved") {
        l.approvedBy = actor.name;
        l.approvedAt = at;
        l.acceptedQuantity = number(d.acceptedQuantity, "Quantity accepted", 0);
        if (l.acceptedQuantity > l.quantity)
          throw new Error("Accepted quantity exceeds received quantity.");
      } else if (disposition === "Re-sampling") {
        l.attempts.push({
          id: uid(),
          number: a.number + 1,
          parentId: a.id,
          createdAt: at,
          spec: structuredClone(a.spec),
          readings: [],
          defects: [],
          attributeChecked: false,
          reason: reason(),
        });
      } else {
        s.ncrs.unshift({
          id: uid(),
          reference: `NCR-${String(s.ncrs.length + 1).padStart(4, "0")}`,
          lotId: l.id,
          attemptId: a.id,
          classification: "Major",
          description: reason(),
          affected: l.quantity,
          assigned: actor.name,
          status: "Open",
          action: "",
          disposition,
          createdAt: at,
        });
      }
      break;
    }
    case "resample": {
      requireRole(actor, ["QA Manager"]);
      const l = needLot();
      if (!["Quarantined", "Rejected"].includes(l.status))
        throw new Error(
          "Re-sampling authorization applies to quarantined or rejected lots.",
        );
      const a = activeAttempt(l);
      if (!a.spec)
        throw new Error(
          "Document discrepancies must be resolved through an approved company exception workflow.",
        );
      l.status = "Re-sampling";
      l.disposition = "Re-sampling";
      l.attempts.push({
        id: uid(),
        number: a.number + 1,
        parentId: a.id,
        createdAt: at,
        spec: structuredClone(a.spec),
        readings: [],
        defects: [],
        attributeChecked: false,
        reason: reason(),
        verifier: actor.name,
      });
      break;
    }
    case "issue-stickers": {
      requireRole(actor, qa);
      const l = needLot();
      if (l.status !== "Approved" || !l.approvedBy)
        throw new Error(
          "Authorized QA approval is required before sticker issuance.",
        );
      const count = number(d.count, "Sticker count", 1, true);
      if (count > 500) throw new Error("Issue at most 500 stickers at a time.");
      if (l.sap || l.warehouse)
        throw new Error(
          "Sticker changes after release require an approved exception process.",
        );
      if (s.stickers.some((x) => x.lotId === l.id && !x.voidedAt) && !d.reason)
        throw new Error("Additional issuance requires a reason.");
      for (let i = 0; i < count; i++)
        s.stickers.unshift({
          id: uid(),
          reference: `PQ-${l.plant === "Plant A" ? "A" : "C"}-${String(s.stickers.length + 1).padStart(6, "0")}`,
          lotId: l.id,
          unit: text(d.unit, "Container / pallet / box"),
          issuedBy: actor.name,
          issuedAt: at,
          replaces:
            typeof d.replaces === "string"
              ? d.replaces
              : s.stickers.find((st) => st.lotId === l.id && st.voidedAt)
                  ?.reference,
          prints: [],
        });
      l.stickerAppliedAt = undefined;
      l.stickerAppliedBy = undefined;
      break;
    }
    case "print-stickers": {
      requireRole(actor, qa);
      const l = needLot();
      if (l.status !== "Approved")
        throw new Error("Only approved material labels may be printed.");
      if (
        !Array.isArray(d.ids) ||
        d.ids.length < 1 ||
        d.ids.length > 500 ||
        new Set(d.ids).size !== d.ids.length
      )
        throw new Error("Choose 1–500 distinct labels.");
      for (const id of d.ids) {
        const sticker = s.stickers.find(
          (st) => st.id === id && st.lotId === l.id && !st.voidedAt,
        );
        if (!sticker)
          throw new Error(
            "Every selected sticker must be active and belong to this material.",
          );
        sticker.prints.push({
          at,
          by: actor.name,
          reason: sticker.prints.length ? reason() : "Initial PDF print",
        });
      }
      break;
    }
    case "print-sticker": {
      requireRole(actor, qa);
      const sticker = s.stickers.find((x) => x.id === command.id);
      if (!sticker || sticker.voidedAt)
        throw new Error("An active sticker is required.");
      const l = s.lots.find((x) => x.id === sticker.lotId)!;
      if (!actor.plants.includes(l.plant) || l.status !== "Approved")
        throw new Error("Sticker is not approved in your plant.");
      sticker.prints.push({
        at,
        by: actor.name,
        reason: sticker.prints.length ? reason() : "Initial print",
      });
      break;
    }
    case "void-sticker": {
      requireRole(actor, ["QA Manager"]);
      const sticker = s.stickers.find((x) => x.id === command.id);
      if (!sticker || sticker.voidedAt)
        throw new Error("Active sticker not found.");
      const l = s.lots.find((x) => x.id === sticker.lotId)!;
      if (!actor.plants.includes(l.plant) || l.sap || l.warehouse)
        throw new Error(
          "Cannot void a sticker after release or outside plant access.",
        );
      sticker.voidedAt = at;
      sticker.voidReason = reason();
      l.stickerAppliedAt = undefined;
      break;
    }
    case "apply-stickers": {
      requireRole(actor, qa);
      const l = needLot();
      if (
        l.status !== "Approved" ||
        !s.stickers.some((x) => x.lotId === l.id && !x.voidedAt)
      )
        throw new Error("Issue approved stickers first.");
      if (l.stickerAppliedAt)
        throw new Error("Sticker application has already been acknowledged.");
      l.stickerAppliedAt = at;
      l.stickerAppliedBy = actor.name;
      break;
    }
    case "sap-release": {
      requireRole(actor, ["Warehouse"]);
      const l = needLot();
      if (l.status !== "Approved" || !l.stickerAppliedAt)
        throw new Error(
          "QA approval and sticker application must precede SAP release.",
        );
      if (l.sap) throw new Error("SAP release has already been confirmed.");
      l.sap = {
        by: actor.name,
        at,
        reference: text(
          d.reference,
          "SAP reference / manual confirmation reference",
        ),
        evidence: text(d.evidence, "Confirmation evidence"),
      };
      break;
    }
    case "warehouse-release": {
      requireRole(actor, ["Warehouse"]);
      const l = needLot();
      if (l.status !== "Approved" || !l.sap || !l.stickerAppliedAt)
        throw new Error(
          "SAP release confirmation and applied stickers are required.",
        );
      if (l.warehouse)
        throw new Error("Warehouse release has already been acknowledged.");
      l.warehouse = {
        by: actor.name,
        at,
        reference: text(d.reference, "Warehouse acknowledgment reference"),
      };
      break;
    }
    case "create-spec": {
      requireRole(actor, qa);
      const spec = validateSpec(d, actor);
      spec.revision =
        Math.max(
          -1,
          ...s.specs
            .filter((x) => x.code === spec.code && x.supplier === spec.supplier)
            .map((x) => x.revision),
        ) + 1;
      s.specs.unshift(spec);
      break;
    }
    case "update-spec": {
      requireRole(actor, qa);
      const index = s.specs.findIndex((x) => x.id === command.id),
        old = s.specs[index];
      if (!old || old.status !== "Draft")
        throw new Error("Only draft specifications can be edited.");
      const updated = validateSpec(
        { ...old, ...d, code: old.code, supplier: old.supplier },
        actor,
      );
      s.specs[index] = { ...updated, id: old.id, revision: old.revision };
      break;
    }
    case "revise-spec": {
      requireRole(actor, qa);
      const old = s.specs.find((x) => x.id === command.id);
      if (!old || !["Approved", "Superseded"].includes(old.status))
        throw new Error("Select a controlled specification to revise.");
      const spec = validateSpec({ ...old, ...d }, actor);
      spec.revision =
        Math.max(
          ...s.specs
            .filter((x) => x.code === spec.code && x.supplier === spec.supplier)
            .map((x) => x.revision),
        ) + 1;
      s.specs.unshift(spec);
      break;
    }
    case "submit-spec": {
      requireRole(actor, qa);
      const spec = s.specs.find((x) => x.id === command.id);
      if (!spec || spec.status !== "Draft")
        throw new Error("Only a draft can be submitted.");
      spec.status = "Pending review";
      break;
    }
    case "approve-spec": {
      requireRole(actor, ["QA Manager"]);
      const spec = s.specs.find((x) => x.id === command.id);
      if (!spec || spec.status !== "Pending review")
        throw new Error("Specification must be pending review.");
      if (spec.effective > at.slice(0, 10))
        throw new Error(
          "Future-effective specifications cannot be activated yet.",
        );
      for (const p of spec.parameters)
        if (p.kind === "number" && p.min === undefined && p.max === undefined)
          throw new Error(
            "Approve numerical limits before activating the specification.",
          );
      for (const old of s.specs)
        if (
          old.id !== spec.id &&
          old.code === spec.code &&
          old.supplier === spec.supplier &&
          old.status === "Approved"
        )
          old.status = "Superseded";
      spec.status = "Approved";
      spec.approvedBy = actor.name;
      spec.approvedAt = at;
      break;
    }
    case "add-aql": {
      requireRole(actor, ["QA Manager"]);
      const plan = {
        id: uid(),
        minLot: number(d.minLot, "Minimum lot", 1, true),
        maxLot: number(d.maxLot, "Maximum lot", 1, true),
        code: text(d.code, "Sample code"),
        samples: number(d.samples, "Sample size", 1, true),
        criticalAc: number(d.criticalAc, "Critical Ac", 0, true),
        criticalRe: number(d.criticalRe, "Critical Re", 1, true),
        majorAc: number(d.majorAc, "Major Ac", 0, true),
        majorRe: number(d.majorRe, "Major Re", 1, true),
        minorAc: number(d.minorAc, "Minor Ac", 0, true),
        minorRe: number(d.minorRe, "Minor Re", 1, true),
        reference: text(d.reference, "Approved ISO source / revision"),
        approvedBy: actor.name,
        approvedAt: at,
      };
      if (
        plan.minLot > plan.maxLot ||
        plan.criticalRe <= plan.criticalAc ||
        plan.majorRe <= plan.majorAc ||
        plan.minorRe <= plan.minorAc ||
        plan.samples > plan.minLot
      )
        throw new Error("Check lot range, sample size and Ac/Re pairs.");
      if (
        s.plans.some((p) => plan.minLot <= p.maxLot && plan.maxLot >= p.minLot)
      )
        throw new Error("Sampling reference lot ranges must not overlap.");
      s.plans.push(plan);
      break;
    }
    case "create-ncr": {
      requireRole(actor, qa);
      const l = needLot();
      if (l.warehouse || l.sap)
        throw new Error(
          "Post-release nonconformance requires the approved recall workflow (not configured).",
        );
      l.status = "Quarantined";
      l.disposition = "Quarantined";
      l.conformity = "Not Conform";
      l.stickerAppliedAt = undefined;
      l.stickerAppliedBy = undefined;
      for (const st of s.stickers.filter(
        (st) => st.lotId === l.id && !st.voidedAt,
      )) {
        st.voidedAt = at;
        st.voidReason = "Material quarantined: " + reason();
      }
      const cls = text(d.classification, "Defect classification");
      if (!["Critical", "Major", "Minor"].includes(cls))
        throw new Error("Invalid defect classification.");
      const affected = number(d.affected, "Affected quantity", 0.000001);
      if (affected > l.quantity)
        throw new Error("Affected quantity exceeds received quantity.");
      s.ncrs.unshift({
        id: uid(),
        reference: `NCR-${String(s.ncrs.length + 1).padStart(4, "0")}`,
        lotId: l.id,
        attemptId: activeAttempt(l).id,
        classification: cls as "Critical" | "Major" | "Minor",
        description: reason(),
        affected,
        assigned: text(d.assigned, "Responsible person"),
        status: "Open",
        action: "",
        disposition: "Quarantined",
        createdAt: at,
      });
      break;
    }
    case "update-ncr": {
      requireRole(actor, qa);
      const n = s.ncrs.find((x) => x.id === command.id);
      if (!n) throw new Error("NCR not found.");
      const l = s.lots.find((x) => x.id === n.lotId)!;
      if (!actor.plants.includes(l.plant))
        throw new Error("NCR is outside your plant scope.");
      if (n.status === "Closed")
        throw new Error("Closed NCR records are immutable.");
      n.action = text(d.action, "Corrective action");
      n.assigned = text(d.assigned, "Responsible person");
      if (d.status === "Closed") {
        requireRole(actor, ["QA Manager"]);
        n.status = "Closed";
        n.closedAt = at;
        n.closedBy = actor.name;
        n.disposition = text(d.disposition, "Authorized NCR disposition");
      } else n.status = "In progress";
      break;
    }
    case "attachment": {
      requireRole(actor, [...qa, "Laboratory", "Warehouse", "Incoming Materials"]);
      const l = needLot();
      if (actor.role === "Laboratory" && l.assigned !== actor.id)
        throw new Error(
          "Evidence uploads are restricted to your assigned inspections.",
        );
      const size = number(d.size, "File size", 1, true),
        type = text(d.mime, "File type");
      if (
        size > 10 * 1024 * 1024 ||
        !["application/pdf", "image/jpeg", "image/png"].includes(type)
      )
        throw new Error("Upload a PDF, JPEG or PNG up to 10 MB.");
      s.attachments.push({
        id: text(d.attachmentId, "Attachment ID"),
        lotId: l.id,
        name: text(d.name, "Filename"),
        type,
        size,
        path: text(d.path, "Storage path"),
        by: actor.name,
        at,
      });
      break;
    }
    case "settings": {
      requireRole(actor, ["Administrator"]);
      s.settings = {
        overdueDays: number(d.overdueDays, "Overdue threshold", 1, true),
        stickerWidth: number(d.stickerWidth, "Sticker width", 80),
        stickerHeight: number(d.stickerHeight, "Sticker height", 65),
      };
      break;
    }
    default:
      throw new Error("Unknown operation.");
  }
  s.version++;
  const createdLots = s.lots.filter(
    (l) => !original.lots.some((old) => old.id === l.id),
  );
  const linkedLotId =
    lot?.id ||
    s.stickers.find((st) => st.id === command.id)?.lotId ||
    s.ncrs.find((n) => n.id === command.id)?.lotId;
  const entityAfter =
    lot ||
    s.specs.find((x) => x.id === command.id) ||
    s.ncrs.find((x) => x.id === command.id) ||
    s.stickers.find((x) => x.id === command.id) ||
    (command.type === "settings" ? s.settings : null);
  const base = {
    actor: actor.name,
    actorId: actor.id,
    role: actor.role,
    at,
    action: command.type,
    reason: String(d.reason || d.reference || d.name || ""),
  };
  if (createdLots.length)
    for (const created of createdLots)
      s.audit.unshift({
        ...base,
        id: uid(),
        lotId: created.id,
        before: null,
        after: structuredClone(created),
      });
  if (!createdLots.length || command.type === "import")
    s.audit.unshift({
      ...base,
      id: uid(),
      lotId: linkedLotId,
      before,
      after: entityAfter
        ? structuredClone(entityAfter)
        : { entityId: command.id || null, command: structuredClone(command) },
    });
  return s;
}

export function visibleState(state: State, actor: Actor): State {
  if ((["Finished Goods", "Certificate of Analysis"].includes(actor.role) || actor.role === "Incoming Materials" && !hasIncomingMaterialsAccess(actor))) return { ...emptyState(), version: state.version };
  const s = structuredClone(state);
  s.lots = s.lots.filter(
    (l) =>
      actor.plants.includes(l.plant) &&
      (actor.role !== "Laboratory" || l.assigned === actor.id),
  );
  const ids = new Set(s.lots.map((l) => l.id));
  s.ncrs = s.ncrs.filter((n) => ids.has(n.lotId));
  s.attachments = s.attachments.filter((a) => ids.has(a.lotId));
  s.stickers = s.stickers.filter((x) => ids.has(x.lotId));
  s.audit = s.audit.filter((a) =>
    a.lotId
      ? ids.has(a.lotId)
      : ["QA Manager", "Administrator"].includes(actor.role),
  );
  if (actor.role === "Warehouse" || actor.role === "Plant Manager" || hasIncomingMaterialsAccess(actor))
    s.audit = s.audit.map((a) => ({ ...a, before: null, after: null }));
  if (actor.role === "Warehouse" || actor.role === "Plant Manager" || hasIncomingMaterialsAccess(actor))
    for (const l of s.lots)
      for (const a of l.attempts) {
        a.readings = [];
        a.defects = [];
      }
  return s;
}
