# User access

Staff password reset is active in the live Vercel/Supabase workspace as of 17 December 2026. The page enables its reset controls only when the authenticated backend advertises support.

The live User access page is available to Administrators and accounts with the protected `profiles.can_manage_users` permission. Harrish remains Administrator and KJ is delegated User Access. Roles still control the maximum incoming-material operations; plant grants scope their data. Optional operation restrictions can further deny action groups. Finished Goods sections independently control the four coloured worksheet bands, including release through Approved By and Warehouse.

Each edit requires a reason and current access version. The service-only `pqms_update_user_access` function applies role, plants, department, sections and operation restrictions atomically and appends a private immutable audit record. Rights are read from the database on each backend request. User metadata cannot grant access. Managers cannot edit their own access; delegated managers cannot change Administrator accounts or delegate User Access. An Administrator can assign the manager flag to another account.

Every signed-in user has a Change password option. Passwords are sent directly to Supabase Auth over HTTPS and are never saved in application tables, source code, audit payloads or public assets. Initial staff credentials are provisioned separately through the Auth Admin API, as explicitly requested by the owner. No passwords are included in this repository. Harrish's existing password is preserved.

User Access also provides Reset password. Administrators can reset another active account's password, including KJ. Delegated managers such as KJ can reset active staff accounts, while Administrator and other access-manager accounts are protected. Each reset requires a temporary password of 8–128 characters, confirmation and a reason. The server records a credential-free request before calling Auth and records completion or failure afterwards. Users change their own passwords through Change password; resetting does not alter roles, plant access or Finished Goods sections. The server never returns the password or sends emails automatically.

The fifth migration adds the protected manager flag, an access version, the service-only atomic update function and the RLS-protected audit table. Verify with `npm test`, `npm run db:check` and `npm run typecheck`.
