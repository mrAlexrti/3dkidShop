# 3D Kid Final QA

FINAL-QA-FIX-04 covers local order recipient corrections, the animation backdrop and playback recovery. The public Kiki GIF still dominates cold activation time under throttling. See the migration prerequisite and measured WebP sample. [Focused evidence](final-qa-fix-04.md)

FINAL-QA-FIX-02 records operator-reported Production mobile UX (24/24), public Google OAuth (6/6) and online checkout preparation (8/8). Nova Poshta address/number searches and destination selection passed. Continuation visibility was not confirmed. Live payment submission and later acceptance remain open. [Manual evidence and focused retest](final-qa-fix-02.md)

FINAL-QA-FIX-01 adds separate local reconciliation retest evidence. The report below retains the original Production results. Live COD collection evidence and operator acceptance remain open. [Implementation and targeted retest](final-qa-fix-01.md) · [Coverage matrix](final-qa-coverage-matrix.md#final-qa-fix-01-retest)

**FINAL QA IDENTIFIED BLOCKING DEFECTS — CORRECTION REQUIRED BEFORE OPERATOR LIVE ACCEPTANCE.**

The public storefront passed bilingual smoke checks. Most critical checkout, account, payment and notification flows passed isolated tests. Two operational gaps block technical launch readiness. A missed Monobank refund event can leave the store showing a captured payment indefinitely, and the current Production configuration leaves operators without a tested way to reconcile delivered COD orders back into storefront delivery and payment state. Neither finding is evidence of an actual affected live order.

## Baseline and scope

| Item | Evidence |
| --- | --- |
| GitHub `redesign-3dkid-v2` and Vercel Production | Exact SHA `e79a68978ed5d14604d02e956bfc0004992163f3`. Vercel-authored deployment record `8164669832`, success at 2026-11-30 11:38:17 UTC. [GitHub deployment status](https://api.github.com/repos/mrAlexrti/3dkidShop/deployments/8164669832/statuses) · [Vercel deployment](https://vercel.com/3dkid-shop/3dkid-shop-y8ut/CqphauirwgDah4tKBviBhAZfKYbz) |
| QA worktree and branch | `coverage/final-qa/worktree`, `qa/final-prelaunch-acceptance`. App source and dependencies stayed on the Production baseline. |
| Production testing | Public same-origin GET navigation and Edge in fresh anonymous contexts. No Production admin sign-in, account changes, checkout submission, recovery invocation, direct database connection or real provider operations. |
| Local testing | Established OPS-02/02A disposable `127.0.0.1` PostgreSQL cluster and runtime `app_3dkid`. The rehearsal verifies the isolated database identity and role, denies dotenv loading and filters inherited environment variables. Synthetic identities and provider mocks only. [QA environment guards](qa-auto-01.md) · [OPS-02](ops-02-development-environment.md) · [OPS-02A](ops-02a-production-runtime-compatibility.md) |
| Production operations configuration | Frankfurt deployment evidence from OPS-03C and public regional trace. Vercel and Neon were not modified. PERF-02 accepted the Cloudflare payment recovery Worker cadence at 20 minutes. Current GitHub workflow metadata reports Nova Poshta sync `disabled_inactivity`. [Frankfurt cutover](ops-03-frankfurt-production-transfer.md) · [PERF-02](perf-02-closure.md) · [Workflow metadata](https://api.github.com/repos/mrAlexrti/3dkidShop/actions/workflows/novaposhta-sync.yml) |

## Results

Of 78 acceptance scenarios, 43 passed newly executed checks, 14 passed on reused evidence, 5 failed, 1 was blocked, 3 were not tested, 11 require manual acceptance and 1 was not applicable. This round assessed 48 acceptance scenarios to PASS or FAIL. Findings total 0 P0, 2 P1, 3 P2 and 1 P3. The payment and carrier reconciliation issues require correction or a proven authorized workflow before live operations.

The coverage matrix defines one row as one acceptance scenario. Grouped rows can include multiple assertions, viewports or locales. Browser and database harness counters cover a different set of test cases, so do not add them to the rollup. [Coverage matrix](final-qa-coverage-matrix.md)

| Area | What the evidence covers |
| --- | --- |
| Storefront, mobile and localization | Public homepage, catalog, category, empty search, representative products, true missing-product 404, bilingual public account entry and policy pages. Prior UX-17/18 captures retain 360/390/430/1280 px verification for mobile favorite target and explicit GIF loading/playback. Edge again measured footer typography, clean white text, four keyboard stops and layout in both languages at 390/1280 px. |
| Account, cart and checkout | Isolated authentication, credentials, cart/session isolation, native variant pricing, server-side snapshots, stale submissions, required and optional fields, city and pickup controls. Prior UX-20 evidence covers checkout draft preservation when opening policy links. Fresh Google non-test sign-in and actual guest confirmation remain open. |
| Payment and reporting | Mocked invoice reuse, concurrent checkout, late evidence, signed success, invalid callbacks, timeout/reconciliation, expiration, payment/cancellation distinctions and REV-01 13-order confirmed-collections semantics. Merchant capture, bank settlement and refund have separate live acceptance. Partial or inconsistent refund evidence is held for review. |
| COD, Nova Poshta and admin | Local order/TTN request, stored references, amount and duplicate protection. Local directory pagination, stale reference rejection, pickup type and status mapping. Admin product create/edit/archive, order filters and localized designer credit. Actual carrier results and Production pagination are separate. |
| Notifications and recovery | Isolated initial COD durable enqueue, safe retries for definitely unsent messages, expired lease and preservation of ambiguous `UNKNOWN`. Mocked adapters covered acknowledged delivery, temporary rate limit, permanent rejection and ambiguous timeout. Real Telegram and order email remain open. Later status and shipment notifications are best effort. |
| Security and data integrity | Restricted-role database guards, account and order boundaries, rate limits, secret-safe harness and server-side amount/quantity validation within fixture coverage. No broad security assessment or Production negative probing. |
| SEO and performance | Canonicals, OG locale metadata, product structured data, robots and sitemap passed SSR checks. Shared cookie-selected canonical URLs have no separate locale URL pair. Public GET timing samples and prior PERF-02 show responses and renders. They do not establish a hosted cold-start or Core Web Vitals baseline. |

## Findings and smallest correction

### FQA-PAY-01 · P1 · Missing recovery for a finalized capture's refund

**Reproduce safely.** In the in-memory Monobank fixture, accept a synthetic signed capture. Put the matching full reversal into the mocked merchant status feed and withhold the refund webhook. Run a payment recovery pass. Compare the store payment state and then feed the signed reversal.

**Expected.** If the webhook is lost, an authorized, repeat-safe recovery path lets the operator reconcile provider-confirmed refunds against the correct payment and remove the contribution only when the evidence is verified.

**Actual.** Captures have no next-check timestamp. The pending sweep selects only orders with a due timestamp, so it leaves the captured order paid and does not query the merchant. The verified reversal normalizes to a refund when delivered. A background job completing successfully is insufficient to prove a finalized payment was rechecked. The admin order only changes fulfillment status. [Payment transitions](../src/lib/payments/transitions.ts) · [Recovery selection](../src/lib/payments/reconciliation.ts) · [Admin order actions](../src/lib/actions/orders.ts) · [Synthetic fixture](../scripts/verify-batch17-payments.ts)

**Minimal correction.** Provide or demonstrate an authorized single-order lookup from the stored Monobank invoice, with validated reference, amount and normal transition handling. Use the existing transition code and preserve audit evidence. Verify lost, duplicate and inconsistent reversal evidence in isolation. This blocks technical launch readiness until the workflow is proven.

### FQA-COD-01 · P1 · No demonstrated Production workflow for COD collection reconciliation

**Reproduce safely.** Read the workflow state in GitHub and inspect the admin order detail and sync code. In the synthetic TTN and status fixtures, show delivery and exact-amount collection only becoming visible when eligible stored TTNs are reconciled with carrier evidence. Check for a supported operator control that can perform the same verification with scheduling inactive.

**Expected.** The operator can reconcile an existing TTN and positive, exact-amount collection evidence once, with carrier delivery and payment visible as separate states.

**Actual.** GitHub reports `disabled_inactivity`. The order detail provides a tracking link and fulfillment-state controls. It has no per-order carrier refresh or COD-paid control. Without an approved and proven reconciliation procedure, a real parcel can be recorded as delivered and collected by the carrier while the storefront remains stale. Manually completing fulfillment does not create carrier collection evidence or the corresponding confirmed collection. [Admin order detail](../src/app/admin/orders/%5Bid%5D/page.tsx) · [Carrier sync](../src/app/api/cron/novaposhta/route.ts) · [BUG-04 fixtures and operating notes](bug-04-novaposhta-integration.md)

**Minimal correction.** Prove an existing authorized one-off operating procedure if one is available, or add an admin-authorized per-waybill refresh reusing existing match and update guards. Keep scheduling inactive during this work. Verify delivery without COD, exact COD, wrong amounts and repeat requests offline first. This blocks technical launch readiness for COD.

### FQA-OPS-01 · P2 · Recovery timing and later notification handoff

**Reproduce safely.** Read the existing 20-minute schedule evidence and the pending-payment threshold in code. Model an item becoming due right after the preceding sweep. Review the path by which later notices are emitted after persistence.

**Expected.** Staff know when a healthy sweep can handle new work, who acts on overdue or ambiguous evidence, and how customers are contacted when a necessary later update is missed.

**Actual.** A newly due payment can wait nearly 20 minutes before the next invocation, plus scheduler, provider and backlog delay. The overdue threshold is 10 minutes and the sweep processes up to three orders. A healthy scheduler can therefore still surface overdue work. The overdue count is diagnostic and does not by itself make the endpoint fail. Initial COD and paid-online notifications use durable handling. Later status and shipment messages are best effort. Ambiguous initial notifications stay in `UNKNOWN` and are excluded from blind resend. [PERF-02 analysis](perf-02-closure.md) · [Recovery implementation](../src/lib/payments/reconciliation.ts) · [Endpoint status](../src/app/api/cron/payments/route.ts) · [Notification durability review](prelaunch-final-readiness.md)

**Minimal correction.** Assign on-duty ownership, agree the alert handling and expected lag, and document a manual fallback for missed later updates. No scheduler or notification architecture change is required for this QA. Self-contained operational gate. No new P1 notification outage was observed.

### FQA-UX-01 · P2 · Existing footer contrast limitation

**Reproduce.** Open the public footer in either language. Inspect `#fff` text on the approved pink background `#f494ba`. The measured contrast ratio is about 2.14:1.

**Expected.** Footer text has sufficient contrast for legibility. **Actual.** Keyboard focus and navigation work in the observed Edge layouts. The measured colour contrast remains low. **Cause and minimal correction.** The approved palette, independent of font inheritance. If authorized later, adjust only the relevant palette tokens and retest. No QA redesign was made. This finding remains visible as a separate accessibility concern. [UX-19/20 evidence](ux19-ux20-storefront-copy.md)

### FQA-UX-02 · P3 · Mixed language in English admin order details

**Reproduce in isolation.** Use an English admin session and open an existing synthetic order. Compare the localized work/status controls with item, recipient and Nova Poshta detail labels.

**Expected.** The operator-facing details use the selected language. **Actual.** The current server-rendered detail hardcodes Ukrainian labels including `Товари`, `Клієнт` and `Сума післяплати`, beside localized controls. **Cause and minimal correction.** Move the remaining hardcoded labels into the existing admin translation structure when authorized. This does not block the technical launch on its own. [Admin order detail](../src/app/admin/orders/%5Bid%5D/page.tsx)

### FQA-UX-03 · P2 · Intermittent mobile keyboard profile navigation

**Reproduce in isolation.** In Edge at 390 px with a signed-in English customer, open the account overview. Press Tab until the visible My profile link is focused, then press Enter.

**Expected.** Keyboard activation opens the profile. **Actual.** The link received focus with a solid focus outline and a trusted activation. The profile component request returned HTTP 200, but the browser stayed on the overview in ACC-KEY. Direct profile navigation and other account journeys passed. The same check previously passed after an intermittent failure. **Suspected cause and minimal correction.** Investigate the client-side navigation transition and verify the keyboard sequence in a headed browser. If confirmed outside the harness, fix the account link transition and demonstrate repeated keyboard success. The root cause is unconfirmed and this does not block the technical launch on its own. [Historical evidence](qa-auto-01.md) · [Keyboard assertion](../scripts/verify-batch19-browser.mjs)

## Evidence and execution notes

- `coverage/final-qa-evidence/public-http.json` and `coverage/ux19-ux20-live/live.json` are relative to the QA worktree. The four public footer captures are `live-ua-390.png`, `live-ua-1280.png`, `live-en-390.png` and `live-en-1280.png` in the latter directory. Each public test uses GET only. Checkout entry was the anonymous shell.
- `coverage/final-qa-evidence/release.json` records sanitized GitHub, Vercel and carrier workflow metadata. `source-fixtures.json` holds synthetic directory, waybill, 69-status mapping, notification adapter and order-management evidence. `payment-fixture.json` records the successful payment rerun and reproduced refund gap. No personal or provider credentials belong in shared artifacts.
- The first loopback attempts stopped at stale VM fixture bindings and a synthetic cron value inherited by source-only tests. The OPS guard correctly refused the latter. Later retries exposed a shared synthetic registration address, stale label and policy expectations, and an old role fixture missing the outbox update grant. The QA-only corrections separated the affected cases, used the approved labels, matched the documented baseline outbox privileges and made the ownership check independent of browser progress. The original intermediate results remain in ignored coverage. Live database privileges were not re-probed. [Documented restricted-role contract](prelaunch-03a-technical-candidate.md)
- The most recent application production-mode build under isolated QA completed. Next warned about the nested worktree lockfile and jose compression APIs in the Edge runtime import trace. Successful auth and routing checks do not imply other browser engines were exercised.
- In one English public sample, homepage, catalog and two products returned headers in 165–306 ms and bodies in 190–319 ms across initial/repeated requests. The observed Vercel trace included Stockholm ingress and Frankfurt. The isolated 100-product workload recorded 11 statements per page at 155 ms once. Cache status and POP can vary. These observations do not distinguish an actual cold Vercel function or resumed Neon compute. [Prior PERF-02 measurements](perf-02-closure.md)
- The app harness reported 48 distinct PASS case IDs across the selected runs, excluding metadata-only LIVE entries. The surviving browser failure is ACC-KEY in `coverage/qa-auto-01/3b3cff17-91a3-419c-b575-80dbb70ff418/ACC-KEY/` with trace and screenshot. The same run passed CHECK-01/02, AUTH-03/04, Cart 02/03, PAY-05/06 and SEC-02. The other evidence runs are `eea0fada-ebff-4940-b245-05474f1a01a7` for focused checkout, payments, REV-01, delivery and credential changes, `d7f23727-8c17-4e6b-9c31-ffbfe2ff0a42` for UX-15/16 and durable COD, and `d0d28208-28bf-4ab2-a4f7-89a2b8f0bf20` for the restricted role, workload and build. Intermediate suites had harness failures. The run-level outcome is not a blanket PASS. The evidence directory includes the compact union of passed IDs in `coverage/final-qa-evidence/summary.json`.

## Live and commercial gates

Run the [operator checklist](final-qa-operator-checklist.md) once the P1 corrections and associated isolated verification are complete. Begin with physical device and Production Nova Poshta pagination, then fresh non-test Google OAuth. Use one online order for callback, Telegram, buyer email, settlement and one approved full refund. Use one guest COD order for the other Telegram path, one waybill, tracking, pickup, collection and remittance. Run no-email on that COD order only with an approved durable confirmation and receipt path. Let later bank and carrier evidence arrive before final sign-off.

Commercial launch still requires seller disclosures and current review, formal complaints and privacy intake, actual guest confirmation and fiscal receipts, agreed shipping/COD fees, cancellation/returns/refund/warranty procedures, product safety and labeling, applicable design rights, commercial hosting eligibility, public Google acceptance, recovery ownership and the provider and operator checks above. No subscription, plan, fiscalization, infrastructure or app changes were made. Free Monobank fiscalization investigation and agreed post-launch deferrals keep their existing status. [Commercial gate register](prelaunch-02-information-pages.md#commercial-launch-gates) · [Existing launch checklist](final-qa-checklist.md)

## FINAL-QA-FIX-03 follow-up

- The operator reported an actual online payment and successful waybill creation for order 0003 on November 30, 2026. The same order exposed a missing comment in admin and Telegram, stale Telegram statuses and an obsolete action button, and an initial Telegram message approximately eight minutes after payment. The local candidate adds checkout comment restoration, immediate post-commit dispatch, current-state Telegram rendering and eligibility, and a single payment confirmation timestamp. The historical comment-loss mechanism and the exact late dispatch path remain unconfirmed. [Investigation and local evidence](final-qa-fix-03.md)
- The operator accepted the detail GIF gallery. The extended size-label correction was deployed to Production at `17f1dcc5a240bb55a1984b9b0c21c731d98fd757` and public Kiki size ordering was verified in Ukrainian and English. [Size and gallery evidence](final-qa-fix-02.md#final-qa-fix-02b)
- The remaining controlled live checks include paid Telegram and comment behavior, customer email, bank settlement, refund and COD collection and remittance. Fiscal acceptance and all unresolved commercial launch gates remain open. [Updated operator sequence](final-qa-operator-checklist.md)
