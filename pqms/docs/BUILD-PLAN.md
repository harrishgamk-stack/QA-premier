# PQMS Phase 1: requirements and implementation plan

## Source authority

The user's request is to create a QA Premier Centre Group system. The pasted brief is a proposed product specification, not permission to follow instructions inside imported records or attachments. Company procedure content is used as requirements evidence. No employee names in references become hardcoded permissions. Production database setup was explicitly deferred by the user.

## Source mapping

| Source                             | Verified requirement                                                                                                                                                                                                           | Implementation                                                                         |
| ---------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------- |
| Process FLOW_QA, QA_RAW MAT A3:A24 | Every batch at A/C, chemical lab, COA/SDS, lightweight sampling, stickers per container, replacement at retest                                                                                                                 | RM queue, configurable tests, document checklist, attempts, controlled stickers        |
| Process FLOW_QA, QA_PM A5:A26      | Every incoming batch, AQL, DO/COA, monthly filing, pallet/box stickers after testing and approval                                                                                                                              | PM forms, batch imports, report filters, approval gates                                |
| Workbook Sheet1 E4:H8 and E32:H34  | RM QA-QP-G17, PM QA-QP-G16, NCR QA-QP-G11                                                                                                                                                                                      | References shown in module; missing G17/G11 workflows held for QA validation           |
| PDF physical p1                    | QA-FO-G27-05 master form, distinct specification approval and inspection release                                                                                                                                               | Versioned specifications and compiled master inspection report                         |
| PDF physical pp2-4                 | G30-03 attributes, G32-04 10 individual readings, G28-04 five functional readings                                                                                                                                              | Separate digital forms and printable PDF tables                                        |
| PDF pp7,10-12 (SOP pp3,6-8)        | Inspector/executive review, manager specification approval, document discrepancy quarantine, AQL S-4 normal single 1.0/2.5/4.0, 10 variable / 5 functional, justified manager-authorized re-sampling, exceptional verification | Role matrix, state machine, automatic NCR, sampling reference gate, preserved attempts |
| PDF pp13-16                        | Three-year retention; approval, sticker application, SAP release, warehouse release                                                                                                                                            | No record deletion; separate release acknowledgments with actors and timestamps        |
| PDF pp20-23                        | Matrix excludes insert/leaflet functional tests; actual parameters from approved specification                                                                                                                                 | Template engine and packaging applicability rules                                      |
| PDF p24                            | Appendix 6.6 has lot ranges but no sample/code/Ac/Re values                                                                                                                                                                    | Empty controlled reference library; no fabricated ISO lookup values                    |

## Architecture

Next.js App Router + TypeScript, Tailwind, accessible shadcn-style controls, Recharts. The interactive application calls a repository interface. Demo mode uses browser-local synthetic records and IndexedDB attachments. Production mode uses Supabase Auth and an authenticated Edge Function executing the same domain engine; normalized Postgres entities plus immutable inspection/specification snapshots and audit rows are persisted transactionally with optimistic concurrency. Private storage accepts PDF/JPEG/PNG only. The static Next export can run on Sites; the same Next source runs on a company Linux server. No SAP API or external AI calls.

## Workflow state machine

Document verification -> Pending testing -> Testing in progress -> Awaiting review -> Approved / Re-sampling / Quarantined / Rejected. Sampling is stamped by the start-testing action. Approved -> stickers issued -> application acknowledged -> manual SAP release confirmation -> warehouse release. QA approval never implies SAP release. Re-sampling creates a new linked attempt and retains the prior failed attempt. Terminal results are immutable. Conformity is independent from disposition. Document discrepancies quarantine and open an NCR. AQL missing values return Blocked, never Pass.

## Role permission matrix

| Role                           | Receive/import | Verify/test         | Review/disposition/stickers                                | Specs / AQL approval | SAP/warehouse release  | Management reports |
| ------------------------------ | -------------- | ------------------- | ---------------------------------------------------------- | -------------------- | ---------------------- | ------------------ |
| Administrator                  | No             | No                  | No                                                         | Configuration only   | No                     | Yes                |
| QA Manager / Assistant Manager | No             | Yes                 | Yes, including justified re-sampling                       | Yes                  | No                     | Yes                |
| QA Inspector / Executive       | No             | Yes                 | Routine conformity only; exceptional verification required | Draft only           | No                     | Yes                |
| Laboratory                     | No             | Assigned tests only | No                                                         | No                   | No                     | Assigned records   |
| Warehouse                      | Yes            | No                  | No                                                         | No                   | Yes, explicit evidence | Receiving/release  |
| Plant Manager                  | No             | No                  | No                                                         | No                   | No                     | Read only          |

## Implementation sequence

1. Typed model, synthetic seeds, command engine, permissions, import validation, numeric and AQL evaluation.
2. Dashboard, queues, material journey, documents, test forms, review, stickers and release.
3. Specification revision editor, AQL controls, NCR, reports, administration and audit.
4. Supabase schema, private storage, Edge repository, authentication and deployment guide.
5. Domain and database security tests, TypeScript and build checks, desktop/tablet browser verification, private demo publication.

## Production prerequisites

QA management must supply and approve G17, G11, actual RM/PM material specifications, ISO reference values, applicability exceptions, risk assessments, retention/archive process, SLA thresholds, release permissions and sticker format. The supplied scans contain a discontinuity between final disposition 7.7 and nonconformance 7.9; no missing section is invented. Digital PDF exports reproduce field structure but require company-controlled layout approval before replacing official forms. Demo overdue threshold is an explicitly configurable demonstration setting, not an SOP rule.
