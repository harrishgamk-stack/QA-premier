export type Plant = "Plant A" | "Plant C";
export type Category = "RM" | "PM";
export type Role =
  | "Incoming Materials"
  | "QA Manager"
  | "QA Inspector"
  | "Laboratory"
  | "Warehouse"
  | "Plant Manager"
  | "Finished Goods"
  | "Certificate of Analysis"
  | "Administrator";
export type Status =
  | "Document verification"
  | "Pending testing"
  | "Testing in progress"
  | "Awaiting review"
  | "Approved"
  | "Re-sampling"
  | "Quarantined"
  | "Rejected";
export interface Actor {
  id: string;
  name: string;
  role: Role;
  plants: Plant[];
  canManageUsers?: boolean;
  incomingMaterials?: boolean;
  certificateOfAnalysis?: boolean;
  finishedGoods?: { staffId: string; department: "QA" | "Warehouse"; sections: ("intake" | "checks" | "release" | "warehouse")[] };
}
export interface Parameter {
  id: string;
  name: string;
  group: "Laboratory" | "Variable" | "Functional";
  kind: "number" | "text" | "passfail";
  unit: string;
  min?: number;
  max?: number;
  required: boolean;
  samples: number;
  method: string;
  reference: string;
}
export interface Specification {
  id: string;
  code: string;
  name: string;
  supplier: string;
  category: Category;
  packagingType: string;
  revision: number;
  status: "Draft" | "Pending review" | "Approved" | "Superseded";
  effective: string;
  precautions: string;
  parameters: Parameter[];
  documents: string[];
  author: string;
  approvedBy?: string;
  approvedAt?: string;
  reference: string;
  synthetic: boolean;
}
export interface AqlPlan {
  id: string;
  minLot: number;
  maxLot: number;
  code: string;
  samples: number;
  criticalAc: number;
  criticalRe: number;
  majorAc: number;
  majorRe: number;
  minorAc: number;
  minorRe: number;
  reference: string;
  approvedBy: string;
  approvedAt: string;
}
export interface Reading {
  parameterId: string;
  values: string[];
  equipment: string;
  remarks: string;
  naReason?: string;
  conformity?: "Conform" | "Not Conform";
}
export interface Defect {
  id: string;
  category: string;
  description: string;
  classification: "Critical" | "Major" | "Minor";
  count: number;
}
export interface Attempt {
  id: string;
  number: number;
  parentId?: string;
  createdAt: string;
  startedAt?: string;
  submittedAt?: string;
  submittedBy?: string;
  verifiedBy?: string;
  verifiedAt?: string;
  closedAt?: string;
  spec?: Specification;
  aql?: AqlPlan;
  readings: Reading[];
  defects: Defect[];
  attributeChecked: boolean;
  summary?: Evaluation;
  reason?: string;
  reviewedBy?: string;
  reviewReason?: string;
  verifier?: string;
}
export interface Evaluation {
  result: "Conform" | "Not Conform" | "Blocked";
  blockers: string[];
  failures: string[];
}
export interface DocumentCheck {
  name: string;
  result: "Pending" | "Verified" | "Failed";
  by?: string;
  at?: string;
  remarks?: string;
}
export interface Lot {
  id: string;
  rawRegisterId?: string;
  analysisNumber?: string;
  grn: string;
  line: string;
  po: string;
  deliveryOrder: string;
  code: string;
  name: string;
  category: Category;
  packagingType: string;
  supplier: string;
  batch: string;
  quantity: number;
  uom: string;
  manufactured: string;
  expires: string;
  received: string;
  plant: Plant;
  coa: boolean;
  sds: boolean;
  priority: "Normal" | "High" | "Urgent";
  assigned: string;
  status: Status;
  conformity?: "Conform" | "Not Conform";
  disposition?: string;
  documents: DocumentCheck[];
  attempts: Attempt[];
  createdAt: string;
  approvedBy?: string;
  approvedAt?: string;
  acceptedQuantity?: number;
  stickerAppliedAt?: string;
  stickerAppliedBy?: string;
  sap?: { by: string; at: string; reference: string; evidence: string };
  warehouse?: { by: string; at: string; reference: string };
}
export interface Sticker {
  id: string;
  reference: string;
  lotId: string;
  unit: string;
  issuedBy: string;
  issuedAt: string;
  voidedAt?: string;
  voidReason?: string;
  replaces?: string;
  prints: { at: string; by: string; reason: string }[];
}
export interface Ncr {
  id: string;
  reference: string;
  lotId: string;
  attemptId: string;
  classification: "Critical" | "Major" | "Minor";
  description: string;
  affected: number;
  assigned: string;
  status: "Open" | "In progress" | "Closed";
  action: string;
  disposition: string;
  createdAt: string;
  closedAt?: string;
  closedBy?: string;
}
export interface Attachment {
  id: string;
  lotId: string;
  name: string;
  type: string;
  size: number;
  path: string;
  by: string;
  at: string;
}
export interface Audit {
  id: string;
  lotId?: string;
  actor: string;
  actorId: string;
  role: Role;
  at: string;
  action: string;
  reason: string;
  before: unknown;
  after: unknown;
}
export interface ImportBatch {
  id: string;
  name: string;
  by: string;
  at: string;
  imported: number;
  duplicates: number;
  invalid: number;
}
export interface State {
  version: number;
  lots: Lot[];
  specs: Specification[];
  plans: AqlPlan[];
  stickers: Sticker[];
  ncrs: Ncr[];
  attachments: Attachment[];
  audit: Audit[];
  imports: ImportBatch[];
  settings: {
    overdueDays: number;
    stickerWidth: number;
    stickerHeight: number;
  };
}
export interface Command {
  type: string;
  id?: string;
  data?: Record<string, unknown>;
}
export const roles: Role[] = [
  "QA Manager",
  "QA Inspector",
  "Laboratory",
  "Warehouse",
  "Plant Manager",
  "Administrator",
  "Incoming Materials",
];
export const statuses: Status[] = [
  "Document verification",
  "Pending testing",
  "Testing in progress",
  "Awaiting review",
  "Approved",
  "Re-sampling",
  "Quarantined",
  "Rejected",
];
export const packagingTypes = [
  "Bottle",
  "Jar",
  "Cap",
  "Pump",
  "Self-adhesive label",
  "Sleeve label",
  "Carton",
  "Insert",
  "Leaflet",
  "Pouch",
  "Spout pouch",
  "Polybag",
  "Shrink bag",
  "Tube",
  "Scoop",
  "Promotional packaging",
  "Other",
];
export const defectCategories = [
  "Packaging condition",
  "Visual appearance",
  "Surface defects",
  "Printing and artwork",
  "Packaging construction",
  "Other",
];
export const demoActors: Actor[] = roles.map((role, i) => ({
  id: `demo-${i}`,
  name: [
    "QA Manager (demo)",
    "QA Inspector (demo)",
    "Lab Analyst (demo)",
    "Warehouse Officer (demo)",
    "Plant Manager (demo)",
    "System Administrator (demo)",
    "Raw Materials (demo)",
  ][i],
  role,
  plants: ["Plant A", "Plant C"],
}));
export const emptyState = (): State => ({
  version: 0,
  lots: [],
  specs: [],
  plans: [],
  stickers: [],
  ncrs: [],
  attachments: [],
  audit: [],
  imports: [],
  settings: { overdueDays: 3, stickerWidth: 100, stickerHeight: 70 },
});
