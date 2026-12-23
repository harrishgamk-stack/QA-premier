# Separate raw materials workspace

**Raw materials** is the dedicated home for Farez's delivery register, monthly analysis numbers, material/supplier masters and approvals, review queue, supplier COA extraction, G33-05 reports, report template library, release action, original-layout register/report downloads and printing. It replaces the former Raw material inspection navigation item. Staff with general QA access also have a **QA inspection queue** tab here for the older RM inspection workflow; its rows are filtered to RM.

**Incoming materials** opens the existing incoming receipt/verification list directly. It no longer contains the raw-material register, its masters or its download/report controls. Existing shared incoming receipts retain their categories and references; no records, inspection ownership, identifiers or source files are moved between database tables.

Farez lands directly on Raw materials and also has **Incoming materials** in navigation through the explicit `incoming-materials` permission. He can register/import/correct incoming receipts, verify their documents and attach files within his assigned plants. His supplier/number/release permissions and original G33-05 template downloads remain intact. Finished Goods, main COA certificates, User Access, laboratory testing and general QA/warehouse release remain restricted.

The dedicated role is displayed as **Raw Materials**. Its protected database ID remains `Incoming Materials` for compatibility with existing SQL and grants. User Access includes **Also allow Incoming Materials** for this role. It is stored in protected permissions, checked on every request, and changed atomically with the versioned access audit. Accounts without this explicit grant retain raw-only navigation and API scope. Removing the grant immediately removes general incoming state and attachment storage access.

Original register and G33-05 workbook titles and layouts are retained, including the word INCOMING where it is part of the supplied form title. Role/API boundary tests and live read checks verify that the new location preserves access to the same raw-material records and templates without changing company data.
