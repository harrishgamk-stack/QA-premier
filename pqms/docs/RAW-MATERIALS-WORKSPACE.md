# Separate raw materials workspace

**Raw materials** is the dedicated home for Farez's delivery register, monthly analysis numbers, material/supplier masters and approvals, review queue, supplier COA extraction, G33-05 reports, report template library, release action, original-layout register/report downloads and printing. It replaces the former Raw material inspection navigation item. Staff with general QA access also have a **QA inspection queue** tab here for the older RM inspection workflow; its rows are filtered to RM.

**Incoming materials** opens the existing incoming receipt/verification list directly. It no longer contains the raw-material register, its masters or its download/report controls. Existing shared incoming receipts retain their categories and references; no records, inspection ownership, identifiers or source files are moved between database tables.

Farez lands directly on Raw materials and has only that workspace in navigation. His raw-only API scope, plant grants, delegated supplier/number/release permissions and G33-05 template access remain intact. Neither finished-goods tracking, main COA certificates, general incoming receipt commands nor User Access is granted to him.

The dedicated role is displayed as **Raw Materials** in User Access, the role picker, account sidebar and demo. The protected database role identifier remains `Incoming Materials` for compatibility with the already-deployed SQL functions and grants. `isRawMaterialsOnly` names its actual scope; `isIncomingOnly` remains a compatibility alias for older service code. This is a workspace separation and role-label correction, not an expansion of access or a replacement of Farez's sign-in account. Saving an existing profile retains its role ID and explicit permissions.

Original register and G33-05 workbook titles and layouts are retained, including the word INCOMING where it is part of the supplied form title. Role/API boundary tests and live read checks verify that the new location preserves access to the same raw-material records and templates without changing company data.
