import type { Actor } from "./model";
import {
  backendError,
  commit,
  isLive,
  loadState,
  readDemo,
} from "./repository";
import {
  rmCanManage,
  rmCanRead,
  rmCanWrite,
  rmInspectionStatus,
  rmToday,
  rmNumberPrefix,
  rmParseQuantity,
  validateRmDraft,
  type RmAudit,
  type RmBootstrap,
  type RmDraft,
  type RmRecord,
  type RmStats,
} from "./rm-domain";
const key = "premier-raw-material-register-demo-v1";
type Local = RmBootstrap & {
  rows: RmRecord[];
  audit: RmAudit[];
  reserved: string[];
};
export interface RmList {
  rows: RmRecord[];
  count: number;
  stats: RmStats;
  revision: number;
}
const empty = (): Local => ({
  suppliers: [],
  materials: [],
  mapping: [
    { code: "A", plant_id: "A" },
    { code: "C", plant_id: "C" },
    { code: "GMP", plant_id: null },
    { code: "LD", plant_id: null },
  ],
  numbering: {
    prefix: "",
    suffix: "",
    width: 1,
    next_number: 1,
    configured: false,
    version: 1,
  },
  rows: [],
  audit: [],
  reserved: [],
});
export async function rmRequest<T>(
  actor: Actor,
  action: string,
  parameters: Record<string, string> = {},
  body?: unknown,
): Promise<T> {
  if (!rmCanRead(actor))
    throw new Error("Incoming QA plant access is required.");
  if (isLive) {
    const { supabase } = await import("./repository");
    const query = new URLSearchParams({ module: "rm", action, ...parameters });
    const { data, error } = await supabase().functions.invoke(`pqms?${query}`, {
      method: body === undefined ? "GET" : "POST",
      ...(body === undefined ? {} : { body: body as object }),
    });
    if (error) throw new Error(await backendError(error));
    if (data?.error) throw new Error(data.error);
    return data as T;
  }
  if(['report','specifications','report-template','report-save','specification-save','report-upload','report-document','coa-template-create'].includes(action))
    throw new Error('Inspection reports use the live Incoming Materials repository. Sign in to the live system to use this workflow.');
  const raw = localStorage.getItem(key),
    state: Local = raw ? JSON.parse(raw) : empty();
  const persist = () => localStorage.setItem(key, JSON.stringify(state));
  const data = body as Record<string, any>;
  const audit = (
    type: string,
    id: string,
    action: string,
    reason: string,
    before: unknown,
    after: unknown,
  ) =>
    state.audit.unshift({
      id: crypto.randomUUID(),
      entity_type: type,
      entity_id: id,
      action,
      actor_name: actor.name,
      reason,
      before_data: before,
      after_data: after,
      created_at: new Date().toISOString(),
    });
  const scope = (record: RmRecord) =>
    actor.plants.includes(record.plant_id === "A" ? "Plant A" : "Plant C");
  const view = (record: RmRecord): RmRecord => {
    const lot = readDemo().lots.find((lot) => lot.id === record.lot_id);
    return {
      ...record,
      status:
        !record.voided &&
        record.data.coa === "Not acceptable" &&
        !["Approved", "Rejected"].includes(lot?.status || "")
          ? "On hold"
          : rmInspectionStatus(lot?.status, record.voided),
      coa_document_present: lot?.coa ?? record.data.coaPresent,
      coa:
        lot?.documents.find((doc) => doc.name === "COA / COC")?.result ===
        "Verified"
          ? "Verified"
          : record.data.coa,
    };
  };
  let result: unknown;
  const numberState = (received: string) => {
    const config = state.numbering;
    if (!config?.configured)
      throw new Error("Administrator must configure numbering first.");
    const prefix =
      config.mode === "monthly"
        ? rmNumberPrefix(config.prefix, received)
        : config.prefix;
    let counter =
      config.mode === "monthly"
        ? (config.monthly_starts?.[received.slice(0, 7)] ?? config.next_number)
        : config.next_number;
    for (const reserved of state.reserved)
      if (reserved.startsWith(prefix) && reserved.endsWith(config.suffix)) {
        const digits = reserved.slice(
          prefix.length,
          config.suffix ? -config.suffix.length : undefined,
        );
        if (/^\d+$/.test(digits))
          counter = Math.max(counter, Number(digits) + 1);
      }
    return {
      nextAnalysis:
        prefix + String(counter).padStart(config.width, "0") + config.suffix,
      version: config.version,
      date: received,
      canSetNumber: actor.role === "Administrator",
      prefix,
      counter,
    };
  };
  if (action === "bootstrap")
    result = {
      ...state,
      canSetNumber: actor.role === "Administrator",
      canAddMasters: rmCanManage(actor),
      canApproveSuppliers: rmCanManage(actor),
    };
  else if (action === "number-state") result = numberState(parameters.date);
  else if (action === "set-number") {
    if (actor.role !== "Administrator")
      throw new Error("Set analysis number access is required.");
    const current = numberState(data.date),
      config = state.numbering!;
    const digits = String(data.number).slice(
        current.prefix.length,
        config.suffix ? -config.suffix.length : undefined,
      ),
      counter = Number(digits);
    if (
      data.version !== config.version ||
      !data.number.startsWith(current.prefix) ||
      !data.number.endsWith(config.suffix) ||
      !/^\d+$/.test(digits) ||
      !Number.isSafeInteger(counter) ||
      counter < 1 ||
      data.number !==
        current.prefix +
          String(counter).padStart(config.width, "0") +
          config.suffix ||
      data.reason?.trim().length < 5
    )
      throw new Error("Review number format, version and reason.");
    const reservedFloor = state.reserved.some(
      (number) =>
        number.startsWith(current.prefix) &&
        number.endsWith(config.suffix) &&
        Number(
          number.slice(
            current.prefix.length,
            config.suffix ? -config.suffix.length : undefined,
          ),
        ) >= counter,
    );
    if (
      reservedFloor ||
      (config.mode !== "monthly" && counter < config.next_number)
    )
      throw new Error("Choose the next unused number.");
    const before = structuredClone(config);
    if (config.mode === "monthly")
      config.monthly_starts = {
        ...config.monthly_starts,
        [data.date.slice(0, 7)]: counter,
      };
    else config.next_number = counter;
    config.version++;
    audit(
      "numbering",
      "1",
      "Next analysis number set",
      data.reason,
      before,
      config,
    );
    persist();
    result = numberState(data.date);
  } else if (action === "reserved-numbers") {
    if (!rmCanWrite(actor))
      throw new Error("Authorized QA access is required.");
    result = {
      duplicates: state.reserved.filter((number) =>
        data.numbers.includes(number),
      ),
    };
  } else if (action === "list") {
    const search = (parameters.search || "").toLowerCase(),
      rows = state.rows
        .filter(scope)
        .map(view)
        .filter(
          (row) =>
            (!parameters.plant || row.business_plant === parameters.plant) &&
            (!parameters.from || row.received_date >= parameters.from) &&
            (!parameters.to || row.received_date <= parameters.to) &&
            (!parameters.status || row.status === parameters.status) &&
            (!search ||
              [
                row.analysis_no,
                row.data.material.name,
                row.data.supplier.name,
                row.data.lotNumber,
                row.data.deliveryOrder,
              ]
                .join(" ")
                .toLowerCase()
                .includes(search)),
        )
        .sort(
          (a, b) =>
            b.received_date.localeCompare(a.received_date) ||
            b.created_at.localeCompare(a.created_at) ||
            a.id.localeCompare(b.id),
        );
    const page = Number(parameters.page || 1),
      size = Math.min(1000, Number(parameters.size || 50)),
      today = rmToday(),
      expiryLimit = new Date(`${today}T00:00:00Z`);
    expiryLimit.setUTCDate(expiryLimit.getUTCDate() + 30);
    result = {
      rows: rows.slice((page - 1) * size, page * size),
      count: rows.length,
      revision: state.audit.length,
      stats: {
        today: rows.filter((row) => !row.voided && row.received_date === today)
          .length,
        pending: rows.filter((row) => row.status === "Pending inspection")
          .length,
        approved: rows.filter((row) => row.status === "Approved").length,
        rejected: rows.filter((row) => row.status === "Rejected").length,
        hold: rows.filter((row) => row.status === "On hold").length,
        expiry: rows.filter(
          (row) =>
            !row.voided &&
            row.data.expiry >= today &&
            row.data.expiry <= expiryLimit.toISOString().slice(0, 10),
        ).length,
        missingCoa: rows.filter(
          (row) => !row.voided && !row.coa_document_present,
        ).length,
      },
    };
  } else if (action === "view") {
    const record = state.rows.find(
      (row) => row.id === parameters.id && scope(row),
    );
    if (!record) throw new Error("Register entry not found.");
    result = {
      record: view(record),
      audit: state.audit.filter(
        (entry) =>
          entry.entity_type === "record" && entry.entity_id === record.id,
      ),
    };
  } else if (action === "configure") {
    if (actor.role !== "Administrator")
      throw new Error("Administrator setup access is required.");
    if (
      data.version !== state.numbering?.version ||
      !Number.isSafeInteger(data.next_number) ||
      (data.mode !== "monthly" &&
        data.next_number < (state.numbering?.next_number || 1)) ||
      !Number.isInteger(data.width) ||
      data.width < 1 ||
      data.width > 15 ||
      data.reason?.trim().length < 5 ||
      !["", "A", "C"].includes(data.gmp) ||
      !["", "A", "C"].includes(data.ld)
    )
      throw new Error(
        "Review the verified next number, mappings, version and change reason.",
      );
    const before = structuredClone(state.numbering);
    state.numbering = {
      mode: data.mode || "continuous",
      prefix: data.prefix,
      suffix: data.suffix,
      width: data.width,
      next_number: data.next_number,
      monthly_starts: state.numbering?.monthly_starts || {},
      configured: true,
      version: (state.numbering?.version || 0) + 1,
    };
    state.mapping = [
      { code: "A", plant_id: "A" },
      { code: "C", plant_id: "C" },
      { code: "GMP", plant_id: data.gmp || null },
      { code: "LD", plant_id: data.ld || null },
    ];
    audit(
      "numbering",
      "1",
      "Numbering configured",
      data.reason,
      before,
      state.numbering,
    );
    result = state.numbering;
    persist();
  } else if (action === "approve-supplier") {
    if(!rmCanManage(actor))throw new Error("Supplier approval access is required.");
    const supplier=state.suppliers.find(item=>item.id===data.id);
    if(!supplier || supplier.version!==data.version || !supplier.active || supplier.approval!=="Pending" || data.reason?.trim().length<5)throw new Error("Review the pending supplier, version and approval reason.");
    const before=structuredClone(supplier);supplier.approval="Approved";supplier.version++;
    audit("supplier",supplier.id,"Supplier approved",data.reason,before,supplier);persist();result=supplier;
  } else if (action === "master") {
    if (!rmCanManage(actor))
      throw new Error("QA administrator access is required.");
    const item = data.data;
    const collection =
      data.kind === "supplier" ? state.suppliers : state.materials;
    const old = collection.find((row) => row.id === item.id);
    if (
      (old?.version || 0) !== item.version ||
      !item.code?.trim() ||
      !item.name?.trim()
    )
      throw new Error("Review the master data or refresh its version.");
    if (collection.some((row) => row.code === item.code && row.id !== item.id))
      throw new Error("This master code already exists.");
    if (
      data.kind === "material" &&
      (!item.uom || !item.suppliers?.includes(item.default_supplier_id))
    )
      throw new Error(
        "Choose a unit, default supplier and authorized suppliers.",
      );
    const before = old ? structuredClone(old) : null,
      updated = { ...item, version: item.version + 1 };
    if (old) Object.assign(old, updated);
    else collection.push(updated);
    audit(
      data.kind,
      item.id,
      "Master saved",
      item.reason || "Master created",
      before,
      updated,
    );
    result = updated;
    persist();
  } else if (action === "save") {
    const old = state.rows.find((row) => row.id === data.id),
      input = validateRmDraft(actor, data as RmDraft, state, old);
    if (old && (old.version !== input.version || old.voided || !scope(old)))
      throw new Error("This entry changed or cannot be edited.");
    if (
      state.rows.some(
        (row) =>
          row.id !== input.id &&
          row.material_id === input.materialId &&
          row.business_plant === input.plant &&
          !row.voided &&
          (row.data.lotNumber === input.lotNumber ||
            row.data.deliveryOrder === input.deliveryOrder),
      ) &&
      input.duplicateReason.trim().length < 5
    )
      throw new Error(
        "Potential repeated delivery or lot: enter a justification to continue.",
      );
    if (!old && !state.numbering?.configured)
      throw new Error(
        "Configure the verified next analysis number before saving.",
      );
    const material = state.materials.find(
        (row) => row.id === input.materialId,
      )!,
      supplier = state.suppliers.find((row) => row.id === input.supplierId)!;
    let number = old?.analysis_no || "";
    if (!old) {
      const config = state.numbering!;
      const prefix =
        config.mode === "monthly"
          ? rmNumberPrefix(config.prefix, input.date)
          : config.prefix;
      let counter =
        config.mode === "monthly"
          ? (config.monthly_starts?.[input.date.slice(0, 7)] ??
            config.next_number)
          : config.next_number;
      if (config.mode === "monthly") {
        for (const reserved of state.reserved) {
          if (reserved.startsWith(prefix) && reserved.endsWith(config.suffix)) {
            const digits = reserved.slice(
              prefix.length,
              config.suffix ? -config.suffix.length : undefined,
            );
            if (/^\d+$/.test(digits))
              counter = Math.max(counter, Number(digits) + 1);
          }
        }
      }
      do {
        number =
          prefix +
          String(counter++).padStart(config.width, "0") +
          config.suffix;
      } while (state.reserved.includes(number));
      if (config.mode !== "monthly") config.next_number = counter;
      state.reserved.push(number);
    }
    const next: RmRecord = {
      id: input.id,
      analysis_no: number,
      received_date: input.date,
      material_id: material.id,
      supplier_id: supplier.id,
      business_plant: input.plant as RmRecord["business_plant"],
      plant_id:
        old?.business_plant === input.plant
          ? old.plant_id
          : state.mapping.find((row) => row.code === input.plant)!.plant_id!,
      data: {
        ...input,
        material: structuredClone(
          old?.material_id === material.id ? old.data.material : material,
        ),
        supplier: structuredClone(
          old?.supplier_id === supplier.id ? old.data.supplier : supplier,
        ),
        sign: old?.data.sign || actor.name,
        signerId: old?.data.signerId || actor.id,
        signedAt: old?.data.signedAt || new Date().toISOString(),
      },
      version: (old?.version || 0) + 1,
      lot_id: old?.lot_id || null,
      status: "Pending inspection",
      coa: input.coa,
      voided: false,
      created_at: old?.created_at || new Date().toISOString(),
      updated_at: new Date().toISOString(),
    };
    state.rows = state.rows.filter((row) => row.id !== next.id);
    state.rows.push(next);
    audit(
      "record",
      next.id,
      old ? "Record corrected" : "Record created",
      input.reason || "New register entry",
      old || null,
      next,
    );
    persist();
    result = { record: next };
  } else if (action === "void") {
    const record = state.rows.find((row) => row.id === data.id);
    if (
      !rmCanWrite(actor) ||
      !record ||
      !scope(record) ||
      record.lot_id ||
      record.version !== data.version ||
      data.reason?.trim().length < 5
    )
      throw new Error("This entry cannot be voided or needs a reason.");
    const before = structuredClone(record);
    record.voided = true;
    record.version++;
    audit("record", record.id, "Record voided", data.reason, before, record);
    persist();
    result = {};
  } else if (action === "inspection") {
    const record = state.rows.find((row) => row.id === data.id);
    if (
      !rmCanWrite(actor) ||
      !record ||
      record.lot_id ||
      record.voided ||
      !scope(record)
    )
      throw new Error("Inspection cannot be created for this record.");
    const d = record.data;
    if (
      d.quantity === null ||
      d.quantity <= 0 ||
      !d.deliveryOrder ||
      !d.lotNumber
    )
      throw new Error(
        "Correct missing historical delivery details before starting an inspection.",
      );
    const workflow = await loadState(actor);
    const next = await commit(
      actor,
      {
        type: "register-raw-inspection",
        data: {
          ...data,
          rawRegisterId: record.id,
          analysisNumber: record.analysis_no,
          deliveryOrder: d.deliveryOrder,
          code: d.material.code,
          name: d.material.name,
          category: "RM",
          supplier: d.supplier.name,
          batch: d.lotNumber,
          quantity: d.quantity,
          uom: rmParseQuantity(d.quantityText || "")?.uom || d.material.uom,
          received: record.received_date,
          expires: d.expiry,
          plant: record.plant_id === "A" ? "Plant A" : "Plant C",
          coa: d.coaPresent,
        },
      },
      workflow.version,
    );
    record.lot_id = next.lots.find(
      (lot) => lot.rawRegisterId === record.id,
    )!.id;
    record.version++;
    persist();
    result = { lotId: record.lot_id };
  } else if (action === "import-masters") {
    const before = localStorage.getItem(key);
    try {
      for (const row of data.rows) await rmRequest(actor, "master", {}, row);
      result = { imported: data.rows.length };
    } catch (error) {
      if (before === null) localStorage.removeItem(key);
      else localStorage.setItem(key, before);
      throw error;
    }
  } else if (action === "import")
    throw new Error(
      "Historical register imports use the transaction-safe live database after deployment approval. The local preview does not import historical company records.",
    );
  else throw new Error("Unknown incoming register operation.");
  return result as T;
}
export async function rmExportRows(
  actor: Actor,
  filters: Record<string, string>,
) {
  const rows: RmRecord[] = [];
  let revision: number | undefined;
  for (let page = 1; ; page++) {
    const data = await rmRequest<RmList>(actor, "list", {
      ...filters,
      page: String(page),
      size: "1000",
    });
    if (page === 1) revision = data.revision;
    else if (data.revision !== revision)
      throw new Error("Register changed while exporting. Refresh and retry.");
    rows.push(...data.rows);
    if (rows.length >= data.count || !data.rows.length) return rows;
  }
}
export async function rmReservedNumbers(actor: Actor, numbers: string[]) {
  const reserved = new Set<string>();
  for (let offset = 0; offset < numbers.length; offset += 200) {
    const data = await rmRequest<{ duplicates: string[] }>(
      actor,
      "reserved-numbers",
      {},
      { numbers: numbers.slice(offset, offset + 200) },
    );
    for (const number of data.duplicates) reserved.add(number);
  }
  return reserved;
}
