# Production and staging deployment

Current status: Vercel is live against the dedicated QA project. The separate private Site remains a demo.

The current Vercel system is linked in [DELIVERY.md](DELIVERY.md). `vercel.json` uses the Next.js adapter with its default output directory; the adapter handles `output: 'export'`. `.vercelignore` excludes local environments, reference artifacts, backend deployment files and test data from frontend uploads. The local `.vercel/` account/project link is ignored by Git.

## 1. Prepare a dedicated Supabase staging project

The dedicated project `lxyngexmbfxtkgiutuzd` was provisioned on 16 December 2026. Both repository migrations have already been applied there through the signed-in Dashboard SQL editor, after confirming the application schemas were empty. The connected MCP accounts and CLI account belong to other projects. Before a future CLI database push, connect the owning account and reconcile these two applied versions with the CLI migration history using its documented repair command. Do not reapply the initial creation script to this project.

For another environment, review its schema before applying migrations. Do not apply this setup to an unrelated existing project.

Install dependencies with `npm ci`. Discover current CLI commands before use:

```sh
npx supabase --help
npx supabase link --help
npx supabase db --help
npx supabase functions --help
npx supabase secrets --help
```

Sign in with an authorized Supabase administrator, link the dedicated staging project, review the migration, and apply it using the CLI's documented migration/database push command. Do not put account passwords or service keys in commands committed to the repository.

Migration: `supabase/migrations/20261209073629_pqms_phase_one.sql`. It includes 35+ normalized tables, primary/foreign keys, duplicate receipt constraints, inspection/specification versions, private evidence storage policies, immutable audit records, a single versioned repository state and a service-only commit RPC.

## 2. Prepare and deploy the command backend

```sh
node scripts/prepare-edge.mjs
```

This copies the canonical domain engine and model into `_shared` with Deno-compatible import extensions. Commit the generated files after running the tests. Deploy `supabase/functions/pqms` with JWT verification enabled. Check the current CLI help for the deployment command and flags. The Edge Function additionally calls `auth.getUser` and validates active company profiles and plant grants; a valid token without a provisioned profile is denied.

The function defaults to the two published PQMS origins. Override `PQMS_ALLOWED_ORIGINS` with exact origins separated by commas, without trailing slashes; local staging requires an explicit `http://127.0.0.1:3100` entry. Supabase injects `SUPABASE_URL` and the server-only `SUPABASE_SECRET_KEYS` dictionary into the Edge runtime. The function selects its default secret, with a legacy `SUPABASE_SERVICE_ROLE_KEY` fallback. No copied secret needs to be persisted in source or Vercel. Never create any public service/secret environment variable. See [Supabase runtime variables](https://supabase.com/docs/guides/functions/secrets).

## 3. Provision users and access

Create staff through the Supabase Auth administration interface. Use an authorized database administration connection to provision protected profiles. Substitute real Auth user UUIDs; never use the demo account IDs.

```sql
insert into public.profiles(id,display_name,role_id)
values ('11111111-1111-4111-8111-111111111111','Authorized staff member','QA Inspector');

insert into public.user_plant_access(user_id,plant_id)
values ('11111111-1111-4111-8111-111111111111','A');

-- Optional per-account restriction; it cannot elevate the underlying role.
insert into public.user_permissions(user_id,permission,allowed)
values ('11111111-1111-4111-8111-111111111111','issue-stickers',false);
```

Supported role identifiers: `QA Manager`, `QA Inspector`, `Laboratory`, `Warehouse`, `Plant Manager`, `Administrator`. Map Assistant QA Manager to QA Manager and QA Executive to QA Inspector when approved by management. The Administrator role does not inherit quality approval authority. Plant IDs are `A` and `C`. No profile or grant can be self-modified through the frontend. Password recovery is administered in Supabase; disable open sign-up unless the company approves an onboarding process. Set a company-appropriate session expiry and revoke sessions when removing access, then set `profiles.active=false`.

Role and plant changes are read on every backend operation. Plant-based storage permissions are checked on every file access. No confidential results are in QR codes; trace links require the application's authorized session and show only material identification and release status.

## 4. Build the live frontend

For initial password setup, use the server-only Auth admin API to generate a recovery link for an already provisioned user. This does not send email. Deliver `https://qa-premier-centre-group.vercel.app/?account=setup#pqms_setup=HASHED_TOKEN` privately using the returned `properties.hashed_token`. Never commit the link or token. The app removes the fragment, verifies it with Supabase, and lets the account owner enter a password of at least 12 characters. Used or expired links keep the form disabled. Standard `PASSWORD_RECOVERY` sessions also open the password form. Generate a fresh link if necessary; never ask for passwords in chat.

Copy `.env.example` to a private `.env.local` and set:

```text
NEXT_PUBLIC_PQMS_MODE=live
NEXT_PUBLIC_SUPABASE_URL=https://your-project.supabase.co
NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=your-publishable-key
```

Run typechecks, tests and `npm run build`. In live mode there is no role simulator and no automatic synthetic seeding. A connection or sign-in error never falls back to the demo database. Provision approved specifications and AQL values before registering test lots.

The current build is a static Next export in `out/`, with Supabase providing authentication, business-command processing and storage. Host `out/` with HTTPS and an `index.html` entry. The Sites manifest is specific to this demo's project ID; remove that identity when reusing the source on another hosting project. Set security headers at the hosting layer: nosniff, same-origin framing, strict transport and an allowlisted CSP covering the chosen Supabase origin. On Linux, use Nginx or another HTTPS static server to serve `out/`; build with Node 24 in CI. There is no need to store company credentials on the static host.

## 5. Staging acceptance checklist

- Inspect Supabase security/performance advisors and resolve relevant findings. RLS with no authenticated policies on controlled tables is intentional: the authenticated Edge API is the only repository access path.
- Verify an unprovisioned Auth account cannot read or mutate data.
- Verify plant-A-only users cannot read Plant C data or upload/download Plant C files.
- Verify laboratory users can enter only assigned inspections; warehouse/management responses exclude raw test readings and audit value snapshots.
- Attempt direct REST table writes and the commit RPC with the publishable key; both must fail.
- Run complete RM and PM flows, including document discrepancy, missing AQL, OOS, exceptional verification, re-sampling and release order.
- Test concurrent updates from two users; stale commands must fail without partial writes.
- Verify PDF/PNG/JPEG signature checking, MIME type and size, private signed downloads, and rejected unsupported uploads. Quarantine and malware-scan uploads in the infrastructure before broader company rollout if required by company policy.
- Review working-copy PDFs against company-controlled forms; approve layouts, sticker dimensions and print output on actual printers.
- Confirm import/export, QR session requirements and Malaysia timezone display.

## 6. Backup, retention and recovery

Enable the chosen Supabase backup/PITR plan or a scheduled encrypted database dump under company policy. Back up `qa-documents` objects separately; database backups alone do not include their bytes. Restrict backup access and test restoration into a separate project. Confirm restored receipt counts, pinned versions, attempts, sticker histories and audit continuity.

Retain the packaging forms and risk assessments for at least three years per SOP. The application offers no permanent-delete endpoint or update/delete grant for audit logs. Define a documented approval/hold/archive process before implementing record purging. Do not delete quarantine/rejection history when opening a re-sampling attempt.

Track Edge errors and transaction conflict rates. The foundation uses one optimistic workspace revision, intentionally favoring atomic correctness. Large deployments should replace the aggregate repository with per-lot transactions and paginated report queries while retaining the same domain commands, reference provenance, approval gates and immutable records.
