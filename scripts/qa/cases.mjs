// An evidence marker is emitted only after all assertions for that case pass.
export const cases = [];
function add(group, area, rows) {
  for (const [id, qa, expected, marker] of rows) cases.push({id, qa, area, group, expected, marker});
}
add("database", "cart", [
  ["CART-01", "QA-13", "Merge variants exactly once, enforce ownership and revisions, refresh prices and remove deleted items.", "PASS UX-09 bounded cart, atomic"],
]);
add("database", "payment", [
  ["PAY-01", "QA-06/09/13", "Reuse abandoned invoices cross-session and reconcile changed checkout, COD and concurrent submissions.", "PASS UX-09 abandoned invoice,"],
  ["PAY-02", "QA-06/09/13", "Recover expiration without a webhook and failed invoices; handle timeout, rate limit and uncertain deactivation in QA locales.", "PASS UX-09 expiration without"],
  ["PAY-03", "QA-06/09/13", "Handle late and out-of-order payment evidence, deduct once and preserve later cart additions and independent orders.", "PASS UX-09 payment wins removal race,"],
  ["PAY-04", "QA-06/09/13", "Fence uncertain invoice creation and late handoff; reject a revoked session.", "PASS UX-09 unpublished create"],
]);
add("database", "auth", [
  ["AUTH-01", "QA-01/02/14", "Verify exact credentials, canonical origin, Secure cookie, session persistence and revocation.", "PASS exact credentials via Auth.js"],
  ["AUTH-02", "QA-02", "Reject mismatch and oversized passwords without consuming verification proof; commit one concurrent redemption.", "PASS registration match and Unicode"],
]);
add("database", "security", [
  ["SEC-01", "QA-05/10", "Reject cross-account and replayed claims, make favorites idempotent and enforce shared rate limits.", "PASS concurrent restricted-role guest claims"],
  ["SEC-02", "QA-10", "Verify restricted database role, immutable order ownership and guarded rollback.", "PASS restricted runtime role, immutable order ownership"],
]);
add("account-security", "security", [
  ["SEC-CREDENTIALS", "QA-03/04", "Serialize credential changes and validate session, mailbox, collision and replay protections in loopback PostgreSQL.", "PASS guarded account security actions"],
]);
add("database", "performance", [
  ["PERF-00", null, "Measure stable catalog statement count on 100 synthetic products with variants and materials.", "PASS workload: 100 products"],
]);
add("database", "catalog", [
  ["DB-VARIANTS", "QA-11", "Create only the configured combinations and keep absolute prices and stable IDs.", "PASS APP-PG 1:"],
  ["DB-SORT", "QA-11", "Sort catalog rows by the lowest effective variant price before pagination.", "PASS APP-PG 5:"],
  ["DB-MATERIALS", "QA-11", "Resolve AND/OR material alternatives, reject stale checkout and preserve unrelated variants.", "PASS Batch 1.8.1: restricted directory"],
]);
add("database", "checkout", [
  ["DB-ORDER", "QA-06/08/09", "Keep historical variant and price snapshots, reject stale prices and retry the same mocked Mono invoice.", "PASS APP-PG 4:"],
  ["DB-COD", "QA-06", "Accept a configured item at its server-authoritative price without opening an online invoice.", "PASS APP-PG 7:"],
  ["DB-VALIDATION", "QA-06", "Reject malformed direct checkout payloads with localized, safe field errors.", "PASS direct checkout rejects invalid payloads"],
]);
add("fixture", "checkout", [
  ["EMAIL-01", "QA-02/03/06/08", "Render and validate all 44 localized branded email templates without mail delivery.", "PASS 44 localized HTML/plain-text templates,"],
]);
add("fixture", "catalog", [
  ["SEARCH-01", "QA-11", "Check indexed search data for active-only suggestions, case insensitivity and minimal payloads.", "PASS product suggestions: active-only,"],
]);
add("fixture", "branding", [
  ["GALLERY-01", "QA-11/12", "Exercise color-specific galleries, selected prices, cart images, keyboard, touch and zoom in both locales.", "PASS Batch 1.8A: color galleries,"],
  ["MOTION-01", "QA-11/12", "Exercise grid alignment, touch autoplay, reduced motion and offscreen gallery behavior.", "PASS addendum and UX-04: actual React/DOM"],
]);

const componentBrowser = process.env.BATCH19_EDGE || "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe";
export const fixtureCommands = {
  "EMAIL-01": ["scripts/verify-ux08-emails.ts"],
  "SEARCH-01": ["scripts/verify-product-search.ts"],
  "GALLERY-01": ["scripts/verify-cart-drawer.ts", componentBrowser, "--color-images"],
  "MOTION-01": ["scripts/verify-cart-drawer.ts", componentBrowser, "--addendum"],
};
add("browser", "auth", [
  ["AUTH-03", "QA-02", "Register via captured mobile UA email; verify resend, change address and password validation.", "PASS UX-08 mobile Ukrainian email,"],
  ["AUTH-04", "QA-03", "Reject expired and used recovery links, revoke old sessions and accept the new password.", "PASS expired and used recovery proof"],
  ["AUTH-05", "QA-04", "Exercise mock Google PKCE, nonce, state, identity collisions and deliberate linking.", "PASS mock Google code/PKCE"],
  ["AUTH-06", "QA-04", "Set a native password from Google and verify both email-change proofs while preserving identity.", "PASS Google account adds native credentials,"],
  ["AUTH-07", "QA-02/10", "Throttle registration without enumerating accounts or sending excess messages.", "PASS database-backed registration throttle"],
  ["AUTH-08", "QA-14", "Preserve rejected sign-in values and allow correction without persisting credentials in UA and EN.", "PASS UX-10 generic invalid password and email,"],
]);
add("browser", "cart", [
  ["CART-02", "QA-13", "Synchronize desktop and mobile sessions through mutations, logout/relogin and account switching.", "PASS UX-09 two independent authenticated sessions,"],
  ["CART-03", "QA-13", "Keep guest items safe across missing Web Locks, denied IndexedDB and merge replay.", "PASS Guest cart without Web Locks,"],
]);
add("browser", "checkout", [
  ["CHECK-01", "QA-06/07/10", "Create a COD guest order without email; verify private cache, access and guest merge boundaries.", "PASS guest checkout with NULL email,"],
  ["CHECK-02", "QA-06/08/10", "Prefill checkout, preserve guest cart, honor alternate recipient/email and verify immutable snapshots and claims.", "PASS checkout prefill, guest cart"],
]);
add("browser", "payment", [
  ["PAY-05", "QA-09/13", "Resume authorized payment cross-device; recover expired invoices with localized guidance.", "PASS authorized cross-device payment status,"],
  ["PAY-06", "QA-08/09/10", "Open guest and signed-in signed receipts without leaking private data or order access.", "PASS guest and signed-in receipt links"],
]);
add("browser", "account", [
  ["ACC-01", "QA-08/10", "Render authorized counts, order histories, bounded recent rows and responsive layouts.", "PASS UX-06 populated account,"],
  ["ACC-KEY", "QA-04/12", "The mobile account profile link must navigate when reached with Tab and activated with Enter.", "PASS account profile keyboard activation"],
]);
add("browser", "catalog", [
  ["CAT-01", "QA-11", "Check admin material summaries, stable variant IDs and UA/EN desktop and mobile option ordering.", "PASS real admin credentials, mobile and desktop"],
  ["CAT-02", "QA-11/12", "Keep prices deterministic across browser ICU, locales and timezones during hydration and navigation.", "PASS deterministic storefront prices"],
]);
add("browser", "branding", [
  ["UI-01", "QA-12", "Preserve header context, official Google appearance and mobile/tablet/desktop UA/EN account design.", "PASS UX-06 light Google branding,"],
  ["UI-02", "QA-12", "Render configured social links and category data in both locales.", "PASS UX-06 footer uses synthetic"],
  ["UI-03", "QA-12", "Keep transparent historical logos, proportions and mobile/desktop home links.", "PASS BRAND-01B historical transparent logos,"],
  ["UI-04", "QA-12", "Upload, replace and reset localized illustrations independently and validate responsive loading.", "PASS UX-07 uploads,"],
  ["UI-05", "QA-12", "Authorize favicon changes and verify mocked uploads, failed-upload preservation, cache invalidation and reset.", "PASS BRAND-01A upload,"],
  ["UI-06", "QA-12", "Exercise localized SEO admin preview, metadata, image upload and reset.", "PASS SEO-01 desktop/mobile editor,"],
  ["SEO-01", "QA-12", "Verify SSR metadata, canonicals, JSON-LD, robots, sitemap, true HTTP 404 and scoped image indexing.", "PASS SEO-01 rendered UA/EN"],
]);
add("browser", "security", [
  ["SEC-03", "QA-10", "Reject foreign hosts, invalid methods and oversized bodies and preserve canonical OAuth callback.", "PASS canonical OAuth origin"],
]);
add("focused", "auth", [
  ["LOGIN-EN", "QA-14", "Remask a revealed password upon rejection, preserve both fields and retry successfully in English on desktop."],
  ["LOGIN-UA", "QA-14", "Remask a revealed password upon rejection, preserve both fields and retry successfully in Ukrainian on mobile."],
]);
add("focused", "account", [
  ["PROFILE-01", "QA-04", "Preserve and correct an invalid phone, and localize account validation in UA and EN with a Russian-language browser."],
  ["PROFILE-02", "QA-03/04", "Change an existing password with localized controls, session revocation and reset proof invalidation."],
  ["ACCOUNT-EMAIL", "QA-04", "Verify Google-only password setup, both email proofs, a provider failure and stable mock Google identity."],
]);
add("focused", "favorites", [
  ["FAV-01", "QA-05", "Share favorite additions and removals across independent sessions and enforce account isolation and private caching."],
]);
add("focused", "cart", [
  ["CART-04", "QA-13", "Recover a temporary cart read failure without changing the persisted account cart."],
]);
add("focused", "payment", [
  ["REV-01", "QA-09", "Count only confirmed collections, preserving captured payments on cancelled orders until refund."],
  ["PAY-07", "QA-06/09/10", "Reject malformed or invalid Mono callbacks and apply a correctly signed success once despite duplicate and older notifications."],
]);
add("focused", "delivery", [
  ["DEL-01", "QA-06/07", "Return fixture city, branch and locker results and handle an upstream error through the app route."],
  ["DEL-02", "QA-06/07", "Verify city, branch and locker selection, outage recovery and a signed Dnipro pickup in an isolated COD order."],
  ["CHECKOUT-VALIDATION", "QA-06/07", "Focus and describe localized contact and delivery errors while preserving editable checkout drafts."],
]);
add("focused", "catalog", [
  ["CAT-03", "QA-11", "Disable purchase and provide a prominent admin warning when no variant can be sold."],
  ["UX-15-16", "QA-06/11/12", "Render the localized lead time and optional design credit, and edit the credit through the administrator form."],
  ["PRELAUNCH-02", "QA-06/12", "Verify bilingual delivery, returns and privacy, the customer footer, managed social links and checkout draft preservation."],
  ["UX-17-18", "QA-05/11/12", "Verify catalog favorite geometry, localized touch playback on demand, swipes, desktop hover and reduced motion."],
  ["FINAL-GALLERY", "FINAL-QA-FIX-02", "Verify semantic size ordering and product gallery GIF activation, fullscreen, navigation and reduced motion."],
  ["EXTENDED-SIZE", "FINAL-QA-FIX-02B", "Verify production-shaped extended size labels on native and legacy product pages in Ukrainian and English."],
  ["NOTIFICATION-FINAL", "FINAL-QA-FIX-03", "Submit all checkout paths and verify immediate and delayed notification delivery against intercepted providers."],
]);
add("focused", "admin", [
  ["NP-WAYBILL", "NP-02", "Verify bilingual waybill recovery, claim concurrency, association checks and restricted audit writes."],
  ["NP-MANUAL-RECOVERY", "NP-02", "Verify audited manual legacy recovery, required acknowledgements and concurrent unlock protection."],
  ["ADMIN-RECIPIENT", "FINAL-QA-FIX-04", "Verify bilingual recipient corrections, authorization, restricted audit storage and the mocked waybill claim."],
  ["ADMIN-FILTER", "QA-09/10", "Localize date field constraints and preserve the payment filters' server-side date range validation."],
  ["FINAL-RECONCILIATION", "FINAL-QA-FIX-01", "Reconcile a stored synthetic invoice and waybill from the bilingual order details using the restricted runtime role."],
]);
add("focused", "performance", [
  ["PERF-01A", null, "Navigate home to catalog, change category, use autocomplete, filter and visit a product twice as a guest."],
  ["PERF-01B", null, "Repeat the same navigation journey as an authenticated customer."],
]);

export const external = [
  ["LIVE-01", "QA-06/07", "Real Nova Poshta locker search", "PASS", "Operator accepted BUG-04 Production city, branch, locker, street and number searches. Manual Production pagination remains a separate Final QA item."],
  ["LIVE-02", "QA-04", "Real Google linking and mailbox ownership/email change", "BLOCKED", "Requires operator-approved Google and mailbox checks (QA-04.06 / UX-14)."],
  ["LIVE-03", "QA-06/09", "Live invoice, webhook delivery, refunds and settlement", "BLOCKED", "Requires operator-approved financial testing; also verify reconciliation scheduling."],
  ["LIVE-04", "QA-12/13/14", "Physical mobile devices", "NOT TESTED", "Desktop browser device emulation cannot establish physical-device results."],
  ["LIVE-05", "QA-12", "Firefox and WebKit browser execution", "BLOCKED", "The existing OPS-02 browser driver uses Chromium DevTools. Firefox and WebKit are unsupported by this driver."],
  ["LIVE-06", "QA-12", "Live favicon changes through Vercel Blob", "NOT TESTED", "Uses mock Blob here. Preserve the operator's independent acceptance record."],
  ["LEGACY-01", "QA-09", "Historical 1.7.4A in-memory checkout/outbox fixture", "BLOCKED", "The old VM fixture stops at missing @/lib/seo-config bindings. Current signed HTTP route and real PostgreSQL lifecycle coverage are reported as PAY-01–PAY-07. The extra historical outbox assertions were not verified."],
].map(([id, qa, expected, status, actual]) => ({id, qa, area: "manual", expected, status, actual}));

export const knownPriorities = {
  "CAT-03": "P2: admin discoverability",
  "PROFILE-01": "P2: localized validation and draft preservation",
  "PROFILE-02": "P2: account usability",
};
