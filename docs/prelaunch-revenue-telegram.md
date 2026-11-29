# Pre-launch fixes — confirmed collections and Telegram comments

**Production deployed · REV-01 operator acceptance passed**

Application baseline `b63fdf260420c08f71d195bded79dcbf9f3a65e1`. [BUG-04B Vercel deployment](https://vercel.com/3dkid-shop/3dkid-shop-y8ut/iQuATMek6dV9sZP1ut6HopJZygt5)

The operator accepted BUG-04 on Production. Irpin and another city, branch and locker delivery, `Василя Стуса`, `Стуса`, locker number 21403, delivery-type and city changes, rapid input, and English all passed. Later-page selection already passed local automation and live provider verification. Manual Production pagination remains a Final QA item. Historical incident attribution remains unknown. Nova Poshta synchronization stays inactive, and Cloudflare payment recovery stays at `*/20 * * * *`. The ten-minute overdue threshold follow-up remains open.

## REV-01 — administrator confirmed collections

The dashboard's “Revenue” tile previously summed `Order.total` over `operationalOrderWhere`. That predicate controls order visibility for accepted and historical orders. It does not prove payment. It included cancelled unpaid orders, pending or failed online payments, unpaid COD and fully refunded totals. The dashboard order count and recent orders retain their existing scope. The code contains one financial aggregate and no independent revenue chart, date filter, or average-order-value calculation.

The tile is now labeled **Confirmed collections** in both locales, with a caption explaining its order scope and refund exclusions. It sums the recorded order total for accepted and eligible legacy orders only when the stored amount has positive collection evidence:

- Online payment needs a provider, validated `PAID` state and `paidAt`. Sandbox payments are excluded.
- COD needs a recognized COD payment method and `paidAt`, with status unset or `PAID`. Delivery, completion and order acceptance alone do not constitute payment.
- Fulfillment cancellation does not change the result for a verified payment. A subsequent full refund removes the order even when its historical `paidAt` is retained. A known partial or inconsistent refund snapshot sets `REFUND_RECONCILIATION_REQUIRED`. The amount under review is omitted because the order schema has no verified partial refund balance. These attempts and other non-operational payment-review rows remain in their existing diagnostics.

Example with 13 synthetic orders. The old rule would sum ₴1,807.33, including a ₴333.25 cancelled unpaid fixture. The new total increased by **₴400.00**, made up of ₴100.25 paid online, ₴200.50 captured on a cancelled order, ₴49.25 paid COD and ₴50.00 paid on a completed order. Cancelled unpaid, pending/failed, fully refunded, held for refund review, sandbox, and completed unpaid fixtures contributed zero. The metric is an all-time confirmed-order indicator. Settlement, fees, refund reconciliation and unaccepted payment review require separate evidence. [Dashboard](../src/app/admin/page.tsx) · [Collection filter](../src/lib/payments/acceptance.ts) · [Monobank evidence](../src/lib/payments/mono-state.ts)

## Telegram — customer comment on new orders

Checkout already sent the optional comment, validated it as a string and stored it in `Order.comment`. COD renders and sends the new-order message after commit. Paid Monobank acceptance renders the same template when it stores the transactional outbox row. The formatter's notification order type omitted the field, and the Telegram message never read it.

The shared formatter now renders a localized section on Telegram `ORDER_CREATED` only. It trims outer whitespace, normalizes line endings, omits blank comments and limits the displayed excerpt to 800 UTF-16 units, using an ellipsis when truncated. The checkout input and full stored comment are unchanged. The body budgets space for the excerpt and existing admin link under Telegram's 4,096-character limit, without cutting surrogate pairs at the truncation boundary. Telegram keeps its existing plain-text transport and disabled link previews. HTML and Markdown remain literal. Telegram clients may still recognize a plain URL written in the comment. [Shared formatter](../src/lib/notifications/templates.ts) · [Telegram Bot API](https://core.telegram.org/bots/api#sendmessage)

Before, a new-order message showed the order summary and admin link. Now a comment such as the following appears between them when present.

```text
Коментар клієнта:
Будь ласка, відправте замовлення після 18:00.
```

Administrator Telegram remains Ukrainian for both checkout paths. English formatter copy is available and tested. Email and later status messages stay unchanged. No extra send, outbox rewrite, retry change or `UNKNOWN` replay is introduced. Existing outbox rows keep their stored payload. The existing best-effort inline COD delivery gap remains a separate review item.

## Release review and operator acceptance

TypeScript passed. Focused QA-AUTO-01 run `212318b8-5829-4a7f-9f83-d0d7efcd4476` passed REV-01 with Edge and disposable loopback PostgreSQL under the guarded harness. The dashboard matched each of the 13 expected contributions. The report's historical external locker failure entry predates the operator's BUG-04 acceptance. The source QA register now reflects that acceptance. The separate mocked checkout acceptance suite passed with the comment assertions for COD, paid online outbox delivery, retries, ambiguous outcomes, empty and long comments, and literal markup. No real Telegram messages were sent.

No schema migration, historical order changes, new configuration, infrastructure change or dependency update is required. Compare the admin card with a known unpaid cancellation and a captured cancellation before and after a verified full refund if separately authorized. During authorized Final QA, verify one COD and one paid-online Telegram message with multiline comments, and check one empty comment. Keep manual Production pagination, real TTN creation, COD shipment acceptance, live tracking, Monobank payment, refund and settlement as separate gates.

## Production release evidence

- Previous GitHub Production ref and latest successful Vercel Production deployment SHA were both `b63fdf260420c08f71d195bded79dcbf9f3a65e1`. Vercel reported the baseline through GitHub Production deployment `8149613534`. The candidate worktree was clean at `f074c73c405c757b47dc9e7fe771f871f1553b0c`. Ancestry and whitespace checks passed. The baseline-to-candidate diff contained only the approved dashboard, collection selector, shared Telegram formatter, translations, QA scripts and documentation. The local Production ref at `76621cf01ebe482bfee9a80aaed4a4b5b9dfed22` was also an ancestor of the baseline.
- The Production branch fast-forwarded to the approved candidate. The single normal push updated only `redesign-3dkid-v2`, and `git ls-remote` independently confirmed `f074c73c405c757b47dc9e7fe771f871f1553b0c` afterward.
- The existing Vercel Git pipeline completed the Production deployment at **19:11:18 UTC on November 29, 2026**. Vercel deployment ID `dpl_JAQFPD78LxdqrAik7BNCRfPzqqQV` corresponds to the exact candidate SHA. The Vercel commit status and GitHub Production deployment `8149983657` both reported success. [Vercel deployment record](https://vercel.com/3dkid-shop/3dkid-shop-y8ut/JAQFPD78LxdqrAik7BNCRfPzqqQV) · [Deployment URL](https://3dkid-shop-y8ut-mo4bifgni-3dkid-shop.vercel.app)
- Public read-only HTTP smoke passed on `/` and `/catalog` in Ukrainian and English. All four requests returned HTTP 200, the expected HTML language tag and localized page headings. Each catalog response contained seven distinct product links. No server error markers or authentication challenges appeared in those responses. The public homepage referenced the new `4658-0037a4b97d3698e5.js` chunk, which served the candidate's collection labels and Telegram comment copy. This corroborated the Vercel deployment record for the public domain. These checks covered server responses and public assets. The operator subsequently verified the authenticated dashboard. [Public storefront](https://www.3dkid.shop)
- The source labels **Підтверджені надходження** and **Confirmed collections** communicate the metric. The Ukrainian caption's **архівні** may suggest archived orders, whereas **legacy** refers to eligible historical records. Both captions could communicate more explicitly that an order under partial or inconsistent refund review contributes zero when the remaining collection cannot be verified. The 13-order fixture remains ₴1,807.33 under the previous rule and ₴400.00 with the corrected rule. Treat the tile as an operational indicator of verified collections. Accounting revenue, net profit and financial reconciliation require separate evidence.
- The release made no infrastructure, credential or schedule changes. Vercel requests ran in `fra1`. Neon Frankfurt, the existing `DATABASE_URL`, the restricted application role, the Cloudflare recovery Worker, the `*/20 * * * *` payment cron and inactive Nova Poshta synchronization were preserved. No migration, new secret, environment variable or plan change was applied. The release verification used no direct Production PostgreSQL connection and performed no order, payment, refund, shipment or notification operation. Existing outbox payloads were preserved and no historical notifications were regenerated.

### REV-01 Production operator acceptance

**PASSED.** The operator confirmed eight products, five categories, two orders and **UAH 0** in Confirmed collections. Both historical cancelled unpaid orders remain visible at **UAH 275** each. The previous calculation would have displayed **UAH 550**. The corrected localized label appeared.

### Outstanding operator acceptance

- Actual COD and paid-online Telegram comments, including a multiline comment and an empty comment during separately authorized Final QA.
- BUG-04 manual Production pagination, real Nova Poshta TTN creation, COD shipment acceptance and live tracking.
- Actual Monobank payment, refund and settlement acceptance.
- Notification durability gaps, compatibility of the ten-minute overdue payment threshold with the twenty-minute polling schedule, and commercial hosting eligibility.

The deployment evidence was first recorded in the detached `coverage/prelaunch-revenue-telegram/release-evidence` worktree. This copy adds the operator's REV-01 acceptance.
