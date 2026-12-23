# PQMS delivery

23 December 2026: Reason for change now offers two checkboxes: **Micro result changed** and **Others**. At least one must be selected when updating a batch. The micro option supplies its audit reason automatically; selecting Others reveals a required written reason. Both may be selected, and only selected reasons are included in the existing audit text. This frontend-only update uses the existing backend reason validation and needs no database or Edge Function change. Vercel deployment `dpl_FyeiSrpBubTDUJ61FGyeeSDstzWb` passed the production build and TypeScript checks. Local demonstration browser checks verified missing-selection rejection, micro-only saving without text, Others rejecting blank text, successful written-reason saving, and both audit entries. No production record was changed during verification.

22 December 2026 (product-specific results update): Deployed and promoted `dpl_FBWM9WCX9m7rYQteB3yMyRk5Dr7t` to the main Vercel URL. The owner's supplied product groups now select Celsis, Total Plate Count, Rapid Test or Total Viable Count (IFF). Only that result is editable by default; new other results remain `-`. A small **Edit others too** checkbox enables additional results only within the user's existing testing permissions. This supersedes the global Celsis-dependent lock described in the earlier deployment below: IFF, plate count and rapid tests work independently while Celsis is `-`. Existing saved results are preserved, and pending other-result changes require the checkbox or must be reverted. The combined Batch details & testing layout, right-side results, Mixing Date / Time under Approval checks, Micro Completion Date below Testing Date, and remembered-product keyboard controls remain intact. See [FG-RESULT-ROUTING.md](FG-RESULT-ROUTING.md) for the complete product assignment list.

Migration `20261222073115_fg_product_results_and_override.sql` was applied through the owning Supabase SQL editor, and the bundled `pqms` Edge Function was deployed through its Code editor before promotion. Reconcile both Dashboard-applied migrations with CLI history before a future database push. Verification preserved all 12,368 batches and 491 audit entries. All 101 tests, isolated PostgreSQL checks, TypeScript and the Vercel production build passed. Local browser verification confirmed each test group, the role-bound checkbox and the requested desktop field placement without saving a batch. The fresh production verification tab required sign-in, so post-deployment UI checks used the local demonstration copy; authenticated live UI verification remains outstanding. The user's existing live draft was preserved.

22 December 2026: The owner-requested approval tracking style is deployed as `dpl_4TpJmtbfoYhfskRXbhobJVbuatHG`, promoted to the main Vercel URL. Results are inside the shared **Batch details & testing** section on the right, with Micro Completion Date directly below Testing Date on the left. Mixing Date / Time is under Approval checks. Celsis and the three microbiology results default to `-`; the three tests stay locked until another Celsis result is selected. The earlier product-based editing gate is superseded by this rule, and remembered product suggestions are retained. The current source is branch `codex/approval-tracking-style`, based on `6264cd1`, preserving the latest incoming inspection, supplier COA and recoverable deletion changes. Migration `20261222071028_fg_approval_tracking_style.sql` was applied through the owning Supabase SQL editor, and the latest bundled Edge Function was deployed through its Code editor. Reconcile this Dashboard-applied migration with CLI history before a future database push. Verification preserved all 12,368 batches and 491 audit entries and returned 178 active saved products. All 99 tests, isolated PostgreSQL checks, TypeScript and production build passed. Live Sabrina verification confirmed the shared section, date order, disabled dash tests, Pass unlocking all three tests, and Mixing Date / Time remaining read-only for intake staff. No business record was saved during verification.

Certificate of Analysis is live with Devina's dedicated account, inline product registration/reuse, fresh per-batch results, editable certificate revisions and original-template PDF downloads. See [CERTIFICATES-OF-ANALYSIS.md](CERTIFICATES-OF-ANALYSIS.md).

Harrish's live account also provides a temporary Open demo link. It opens a verified owner-only browser tab with synthetic records and role switching; the live account remains connected to production. See [OWNER-DEMO.md](OWNER-DEMO.md).

User Access is available to Harrish and delegated manager KJ, with role, plant, operation and Finished Goods section controls. Every live account has a Change password option. See [USER-ACCESS.md](USER-ACCESS.md) for permission boundaries and validation.

Published on 9 December 2026. Supabase connection activated on 16 December 2026.

- Vercel: https://qa-premier-centre-group.vercel.app
- Private ChatGPT Site: https://premier-quality-management-pcgroup.harrishthemillionare.chatgpt.site

**Vercel runs live mode** against Supabase project `lxyngexmbfxtkgiutuzd`. The initial Administrator is provisioned for Plant A and Plant C. Sign in with the company account after completing its private, one-time password setup. There is no role simulator or synthetic seeding in live mode. No company material specifications or AQL limits were invented.

The **private ChatGPT Site remains in demonstration mode**. It keeps synthetic data in each browser and does not synchronize with Vercel. Do not enter production records or confidential files in that demo.

The private Site is restricted to its owner. Vercel uses the deployment protection and audience settings of the user's Vercel project. The Vercel project is `qa-premier-centre-group` in the existing `harrishshan-8422s-projects` scope. It was deployed through the authenticated Vercel CLI and reached READY; the production alias was assigned successfully.

Provision separate protected staff profiles and plant grants before operations. The Administrator manages system configuration; QA Manager authority is assigned separately. Approved company specifications, authorized AQL references, and QA approval of controlled form layouts are still required before operational use.

40 automated tests, isolated PostgreSQL checks, TypeScript and production builds pass. Browser verification covers the existing RM flows plus Finished Goods QA/warehouse edit boundaries and an Excel range spanning December through February. See [QA-VALIDATION.md](QA-VALIDATION.md).

The schema has 39 tables with RLS enabled, a private `qa-documents` bucket, and the deployed `pqms` Edge Function. Incoming-material state remains separate from the imported Finished Goods history. The requested named QA and Warehouse accounts are provisioned with department-specific column access. Live checks verified real staff sign-in, denied cross-section edits without changing source records, private tracking access and idempotent imports. See [FINISHED-GOODS.md](FINISHED-GOODS.md) and [DEPLOYMENT.md](DEPLOYMENT.md).

To redeploy Vercel from the linked local project:

```sh
vercel deploy --prod --yes --scope harrishshan-8422s-projects
```

Keep the Next.js framework preset in `vercel.json` and let its adapter select the build directory. Do not override Vercel's Next output directory to `out`: the adapter needs `.next` manifests while handling the static export automatically. The separate Sites host serves the generated `out/` directory directly.

Vercel Production environment variables persist live mode, the project URL and publishable key. The service secret is absent from frontend configuration, bundles and Git. Account setup tokens belong only in the private link's URL fragment and are removed from browser history immediately after capture.
