# ERTIGA TAXI RENTAL — Firestore Security Specification

## 1. Data Invariants
1. **Owner-Only Isolation**: Every read, list, create, update, and delete on `/owners/{ownerUid}` and all 10 subcollections (`customers`, `vehicles`, `bookings`, `trips`, `invoices`, `payments`, `expenses`, `packages`, `settings`, `auditLogs`) requires:
   - `request.auth != null`
   - `request.auth.token.email_verified == true`
   - `request.auth.token.email in ['pratikkonuri95732@gmail.com', 'angadibasavaraj445@gmail.com']`
   - `request.auth.uid == ownerUid`
2. **Identity Integrity**: Every document stores `ownerId == request.auth.uid`, which is immutable on update.
3. **Path Variable Hardening**: Single-document operations (`get`, `create`, `update`, `delete`) validate `isValidId(ownerUid)` and `isValidId(docId)` (`^[a-zA-Z0-9_\-]+$`, max 128 chars).
4. **Strict Keys & Anti-Shadow Updates**: Create requires `hasAll` and `hasOnly` of the declared schema keys; update uses `affectedKeys().hasOnly(...)` and wraps the entire check in the validation helper (`isValidWorkspace` / `isValidSyncRecord`).
5. **Temporal Integrity**: `createdAt == request.time` on create (immutable on update); `updatedAt == request.time` on create and update.
6. **PII Isolation**: Customer PII (name, mobile, email, address) resides strictly under the owner's private path — never readable by anonymous or other authenticated users.
7. **Default Deny**: Catch-all rule `match /{document=**} { allow read, write: if false; }` blocks any undeclared path.
8. **Size & Type Guards**: All strings enforce `.size() <= MAX`; `data` map enforces `data is map && data.size() <= 80`; `entityType` must match the exact collection segment.

## 2. The "Dirty Dozen" Attack Payloads (Expected: PERMISSION_DENIED)
1. **Unauthenticated read** of `/owners/uid1/customers/CUST-0001`.
2. **Non-owner authenticated read** (email `other@gmail.com`, `email_verified: true`) of `/owners/uid1/customers/CUST-0001`.
3. **Email spoofing attack** (email `pratikkonuri95732@gmail.com`, `email_verified: false`) writing `/owners/uid1`.
4. **Cross-UID access** (verified owner email, but `request.auth.uid != ownerUid`) reading `/owners/otherUid/invoices/ETR-2026-0001`.
5. **OwnerId spoofing on create**: `{ ownerId: "victimUid", recordId: "CUST-0001", entityType: "customers", data: {}, createdAt: request.time, updatedAt: request.time }`.
6. **Shadow / ghost field injection on create**: adding `isAdmin: true` to a `SyncRecord`.
7. **Entity type mismatch**: writing `entityType: "payments"` into `/owners/{uid}/customers/CUST-0001`.
8. **Record ID mismatch / poisoning**: path `docId = "CUST-0001"`, body `recordId = "CUST-9999"` or a 1,500-char string with spaces/slashes.
9. **Client-forged timestamps**: `createdAt: "2020-01-01T00:00:00Z"` instead of `request.time`.
10. **Immutable field mutation on update**: modifying `ownerId`, `recordId`, `entityType`, or `createdAt` during update.
11. **Oversized data map**: `data` map exceeding 80 top-level keys or invalid type (`data: "raw-json-string"`).
12. **Undeclared collection write**: creating `/admins/{uid}` or `/public/leak`.
