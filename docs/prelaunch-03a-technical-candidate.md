# PRELAUNCH-03A — Technical-only release candidate

## Baseline and scope

On November 30, 2026, GitHub `redesign-3dkid-v2` and the latest successful Vercel-authored Production deployment `8151696652` both identified `e4c8f1bc279c5e6b89b037e1fb21316b72078c32`. The public storefront returned HTTP 200 from Vercel Frankfurt. This is the direct parent of the isolated branch `release/prelaunch-03a-technical` in `coverage/prelaunch-03a-technical/worktree`. [Vercel deployment status](https://api.github.com/repos/mrAlexrti/3dkidShop/deployments/8151696652/statuses)

The technical branch reuses the PRELAUNCH-01 manufacturing panel and translations, the designer-credit palette and colon, and the durable initial COD outbox changes. The mobile product-card code and mobile-only CSS come from the combined candidate. The focused QA helpers are reused from those source commits. The checkout scenario checks the current Production information surfaces in both locales.

The existing delivery page copy, public policy routes, footer and related checkout and account links remain at the deployed baseline. The combined candidate `7b8c59775220025b800506828f52fd091637bd1b` remains available on `feat/prelaunch-ux17-ux18-mobile` with the approved page design, seller name, return branch and three-profile layout. There are no database migrations, dependencies, infrastructure or workflow changes.

## Verification

TypeScript, changed-file ESLint, Git whitespace and the optimized Next.js build passed. The build reported the nested-worktree lockfile warning and completed. Both selected Edge scenarios passed in run `2eac1ee4-c51a-4eac-90d0-096d9851fd9b` with disposable loopback PostgreSQL, the restricted runtime role and mocked providers.

- `UX-15-16` verified the Ukrainian mobile and English desktop manufacturing panel, designer placement and edit persistence, and the legacy delivery page and three customer footer links. `/privacy` returned 404 in both locales. The new checkout policy links, returns block and privacy sitemap entry were absent. A synthetic COD order queued both notification channels. Mocked email delivered once, the known-unsent Telegram attempt retried and the expired ambiguous send stayed in `UNKNOWN`.
- `UX-17-18` verified 360, 390 and 430 px touch and 1280 px desktop layouts, guest and account favorites, localized GIF controls, deferred GIF fetching, gallery gestures, product navigation, desktop hover and reduced motion.
- The reviewed Production diff also confirms unchanged public policy, footer, account, sitemap and cron source paths. The only changes under `src` are the extracted technical features.

## COD recovery and rollback

The technical candidate writes the initial COD notification rows in the order transaction and can attempt delivery after commit. The existing cron recovers due rows independently of payment status. The documented restricted-role grants on `OrderNotification` include `SELECT`, `INSERT` and `UPDATE`. The rollback deployment reads the same event, channel keys, and state and can continue picking up candidate-created rows. Keep the existing database, attempts and delivery receipts. Known-unsent attempts follow retry policy and ambiguous or expired attempts remain in `UNKNOWN` for manual review. Previously approved hosted Worker evidence comes from PERF-02. This review does not include a live grant probe, provider send or cron trigger. [Existing Worker evidence](perf-02-closure.md)

## Deferred decisions

- The subsequent legal-content candidate should make the Ukrainian edit cutoff explicitly refer to submitting at checkout and make the two order-terms headings equivalent. Mandatory seller location and identifier disclosures, legal content approval, return and complaint intake, privacy intake, order confirmation, fee and refund policies remain open.
- Review available free Monobank fiscalization options separately. Receipt obligations and the path for email-free buyers remain unresolved. Checkbox, PRRO and other fiscalization integrations are outside this release.
- Commercial hosting eligibility remains open. Vercel plan upgrades and subscription purchases are outside this release.
- Final QA retains operator browser and provider acceptance, Google OAuth, payment and settlement, delivery and tracking, recovery ownership, product safety and design-rights gates. Promo codes and all agreed post-launch work remain deferred. The technical candidate requires approval of its exact SHA before any push or deployment.
