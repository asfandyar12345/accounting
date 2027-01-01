# LedgerCore Security Specification (Phase 0)

## 1. Data Invariants
1. **Verified Identity**: Every read/write requires `request.auth != null` and `request.auth.token.email_verified == true`.
2. **RBAC Enforcement**: User roles (`Admin`, `Accountant`, `Salesperson`, `Viewer`) live in `/members/{uid}` (immutable to non-admins). Bootstrapped admin email `0333913o541@gmail.com` requires `email_verified == true`.
3. **Self-Assignment Ban**: Non-admin users cannot create or elevate their own role in `/members/{uid}`.
4. **PII Isolation**: `/members/{uid}` restricts `get` to `isOwner(uid) || isAdmin()` and `list` to `isAdmin()`.
5. **Double-Entry Balance**: Every `/journalEntries/{id}` write requires `totalDebit >= 0`, `totalCredit >= 0`, `totalDebit == totalCredit`, and `lines.size() >= 2 && lines.size() <= 30`.
6. **Immutable Audit & Stock Movements**: `/auditLogs` and `/stockAdjustments` are append-only (`update` and `delete` strictly denied).
7. **ID Poisoning & Payload Limits**: All document IDs match `^[a-zA-Z0-9_\-]+$` and `<= 128` chars. Every string field has explicit `.size()` bounds. Arrays (`lineItems`, `lines`) have strict max lengths.
8. **Shadow-Field Prevention**: Every create checks `keys().hasAll(...) && keys().hasOnly(...)`; every update checks `isValid[Entity](incoming())` and `diff(existing()).affectedKeys().hasOnly(...)`.
9. **Terminal State Locking**: Trade documents in `void` status cannot be modified by non-admins. Posted journal entries can only be transitioned to `void` by Admin/Accountant.
10. **Temporal Integrity**: Server timestamps (`request.time`) are required on `createdAt` (create) and `updatedAt` (create/update).

## 2. Adversarial Test Payloads ("Dirty Dozen")
1. **Unauthenticated read** of `/documents` -> DENIED.
2. **Unverified admin email spoof** (`email: 0333913o541@gmail.com`, `email_verified: false`) -> DENIED.
3. **Self role escalation** (`Viewer` updating `/members/{uid}` `role: "Admin"`) -> DENIED.
4. **Shadow field injection** on `/products` create (`{ ..., isSuperAdmin: true }`) -> DENIED.
5. **ID poisoning** on `/products/aaaa...200chars` -> DENIED.
6. **Unbalanced journal entry** (`totalDebit: 100, totalCredit: 90`) -> DENIED.
7. **Salesperson creating journal entry** -> DENIED (requires Accountant or Admin).
8. **Viewer creating invoice** -> DENIED (requires Salesperson, Accountant, or Admin).
9. **Cross-user PII read** (`Viewer` reading another user's `/members/{otherUid}`) -> DENIED.
10. **Mutating audit log** (`update` or `delete` on `/auditLogs/{id}`) -> DENIED.
11. **Re-opening voided invoice** as non-admin (`status: "void" -> "paid"`) -> DENIED.
12. **Client-forged timestamp** (`createdAt` != `request.time`) -> DENIED.
