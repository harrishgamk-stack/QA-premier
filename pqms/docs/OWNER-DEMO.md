# Temporary owner demo

In Harrish's live account, Open demo opens `/?demo=1` in another tab. Supabase Auth verifies the current user's email before admitting `harrish.g@pc.my`. Other staff do not see the link and cannot open this owner demo through its URL. The live tab continues using its normal authenticated repository.

The new tab changes its repository mode before mounting any workflow screen. It uses the existing 74 synthetic incoming lots and five clearly named sample Finished Goods batches. Role switching, inspection edits, tracking edits and attachments use browser storage. User provisioning, account/password management and historical imports remain unavailable in demo mode. No synthetic records are installed in the production database.

Back to live workspace performs a full navigation to the normal live application. The demo is temporary and can be removed by removing the owner link and entry gate; no database rollback is needed. Browser-local sample changes persist for the next demonstration. No automatic expiry was chosen because the owner did not specify a duration.

The live-build regression check verifies rejection of another staff email and confirms that demo inspection and tracking edits perform no network requests.

Live browser verification on 17 December confirmed the owner link, separate demo tab, 74-lot overview, five Finished Goods sample rows, KJ role switching, a saved local test-result edit and the return to the live zero-lot incoming overview. The original live tab stayed live. Production verification before and after the demo edit retained incoming version 0, 12,215 Finished Goods rows and 54 tracking audit entries.
