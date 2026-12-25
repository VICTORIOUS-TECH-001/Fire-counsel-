# Student accounts, editable profiles and browser-installation policy

**Enabled by default (`STUDENT_PROFILES_ENABLED=true`).** Migration `001_student_profiles.sql` (`student_account_installations`), `024_student_profile_completion.sql`, and `025_unified_student_social_workspace.sql` are included in `backend/scripts/migrate.js` (`APPLY` & `EXPECTED_TABLES`) and applied automatically by `npm --prefix backend run db:migrate` on Render `main`. A student who signs in with Google is sent to `/complete-profile` until the registration is finished, and the registration is stored in Neon and shown in Admin Studio → Student registrations. Real `terms.html` and `privacy.html` pages are served and linked from `/complete-profile.html`. The local tests run against PGlite with synthetic identities; the first live deployment is still the owner's to verify with a real Google account and the real Neon database.

## Student flow — no course onboarding

1. Open `/auth.html` and choose **Continue with Google**. Google is the only accepted sign-in method for students and administrators; legacy password sessions are refused by the API and cannot unlock the app pages. Firebase owns the credentials.
2. A first successful Google sign-in normally creates the Firebase identity and supplies its available name, email and Google photo. The app immediately displays those details in the profile/header and says **Welcome, <name>!**, even while the optional Neon profile loads or is disabled. This basic identity display needs no separate student profile or additional Google API permission. It never supplies Google's password. Sign-in alone does not silently bind a browser or create Neon enrollment records.
3. **The registration is not optional.** As soon as Google sign-in is verified, an account with no student record — or with an unfinished one — is taken straight to `/complete-profile` from `/auth.html`, and every private student page (`ai.html`, `library.html`, `examiner.html`, `exam-results.html`) and the student dashboard at `/student-workspace` send them back there until the server says the registration is complete. Available name/email are prefilled; a Google image or initials are used. Review the installation warning, check the consent box, then choose **Continue to my registration**. First binding requires a Firebase sign-in within five minutes; sign out/in on this browser if that window expires. Administrators (the server-verified `admin: true` claim) are never sent to the student form, and `admin.html`/`sas.html` are never gated by it.
4. Edit the saved name with **Save profile**. Your chosen name survives subsequent Google sign-ins and unrelated administrator content writes. There is no institution/course/plan/role selector, payment, or administrator-approval requirement.
5. The security area manages Firebase email/password actions. Email changes require reauthentication and Firebase's verification-before-update email. Finish verification, then **Refresh account** to force a new token and sync the address from Firebase Admin. Password accounts can change their Firebase password after confirming the current password. Google-only accounts instead link to Google security; no Google password is collected, displayed or stored. Verification emails are sent only on the student's explicit request.
6. Unverified-email users may create/edit their own basic profile. Protected student material/search APIs additionally require verified email. Existing institution/course/publication checks still apply to content; creating a profile grants none of those entitlements.

`/api/v1/me` is only Firebase identity/display-role verification, not profile provisioning or installation authorization. Administrator APIs continue to require the verified `admin: true` claim; there is no self-service claim-grant or administrator account-management feature.

## What “device” means here

This is **one browser installation per Firebase-backed student profile**, not reliable physical-hardware identification:

- A cryptographically random 32-byte marker is persisted under localStorage key `fire-counsel-installation-v1`. Web Locks serialize initial creation across tabs where available. There is no hardware fingerprint, IP lookup service, geolocation, or IP-derived device ID.
- Authenticated profile/material/research requests send `X-Fire-Counsel-Installation` to the same-origin API. Neon stores a SHA-256 hash domain-separated by verified Firebase UID, never the raw marker. A marker alone cannot authorize another UID. Both valid Firebase authentication and the bound marker are required.
- Profile creation/registration is one transaction: insert/reuse `app_users`, lock its row, check active status, bind once, sync the Firebase email and save only the latest observed address. Two installations cannot replace each other's first binding. Subsequent reads, name edits, syncs, material reads and source searches enforce the binding server-side; UI hiding is not the boundary.
- A different browser/profile, private session, deleted site data, changed hosting origin or new physical device produces a different installation and is refused for the existing account until an administrator resets it (below). Email collisions return 409 rather than merging accounts.
- **Only an administrator can reset the registered browser.** In the Student Administration Suite, open the student's record and choose **Reset browser** (`POST /api/v1/sas/students/:uid/browser-reset`, permission `sas.manage_student_profiles`). It asks how the administrator confirmed who is asking and keeps that answer in the audit log. It removes the binding only; the profile, student ID, plan and institution stay. The next browser that signs in with the student's Google account, accepts the policy and signed in less than five minutes ago takes its place, and the old browser is refused. Notes and files kept in the old browser do not move. There is no self-service transfer and no delete route. Do not clear the marker on sign-out or copy it between devices.
- Markers are resettable/copyable browser state, not attestation. Someone possessing both a valid Firebase session and a copied marker may bypass an installation lock. Different browsers on the same phone count as different installations. This feature cannot guarantee physical-device exclusivity.
- The lock protects application profiles and protected student API access. It does not prevent Firebase/Google authentication itself on another device or supersede Firebase's independent credential/reset controls. Administrator content APIs retain their separate claim-based authorization.

## IP address provenance and retention

`last_observed_ip` is the most recent address observed during profile creation/name save/explicit sync, not an immutable identifier or a per-request history. The response labels its source and the UI calls it **Last observed connection IP**. GET does not update this metadata. IP changes never rebind an account.

By default Express trusts **no forwarded headers**. `req.ip` is the connection peer, often a proxy/loopback address. Optional `TRUSTED_PROXY_CIDRS` accepts only explicit proxy IPs/CIDRs, not `true`, names, hop counts, wildcards or `/0`. Set it only after reviewing the actual ingress path and ensuring that those proxies replace client-supplied forwarding headers. A wrong trust list can still allow address spoofing.

The development Python proxy replaces any supplied `X-Forwarded-For` with its own observed connection peer and forwards only the authorization, content, accept and installation headers otherwise. For that helper, trusting `127.0.0.1/32` in the API can expose the helper's observed peer. In a hosted preview that peer may still be an upstream gateway; it is **not verified as the browser's public IP**. Do not copy this proxy setting into an unrelated production topology. An empty trust setting safely records the API peer instead. No client-provided JSON IP, `X-Real-IP`, arbitrary public forwarded header or third-party “what is my IP” service is trusted.

Only the latest IP and first-bound/last-sync timestamps are stored. No IP history or location profile is built. This is still account/security metadata: limit access, avoid logging tokens/markers/passwords and review privacy/retention requirements before production. Profile responses use an explicit projection and `Cache-Control: no-store`; no profile or credentials are written to localStorage, IndexedDB or service-worker caches.

## Reviewed staging setup — owner action, never automatic

1. Review the existing Firebase project/providers/domains and actual Neon `app_users` definition privately. The schema summary is an offline export, not a live check. Confirm UUID `app_users.id`, unique `firebase_uid` and `email`, profile columns and an allowed `active` account status. New basic profiles receive that server-controlled status explicitly; existing inactive/suspended rows are never reactivated. Take a backup and use a disposable staging database, not production.
2. Review `migrations/001_student_profiles.sql` against that schema. It adds only `student_account_installations`, referencing `app_users`; it changes no roles, memberships, enrollments, billing or private study tables. Apply it manually to staging with the owner's approved database tooling. The Node process does not run migrations by itself; Render's `main` start command runs the migration runner before the API. The migration deliberately fails rather than silently accepting an existing, incompatible table.
3. Configure the ignored backend environment and Firebase Web file privately as described in the READMEs. Do not paste credentials into chat. Enable Google and disable unused providers after verifying legacy account linking and administrator UID continuity; email/password sign-in is no longer offered or accepted. No provider is enabled by this code change.
4. `STUDENT_PROFILES_ENABLED` is `true`. Setting it back to `false` is the deliberate pause switch: every profile request then answers `503 STUDENT_PROFILES_DISABLED`, protected student material/search requests are refused, and the browser cannot check a registration (so it does not force anyone to the form, and says "Student registration is not open yet" on the page itself).
5. Keep `TRUSTED_PROXY_CIDRS` empty unless a reviewed ingress requires it. Configure exact CORS origins and preserve the installation header in the same-origin hosting proxy. Browser code must never call a backend localhost address.
6. Test with disposable accounts: Google sign-in → consent → create → edit → sign-out/reload; verify email and account-security changes; confirm password/custom sessions are rejected; retry on a second installation and ensure denial without rebinding; test IP changes independently; test two UIDs, suspended accounts, expired/revoked tokens and existing unbound users. Confirm no entitlement/role records are created and seeded local documents/cards/settings remain unchanged.
7. Test the loss and the administrator's reset only with disposable accounts. Do not clear real students' storage to test it. Test the real Neon transaction/index behavior and real Firebase provider/action-email behavior; local stubs/PGlite are not evidence that these live services work.

## Where a registration goes

- **Stored in Neon.** `POST /api/v1/profile/registration` writes the student's own
  `app_users` row (the registration columns from migration `024`) and their
  `institution_memberships` row in one transaction, and records a
  `student_self_registered` entry in `sas_audit_logs`. The Fire Counsel Student
  ID (`FC-<year>-<8 characters>`) is issued once, when the record first becomes
  complete.
- **Shown to the administrator.** Admin Studio → **Student registrations**
  (`admin.html`, `admin-registrations.mjs`) reads them back through
  `GET /api/v1/admin/registrations`, which requires the verified Firebase
  `admin: true` claim, is `Cache-Control: no-store`, and is read-only: the list,
  the totals, the `status=complete|incomplete` filter, the search and the CSV
  export. Corrections and browser resets stay in the Student Administration
  Suite, where they are audited.
- **Shown to the student.** The student dashboard at `/student-workspace`
  (also `/dashboard`) reads the same record through
  `GET /api/v1/student/profile` and shows the student ID and the registration.
  Until the registration is complete it does not open at all: the student is
  taken to `/complete-profile` instead. The unified response includes the
  normalized `user` object used by the React workspace and retains the raw
  `profile` row for compatibility. Its `registration.completed` value uses the
  same required-field calculation as `GET /api/v1/profile`; a bare
  `profile_completed` flag is not sufficient.

## The registration gate

`registration-gate.mjs` holds the rule; `auth-gate.mjs` (every private page),
`auth-page.mjs` (the sign-in page) and `complete-profile.mjs` all use it, and
the student dashboard repeats it in its own app shell.

| Server answer to `GET /api/v1/profile` | What the page does |
| --- | --- |
| `200` and `registration.completed === true` | The page opens. |
| `200` and `registration.completed === false` | `./complete-profile.html?next=<this page>`. |
| `404 PROFILE_NOT_CREATED` | `./complete-profile.html?next=<this page>`. |
| `403 INSTALLATION_MISMATCH` | `./complete-profile.html?next=<this page>`, which explains the administrator reset. |
| `503 STUDENT_PROFILES_DISABLED` / `DATABASE_NOT_CONFIGURED`, `401`, network failure, or a `200` without a `registration` block | Private pages stay open, but Complete Profile shows an unavailable message and no editable form: a service that cannot answer must never trap a student on a form that could not be saved. |

The pages that require it are `ai.html`, `library.html`, `examiner.html` and
`exam-results.html` (through the shared `auth-gate.mjs`), and the student
dashboard at `/student-workspace` applies the same rule in its own app shell
(`student-workspace/src/App.tsx`). The administration pages (`admin.html`,
`sas.html`) and any account whose verified token carries `admin: true` are never
sent to the student form. The `next=` return address is same-origin and allowlisted,
so an examination invitation, a saved result or the dashboard tab the student
asked for still opens after the registration is saved.

## API contract

All routes require a revocation-checked Firebase Bearer token with `firebase.sign_in_provider == "google.com"` and the installation header. Other providers receive `403 GOOGLE_SIGN_IN_REQUIRED`. UID, current email, verification and photo are obtained from the verified Firebase session/Admin SDK, never JSON.

| Route | Body | Effect |
| --- | --- | --- |
| `GET /api/v1/profile` | none | Read only the caller's bound, active profile. 404 `PROFILE_NOT_CREATED` if unbound; 403 `INSTALLATION_MISMATCH` for another installation. |
| `POST /api/v1/profile` | `{ "installation_policy": "browser-installation-v1", "full_name": "Optional chosen name" }` | Idempotently create/bind or sync the same account/installation; 201 on first profile/binding, otherwise 200. Omitting name preserves an existing edited name. |
| `PATCH /api/v1/profile` | `{ "full_name": "Chosen name" }` | Edit only the authenticated caller's name and sync current Firebase email; never accept a UID, email, password, role, status, course, or client IP. |
| `POST /api/v1/profile/registration` | The registration fields, plus `terms_accepted` | One transaction: the registration columns, the institution membership, the student ID when it first completes, and an audit record. Answers the same `registration` block as `GET /api/v1/profile`. |
| `GET /api/v1/admin/registrations` | none (admin) | Every student's registration, `status=all\|complete\|incomplete`, `q`, `limit`, `offset`, plus the totals. Requires the verified `admin: true` claim. |
| `GET /api/v1/admin/registrations/export` | none (admin) | The same records as a CSV file with formula-safe cells. |

Names must be 1–120 trimmed characters without control characters. Unknown body keys are rejected. Suspended/inactive rows cannot reactivate themselves. Missing configuration/disabled feature/migration failure returns 503 without partially creating users or bindings. Firebase email uniqueness conflicts return 409 without linking identities. There is no arbitrary user-ID route.

The Google image URL is derived from Firebase and limited to HTTPS `*.googleusercontent.com`; initials are the fallback. Image uploads and arbitrary profile-image URLs remain disabled. Names are rendered as text, never HTML. The browser ignores delayed profile/security replies after sign-out or account change; its API helper also refuses to send an old-session token if the account changes while obtaining the token/marker.

## Verification scope

`backend/test/studentProfile.test.js` runs the real migration and profile SQL against an in-memory PGlite PostgreSQL engine with an explicit model of known `app_users` columns. It uses synthetic Firebase identities and a serialized test pool, never a Neon connection. Other backend tests cover Firebase verification, access SQL and administrator-profile preservation. Root tests exercise the actual browser credential/API helpers against a stub SDK, marker persistence, restricted proxy, DOM wiring and cache boundaries. These are local regression checks, not live provider, physical-device or production-readiness certification.
