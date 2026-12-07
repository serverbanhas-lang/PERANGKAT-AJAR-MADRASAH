# Security Specification — Kuis CBT HTML Tersimpan

## 1. Data Invariants
1. Every document in `/cbtQuizzes/{quizId}` MUST have `id == quizId` matching `^[a-zA-Z0-9_\-]+$` (`<= 128` chars) and `ownerId == request.auth.uid`.
2. Only authenticated, email-verified users (`request.auth != null && request.auth.token.email_verified == true`) can create, read, update, list, or delete their own `/cbtQuizzes/{quizId}` documents.
3. On `list`, `resource.data.ownerId == request.auth.uid` MUST be enforced directly by Firestore rules (never delegated to the client).
4. `createdAt` and `ownerId` and `id` are immutable after creation (`createdAt == request.time` on create; `updatedAt == request.time` on create & update).
5. All strings enforce bounded `.size()` checks and arrays (`daftarKelas <= 30`, `bankSoal` `1..60`) enforce size + element type guards.
6. No PII (email/phone/address) is stored in `/cbtQuizzes/{quizId}`.

## 2. Dirty Dozen Adversarial Payloads (Must Return PERMISSION_DENIED)
1. Unauthenticated read/list on `/cbtQuizzes` or `/cbtQuizzes/cbt_1`.
2. Unverified email (`email_verified: false`) create/update/list on `/cbtQuizzes`.
3. Identity spoofing: `ownerId` set to another user's UID on create.
4. Cross-tenant read/update/delete: User B reading, modifying, or deleting User A's `cbtQuizzes` doc.
5. Unscoped `list` query without `where('ownerId', '==', auth.uid)`.
6. Shadow / ghost field injection: adding `{ isAdmin: true }` or `{ extraField: 1 }` on create or update.
7. Path ID poisoning: `quizId` longer than 128 chars or containing invalid characters (`../foo`).
8. Mismatched `data.id != quizId`.
9. Server timestamp bypass: passing client timestamp for `createdAt` or `updatedAt` instead of `serverTimestamp()`.
10. Immortal field mutation: changing `ownerId`, `id`, or `createdAt` on update.
11. Resource exhaustion / type poisoning: `judulTopik` > 300 chars, `bankSoal` empty (`[]`) or > 60 items, or `bankSoal[0]` as a string instead of a map.
12. `durasiMenit` out of bounds (`<= 4` or `> 300` or string instead of number).
