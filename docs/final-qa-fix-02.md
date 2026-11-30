# FINAL-QA-FIX-02 · Sizes, carrier search and product gallery

GitHub and the Vercel Production deployment both reported `f973f78d61fcdc293ac47defc93e71ceec5bbb09`, deployment `8171630341`. This candidate is on `fix/final-qa-ux-size-np-search` in `coverage/final-qa-fix-02/worktree`. Its commit is recorded in the release handoff. [Verified baseline deployment](https://vercel.com/3dkid-shop/3dkid-shop-y8ut/EW6f56dM8DMBkHtb89M9WZsBtKhT)

## Size order

The native variant serializer gave persisted `displayPosition` priority over its existing standard size metadata. The legacy explicit-price variant path returned values in query order. Both now use the same standard size rank from the saved equivalent labels, before any display position. Missing standard sizes are skipped. Custom sizes follow standard sizes and are ordered by explicit `displayPosition`. A tie or missing position retains the supplied order until an administrator assigns distinct positions. No translation, price or ID determines the order of differently ranked sizes. The existing native reorder controls and the added legacy custom-size position field save to the same column. There is no migration, data backfill, color-order change or automatic variant selection.

## Nova Poshta search

Production operator testing confirmed branch and locker searches by address and exact number and successful destination selection. The operator did not see a continuation control. The source confirms search-driven checkout, a 50-row provider request, branch/locker filtering, a continuation after a nonempty provider page, cross-page deduplication, and explicit incomplete-result messaging on repeated provider pages or the page cap. An empty provider page ends the search, while a short or filtered page can still offer continuation. New synthetic cases returned 50 rows before a later matching destination, compared exact-number and later-page references, and exercised client-side duplication and stale responses. Irpin live evidence already established distinct later results. No checkout functionality changed. Provider search and actual results still depend on the live directory and supported warehouse types. No new Production directory operation was needed. [BUG-04 and Irpin evidence](bug-04-novaposhta-integration.md)

## Product detail animation

The detail page reuses the existing product GIF URL and uses the primary product photo or local placeholder as a static poster. The animation sits once at the end of the active photo gallery. Opening the page renders the existing first photo without requesting the GIF. Activating the final item, including through arrows or swipe, starts the GIF. Opening its lightbox starts playback there. Reduced-motion users see the poster until Play. Stop removes the GIF and shows the poster. Leaving the item or closing the lightbox unmounts playback. The animation uses contain sizing and has no photo zoom control. Ordinary photos retain their existing zoom and navigation. Catalog playback and storage remain unchanged.

## Verification

- Optimized Next.js build and unchanged catalog GIF/favorites scenario passed in `2d740fe1-a446-4d61-8e70-28a6509fdff4`. The combined run's product-gallery case reached the photos-only control and revealed that it reused a catalog fixture with an animation. The fixture was reset explicitly. The isolated gallery rerun `8a0f0d78-9055-4c04-b5ac-12c92b920e07` passed against the same application build and a fresh database.
- Edge measured zero GIF requests before activation and one after activation at 360, 390, 430 and 1280 CSS px in Ukrainian and English. The same test verified inline/fullscreen stop and restart, leaving/reopening, arrows, Escape, fullscreen touch swipe, ordinary photo zoom, reduced-motion Play override, no duplicate GIF item when changing sizes, selected variant price and image, and photos-only rendering.
- TypeScript, changed-file ESLint, Git whitespace, isolated restricted-role guards, the size-order regression and the expanded synthetic directory regression passed. The size fixture verifies reverse and sparse standard order, custom positions, locale equivalence, stable variant identity and prices, color order, and the size editor persistence mapping. Existing local database permissions cover `displayPosition`.
- Screenshots are `coverage/final-qa-fix-02/gallery-en-390.png` and `coverage/final-qa-fix-02/fullscreen-en-1280.png` within the worktree. Sanitized browser measurements and test logs are under `coverage/final-qa-fix-02-evidence/`. No push, deployment, hosted database access or live provider transaction occurred.

## Operator acceptance

### FINAL-QA-FIX-02B

On Production `7c6fd06b57a9d002a4b4ba41c939dd5f8157c9b8`, operator acceptance of FQA-UX-01 failed. A read-only Kiki check reproduced `Великий Кікі → Маленький Кікі` in Ukrainian and `Big Kiki → Little Kiki` in English. The original matcher only recognized whole labels. The shared matcher now recognizes complete descriptors within longer labels, gives multiword descriptors priority and restricts single-letter aliases to standalone labels. Conflicting ranks across either language fall back to existing custom-size positions. Both native and legacy paths share this matcher. Existing product records need no correction.

The operator confirmed FQA-UX-02 GIF gallery and fullscreen acceptance on Production. **PASS — operator reported.** The follow-up contains no GIF implementation change.

The focused source regression passed for exact Kiki names, Ukrainian gender variants, embedded English and Ukrainian labels, multiword descriptors, sparse sizes, aliases, and conflicting or custom labels. Optimized build and disposable PostgreSQL/Edge run `1bc6b66d-afa0-420a-bf44-7ca67c0d4d1d` passed for the exact Kiki and native Dragon patterns in both languages at 390 and 1280 px. Post-deployment evidence is kept locally under `coverage/final-qa-fix-02b-release/` in the isolated worktree.

- M01.1 mobile UX PASS 24/24, with homepage/navigation 5/5, catalog 7/7, product detail 6/6 and cart/checkout 6/6. Existing findings are retained. The correction and new GIF behavior need a narrow physical-phone spot check after release.
- M01.2 Production address/number search and destination selection passed. Live continuation visibility was not confirmed and a broader query is only needed if verifying continuation or investigating a missing eligible point.
- M02 public Google OAuth PASS 6/6. Successful authentication, no testing or unverified warning, correct branding, account entry, logout and repeat login to the same account.
- M03.1 online checkout preparation PASS 8/8. Actual submission remains pending. Prior live Monobank payment and bank settlement were operator-reported historical evidence. M03.2 through M07 remain outstanding as applicable.
- The merchant is investigating fiscalization separately. The reported Monobank PRRO tax-authority API option still needs availability, pricing and technical confirmation. All earlier legal, fiscal and commercial gates remain in place.

[Updated operator checklist](final-qa-operator-checklist.md) · [Coverage matrix](final-qa-coverage-matrix.md#final-qa-fix-02-evidence) · [Historical Final QA](final-qa-report.md)
