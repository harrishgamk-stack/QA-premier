# Premier Quality Management System

The workspace opens in a navy dark theme with teal accents. Use the moon/sun theme toggle in the top bar to switch to light mode; the selection is remembered in the current browser.

Phase 1 application for Premier Centre Group, Plant A and Plant C. Built with Next.js App Router, TypeScript, Tailwind, accessible Radix/shadcn-style UI controls, Recharts and a Supabase production adapter.

## Open the application

The [live application](https://qa-premier-centre-group.vercel.app) uses Supabase sign-in. Deployment details are recorded in [DELIVERY.md](docs/DELIVERY.md). A fresh source checkout defaults to **demonstration mode** unless configured for live mode. Demo records are synthetic, persist in the current browser, and do not synchronize to other users. Use only sample files in demo mode.

For local development on Windows or Linux with Node 24:

```sh
npm ci
npm run dev
```

Open `http://127.0.0.1:3100`. Use the demo role selector to test Warehouse, QA Inspector, QA Manager, Laboratory, Plant Manager and Administrator permissions. This selector is absent in live mode.

## Included workflows

- Dashboard and RM/PM queues with plant, category, status, personnel and search filters.
- Manual GRN-line/batch registration; XLSX/CSV mapping, validation, duplicate detection and import history.
- Mandatory document verification; discrepancies quarantine the lot and open an NCR.
- Configurable versioned specifications; Draft -> Pending review -> Approved -> Superseded.
- Lightweight sampling handoff; laboratory, attribute G30, variable G32 and functional G28 forms.
- Automatic drafts, equipment records, text conformity, individual measurement calculations and OOS detection.
- Missing AQL references block attribute acceptance. No ISO sample-size or Ac/Re values are fabricated.
- Explicit QA review; exceptional verification by another QA account; manager-authorized linked re-sampling preserves previous results.
- Controlled sticker issuance, preview, QR, PDF printing, reprint reasons, void history and replacement linkage.
- Separate sticker-application acknowledgment, manual SAP release confirmation and warehouse release.
- NCR containment, corrective notes, manager-authorized closure and material traceability.
- Excel/CSV exports, digital form PDF working copies and analytics derived from workspace records.
- Finished Goods approval tracking with the original nineteen columns, named QA/warehouse edit boundaries, monthly continuation and inclusive month-range Excel downloads.
- Administrator workbook import with source hashes, safe retries, preserved duplicate batches, and private staff password-setup links.
- Deployed Supabase Auth, private storage, normalized Postgres migrations, Edge command validation and audit infrastructure.

The source mapping, architecture, state machine, role matrix and implementation plan are in [BUILD-PLAN.md](docs/BUILD-PLAN.md). Finished Goods tracking and staff access are documented in [FINISHED-GOODS.md](docs/FINISHED-GOODS.md). IPQC, COA and broader outgoing QA modules remain future work. AI is disabled; there are no external AI requests. There is no live SAP connector.

## Live Supabase connection

The Vercel deployment now uses the dedicated `lxyngexmbfxtkgiutuzd` Supabase project. Its schema, authenticated Edge API and private evidence bucket are deployed. The initial Administrator has access to both plants; quality approval authority must be assigned separately. No synthetic business records were copied into the live database. The private ChatGPT Site remains a demonstration environment. Current deployment details and remaining QA acceptance work are in [DELIVERY.md](docs/DELIVERY.md).

The live frontend never trusts a role supplied by a browser. An Edge Function verifies the session against Supabase Auth, reads protected profiles and plant grants, validates commands using the shared engine, and writes normalized entities and audit records in one PostgreSQL transaction. Direct anonymous and authenticated access to controlled tables and the commit RPC is denied. All exposed tables have RLS enabled. The service key exists only in the Edge environment.

## Validation

```sh
npm test
npm run db:check
npm run typecheck
npm run build
npm audit
```

`db:check` applies the migration to isolated PostgreSQL via PGlite with minimal Supabase auth/storage stubs. It verifies syntax, transactions, normalized projections, RLS grants, concurrency, append-only auditing and plant storage policies. This is not a substitute for deploying to a Supabase staging project and testing Auth, Edge Functions, Storage and multi-user sessions together.

## Limitations requiring QA approval

Obtain the full RM procedure G17, full NCR procedure G11, actual controlled material specifications, approved ISO sampling references, risk assessments and exceptions, official sticker formats, SLA, personnel grants, archival process and official PDF layout approval. Digital PDF forms reproduce the field structure and individual sample tables; they are labeled working copies pending company approval. The source scan jumps from 7.7 to 7.9; no missing release text is invented.

Production mode uses a serialized aggregate revision plus normalized projections for a small-team foundation. Before high-volume rollout, benchmark the write transaction and migrate the repository to per-lot commands/pagination. Historical snapshots and audit records must remain intact. A three-year minimum is enforced operationally by omitting deletion paths; a formal archival job must be approved before any controlled record removal.

Dependency versions are pinned. Transitive overrides resolve published advisories in ExcelJS's Node-side dependencies; workbook import/export is covered by validation. `package-lock.json` must remain committed.
