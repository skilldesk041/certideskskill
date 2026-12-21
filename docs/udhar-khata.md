# Udhar Khata

Open **Accounts → Udhar Khata** in the Institute Admin portal. Before recording a transaction, create or activate the cash, bank, or UPI account in **Accounts & Cash/Bank**.

Staff access requires **Udhar Khata: read**. Administrators can independently grant manage, post, reverse, follow-up, and export permissions. Firebase Admin handles all reads and writes in institute-scoped collections. Firestore's default deny rule blocks direct client access.

The Udhar journal stores the cash delta and its equal, opposite receivables delta. Posting updates the journal, the assigned due, the person and institute summaries, the cash or bank account, and the audit log in one Firestore transaction. Principal journal entries are separate from the operating income and expense ledger. Reversals append compensating entries. Reverse allocated payments before reversing money given.

Reminder intervals are evaluated while the Udhar Khata page is open. The WhatsApp action opens a populated draft for the operator to review and send. Statement exports are per person and accept a date range. Payment proofs are restricted to small raster images served through an authenticated institute-scoped endpoint.
