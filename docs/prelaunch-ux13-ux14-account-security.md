# UX-13 / UX-14 account security release review

Local branch `feat/prelaunch-ux13-ux14-account-security` starts at approved Production SHA `26e49b0ee435852021a4cf41a77a48b7f096019d`. The operator passed all eight prior UX-11 / BUG-06 / UX-12 scenarios in Production. [Roadmap](roadmap.md) · [Prior acceptance](prelaunch-ux11-ux12.md#production-operator-acceptance)

## Existing behavior and gaps

- **UX-13 / historical QA-03.07.** Profile showed a password-configured status without an action. Native registration, verified email, reset and the Google-only **Add a password** flow already existed. The established policy uses a 12-character minimum and bcrypt's 72-byte maximum. Password reset already bound its proof to the current password hash and mailbox verification state.
- **UX-14.** Existing email change required a verified customer, a live session and proof from both mailboxes. It normalized addresses and used a case-insensitive database uniqueness index. It lacked current-password reauthentication for password accounts and explicit supersession. The old-to-new handoff wrote the second proof after releasing the customer lock and reported generic success even when delivery failed. [Account design](batch-1.9-customer-account.md) · [QA requirements](qa-auto-01.md#defect-triage)
- **Session, proofs and OAuth.** Auth.js issues a customer cookie tied to a server-side session row checked on each session lookup. Credentials and Google use the same customer ID. Existing Google accounts sign in by the unique provider and subject pair. Explicit linking requires an existing customer, a verified matching email, password confirmation and a session-bound OAuth challenge. PKCE, state and nonce protect the callback. An unrelated OAuth account cannot attach to an existing customer by email alone. Existing Resend helpers send localized, branded email with random challenge tokens in URL fragments and hashed token storage.

## Password change and setup

The profile now has a keyboard-accessible **Change password** action with current and new password fields, confirmation and visibility controls. The server checks canonical request origin and host, an authenticated customer, the shared rate limiter and the current bcrypt password. It validates the new password and confirmation with the existing policy. Under the customer row lock it rechecks the session and compared hash before storing the new hash. Concurrent changes using the old password can commit only once. The UI replaces the credential fields with a localized confirmation and a sign-in link. Passwords are confined to the live form and request and are excluded from notices.

Google-only customers keep the existing **Add a password** workflow. A signed-in session can request the proof, and password setup requires a verified-mailbox challenge bound to that customer, mailbox and session. Existing Google identity remains linked. The form changes credentials on the same customer ID.

## Email change

1. Enter the desired address. A password account must prove its current password. A passwordless customer proves ownership of the verified current mailbox through the first link. The authenticated request normalizes the destination, checks case-insensitive availability and starts a new request under the customer lock.
2. Confirm the link at the current address in the requesting browser session. Confirmation consumes that link and creates the destination proof in the same transaction. The current address still controls sign-in.
3. Confirm the link at the new address in that same session. The action rechecks the requesting session, mailbox, request state and destination availability inside the transaction. The database uniqueness index also arbitrates concurrent assignments from different customers. The update preserves the same customer ID and Google subject. Orders, historical contact snapshots, favorites, profile and account cart retain their existing relationships. The previous mailbox gets a best-effort localized security notice.

Both proofs expire after 20 minutes apiece. Proofs are single-use, stored as hashes, and scoped by purpose, customer, session and address. A newer valid request removes prior old and new proofs. In-flight links issued by the prior email flow must be requested again once this version is released. Definite delivery failure removes the failed proof and shows actionable feedback. An ambiguous provider result may still correspond to an email that was delivered. Such a link remains eligible within its original validity window and is superseded by a new request. A mailbox stays active until successful confirmation of the destination.

Password changes, password reset, initial password setup and completed email change revoke all server-side customer sessions and outstanding credential proofs in the same transaction. Old browser cookies may remain present until sign-in or expiry, and their deleted server sessions cannot authenticate. Sensitive writes recheck the live session under lock. Revocation applies to subsequent authorization checks. Previously authorized requests already in progress may complete where their existing flow requires no further session check. Notices are best-effort with the existing Resend transport.

The helper text now reads **Номер телефону використовується для зв’язку з вами щодо замовлень.** and **Your phone number is used to contact you about your orders.** Phone validation and stored values follow the existing rules.

## Verification

- TypeScript, ESLint on changed scripts and source, and Git whitespace checks passed.
- Guarded run `5880f8a7-19a0-451d-9211-867182759367` passed `SEC-CREDENTIALS`, `PROFILE-01` and `PROFILE-02`. Disposable PostgreSQL with the restricted application role verified concurrent password changes, stale sessions and reset proofs, unauthorized and wrong-session confirmations, expired, reused and superseded links, address normalization and collision checks, and concurrent completion of each email stage. Edge verified both application locales with a Russian browser locale and the previous profile validation. The Ukrainian password-change journey verified keyboard operation, policy and mismatch feedback, current-password rejection, clearing the fields, stale cookie rejection, old password rejection, new password sign-in and the mocked notice.
- Guarded rerun `1a7d95b3-eeeb-41ec-98c9-e847e862d178` passed `ACCOUNT-EMAIL`. The first run retained a deliberately forged OAuth state flag across browser fixture steps. The rerun isolated the flag to its intended negative case. The corrected case verified mock PKCE, state, nonce, collision rejection, deliberate linking, mailbox-protected Google-only password setup, the two-mailbox sequence, a mocked Resend 422, replay rejection and a notice to the previous mailbox. The same Google subject signed in after both email and password changes, and the existing customer ID, cart, favorite, order ownership and historical email snapshot were preserved.
- Browser and provider results used synthetic accounts, Edge Chromium, mocked Google and Resend, and loopback-only PostgreSQL. Real Google linking, mailbox delivery and UX-14 acceptance remain separate operator gates. Firefox, WebKit and physical-device behavior remain unverified.

## Operator smoke after release authorization

1. With an authorized test customer, check password validation, current-password rejection, completion, previous-session rejection, and signing in with the new password.
2. With controlled old and new mailboxes, verify both email stages, the old-address notice, and signing in by the new address. Check that a superseded link is rejected.
3. With a controlled Google identity, check deliberate linking, verified-mailbox password setup, and continued Google sign-in after the profile email changes. Real mailbox and Google acceptance must be scheduled separately.

No schema migration, new secret, dependency or configuration change is required. Production infrastructure, schedules and all other Final QA gates were preserved. [Roadmap](roadmap.md)

## Changed files

- Account UI — `src/app/(shop)/account/(private)/profile/page.tsx`, `src/app/(shop)/account/account.css`, `src/components/account/account-form.tsx` and `src/components/account/account-validation.tsx`.
- Customer security and copy — `src/lib/customer/actions.ts`, `challenges.ts`, `copy.ts`, `email-template.ts` and `form-validation.ts` in that directory.
- Verification — `scripts/qa/browser-cases.mjs`, `scripts/qa/cases.mjs`, `scripts/qa/run.mjs`, `scripts/fixtures/batch19-mock-providers.cjs`, `scripts/rehearse-batch19-customer-account.mjs`, `scripts/verify-batch19-browser.mjs` and `scripts/verify-batch19-concurrency.ts`.
- Evidence — `docs/prelaunch-ux11-ux12.md`, this report and `docs/roadmap.md`.
