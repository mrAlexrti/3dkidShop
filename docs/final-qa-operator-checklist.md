# 3D Kid Final QA operator acceptance

This checklist is for the authorized store operator. The QA baseline is `e79a68978ed5d14604d02e956bfc0004992163f3`. The coverage matrix records the automated and prior operator evidence. [Coverage matrix](final-qa-coverage-matrix.md) · [Existing launch gates](final-qa-checklist.md)

## Prerequisites and sequence

1. Resolve the technical blockers in the Final QA report before booking live operations. Confirm the deployed follow-up SHA and the approved payment, receipt, return, fee, confirmation and fulfillment procedures for controlled testing. Confirm commercial hosting eligibility and merchant permissions before commercial use.
2. Complete M01 on a physical phone and M02 with an operator-controlled fresh Google account. Keep the account and consent record for the online test if convenient. No test order is needed for either.
3. Complete M03 with one authorized low-value online order. Use one unit of an existing active, fulfillable variant and an operator-controlled mailbox. Use a different short QA comment from M05. Hold fulfillment for M04 under the approved test plan.
4. M04 follows capture. Confirm actual settlement first if the merchant procedure permits it, then refund the same order and wait for acknowledgment and buyer credit. Keep settlement and refund evidence separate. M05 may run concurrently while the bank confirms M04.
5. Complete M05 with one approved guest COD order and one shipment to a consenting controlled recipient. Complete M06 once the parcel is accepted, picked up and remitted. Include the no-email path in this order only after the durable guest confirmation and fiscal receipt arrangements are approved.
6. Review M07 with the assigned operations owner. Then sign off the technical outcome and record any commercial gates still open.

Default budget is **two real orders**, one online and one COD. No third order is planned. If the approved provider or receipt process cannot combine settlement and refund, or cannot accommodate the no-email test, record the affected case as pending and get specific authorization before any extra operation. One real payment or shipment is enough to test each provider's main operation. Do not induce errors in live services.

For evidence, record the QA case, date/time and timezone, deployed SHA, language, browser/device, redacted or locally mapped references, status and observations. Evidence retained privately may include the operator's own order and provider records. Remove names, addresses, phones, mailbox addresses, credentials, payment details, signed status URLs and message/cabinet links from shared artifacts.

## M01 · Physical phone and Nova Poshta pagination

**Purpose and prerequisites.** Verify real touch and scrolling behavior, label readability and the remaining BUG-04 Production pagination scenario. Use a physical smartphone with a current browser and a fresh guest session. Use real cities and carrier listing data, with no customer information or order submission.

1. Open the homepage and switch between Ukrainian and English using the header language control. Open **Каталог / Catalog**, a product with animation, and one without. Confirm stable layout, gallery swipe and arrows, and no navigation when touching the favorite target. A signed-out favorite prompt is sufficient here. On the animated card, verify a static poster before Play, visible playback, Pause returning to the poster, and successful replay.
2. Open an available product, select a valid variant, add one unit to the guest cart, and open checkout. Read the 2–4 business-day panel and open the delivery and privacy links. Go back and confirm the variant and checkout selections remain. Inspect the four customer footer destinations and configured social links. Check touch and text readability, including the known footer contrast limitation.
3. In checkout, select Nova Poshta branch delivery. Pick a live city with enough results to show **Показати більше / Show more**. Record the first-page count, load the next page, select a newly loaded branch and confirm that the displayed street/number is the one chosen. Repeat for parcel lockers in a city with adequate results. Change city and delivery type, confirm a prior selection is cleared, and choose a fresh result. Include at least one street fragment and one point-number search. If an input returns only one page, choose a larger result set.
4. Stop before submitting the order. Clear the guest cart or close the isolated session. No admin changes, cabinet access, financial operation or shipment is required.

**PASS:** Both destination types paginate and a later-page row is selectable, changing city/type clears the prior row, policy navigation retains the draft, touch targets and playback behave as expected, and no purchase was submitted. **FAIL:** Any later-page results stop prematurely, a stale/wrong location remains selected, a core touch task is blocked, or opening policy links loses the draft. Retain redacted video or screenshots of first and later pages, the final selection and site locale.

## M02 · Fresh Google OAuth and public branding

**Purpose and prerequisites.** Verify live publication with an operator-controlled Google account never listed as a test user or previously linked to this store. External/Production and branding verification are operator-reported. Use a fresh browser profile. Keep the existing scopes and credentials.

1. Open **Особистий кабінет / My account** in the footer, which leads to sign-in for a guest. Follow the existing Google sign-in button. Verify the expected store branding and domain, the consent prompt's published privacy policy if displayed, and the expected basic identity scopes. Note any test-user or unpublished-app warning.
2. Finish sign-in and verify return to `www.3dkid.shop` and the correct private account. Sign out, then sign back in using the same Google identity. Verify the same account and no unexpected duplicate account or merge. If QA-04.06 deliberate live linking is still open, use a separately controlled, signed-in existing account and its **Мій профіль / My profile** Google link control. Verify the app prompts for the intended identity and that signing back in still opens the intended account. Reuse the previously accepted UX-13/14 evidence for already-linked sign-in and change-of-email proofs.
3. Record the public behavior and, if the authorized operator can open the branding console, the final publication state and approved homepage/privacy domains. No payment, shipment or production admin action is involved. Sign out and close both private sessions.

**PASS:** Fresh eligible account obtains access with correct identity, published branding and scopes, and returns consistently to the same account. If deliberate linking is still in scope, it must preserve the intended account and avoid any unintended merge. **FAIL:** Access is limited to test users, branding remains unpublished or wrong, an unexpected scope appears, or sign-in links the wrong account. Capture redacted branding and completion evidence only.

## M03 · Online payment, customer email and paid Telegram

**Purpose and prerequisites.** Exercise actual Monobank capture, the accepted online order and customer/administrator messages. An authorized store operator and consenting payer use one controlled signed-in account, its controlled email mailbox, a valid pickup point, one available low-value item and the approved receipt practice.

1. Open the product through **Catalog**, choose one variant, add one unit, and enter checkout. Confirm prefilled data, expected options and the checkout total. Select online card payment and use a two-line synthetic comment such as `QA ONLINE <gift>` then `Keep *stars* & text`. Submit once under authorization. The official provider page must show the same currency and exact amount.
2. The authorized payer completes payment in the provider's interface. On return, verify one order reference and a confirmed payment, with no status confusion about production. Open **My account → My orders** and check that the order appears once with the expected variant and amount. Do not start another order if a callback is delayed.
3. In **Admin → Orders** (`/admin/orders`), find the exact order reference and open it. Compare payment and fulfillment separately, including exact total, customer comment and order lines. In the Monobank merchant cabinet, match capture for the same payment, amount and currency. Record capture separately from later settlement. Where other orders are active, reconcile the confirmed collection contribution rather than relying on the whole-dashboard delta alone.
4. Verify the paid-online Telegram message has the exact literal comment, line break, order and total, and only one initial paid notification. Verify the authorized recipient receives the applicable order/payment email, with the correct sender, language, order and amount, and that its authorized order link works. Follow the approved fiscal receipt process independently. An order or payment email alone is not evidence of a fiscal receipt.
5. Retain redacted storefront, merchant capture, admin, Telegram and mailbox evidence. Hold fulfillment for M04 and do not create a waybill for this test.

**PASS:** One merchant capture matches one accepted order, correct amounts/variant appear throughout, and essential Telegram and customer email arrive as expected. **FAIL:** Amount differs, payment succeeds without a consistent order, capture duplicates, expected operational notification or customer email is missing, or the approved receipt process cannot be followed. Run no second payment to resolve an unclear outcome. Escalate with the reference.

## M04 · Bank settlement, full refund and reconciliation

**Purpose and prerequisites.** Separate paid, settled, cancelled and refunded states. Use the exact M03 references, authorized merchant and bank access, approved settlement/receipt/refund procedures and an unshipped test order.

1. In the merchant cabinet and authorized business-bank evidence, reconcile the captured operation with the settlement payout or ledger. Record gross amount, documented adjustments and net bank credit separately. If settlement has not posted, leave this part pending. Do not infer settlement from storefront or merchant capture alone.
2. If the approved closure requires cancelling fulfillment, open the test record in **Admin → Orders** and use the existing status control to select **Скасовано / Cancelled** while it is still eligible. Compare the recorded paid status and contribution before the refund. Changing fulfillment status cannot initiate a Monobank refund.
3. Under merchant authorization, use the provider's existing refund operation on the matched payment for the approved full amount. Keep the provider's outcome and reference. If the result is ambiguous, stop and verify with Monobank before any repeat.
4. Once provider evidence is final, compare the merchant record, the buyer's refund credit, the Admin payment state and the contribution to **Confirmed collections**. Record resolution of the corresponding receipt workflow. Escalate a missing storefront reconciliation rather than expecting the pending-payment scheduler to continually re-query finalized captures.
5. Keep the original records. No repeat refund, partial refund or deletion is part of the test.

**PASS:** Actual settlement is evidenced, exactly one authorized full refund is confirmed, the buyer receives the matching refund, and the accepted collection is removed once refund evidence reaches the store. **FAIL:** Captured and settled amounts cannot be reconciled, a final provider refund remains paid in the storefront with no approved repair route, or the refund is inconsistent, duplicated or unconfirmed. Keep separate statuses and evidence for delayed bank settlement and buyer credit.

## M05 · Guest COD, live Telegram and one TTN

**Purpose and prerequisites.** Verify a real COD order and waybill for a consenting controlled recipient. Confirm COD availability, approved shipping/COD fees, sender setup, receipt and confirmation channels, parcel contents and lawful handling. Confirm how the operator will track and close the order before creating a waybill. Use a guest browser, one item, one provider-backed branch, and provider-accepted contact details controlled by the test parties.

1. Select the item and choose Nova Poshta branch delivery from the live picker. Select COD. Enter a distinct two-line synthetic comment such as `QA COD <parcel>` then `Keep *literal* & text`. Confirm the quoted total. Leave email blank only with the approved durable no-email path. Otherwise use a controlled mailbox and leave the real no-email case open.
2. Submit once. Record the reference and verify the guest order status link and durable confirmation through the agreed channel. Verify the initial COD status, no online invoice, and exactly one actual Telegram order notification with the comment and line break. A blank email must not be persisted as someone else's address or produce an email delivery attempt.
3. Open **Admin → Orders**, compare the order amount, selected delivery, items and comment. Where the agreed workflow calls for it, use **Взяти в роботу / Take into work** in the admin order. Confirm it changes fulfillment without recording a collection. Use **Створити ТТН / Create waybill** once on that record. Compare stored TTN and tracking link with the shipment in the authorized Nova Poshta cabinet. Verify the destination, carrier fee payer and **Сума післяплати** against the authorized order and waybill. No duplicate booking.
4. If TTN creation becomes ambiguous, check the carrier cabinet for an existing waybill before doing anything else. Keep the review marker, escalate using the approved procedure and avoid a second save. Cancel an unused label only through the authorized carrier process under the test plan. Never close a test shipment by deleting its order.

**PASS:** One guest COD order, approved confirmation, one initial Telegram message and one matching waybill at the expected amount, without any online payment attempt. **FAIL:** Missing confirmation, incorrect status/collection/recipient, unexpected provider side effect, duplicate booking or ambiguity with no authorized escalation. Record the masked order and waybill references, verified fee payer and amount, and order/Telegram/waybill screenshots with personal data removed.

## M06 · Tracking, delivery, COD collection and remittance

**Purpose and prerequisites.** Continue M05 with the same shipment and no extra order. The operator needs the parcel, the designated recipient, the provider cabinet and the explicitly approved manual tracking and accounting path while scheduled sync is inactive.

1. Hand over the authorized parcel. From the order's Nova Poshta block, open **Відкрити трекінг Нової Пошти / Open Nova Poshta tracking**. Match the waybill and check accepted, in-transit, ready-for-pickup and delivered states in tracking or the provider cabinet. Compare the storefront's order and delivery state using only the authorized operating procedure. The current admin order UI has a tracking link and order-stage control. It has no refresh or COD-paid action.
2. The authorized recipient collects the shipment and pays the agreed COD amount. Compare the amount, carrier fees and collection evidence with M05. Separately compare NovaPay remittance and the actual bank credit or approved payout record when available. Physical delivery alone does not prove collection.
3. The operator closes fulfillment only after the records support it. If a state, collection or refund is missing from the storefront, follow the approved reconciliation workflow. Do not enable scheduling, invoke a private cron route or edit application records directly for this test.

**PASS:** Shipment tracking, delivery, confirmed collection and separate remittance agree, and the approved process can operate and reconcile the expected store state. **FAIL:** a wrong payment or delivery state, wrong amount, inability to reconcile or safely close, or unexplained remittance discrepancy. Pending carrier payout remains pending evidence. Retain redacted carrier milestones, collection and remittance proof.

## M07 · Operational handoff

**Purpose and prerequisites.** Operator with existing read-only access to payment diagnostics, Cloudflare recovery logs and provider delivery evidence. No synthetic failure or real retry is needed.

1. Review one normal scheduled Worker invocation and verify both payment and notification recovery results using authorized views. Compare due/overdue and backlog with the expected twenty-minute cadence and the existing ten-minute threshold. Record the owner's accepted response when a recovery is late.
2. Show who handles notification `UNKNOWN`, payment review and ambiguous waybill outcomes. Walk through matching a record to external evidence and what the owner does when certainty is unavailable. Confirm the fallback for cancellations and tracking/status messages. Use runbook examples or redacted evidence.
3. Record whether the existing manual carrier workflow covers M06 and whether the refund path covers M04. Keep unresolved legal, receipt, hosting, safety and ownership decisions in the commercial gate register.

**PASS:** Authorized staff can identify and reconcile each review case without duplicate effects and have agreed escalation ownership and timing. **FAIL:** Recovery results cannot be inspected, automatic resend is treated as safe for uncertain receipt, or an essential operation has no actionable owner. Retain redacted timestamps and the documented operating decision. No external mutation is required.

Historical manual tests for accepted account password/email changes, favorites and earlier mobile styling do not need a duplicate provider run. Optional mailbox/client breadth, authorized live media administration, and follow-up search-index appearance remain separate if the operator chooses to close them. [Historical roadmap](roadmap.md)
