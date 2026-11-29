# UX-15 / UX-16 pre-launch implementation

Production baseline `3895f8a5b6149cd3a9396e64f16d16359d1e4756`. Isolated branch `feat/prelaunch-ux15-ux16` in `coverage/prelaunch-ux15-ux16/worktree`. [Roadmap](roadmap.md) · [UX-13 / UX-14 Production acceptance](prelaunch-ux13-ux14-account-security.md#production-operator-acceptance)

## UX-15 — Made-to-order manufacturing lead time

Both locales communicate **2–4 business days after order confirmation** for manufacturing and dispatch preparation, plus carrier transit time. The product detail page shows a compact note directly below the purchase controls when the product can be ordered. Checkout shows the full timing directly above final submission. Delivery and payment has a separate manufacturing and dispatch section before the carrier details. Checkout and delivery use the same centralized copy. Pricing, availability, order confirmation, payment and dispatch behavior retain their existing rules.

## UX-16 — Product design attribution

The administrator product form has an optional designer name field. Product detail shows one muted line below the existing materials component. Empty values omit the line. The name is plain text across both locales, with a localized label, and the administrator can update or clear it. The implementation uses the existing product-attribute table and the existing product save transaction. Historic attributes remain visible as characteristics, and existing callers that omit the new field preserve the stored attribution. No designer names were seeded.

The visual reference was unavailable in the supplied context and workspace. Placement follows the written requirements using the existing storefront styles. Exact visual-reference comparison remains an operator review item.

## Verification

TypeScript, ESLint on changed source and scripts, and Git whitespace checks passed. Guarded run `f2681489-1d9f-4b23-8acb-3ad2dd5add2d` passed `UX-15-16` using Edge and disposable loopback PostgreSQL with the restricted application role. The browser checked desktop English and mobile Ukrainian, timing and carrier language on all three surfaces, placement below purchase controls and above checkout submission, and page widths. It checked that the designer field initially renders empty, enforces the length limit, saves trimmed text, renders it without markup, and clears it without affecting an ordinary product characteristic. The test confirmed checkout field validation and created zero orders.

## Release and acceptance

No schema migration, new configuration or external service is required. Production release requires separate approval. After release, verify both languages on product detail, checkout and delivery and payment, then verify optional designer entry, update and removal on an authorized product. The next phase is PRELAUNCH-01 after this batch is released and accepted.
