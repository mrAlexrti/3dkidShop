# UX-15 / UX-16 Production release

Production baseline `3895f8a5b6149cd3a9396e64f16d16359d1e4756`. Isolated branch `feat/prelaunch-ux15-ux16` in `coverage/prelaunch-ux15-ux16/worktree`. [Roadmap](roadmap.md) · [UX-13 / UX-14 Production acceptance](prelaunch-ux13-ux14-account-security.md#production-operator-acceptance)

## UX-15 — Made-to-order manufacturing lead time

Both locales communicate **2–4 business days after order confirmation** for manufacturing and dispatch preparation, plus carrier transit time. The product detail page shows a compact note directly below the purchase controls when the product can be ordered. Checkout shows the full timing directly above final submission. Delivery and payment has a separate manufacturing and dispatch section before the carrier details. Checkout and delivery use the same centralized copy. Pricing, availability, order confirmation, payment and dispatch behavior retain their existing rules.

## UX-16 — Product design attribution

The administrator product form has an optional designer name field. Product detail shows one muted line below the existing materials component. Empty values omit the line. The name is plain text across both locales, with a localized label, and the administrator can update or clear it. The implementation uses the existing product-attribute table and the existing product save transaction. Historic attributes remain visible as characteristics, and existing callers that omit the new field preserve the stored attribution. No designer names were seeded.

The visual reference was unavailable in the supplied context and workspace. Placement follows the written requirements using the existing storefront styles. Exact visual-reference comparison remains an operator review item.

Release preflight confirmed that the existing `ProductAttribute` table stores one product-level `3dkid:designer` value. The optional designer field is separate from the materials and localized description fields. The credit sits between materials and purchase options as a muted, text-only line. The Ukrainian copy uses **Дизайн — …** and English uses **Designed by …**. Blank names omit the credit. The candidate has no palette icon or equivalent, and contains no attribution URL field. Review a link separately if an individual license calls for it.

The pre-release deployment at `3895f8a5b6149cd3a9396e64f16d16359d1e4756` is the rollback candidate. The schema remains compatible. If designer metadata is entered after release, the older storefront could display the reserved key and value in the generic characteristics list. Check this storefront effect before rolling back. [Previous Vercel deployment](https://vercel.com/3dkid-shop/3dkid-shop-y8ut/D1t4sGTCqr5x5AnzBUEjfPMYiE9s)

## Verification

TypeScript, ESLint on changed source and scripts, and Git whitespace checks passed. Guarded run `f2681489-1d9f-4b23-8acb-3ad2dd5add2d` passed `UX-15-16` using Edge and disposable loopback PostgreSQL with the restricted application role. The browser checked desktop English and mobile Ukrainian, timing and carrier language on all three surfaces, placement below purchase controls and above checkout submission, and page widths. It checked that the designer field initially renders empty, enforces the length limit, saves trimmed text, renders it without markup, and clears it without affecting an ordinary product characteristic. The test confirmed checkout field validation and created zero orders.

## Production release evidence

- Preflight passed. The clean candidate `e4c8f1bc279c5e6b89b037e1fb21316b72078c32` directly descended from `3895f8a5b6149cd3a9396e64f16d16359d1e4756`. The fetched GitHub branch, Vercel Production record and publicly served baseline asset agreed. The diff matched the approved scope. The only push was a normal fast-forward of `redesign-3dkid-v2`. GitHub independently reported the exact candidate afterward.
- Vercel reported Production success for `e4c8f1bc279c5e6b89b037e1fb21316b72078c32` at **21:28:04 UTC on November 29, 2026**. Deployment ID `dpl_HHao9hSu8R3mu2YJSruuHqe1SSPQ` and Vercel-authored GitHub Production deployment `8151696652` identify the release. [Vercel record](https://vercel.com/3dkid-shop/3dkid-shop-y8ut/HHao9hSu8R3mu2YJSruuHqe1SSPQ) · [Deployment URL](https://3dkid-shop-y8ut-n1oju5xfn-3dkid-shop.vercel.app)
- Ten public GET checks returned HTTP 200 with localized titles and no obvious error or unexpected challenge. The routes were `/`, `/catalog`, `/product/monstryk-kiki`, `/checkout` and `/delivery-payment` in Ukrainian and English. Both catalog pages linked to the checked product. Kiki and delivery and payment showed **2–4 business days after order confirmation** and separate carrier transit time in both locales, confirming the intended public build. Checkout verification covered its localized title and anonymous loading shell. Responses showed Frankfurt execution via `fra1`. [Public storefront](https://www.3dkid.shop)
- No schema migration, new dependency or configuration change was required. Vercel and Neon Frankfurt, `DATABASE_URL`, the restricted database role, the Cloudflare recovery Worker, the `*/20 * * * *` payment cron and inactive Nova Poshta synchronization were preserved. Verification used public reads and deployment metadata. No Production attribution was entered.

## Outstanding operator acceptance

Verify the populated checkout in both languages, compare the product layout to the approved visual reference, and verify authenticated designer entry, edit and clearing on an authorized product. Public HTTP evidence covers the server responses. The original release evidence and roadmap remain in the detached `coverage/prelaunch-ux15-ux16/release-evidence` worktree.

## Operator visual corrections in PRELAUNCH-01

The operator identified the simplified checkout message and the missing palette and colon on November 29, 2026, and approved incorporating both corrections into the same local PRELAUNCH-01 batch. Checkout now has the complete Ukrainian and English made-to-order copy, a pastel panel, two subtle dividers, decorative HeartHandshake and Clock icons, and bold timing directly before submission. The compact product and delivery timing retain their approved wording. The product line uses a decorative 15 px Palette icon and the localized **Дизайн:** / **Design:** label in muted 12 px text. The editable `3dkid:designer` value, blank-value omission, placement, materials component and variant selectors are preserved. A designer URL remains a license-specific follow-up.

Focused Edge run `2c4ed8e5-7bfa-48e4-ba4b-e94dd855c868` passed with 1280 px English and 390 px Ukrainian layouts, both checkout icons and dividers, bold timing, localized navigation, administrator editing and clearing, and checkout validation. Desktop and mobile images are saved in the PRELAUNCH-01 worktree under `coverage/prelaunch-final-readiness/`. The correction had no separate deployment. [PRELAUNCH-01 report](prelaunch-final-readiness.md#verification-and-release-requirements) · [Final QA checklist](final-qa-checklist.md)
