# Product-based approval tracking results

Results stay inside **Batch details & testing** on the right. Micro Completion Date stays directly below Testing Date on the left; Mixing Date / Time stays in Approval checks.

| Default editable result | Products |
| --- | --- |
| Celsis | Lifebuoy, Lux, Breeze, Sunlight, Surf, Comfort, Persil |
| Total Viable Count (IFF) | Names beginning with Artificial |
| Total Plate Count | Harpic Powder Regular |
| Rapid Test | Fruiser, Mareah, Economy Hair, Royal Touch, Topvalu, Statique, Esemtan, Octenisan, Clynn, Hair Shampoo, Luxe, Asepso, Avca, QBAC, Riinse, Primal, Premium |

Matching ignores case, punctuation and repeated spaces and uses whole words, so Lux and Luxe remain distinct. Existing saved `Lifebouy` names are recognized as Lifebuoy. Names starting with Artificial select IFF even if they contain another brand. Unknown or conflicting product groups require **Edit others too** instead of guessing a test.

New result fields default to `-`. Only the selected product test is editable initially. The small **Edit others too** checkbox sits beside the result guidance and starts unticked whenever the editor opens. Ticking it enables the other results only within the signed-in user's existing testing permissions. Approval-only and warehouse users cannot gain result access through this checkbox. Rapid Test, Total Plate Count and IFF work independently of Celsis; no Celsis result is required for those product groups.

Typing or selecting a different product updates the editable test without changing existing results. Existing historical results stay visible and are never cleared automatically. If a draft contains edits outside the newly selected product test, the user must tick the checkbox or revert those edits before saving. Unticking it also blocks saving pending other-result edits until they are reverted or the checkbox is selected again. The command backend validates the explicit boolean override and current role permissions. Existing change reasons, QA release reopening, optimistic versions and audit history remain enforced.

Migration `20261222073115_fg_product_results_and_override.sql` removes the earlier database dependency on Celsis while retaining database section access checks, release guards and row versions. The authenticated Edge command validates product selection and the checkbox. Deploy the migration and prepared Edge function before promoting the frontend. Reconcile Dashboard-applied migrations with CLI history before a future database push.

Product suggestions still remember names from saved active batches across all months. Typing filters the list; Tab accepts a highlighted match and advances, and Shift opens the complete scrollable list. Stored column indexes and the original Excel layout are unchanged.
