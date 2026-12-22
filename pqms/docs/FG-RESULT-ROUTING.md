# Product-based approval tracking results

The batch editor enables the usual microbiology result for the entered product. Celsis: Lifebuoy, Lux, Breeze, Sunlight, Surf, Comfort, Persil. IFF: every description beginning with Artificial (owner-confirmed). Total Plate Count: Harpic Powder Regular. Rapid Test: Fruiser, Mareah, Economy Hair, Royal Touch, Topvalu, Statique, Esemtan, Octenisan, Clynn, Hair Shampoo, Luxe, Asepso, Avca, QBAC, Riinse, Primal, Premium.

Matching ignores case, repeated spaces and punctuation, using whole words/phrases so Lux and Luxe remain distinct. Artificial at the beginning takes precedence. Unmatched or conflicting groups do not guess a test: the operator explicitly ticks **Edit other results**.

The editor keeps batch details and approval checks on the left, and Celsis, Total Plate Count, Rapid Test, IFF and Micro Completion Date together in a Results panel on the right. Only Mixing Date / Time moves into the Approval checks panel; Filling Date / Time remains in Batch details, as confirmed by the owner. Narrow screens stack these panels. This is a presentation change: each field retains its original role permissions, stored column index and Excel position.

The checkbox appears beside the Results heading only for staff already permitted to edit results. It enables the other three result fields within that same section and grants no access to other roles/sections. Current server-side section permissions and release-reopening rules remain enforced. The checkbox starts unticked each time the editor opens.

Existing results stay visible and unchanged. Changing the product never fills, clears or copies results. If a pending result change becomes outside the selected test, the operator must tick the checkbox to save it or revert it to the saved value. All changes continue to require the existing reason and retain before/after audit history. Excel columns/layout and imported records are unchanged. This is an editor preference; no database migration or permission change is required.
