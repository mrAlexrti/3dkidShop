# UX-17 / UX-18 — Final mobile storefront refinements

## Combined candidate

The local baseline is PRELAUNCH-02 at `b0fae2f5a1b8212d3d370536373489901efd630c`. Its parent is PRELAUNCH-01 at `4b7fe79da4f58a7bf8fb2d57a9b8b68a632cb32d`. This batch is on `feat/prelaunch-ux17-ux18-mobile` in `coverage/prelaunch-ux17-ux18-mobile/worktree`. The full candidate for the subsequent release review includes both earlier batches, both mobile changes and the reviewed social-profile layout. [PRELAUNCH-02 implementation](prelaunch-02-information-pages.md) · [PRELAUNCH-01 handoff](prelaunch-final-readiness.md)

GitHub’s `redesign-3dkid-v2` and the latest Vercel-authored Production deployment `8151696652` identify `e4c8f1bc279c5e6b89b037e1fb21316b72078c32`. The live response was served by Vercel. [Production record](https://api.github.com/repos/mrAlexrti/3dkidShop/deployments/8151696652/statuses)

## Implementation

- **UX-17.** The shared storefront product-card favorite uses a 34 px circle and 19 px heart at the storefront’s mobile breakpoint of 680 px. The 44 × 44 px button retains its image corner, keyboard focus and pressed state. Desktop retains its 44 px face and 20 px heart. The card image link and the favorite, gallery and media buttons are siblings.
- **UX-18.** Touch cards initially render their static gallery image. Selecting Play mounts the existing unoptimized animated-image overlay. Pause removes the overlay and restores the underlying image. Play may restart a GIF. Selecting another gallery image clears the request. The existing mobile visibility, connection and reduced-motion checks govern the control and overlay. Desktop hover and focus continue to use the existing behavior.
- **Delivery page.** Instagram, Telegram and YouTube use the footer’s administrator-managed URL resolver, shared icons and safe external link attributes. Each available profile gets the same pink circle, icon size and label spacing. YouTube and Telegram are social profiles. Formal complaint and privacy intake remain open.

## Evidence

Run the two focused scenarios with `npm.cmd run qa -- --id UX-17-18 --id PRELAUNCH-02`. They use the isolated Next.js build, Edge, a disposable loopback PostgreSQL cluster and mocked providers. The GIFs are local browser fixtures. The delivery page is checked in both languages at both viewport sizes.

TypeScript, changed-file ESLint, staged whitespace checks and the optimized Next.js build passed. Next.js reported the nested-worktree lockfile warning and completed the build. `PRELAUNCH-02` passed in run `0c98d7cb-036a-4f91-9a8d-31aabae279ab`. The final `UX-17-18` browser retry passed in run `010e4c5f-40f1-4979-a920-ce47491adb65` against the same optimized build and a fresh isolated database after stabilizing the driver’s touch coordinates.

At 360, 390 and 430 px Edge verified the reduced favorite face, its touch target and gallery clearance, guest add/remove, real touch swipe and no accidental product navigation. A signed-in mobile favorite also persisted and was removed. The two animated fixtures started independently, used the localized labels and generated no GIF request before play. Pause restored the poster and Play loaded the overlay again. The static fixture showed no media button. Desktop verified the original dimensions, hover playback and pointer leave at 1280 px. Reduced motion suppressed playback on touch and desktop.

Catalog captures are in the worktree’s `coverage/prelaunch-ux17-ux18/` folder. The delivery-page captures are in `coverage/prelaunch-02-information-pages/`. The original one-profile captures are in the same relative folder in the PRELAUNCH-02 worktree. Catalog comparisons use the baseline’s 44 px face and 20 px heart and the current mobile and desktop captures.

## Release gates

Public deployment approval and commercial launch approval are separate decisions. The combined candidate is for release review. Mandatory seller disclosures, order confirmation and fiscal receipts, shipping/COD policy, formal contacts, privacy decisions, product safety, commercial hosting and provider acceptance still require operator action. This batch requires no migration, new dependency or hosted configuration. [Launch gates](prelaunch-02-information-pages.md#commercial-launch-gates) · [Final QA](final-qa-checklist.md)
