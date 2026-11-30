# UX-19 correction and UX-20

The release is based on Production `1f64ce14f356d555108c74a45330b43069cf2a2a`. The footer stylesheet matches the approved `8d2171ea890c711261bd24711a70b8f789b594d6` version after removing the two Customer information dark-color rules. This removes the intervening shared text shadow and navigation focus override. The customer heading and links use the original white color and shared hover and focus styles.

## Typography and contrast

The footer inherits the storefront's existing `--font-body` token. The storefront uses Comfortaa 700 and the root/admin theme is separate, as described in the [storefront design handoff](BATCH_1_1_REPORT.md#sitecontent-contract). A change to the storefront token flows through to all footer sections. The existing token scope and font settings are preserved.

The original palette uses white `#ffffff` on pink `#f494ba`, approximately **2.14:1**. The restored footer retains that contrast limitation and its original white keyboard outline. This release does not establish WCAG contrast compliance. [W3C contrast guidance](https://www.w3.org/WAI/WCAG21/Techniques/general/G18)

## Customer copy

Approximate visible word counts include headings and labels. The delivery count uses the card-enabled version.

| Page | Ukrainian | English |
| --- | ---: | ---: |
| Privacy | 614 → 456 | 663 → 495 |
| Delivery, payment and returns | 429 → 384 | 499 → 459 |

The privacy policy retains the listed data categories and uses, legal bases, Google sign-in details, actual payment, carrier, email and notification recipients, processing outside Ukraine, browser storage, retention, protective measures and customer rights. Delivery copy retains the payment availability condition, manufacturing lead time, seller and returns information, existing carrier and regulator links and the four return steps. The terms distinguish order status, payment confirmation and confirmation for production. Withdrawal from online purchases, exchanges of nonfaulty goods and defective-goods remedies remain distinct.

Seller disclosures, formal privacy and complaint intake, and the existing fiscal and commercial requirements are still open. [Release gates](prelaunch-02-information-pages.md#commercial-launch-gates)

## Focused verification

TypeScript, changed-file ESLint, stylesheet parsing, Git whitespace and the optimized Next.js build passed. The focused Edge scenario `PRELAUNCH-02` passed in run `d2bb6662-82a6-4612-8719-65d51156b99f`. It used a disposable loopback database and mocked providers. It checked footer typography, keyboard focus and font inheritance in both languages at 390 and 1280 px, both information pages, return details, social links, canonical and sitemap entries, registration and checkout links, and draft preservation. Screenshots are in the worktree's `coverage/prelaunch-02-information-pages/` folder.
