# Finished Goods approval tracking

Open **Finished Goods → Approval tracking list** in the live Vercel application. The module follows the supplied 2026 tracking workbook's columns B–T. The original historical entries are kept in private database tables; the public template contains only blank monthly layouts and headers.

## Named access

| People | Department | Editable columns |
| --- | --- | --- |
| Sabrina, Dee | QA | B–K: batch details and testing |
| KJ | QA | B–Q: batch details, testing, approval checks and QA release |
| Rapidah, Fatimah | QA | L–O: approval checks |
| Aireen, Masitah | QA | L–Q: approval checks and QA release |
| Ira, Renuka, Dines | Warehouse | R–T: warehouse status, delivery date and DO number |

Sign-in addresses follow the user-approved `name@pc.my` convention, using lowercase names. New staff profiles use the `Finished Goods` role without incoming-material plant grants. Existing profiles are preserved if an account is already provisioned. Access is bound to the authenticated user UUID in `fg_staff`; names or editable Auth metadata cannot grant permissions. Inactive protected profiles or staff records cannot edit.

The Administrator can import history, provision the listed staff accounts, and prepare private password-setup links from **Staff access → Prepare sign-in**. This does not send email. The account owner chooses their own password. Administrator access alone does not confer Finished Goods approval authority.

All authorized tracking users can view the shared list. Edits are restricted to assigned sections. `Approved By` is recorded automatically from the releasing account. Existing imported entries such as `QA` are retained as historical source values. QA release must be reopened before changing released batch details or checks. Warehouse dispatch (`D`) requires QA release; `ND` and `P` remain separate warehouse states. No live SAP transaction is performed.

## Months, import and download

- The approval list keeps the month picker and displays the latest **Testing Date** first, with undated/unreadable dates last. Equal dates use stable descending month/sequence ordering. Fifty records remain on each page; the entire authorized scope is read and sorted before pagination so the latest rows appear on page 1.
- **Testing date from / Testing date to → Search dates** searches both endpoints inclusively across all monthly lists, and combines with the batch/product search. Invalid ranges are rejected. Clear dates or choose a month to return to the monthly view. Original typed dates, Excel serials, ISO dates and day-first date text are supported without modifying stored cells. A row found in another month opens and saves against its own month. Original-layout monthly Excel downloads retain their existing month range and row order.
- All-month reads load up to four monthly lists concurrently. Date and text changes filter the complete loaded scope without additional requests until the scope is changed or refreshed. Validation: 58 automated tests passed, including full pagination, date parsing, inclusive cross-month ranges and unchanged source data. Live checks under KJ confirmed latest dates on page 1, older dates on page 2, both range endpoints, and Clear dates resetting the monthly view to page 1. No tracking records were changed by verification.
- Select any month or use the previous/next controls. The first new batch creates its month. Years can continue beyond the source workbook; records are not copied from a previous month.
- **Download Excel** accepts an inclusive From month / To month range, up to 120 months per download. Each month becomes its own worksheet. Empty months are included as blank lists; ranges crossing years use year-qualified tab names.
- Historical months use their original header positions and layouts. New months use the latest workbook layout, including the blue and purple ownership bands. Columns, merges, widths, body styles, typed dates and duplicate batch rows are preserved. Printing fits the sheet width with repeating headers.
- Import detects monthly tab names and the original Batch No, Product, release and warehouse headers. Confirm the workbook year before importing. Formula cells are imported as their saved results rather than executable formulas.
- Import chunks are atomic and identified by the file's SHA-256 and source row. Retry the same file to resume without duplicates. Another file cannot overwrite an occupied month. A month being imported is locked against new manual entries until its expected source count is complete.
- Historical numeric batch identifiers remain numeric. An existing blank batch cell is preserved during unrelated permitted edits; new or explicitly changed identifiers must be populated. This compatibility rule is enforced by `20261216130753_fg_preserve_legacy_batch_identifiers.sql` as well as the command backend.
- Downloads reject a concurrent tracking change between pages rather than silently mixing revisions. Refresh and retry the download if this happens.

## Database and backend

Migration `20261216122526_finished_goods_tracking.sql` adds `fg_staff`, `fg_months`, `fg_tracking_rows` and `fg_tracking_audit`. All use RLS and deny direct anonymous/authenticated table access. Only the authenticated `pqms` Edge API exposes the module. Write/import RPCs are service-only, validate protected identities, and enforce section boundaries and expected row versions. Change history is append-only.

Finished Goods rows are paginated separately from the incoming-material aggregate. The base workspace response for FG-only accounts contains no incoming lots, specifications or audit details. Rebuild shared Edge sources with `node scripts/prepare-edge.mjs` before deploying backend changes.

The source migration was applied through the signed-in Dashboard SQL editor after confirming no conflicting tracking tables existed. Reconcile this applied version with CLI migration history before a future database push from an administrative CLI connection. See [DEPLOYMENT.md](DEPLOYMENT.md).

Validation covers the named access boundaries, rejected cross-section requests, account-derived approvers, release order, stale edits, private data access, duplicate-preserving Excel round-trips and year-spanning month ranges. The full supplied workbook was round-tripped and reconciled without placing its records in the source repository.
