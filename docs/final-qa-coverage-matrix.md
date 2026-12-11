# 3D Kid Final QA coverage matrix

Application baseline `e79a68978ed5d14604d02e956bfc0004992163f3`. One numbered row is one acceptance scenario for rollup purposes. A row can represent multiple assertions and viewports. A prior PASS is reused only for the named scope. No mocked result is counted as live-provider acceptance. An established limitation can have its own failed acceptance row even when its underlying implementation checks passed.

| ID | Acceptance scenario | Classification at intake | Result | Environment and evidence |
| --- | --- | --- | --- | --- |
| 01.01 | Homepage, catalog, category, about, public account entry and both policy pages in Ukrainian and English | Targeted | PASS — newly executed | Production read-only. Public GET suite, 33 assertions overall. |
| 01.02 | Catalog empty search, category route and true missing-product 404 in both locales | Targeted | PASS — newly executed | Production read-only. Existing catalog search had no matching sample product and was noindex. |
| 01.03 | Active-only search suggestions, case handling, minimal response payload and selection/navigation | Applicable prior evidence | PASS — reused applicable evidence | QA-AUTO-01 SEARCH-01 and historical browser evidence. Public smoke did not type in suggestions. |
| 01.04 | Localized product title, description, materials and price presentation | Applicable prior evidence | PASS — reused applicable evidence | QA-AUTO-01 CAT-01/CAT-02 and UX-12. New HTTP checks sampled two active products and did not require optional material data on every product. |
| 01.05 | Color gallery, selected variant image, universal/placeholder fallback, option restoration and keyboard/zoom | Applicable prior evidence | PASS — reused applicable evidence | QA-AUTO-01 GALLERY-01, CAT-01/CAT-02 and UX-12 accepted variant restoration. |
| 01.06 | Explicit color/size combinations, absent and unavailable combinations, variant absolute/minimum price, stable IDs and filament availability | Targeted | PASS — newly executed | Isolated PostgreSQL DB-VARIANTS, DB-SORT, DB-MATERIALS and Edge CAT-03. |
| 01.07 | No purchase for unavailable variants, selection warnings and server rejection | Targeted | PASS — newly executed | Edge CAT-03, DB-ORDER/DB-MATERIALS. UX-12 operator accepted no-purchasable-variant warning. |
| 01.08 | Designer attribution and admin editor, palette/colon, approved manufacturing panel and wording | Targeted | PASS — newly executed | UX-15-16. Optional designer line, actual editor save/clear and product/checkout timing. |
| 01.09 | Mobile favorite geometry/44 px target, toggle, no incorrect navigation, touch and desktop behavior | Applicable prior evidence | PASS — reused applicable evidence | PRELAUNCH-03A UX-17-18 run at 360, 390, 430 and 1280 px on unchanged product-card source. |
| 01.10 | Mobile static poster/no premature GIF, Play/Pause/replay, animated and static cards, arrows/swipe, desktop hover/reduced motion | Applicable prior evidence | PASS — reused applicable evidence | PRELAUNCH-03A UX-17-18, including GIF request interception and both label languages. |
| 01.11 | Physical smartphone touch, scrolling, storefront and populated checkout | Human/device | MANUAL REQUIRED | M01. Chromium emulation and historical desktop acceptance do not cover the operator's physical device. |
| 02.01 | Registration validation, duplicate email, mocked verification and single proof redemption | Targeted | PASS — newly executed | AUTH-02 restricted database proof and AUTH-03 browser registration. Existing-email behavior uses an intentional generic reply. |
| 02.02 | Login/logout, invalid credentials, secure cookie and session invalidation | Targeted | PASS — newly executed | AUTH-01, SEC-CREDENTIALS and accepted UX-13/14 operator result; bilingual invalid password flow in QA-AUTO-01 AUTH-08 and UX-10. |
| 02.03 | Reset flow, expired/reused proof, old-session invalidation | Targeted | PASS — newly executed | AUTH-04, SEC-CREDENTIALS and prior UX-13/14 accepted password change. |
| 02.04 | Profile editing, password change, localized validation | Applicable prior evidence | PASS — reused applicable evidence | UX-11 and UX-13/14 operator acceptance plus QA account/profile checks. |
| 02.05 | Google-only setup, email change and both proofs, conflicting email, deliberate link and stable identity | Targeted | PASS — newly executed | ACCOUNT-EMAIL and SEC-CREDENTIALS. Mock Google and mailbox capture. Prior real mailbox and currently linked account acceptance remain applicable. |
| 02.06 | Fresh non-test Google account and final published branding, deliberate live linking if still open | Actual provider | MANUAL REQUIRED | M02. External/Production and verification are operator-reported setup, not an observed fresh live sign-in. |
| 02.07 | Favorites across sessions, unauthorized access and role/account boundaries | Targeted | PASS — newly executed | SEC-01 includes idempotency and restricted-role account isolation. Prior FAV-01 and operator 12/12 cover UI and synchronization. |
| 02.08 | Order history, authenticated details, guest signed status and unowned resources | Targeted | PASS — newly executed | CHECK-01/02, ACC-01 and PAY-06. Only synthetic accounts and order links. |
| 03.01 | Cart add/remove/quantity, separate variants, selected images, subtotal and persistence | Applicable prior evidence | PASS — reused applicable evidence | QA-AUTO-01 GALLERY-01/CART-02/03 and PRELAUNCH-03A. |
| 03.02 | Cart stale prices/availability, revision, guest merge, guest/account isolation and concurrent retries | Targeted | PASS — newly executed | CART-01 and SEC-01 restricted PostgreSQL. |
| 03.03 | Bilingual checkout form, required and invalid contact/delivery fields and preserved draft | Targeted | PASS — newly executed | CHECKOUT-VALIDATION, DB-VALIDATION, UX-11 evidence. |
| 03.04 | Guest no-email COD and signed-in checkout with correct prefill/alternate recipient, immutable snapshot and accepted order | Targeted | PASS — newly executed | CHECK-01/02 in local Edge. DB-COD and DB-ORDER verify authoritative stored details independently. |
| 03.05 | Production no-email durable confirmation and receipt | Operator decision then actual provider | MANUAL REQUIRED | M05 and M07. Local checkout with no email does not prove a durable compliant alternative. |
| 03.06 | City/point selector behavior, shipping method switching and payment options | Targeted | PASS — newly executed | DEL-01/02 plus BUG-04 previously accepted Production interactions. No actual submission to carrier. |
| 03.07 | Policy links in populated checkout, draft preserved, registration privacy link | Applicable prior evidence | PASS — reused applicable evidence | UX-20 run `d2bb6662-82a6-4612-8719-65d51156b99f`; public registration privacy link also freshly checked. |
| 03.08 | Server order totals, snapshots, stale/invalid variant, repeated requests, concurrency and transient loss | Targeted | PASS — newly executed | Local DB-ORDER, DB-COD, PAY-01/03/04 and DB-MATERIALS. |
| 04.01 | Invoice amount/currency, reference, hosted redirect and no application collection of full card data | Targeted | PASS — newly executed | DB-ORDER, PAY-01 and synthetic hosted response. No card data used. |
| 04.02 | Paid, pending, failed, expired, interrupted and transient provider/recovery states | Targeted | PASS — newly executed | PAY-01–04 restricted PostgreSQL with mocked responses. |
| 04.03 | Signed success, unsigned/invalid/oversized/mismatched callback handling, duplicate/out-of-order and late evidence | Targeted | PASS — newly executed | PAY-07 mocked signed HTTP route and PAY-03 serialized transitions. |
| 04.04 | Cancellation, received full reversal, refund-review evidence and preserved captured funds until verified reversal | Targeted | PASS — newly executed | REV-01 and in-memory Monobank payment fixture. |
| 04.05 | Automatic recovery of a missed finalized-payment refund event | Gap | FAIL | FQA-PAY-01. A confirmed capture is no longer scheduled and no operator reconciliation action for a missed reversal is exposed. Reproduced with a synthetic reversal. |
| 04.06 | Creating a partial refund in the storefront or admin | Unsupported | NOT APPLICABLE | There is no refund initiation UI or partial balance workflow. Inconsistent/partial evidence is put under review. |
| 04.07 | Live online payment, merchant capture, settlement, full refund and buyer credit | Actual provider | MANUAL REQUIRED | M03 and M04. Mocked outcomes and the storefront cannot attest to settlement or credit. |
| 05.01 | Initial COD status, local server amount, no online invoice and initial durability | Targeted | PASS — newly executed | Local DB-COD, PAY-01 and DEL-02, plus PRELAUNCH-01 outbox evidence. |
| 05.02 | COD confirmation/cancellation before shipment, forbidden transitions and admin/Telegram concurrence | Targeted | PASS — newly executed | Order operations source fixture with stubs. |
| 05.03 | City/branch/locker classification, later pages, street/number search, rapid input, changing city/method and stale refs | Targeted | PASS — newly executed | BUG-04 directory fixture plus current DEL-01/02. Previously accepted Production directory behavior excluded later-page checkout selection. |
| 05.04 | Rate-limit/failure handling and manual-address fallback with no valid carrier refs | Targeted | PASS — newly executed | DEL-01/02 tested carrier outage and manual branch/locker checkout; BUG-04 proof/fallback restrictions. |
| 05.05 | TTN auth and construction, COD/declared amounts and stored refs, concurrency, duplicate guard and ambiguity | Targeted | PASS — newly executed | BUG-04 TTN fixture uses fake transport and database. |
| 05.06 | Tracking mapping, delivered versus paid, duplicate/stale tracking, COD amount evidence and supported return states | Targeted | PASS — newly executed | Nova Poshta status fixture covered 69 cases. Carrier outcome taxonomy still needs live evidence. |
| 05.07 | Store-side tracking/collection reconciliation while scheduled shipping sync remains inactive | Operator decision and workflow gap | FAIL | FQA-COD-01. Current admin can open tracking and manage fulfillment stage. It has no action to import carrier/COD evidence. |
| 05.08 | Production pagination in populated checkout | Human/live directory | MANUAL REQUIRED | M01; pass only when a later branch and a later locker can be selected. |
| 05.09 | Actual COD order, TTN, carrier tracking, COD collection and bank remittance | Actual provider | MANUAL REQUIRED | M05 and M06; use one controlled order when authorized. |
| 06.01 | Telegram initial COD/online templates, correct multiline and literal characters, admin link/actions | Applicable prior evidence | PASS — reused applicable evidence | REV-01 and PRELAUNCH-01 local formatter and outbox payload evidence. |
| 06.02 | Registration, verification, recovery, security, order/payment/shipment email templates | Applicable prior evidence | PASS — reused applicable evidence | QA-AUTO-01 EMAIL-01 reported 44 localized templates; UX-13/14 had real account security email acceptance. Full provider delivery not implied. |
| 06.03 | Durable enqueue, independent COD recovery, known-unsent retry, expired lease and UNKNOWN fence | Targeted | PASS — newly executed | UX-15-16 local Edge, actual database and intercepted provider path, plus PRELAUNCH-01 release evidence. |
| 06.04 | Ambiguous transport classification and provider temporary/permanent failures, acknowledgment and safe escaping | Targeted | PASS — newly executed | Mock delivery adapters and PRELAUNCH-01/REV-01 Telegram text evidence. |
| 06.05 | Inline later order/shipment notices and closure when provider fails | Applicable prior evidence | PASS — reused applicable evidence | Supported best-effort effects only, outside the durable initial outbox. See PRELAUNCH-01 evidence and FQA-OPS-01. |
| 06.06 | Twenty-minute Worker, ten-minute overdue threshold and existing runtime compatibility | Applicable prior evidence | PASS — reused applicable evidence | OPS-03C, PERF-02, technical release and current code. Timing/ownership still require a decision. No Production cron invocation in Final QA. |
| 06.07 | Verify on-duty recovery ownership, UNKNOWN/ambiguous handling and daily operator evidence | Operator decision | MANUAL REQUIRED | M07; no forced external failure or resend. |
| 06.08 | Actual Telegram comments for both paths and buyer order/payment email | Actual provider | MANUAL REQUIRED | M03/M05, with prior accepted account emails excluded from repeat. |
| 07.01 | Admin sign-in/access, product create/edit and safe archive/delete with existing order history | Targeted | PASS — newly executed | CAT-03 admin UI, APP-PG 1/3/9 in current isolated suite. |
| 07.02 | Category taxonomy and editing full localized product/admin attributes, approved images and variant controls | Applicable prior evidence | PASS — reused applicable evidence | QA-AUTO-01 CAT-01/GALLERY-01, product variant releases and UX-16. No live Blob writes performed. |
| 07.03 | Orders list/detail, comments, fields, status/cancellation and payment diagnostics/date filters | Targeted | PASS — newly executed | ADMIN-FILTER and REV-01, prior accepted order ops for status workflow. Merchant-initiated refund and delivery states separate. |
| 07.04 | Confirmed-collections semantics across 13 unpaid/failed/cancelled/sandbox/COD/paid/refunded/review fixtures | Targeted | PASS — newly executed | REV-01 current synthetic dashboard. Prior operator accepted its zero total for cancelled unpaid evidence. |
| 07.05 | Admin purchase prevention, private resources and restricted DB role permissions | Targeted | PASS — newly executed | SEC-01/CAT-03 and SEC-02 restricted-role checkout writes, owner immutability and rollback refusal. |
| 07.06 | Current ETA, tracking settlement, full refund and operational review through existing admin/provider cabinets | Actual provider | MANUAL REQUIRED | M03–M07. No full refund button, COD-paid control or shipping status refresh button in current application. |
| 08.01 | Server session enforcement, admin authorization and cross-account privacy | Targeted | PASS — newly executed | AUTH-01, SEC-01/02, PAY-06, locally guarded admin and CHECK-01/02. Application functional checks only. |
| 08.02 | Credential changes, password/email proof expiry/reuse/collisions, rate limits and origin/CSRF | Targeted | PASS — newly executed | SEC-CREDENTIALS, AUTH-02, ACCOUNT-EMAIL, SEC-03; exact isolated credentials only. |
| 08.03 | Authoritative price/quantity, unsafe/invalid input acceptance guards, critical operation duplicates | Targeted | PASS — newly executed | DB-ORDER/DB-VALIDATION and PAY-01/03/04, existing isolated assertions. |
| 08.04 | Webhook authentication, safe public payloads and no payment or provider secrets in QA evidence | Targeted | PASS — newly executed | PAY-07 and allowlisted/guarded runner. No live security probing. |
| 08.05 | Exhaustive vulnerability assessment, intrusive testing and all user-data paths | Out of Final QA scope | NOT TESTED | Functional acceptance and documented reviewed paths only. No Production intrusive testing. |
| 09.01 | Bilingual checkout validation, customer-facing payment/status and policy page language | Targeted | PASS — newly executed | CHECKOUT-VALIDATION, PAY-02 and public bilingual GET. |
| 09.02 | Footer typography/font inheritance, white customer text, no shadows, tab order and original social layout | Targeted | PASS — newly executed | Current Production Edge at 390/1280 in both locales, compared to accepted baseline. |
| 09.03 | Bilingual policy text, approved return layout, social URLs and account/checkout links | Applicable prior evidence | PASS — reused applicable evidence | UX-20 focused Edge run against the latest policy copy plus fresh public text/SEO. |
| 09.04 | Footer white-on-pink readability and contrast | Known limitation | FAIL | FQA-UX-01. #fff on #f494ba, approximately 2.14:1. Original approved palette preserved. |
| 09.05 | Application-wide localization including admin details | Targeted | FAIL | FQA-UX-02. The English admin order detail has Ukrainian-only fields and sections in current source, alongside translated controls. |
| 09.06 | Canonical metadata, shared locale URL behavior, OG locale metadata, Product structured data, sitemap and robots | Targeted | PASS — newly executed | Current public read-only HTTP. Cookie-selected languages share canonical URLs. Policies provide OG locale alternates; no standalone translated URL/hreflang pair is published. Local SEO-01 regression supports SSR. |
| 09.07 | Repeated public fetch response, render and image/animation loading | Targeted | PASS — newly executed | Public GET and Edge smoke, PERF-02/UI matrix for earlier render and UX-17/18 for guarded GIF fetch. Timing is descriptive. |
| 09.08 | Statistically controlled hosted cold/warm RTT, Core Web Vitals and separate provider latency | Evidence gap | NOT TESTED | PERF-02D is a spot check. A fresh HTTP connection is not evidence the Vercel function or Neon was cold. |
| 09.09 | Additional engines, assistive technology and all UI strings exhaustively | Evidence gap | NOT TESTED | Edge was available. Consumer and admin localization checks are representative. |
| 09.10 | Mobile keyboard activation of the account profile link | Targeted | FAIL | FQA-UX-03. ACC-KEY reproduced the historical intermittent navigation timeout in isolated Edge. Direct profile access passed. |
| 10.01 | GitHub ref, exact Vercel Production deployment and public regional trace | Targeted | PASS — newly executed | GitHub Vercel status 8164669832 for e79a689 and public response `fra1`. |
| 10.02 | Public UA/EN GET journeys including checkout entry, both information routes, sitemap and desktop/mobile footer | Targeted | PASS — newly executed | Public GET and isolated headless Edge evidence. Anonymous shell only for checkout in Production. |
| 10.03 | Production authenticated administration and raw Production data checks | Restricted | BLOCKED | No direct Production DB access or unprovided admin credentials. Reviewed by permitted local authority and guarded environment evidence. |
| 10.04 | Production cross-page populated checkout and final human storefront acceptance | Human/provider | MANUAL REQUIRED | M01–M07; application interaction on real customers/accounts/orders was excluded from automated Production checks. |
| 10.05 | Commercial disclosures, complaint/privacy intake, fiscalization, hosting, policies and product safety | Operator decision | MANUAL REQUIRED | Existing project legal and launch gates. QA documentation cannot close these. |
| 10.06 | TypeScript, ESLint, whitespace, guarded schema checks and optimized build | Targeted | PASS — newly executed | Worktree checks and local production-mode build. Build warnings are recorded in the report. |

Key records are linked in the [Final QA report](final-qa-report.md). The [operator checklist](final-qa-operator-checklist.md) sequences manual participation and provider evidence.

## FINAL-QA-FIX-02 evidence

The original rows remain historical. The operator's identifiers FQA-UX-01 and FQA-UX-02 in this batch refer to size ordering and the requested detail GIF feature. The earlier contrast and mixed-admin-language findings remain separately documented and open.

| Scenario | Outcome | Evidence |
| --- | --- | --- |
| M01.1 Mobile UX | PASS — operator reported | 24/24. Homepage/navigation 5/5, catalog 7/7, product details 6/6, cart/checkout 6/6. Standard size ordering remains pending a live spot check of this correction. |
| M01.2 Branch/locker search by address and number and destination selection | PASS — operator reported | Live Production search and selection. The operator did not observe a continuation control. |
| FQA-NP-01 continuations and large result sets | PASS — newly executed, mocked | 50-result pages, exact-number query, later-page selection proof, duplicate suppression, stale requests, failures and rate limiting. Historical Irpin evidence applies. Live continuation is conditional on a broad matching query. |
| FQA-UX-01 size order and FQA-UX-02 detail gallery | PASS — newly executed, local | Focused Edge at 360/390/430/1280 px, static size fixtures, recorded deferred media requests, catalog regression and screenshots. Physical-phone spot check remains open for these changes. [Implementation and retest](final-qa-fix-02.md). |
| M02 Public Google OAuth | PASS — operator reported | 6/6. Fresh authentication, no warning, published branding, account entry, logout and repeat sign-in to the same account. Deliberate account linking remains separate if still pending. |
| M03.1 Online checkout preparation | PASS — operator reported | 8/8 through comment entry. Earlier Monobank payment and settlement history was reported separately. M03.2 payment submission and subsequent live checks remain open. |

## FINAL-QA-FIX-02B

| Scenario | Outcome | Evidence |
| --- | --- | --- |
| FQA-UX-01 on FINAL-QA-FIX-02A | FAIL — operator reported and independently reproduced | Public Kiki displayed large before small in both locales on `7c6fd06`. [Reproduction and correction](final-qa-fix-02.md#final-qa-fix-02b) |
| FQA-UX-02 on FINAL-QA-FIX-02A | PASS — operator reported | Product detail GIF and fullscreen behavior accepted. |
| FQA-UX-01 on FINAL-QA-FIX-02B | PASS — newly executed, local | Kiki/Dragon labels in both languages on mobile and desktop, with focused source checks for ambiguous and custom labels. [Evidence](final-qa-fix-02.md#final-qa-fix-02b) |

## FINAL-QA-FIX-01 retest

The original rows above retain the findings on the deployed baseline. These candidate rows add separate evidence while live acceptance remains open.

| Original finding | Candidate verification | Result | Evidence |
| --- | --- | --- | --- |
| 04.05 / FQA-PAY-01 | Stored-invoice admin refresh reconciles a full reversal missed by cron. Repeat, concurrent refresh and webhook, partial/invalid evidence and provider outage preserve verified history. | PASS — newly executed | Isolated Monobank source fixture and restricted-role admin browser scenario. Existing REV-01 metric checked before and after. |
| 05.07 / FQA-COD-01 | Stored-waybill admin refresh updates delivery and conditionally records exact COD collection. Missing, mismatched, deleted/returned, concurrent and repeat evidence remain guarded. | PASS — newly executed | Isolated carrier source fixtures and restricted-role admin browser scenario. Existing REV-01 metric checked between phases. |
| 05.07 / FQA-COD-01 | The merchant's live tracking feed actually supplies a reliable explicit collection status with a usable matching amount. | MANUAL REQUIRED | M06. Require matched live NovaPay evidence. If the feed cannot supply the necessary facts, store-side COD reconciliation remains blocked. |
| 04.07 / M04 and 05.09 / M05–M06 | Live cabinet operations, buyer collection, refund credit and merchant settlement or remittance. | MANUAL REQUIRED | The same approved online and COD test orders. See the [operator checklist](final-qa-operator-checklist.md). |

## FINAL-QA-FIX-03

| Scenario | Result | Evidence |
| --- | --- | --- |
| FQA-UX-01 extended Kiki size order | PASS — prior public verification | Both languages on Production `17f1dcc5a240bb55a1984b9b0c21c731d98fd757`. The earlier failed operator spot check is retained above. |
| FQA-UX-02 inline and fullscreen GIF | PASS — operator reported | Previously accepted in Production. |
| M03.2 payment confirmation and waybill creation | PARTIAL — operator reported | Live payment and TTN for order 0003 only. These facts do not close Telegram, email, settlement, refund, or the separate COD checks. |
| FQA-NOT-01/02/03/04 on the incident baseline | FAIL — operator reported | Missing comment in admin and Telegram, stale statuses and work action, and initial Telegram around eight minutes after payment. [Local investigation](final-qa-fix-03.md) |
| FQA-NOT-01/02/03/04/05 candidate | PASS — newly executed, isolated | Edge run `292a6ade-b742-4998-8036-753aa2c035b1`, restricted-role checks and focused source fixtures. The historical order's missing comment and exact dispatch cause remain unconfirmed. [Implementation and run evidence](final-qa-fix-03.md) |
| Paid/COD Telegram and email delivery, payment settlement, refund, COD collection/remittance, fiscal acceptance | MANUAL REQUIRED | Continue the controlled operator sequence after a separately approved release. [Operator checklist](final-qa-operator-checklist.md) |

## FINAL-QA-FIX-04

| Scenario | Verification |
| --- | --- |
| ADMIN-01 | Targeted restricted-role order edit, claim exclusion, audit and mocked waybill request. The additive migration requires separate release authorization. |
| GIF-PERF-01 | Targeted Edge recovery and activation checks. The original GIF remains transfer-bound under throttling. Animated WebP was measured locally. |
| GIF-UX-01 | Targeted Edge gallery and fullscreen checks at 360, 390, 430 and 1280 CSS pixels, with portrait, square and landscape fixtures. |
| FINAL-QA-FIX-03 regression | Notification functional assertions completed. The candidate's notification journey failed its sign-in hydration guard. The detached Production baseline and separate candidate sign-in scenarios passed. |

[Results and evidence](final-qa-fix-04.md)

## FINAL-QA-FIX-04B

| Scenario | Verification |
| --- | --- |
| Verified checkout and outage | Signed city and pickup, both pickup types and payment methods, blocked manual fallback, wrong city/type and tampered labels, stale lookup protection, explicit number selection and session-scoped draft restoration. |
| Incomplete paid order repair | Synthetic raw Dnipro locker order without refs, corrected canonical destination, eligibility, mocked waybill, active and unresolved claim protection, audit, and payment and ownership preservation. |
| Sign-in | Passed Ukrainian and English desktop and mobile journeys and the original notification journey with the strict hydration assertion after the account shell correction. |
| Migration | Checksum-pinned artifact, restricted-role audit permissions, schema parity, and disposable migration and reset rehearsal. Hosted approval remains separate. |

[Delivery verification evidence](final-qa-fix-04.md#final-qa-fix-04b--verified-nova-poshta-checkout-and-repair)
