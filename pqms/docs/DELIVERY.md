# PQMS delivery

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
