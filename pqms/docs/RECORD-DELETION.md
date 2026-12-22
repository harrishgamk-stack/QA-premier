# Recoverable COA and approval tracking deletion

Certificate of Analysis users can delete and restore saved certificates. Approval tracking deletion/restoration is available to Administrators and active Finished Goods staff with both `intake` and `release` sections (including KJ's current assignment). Staff with only individual checks or warehouse sections cannot remove a whole tracking record. Incoming-only accounts remain excluded.

Each row has **Delete**, with a confirmation showing the certificate/batch identity and a required reason. Choosing **Deleted** in the list exposes **Restore**. Restoring also requires a reason. Month/date/search filters continue to work in the tracking Deleted view. Downloads always use active records; a Deleted filter never changes the download scope.

The service-only `pqms_set_record_deleted` transaction checks current database access and version, updates deletion metadata, increments the record version and appends immutable audit history. Deleted records cannot be edited until restored. Product defaults, certificate numbers, source rows, monthly sequences, approval details and audit data are retained. Original workbook imports continue to skip existing source keys and cannot silently resurrect a deleted entry. No physical deletion or automatic deletion of saved products is performed.

Migration: `20261222010503_recoverable_coa_fg_deletion.sql`. Verification includes handler tests for active/deleted queries and identity enforcement, plus PostgreSQL/PGlite checks for authorization, stale versions, deleted edit guards, restoration, source preservation and safe re-imports. Production verification uses reads and authorization denials; no customer record is deleted as a test.
