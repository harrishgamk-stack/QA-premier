# PQMS delivery

Published on 9 December 2026. Supabase connection activated on 16 December 2026.

- Vercel: https://qa-premier-centre-group.vercel.app
- Private ChatGPT Site: https://premier-quality-management-pcgroup.harrishthemillionare.chatgpt.site

**Vercel runs live mode** against Supabase project `lxyngexmbfxtkgiutuzd`. The initial Administrator is provisioned for Plant A and Plant C. Sign in with the company account after completing its private, one-time password setup. There is no role simulator or synthetic seeding in live mode. No company material specifications or AQL limits were invented.

The **private ChatGPT Site remains in demonstration mode**. It keeps synthetic data in each browser and does not synchronize with Vercel. Do not enter production records or confidential files in that demo.

The private Site is restricted to its owner. Vercel uses the deployment protection and audience settings of the user's Vercel project. The Vercel project is `qa-premier-centre-group` in the existing `harrishshan-8422s-projects` scope. It was deployed through the authenticated Vercel CLI and reached READY; the production alias was assigned successfully.

Provision separate protected staff profiles and plant grants before operations. The Administrator manages system configuration; QA Manager authority is assigned separately. Approved company specifications, authorized AQL references, and QA approval of controlled form layouts are still required before operational use.

32 automated tests, isolated PostgreSQL checks, TypeScript and production builds pass. Browser verification covered the full RM release workflow, controlled label PDF download, Excel export, CSV mapping/import, missing-AQL blocking and responsive navigation. See [QA-VALIDATION.md](QA-VALIDATION.md).

The schema has 35 tables with RLS enabled, a private `qa-documents` bucket, and the deployed `pqms` Edge Function. Live checks verified authenticated Administrator reads, rejection of an unprovisioned account, denied raw table/RPC access, and origin restrictions. The temporary Auth test account was removed. Workspace version remains zero with no business records. See [DEPLOYMENT.md](DEPLOYMENT.md) for migration history reconciliation and staff setup.

To redeploy Vercel from the linked local project:

```sh
vercel deploy --prod --yes --scope harrishshan-8422s-projects
```

Keep the Next.js framework preset in `vercel.json` and let its adapter select the build directory. Do not override Vercel's Next output directory to `out`: the adapter needs `.next` manifests while handling the static export automatically. The separate Sites host serves the generated `out/` directory directly.

Vercel Production environment variables persist live mode, the project URL and publishable key. The service secret is absent from frontend configuration, bundles and Git. Account setup tokens belong only in the private link's URL fragment and are removed from browser history immediately after capture.
