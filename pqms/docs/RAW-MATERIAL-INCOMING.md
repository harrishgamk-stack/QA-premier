# Raw Material Incoming Register

## Incoming-only scope and supplier approval (21 December 2026)

Farez now has the dedicated **Incoming Materials** role, Plant A/C access and the explicit `rm-add-masters`, `rm-set-number` and `rm-approve-suppliers` grants. This replaces his earlier QA Inspector assignment. His workspace opens directly to Incoming materials and contains the register, review/corrections, masters, exports and delegated numbering controls. Other module navigation and API routes are blocked, including direct requests with stale optional FG/COA/User Access grants. General quality state and legacy private evidence are withheld. Self-service password changes remain available.

An authorized operator can explicitly select **Approved** while adding a new supplier, or use **Approve supplier** on an active Pending supplier with an approval reference/reason. Approval is version checked and records the authenticated operator, old/new status and reference. It does not approve an incoming material's COA, inspection or release. Rejected/inactive suppliers cannot be overridden through this approval action. Creation permission alone does not confer approval; the separate approval grant is required.

**Material Master → Link supplier** lets delegated incoming staff add an approved active supplier as an alternative to an existing active material, with a reason and current version. It preserves the default supplier and earlier intake snapshots. A newly approved supplier can then be selected for a delivery immediately. Existing master details remain editable only by QA Managers/Administrators.

The scope and approval migration is `20261221003547_incoming_materials_scope_and_supplier_approval.sql`. Supplier approval/linking and role boundaries are checked in PostgreSQL, the verified Edge gateway and shared domain logic. New incoming inspection handoffs create pending tasks for the QA team without exposing laboratory or release modules to the incoming-only operator.

Implementation branch: `codex/raw-material-register`. Production deployment and account creation were explicitly authorized by the owner after the initial local implementation. The owner also confirmed separate monthly numbering and approval of the suppliers in the November source workbook.

## November source and monthly numbering

The private November workbook contains 249 entries, ending at R611249, with 122 distinct materials and 53 suppliers after exact case/whitespace normalization. These masters and deliveries are imported into the dedicated Supabase project, with source file hash, row numbers and import audit. Generated `HIST-M…` / `HIST-S…` identifiers are internal master codes, not SAP codes. Each material's most recently observed supplier is its default; all source-observed alternatives remain selectable. A default plant or kg conversion is supplied only when unambiguous across that material's deliveries. Variable conversions require the actual pack entry or manual kg.

The configured monthly prefix is `R{Y}{MM}`, minimum sequence width 3 and starting sequence 1. `{Y}` is the last year digit; `{YYYY}` is available for a full-year format. December 2026 begins R612001; January 2027 begins R701001. The received date selects the numbering month. November entries continue after R611249 when backdated deliveries are added. The permanent global ledger always prevents reuse, including if a short year prefix recurs in a later decade. Editing an existing entry never renumbers it.

Literal Plant A/C codes map directly to the existing security plants. GMP/LD remain supported legacy codes with no assumed mapping. November's AP values are retained under STA; no business meaning is inferred.

Pack expressions such as `25 X 20KG`, `20,000KG` and `50GM` are calculated by the client and validated again in PostgreSQL. Historical recorded weights are preserved even when they disagree with the expression. The source contains seven weight discrepancies, two missing quantities, one missing D/O and six malformed expiry dates, affecting 16 entries. Details/import previews flag these. Invalid expiry text remains in source history and export until corrected; no date is guessed. Missing delivery details must be corrected before creating an inspection. Grouped dates are carried down only within a delivery block. Historical COA/sign values never create current verification or material approval.

The owner explicitly approved all 53 source suppliers for new deliveries; this authorization is audited separately from the historical COA values. Farez has the QA Inspector role, Plant A/C grants and no User Access delegation. Account credentials are not stored in this repository.

## Review list and delegated number setting

**Needs review** lists all accessible entries with missing quantity/D/O, invalid source expiry awaiting correction, or a disagreement between the current pack expression and recorded kg. **Review / correct** opens the existing version-checked editor. Verify the source documents, enter confirmed values and a correction reason, then save. Resolved records leave the list automatically; source provenance and previous values remain in the audit. Voided entries are excluded. The list initially contains 16 November entries and is computed from current data, not a hardcoded source list.

**Set analysis number** is available to Administrators and explicitly delegated active QA accounts. The owner authorized Farez; his protected `user_permissions` grant is `rm-set-number=true`. This does not confer master management, system configuration or User Access privileges. The grant is provisioned separately and audited in User Access history; it is never inferred from user-editable Auth metadata.

Choose the received date/month, enter the complete next number, provide a reference/reason and click **Set**. For example, R612050 makes the next successful December save use R612050, then R612051. Other months retain their own counters. Setting consumes no number and never renumbers prior entries. PostgreSQL rechecks delegation, active QA role, record-operation restrictions, configuration version, format and the permanent ledger under the same configuration lock used by delivery saves. Used/voided numbers and any number below the highest reservation are rejected. The monthly override is an allocation floor; permanent reservations still determine the next number after each save. The mutation is audited.

Migration `20261218075807_rm_review_and_number_setting.sql` adds monthly override data and the protected setting RPCs without changing company delivery values. Validation covers denied/revoked delegation, stale and null versions, malformed or reserved numbers, setting without consuming a number, subsequent sequential saves, month isolation and removal of resolved review flags.

## Operator workflow

Open **Incoming materials → Raw material incoming register**. The adjacent **Inspection receipts** view retains the previous receiving and inspection list. Existing raw/packaging inspections, laboratory work, approvals, Finished Goods, COA certificates and user access remain available.

Choose a material by code/name. Its default supplier, business plant, unit and confirmed kg-per-unit factor populate the form. Another authorized approved supplier can be selected for this delivery without altering the master default. If no kg factor exists, QTY/KG is optional manual input; a blank is retained as unknown rather than fabricated as zero. Date defaults to the current Malaysia date. STA remains an uninterpreted manual field.

**Save Record** allocates an analysis number in the database transaction. **Save & Add Next** retains material, supplier and plant selections while clearing delivery references, lot, quantity, kg, expiry, remarks, STA and COA checks. No number is allocated by opening or cancelling the form. The sign identifies the authenticated QA operator who registered the entry, not a material-release decision.

An entry can **Start Incoming QA inspection** using its actual GRN and material line; optional PO, manufacturing date and SDS information can be supplied. Material, supplier, lot and quantity come from the saved intake snapshot. Creation/linking is atomic with the existing `pqms_commit` workflow. All seven document checks start Pending and existing specification, laboratory, disposition, sticker and release gates remain intact. Register status follows the linked inspection; there is no separate material-approval shortcut. A register entry without an inspection remains pending (or on hold when QA explicitly records an unacceptable COA).

The register keeps its intake snapshots. Inspection-linked delivery fields are protected from divergent edits here; authorized reasoned corrections to Remarks/STA remain available. Existing receipt corrections and laboratory decisions continue in the established inspection workflow and its audit. Critical finalized inspection data are not unlocked by this feature. The authenticated Sign and historical source sign are shown separately in record details/audit. Historical COA and Sign text is preserved as source data, and does not create a current verification or approval.

## Masters and configuration

The owner separately authorized Farez to add missing materials and suppliers. His protected `rm-add-masters` grant enables **Add material** and **Add supplier**. These are create-only rights; editing existing masters, bulk imports and supplier approval remain with QA Managers/Administrators. New suppliers start Pending. Delegated creation rejects existing normalized names and duplicate codes, respects active-account/settings/plant restrictions and records the real operator in the master audit. The grant is stored in protected permissions, never Auth user metadata. Migration `20261218082514_rm_delegate_master_creation.sql` implements these checks.

Administrator and QA Manager accounts manage **Material Master** and **Supplier Master**. Suppliers have codes, names, optional contacts, approval status and active state. Materials have codes, names, one default supplier, alternative authorized suppliers, optional A/C/GMP/LD default, unit, optional kg conversion and active state. Codes are unique after trimming/case normalization. Master edits use expected versions, reasons and immutable audit history. No hard-delete operation is exposed. Earlier record names, suppliers and conversion factors remain snapshots when defaults change.

Only Administrator configures **Numbering & plants**. Before real entry:

1. Obtain the latest assigned analysis number from the actual register; the initial blank template alone cannot establish numbering.
2. Choose continuous or monthly mode explicitly, then enter the prefix/suffix, minimum digits and starting numeric value. The preview reserves nothing. Continuous counters cannot move backwards. Monthly allocation locks the configuration, finds all reserved numbers matching that month's resolved prefix and allocates after the maximum or configured floor. Existing and voided numbers remain reserved; digit overflow expands rather than truncates.
3. Plant A/C map directly. Explicitly map GMP/LD only if those legacy codes are used. Mapping changes affect future entries; existing records retain their original security plant.
4. Add/import real suppliers and materials, review supplier approvals, confirm units and factors, and assign QA staff their existing Incoming QA roles and plant grants in User access. No existing staff account is automatically promoted or given broader access.

## Workbook handling

The provided reference has fourteen logical fields, including EXP: DATE, ANALYSIS NO., RAW MATERIAL, D/O NUMBER, QUANTITY, QTY/KG, LOT NUMBER, SUPPLIER, COA, REMARKS, STA, PLANT, SIGN, EXP. Their original merged positions are used, and Prepare By / Received By / Date sections remain in the footer. Source template-only COA/STA/plant/name values are physically cleared from the public blank. The source file is not modified or committed. Its unused blank Sheet2 contains an invalid print-area reference; this invalid reference is omitted only in the derived public blank to allow reliable round trips. All 1,812 register merges are retained.

The runtime exporter preserves the reference's title, columns, fonts, merges, footer and print setup. Populated body/footer cells wrap and grow to make longer digital statuses/names readable rather than shrinking the source font. Excel's maximum row height still applies to unusually long notes; their complete values remain stored in cells. More than 225 deliveries create further register sheets with the same layout and footer; no deliveries are silently dropped. Original ancillary blank sheets are retained. Dates and quantities stay typed; identifiers stay text. Filtered exports read every page and reject intervening register edits.

Register imports read cached formula results without executing formulas. Merged headers, blank rows and the supplied template's constant-only rows are handled. Preview identifies missing/ambiguous material and supplier mappings, invalid dates/quantities, duplicate analysis numbers within the file, and numbers already reserved in the database. Unknown names must be mapped to masters rather than guessed. Historical analysis numbers and source COA/sign values are preserved. Historical kg values are retained without applying today's conversion factor. Imports are atomic per batch of at most 200 rows, with file hash, source row, counts and authenticated operator history. Existing analysis numbers are skipped, never overwritten. If a later batch fails, earlier confirmed batches remain and the error is shown; register-import retries skip already reserved numbers.

Bulk masters use row-one headers:

- Suppliers: `Supplier Code`, `Supplier Name`, optional `Contact`. Imported suppliers start Pending; an authorized QA administrator must explicitly approve them.
- Materials: `Material Code`, `Material Name`, `Default Supplier Code`, optional comma/semicolon-separated `Alternative Supplier Codes`, optional `Default Plant` (A/C/GMP/LD), `Unit`, optional `KG Factor`. Import suppliers first. Existing codes are flagged for deliberate edits in the master screens.

Batch printing uses selected register snapshots, escapes all content and includes the Prepare By / Received By / Date sections. Printing an intake register does not confer QA approval. Physical printer output is left to the operator's print dialog.

The bundled Artifact Tool failed to initialize because `@oai/walnut/wasm/dotnet.js` is absent. Template sanitization and application exports therefore use the existing ExcelJS dependency. Structural/read-back validation covers headers, typed values, merged cells, footer sections, page overflow and original-source exclusion. No paid extraction or AI service is used.

## Database and access

Migration: `supabase/migrations/20261218010000_raw_material_incoming.sql`, applied transactionally to the dedicated production project through its authenticated SQL editor. Existing deployments used manual SQL and have no Supabase CLI migration-history table.

The existing profiles, roles, plant grants, operation restrictions, inspection tables and workflow transaction are reused. Nine RM tables hold normalized masters/links, plant mapping and number configuration, register snapshots, a permanent number ledger, audit and import history. Legacy `materials` are specification/supplier identities, so they are not repurposed as the new one-material/multiple-supplier master. Inspection creation still projects into those existing normalized QA tables through `pqms_commit`.

All new tables enable RLS and deny direct anonymous/authenticated access. Functions are service-only; the authenticated Edge gateway supplies the verified actor. Database functions recheck active account, role, plant grants and applicable existing register/import/correction/settings restrictions. Reads, aggregates and exports enforce plant scope. FG-only and COA-only roles gain no Incoming QA access. No service credentials are added to frontend code.

The central numbering row is locked before allocation and duplicate-delivery checks. Master writes use the same lock order to avoid conflicting conversion updates during allocation. Record creation, number reservation, counter advance and audit are one transaction. Failed saves/import batches roll back all their writes. Permanent ledger entries prevent reuse after a void. Similar delivery/lot entries are flagged, and legitimate repeated deliveries can proceed with an explicit justification. Corrections require current versions and reasons. Audit, ledger and import-history rows are append-only.

## Validation and limitations

Automated coverage includes existing-module regressions plus material defaults, supplier alternatives, kg conversion/snapshots, fresh consecutive entry, explicit COA verification, plant mapping/access, source-template exclusion, master previews, typed original-layout exports and page overflow. The PostgreSQL/PGlite harness applies every migration and exercises protected reads/RPCs, two QA identities, queued overlapping saves, failed-save rollback, void reservation, counter floors, repeated-delivery justification, imported-number advancement, import rollback/retry, source provenance, stale edits, immutable history and atomic pending inspection linkage. PGlite queues work in one embedded database; hosted multi-session load testing remains a deployment-stage check, not a claimed production test.

Local UI verification used clearly synthetic records: blank setup defaults, confirmed test configuration, supplier/material creation, automatic factor calculation, sequential saves, Save & Add Next field clearing, original-template import preview, all checks pending after inspection handoff, and an actual Excel download/read-back. Additional tests exercise monthly concurrency, year rollover, backdating, source pack expressions, grouped dates, incomplete records and malformed expiry preservation. The complete private source also passed a PostgreSQL preflight, followed by a hosted 249/249 comparison of dates, quantities and kg. No fabricated delivery was saved to production to consume December's first number.

## Deployment procedure

The original implementation request required explicit production approval. The owner subsequently supplied it with “deploy it”; the numbering and supplier choices above were also confirmed explicitly.

1. Back up the dedicated Supabase project and confirm the target is the existing PQMS project, not another connected account's project.
2. Apply the new migration after the six existing migrations. Existing tables/data are not dropped. Confirm RLS on all 52 app tables and service-only RM function grants.
3. Run `node scripts/prepare-edge.mjs`, bundle/deploy the existing `pqms` Edge function including `rm.ts`, and retain its allowed-origin/auth settings. Never place service credentials in the frontend. The generic command endpoint deliberately rejects the register-specific inspection command; only its protected RM handoff can invoke it.
4. Build/deploy this branch's frontend to the existing Vercel project after backend readiness. Preserve existing public environment settings, domains and module access.
5. An Administrator enters the confirmed numbering mode/format and any needed legacy plant mappings, reviews source-derived masters, and assigns authorized QA access. The schema migration itself contains no company records or supplier approvals; those are separate audited imports and configuration writes.
6. Run authorized hosted smoke/concurrency checks. Test receiving, field defaults, number uniqueness, repeated deliveries, inspection handoff and a sample export using identified test data. Verify existing FG/COA/reset-password workflows remain operational.

Operational rollback: roll back frontend and Edge deployments to the preceding version while leaving the additive tables and reserved-number ledger intact. Do not reverse the migration or delete/rewind numbers once real entries exist.
