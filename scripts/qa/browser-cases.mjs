import assert from "node:assert/strict";
import { generateKeyPairSync, sign } from "node:crypto";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import bcrypt from "bcryptjs";
import { profileNavigation } from "../perf/browser.mjs";

const pass = (actual, measurements) => ({ status: "PASS", actual, measurements });
const known = (actual) => ({ status: "KNOWN FAIL", actual });
const password = "Local-fixture-customer-42!";
const cookieName = "3dkid.customer.session";

export async function runCase(id, browser) {
  const { db, origin, go, viewport, send, evaluate, until, fill, submit, textIncludes, path, signIn, accountCookie, request, blockCartReads, perfSize } = browser;
  const input = (name) => `main input[name="${name}"]`;
  const read = (selector, prop) => evaluate(`document.querySelector(${JSON.stringify(selector)})?.[${JSON.stringify(prop)}]`);
  const click = (selector) => evaluate(`document.querySelector(${JSON.stringify(selector)}).click()`);
  const waitFor = (selector) => until(() => evaluate(`!!document.querySelector(${JSON.stringify(selector)})`), selector);
  const clickLabel = async (label, selector = "main button") => {
    const target = `[...document.querySelectorAll(${JSON.stringify(selector)})].find(el => el.textContent.includes(${JSON.stringify(label)}) && !el.disabled)`;
    await until(() => evaluate(`!!${target}`), label);
    await evaluate(`${target}.click()`);
  };
  const addFixtureProduct = async () => {
    await go("/catalog");
    await waitFor('[data-cart-state="guest"], [data-cart-state="ready"]');
    const button = '.sf-product-card:has(a[href="/product/qa-cat"]) .sf-product-add:not(:disabled)';
    await waitFor(button);
    await click(button);
    await until(async () => await read(".sf-cart-count", "textContent") === "1", "one cart item");
  };
  const createCustomer = async (suffix) => db.user.create({data: {
    email: `qa-${id.toLowerCase()}-${suffix}@example.test`, role: "CUSTOMER", emailVerified: new Date(),
    firstName: "Synthetic", lastName: "Fixture", phone: "0501112222", passwordHash: await bcrypt.hash(password, 12),
  }, select: { id: true, email: true }});
  const auth = async (suffix) => {
    const customer = await createCustomer(suffix);
    await signIn(customer.email, password);
    return customer;
  };
  const admin = async () => {
    await go("/login");
    assert.equal(await evaluate(`(async () => {
      const {csrfToken} = await (await fetch("/api/auth/csrf")).json();
      const response = await fetch("/api/auth/callback/credentials", {
        method: "POST", headers: {"X-Auth-Return-Redirect": "1"},
        body: new URLSearchParams({csrfToken, username: "local-admin", password: "isolated-admin-password", callbackUrl: location.origin + "/admin"}),
      });
      return response.ok && (await (await fetch("/api/auth/session")).json()).user?.role === "ADMIN";
    })()`), true, "Synthetic administrator authenticated");
  };
  const localized = async (width, locale) => {
    await go("/");
    // The locale provider writes its initial cookie during hydration. Wait for it
    // before overriding the cookie for the next server-rendered request.
    await until(() => evaluate("localStorage.getItem('stikr-lang')"), "locale provider initialized");
    await viewport(width, locale);
    await go("/");
    await until(() => evaluate(`document.documentElement.lang === ${JSON.stringify(locale === "ua" ? "uk" : "en")}`), "requested server language");
  };

  if (id === "LOGIN-EN" || id === "LOGIN-UA") {
    const en = id === "LOGIN-EN";
    const customer = await createCustomer("login");
    const badPassword = password.slice(0, -1) + "?";
    const failure = en ? "Sign-in failed. Check your details or reset your password."
      : "Не вдалося увійти. Перевірте дані або відновіть пароль.";
    const email = input("email"), secret = input("password");
    const toggle = "main .ac-password-toggle";
    const equalValues = () => evaluate(`document.querySelector(${JSON.stringify(email)}).value === ${JSON.stringify(customer.email)}
      && document.querySelector(${JSON.stringify(secret)}).value === ${JSON.stringify(badPassword)}`);
    const ephemeral = () => evaluate(`![location.href, document.cookie, JSON.stringify({...localStorage}), JSON.stringify({...sessionStorage})]
      .some(value => [${JSON.stringify(password)}, ${JSON.stringify(badPassword)}].some(secret => value.includes(secret)))`);
    await localized(en ? 1280 : 390, en ? "en" : "ua");
    await go("/account/sign-in");
    assert.equal(await read(secret, "type"), "password");
    assert.equal(await read(secret, "autocomplete"), "current-password");
    await fill(email, customer.email);
    await fill(secret, badPassword);
    await click(toggle);
    await until(async () => await read(secret, "type") === "text", "reveal before credentials are rejected");
    await submit();
    await textIncludes(failure, "main");
    assert.equal(await equalValues(), true, "Both input values survive rejection");
    assert.equal(await read(secret, "type"), "password", "Rejection remasks immediately");
    assert.equal(await ephemeral(), true, "No password in browser storage, cookies or URL");
    await click(toggle);
    await until(async () => await read(secret, "type") === "text", "reveal after rejection");
    assert.equal(await equalValues(), true, "Both fields remain editable");
    assert.equal(await evaluate("document.documentElement.scrollWidth <= innerWidth"), true);
    await fill(secret, password);
    await submit();
    await path("/account");
    await accountCookie();
    assert.equal(await evaluate("!document.querySelector('main input[autocomplete=current-password]')"), true);
    assert.equal(await ephemeral(), true);
    return pass(`${en ? "Desktop EN" : "Mobile UA"} rejected, remasked, preserved values, revealed again and signed in on correction.`);
  }

  if (id === "PROFILE-01" || id === "PROFILE-02") {
    await localized(1280, "en");
    const customer = await auth("profile");
    await go("/account/profile");
    if (id === "PROFILE-02") {
      const matches = await evaluate(`[...document.querySelectorAll("main a, main button")].some(el => el.getClientRects().length &&
        /change password/i.test(el.getAttribute("aria-label") ?? el.textContent))`);
      return matches ? pass("Visible change-password action found.")
        : known("UX-13: a verified native customer sees password status, but no visible change-password action in the profile.");
    }
    const persisted = () => db.user.findUniqueOrThrow({where: { id: customer.id }, select: {firstName: true, phone: true}});
    await fill(input("firstName"), "Edited Fixture");
    const form = "main form:has(input[name=phone])";
    await submit(form);
    await until(async () => (await persisted()).firstName === "Edited Fixture", "restricted-role profile update");
    await go("/account/profile");
    await until(async () => await read(input("firstName"), "value") === "Edited Fixture", "saved profile form");
    const feedbackSelector = `${form} .ac-feedback`;
    await fill(input("phone"), "invalid-number");
    await submit(form);
    await waitFor(feedbackSelector);
    const feedback = (await read(feedbackSelector, "innerText")).trim();
    const kept = await read(input("phone"), "value") === "invalid-number";
    assert.equal((await persisted()).phone, "0501112222", "Invalid number must never modify the saved profile");
    if (kept && /phone/i.test(feedback)) return pass("Valid name persisted and invalid phone was kept with phone-specific feedback.");
    assert.equal(feedback, "Check your details. If the link expired or was already used, request a new one.", "Known phone validation response");
    return known(`UX-11 / BUG-06: saved number stayed intact; editable draft ${kept ? "retained" : "lost"}; feedback was “${feedback}”.`);
  }

  if (id === "FAV-01") {
    await localized(1280, "en");
    const first = await auth("first");
    const firstCookie = await accountCookie();
    await send("Network.deleteCookies", { name: cookieName, url: origin });
    await signIn(first.email, password);
    const secondCookie = await accountCookie();
    assert.ok(secondCookie !== firstCookie, "Independent browser sessions");
    const favorites = async (cookie) => {
      const response = await request("/api/customer-favorites", cookie);
      assert.match(response.headers.get("cache-control"), /private.*no-store/i);
      assert.match(response.headers.get("vary"), /cookie/i);
      return (await response.json()).ids;
    };
    await go("/product/qa-cat");
    const button = 'main button[aria-label*="favorite" i]';
    await waitFor(button + '[aria-pressed="false"]:not(:disabled)');
    await click(button + '[aria-pressed="false"]');
    await until(async () => (await favorites(firstCookie)).includes("qa_product"), "server favorite visible in first session");
    assert.ok((await favorites(secondCookie)).includes("qa_product"));
    assert.equal(await db.customerFavorite.count({ where: { userId: first.id, productId: "qa_product" } }), 1);
    const saved = await (await request("/account/favorites", firstCookie)).text();
    assert.match(saved, /\/product\/qa-cat/);
    await send("Network.deleteCookies", { name: cookieName, url: origin });
    await auth("other");
    assert.deepEqual(await favorites(await accountCookie()), []);
    assert.equal(await favorites(), null);
    await send("Network.deleteCookies", { name: cookieName, url: origin });
    await signIn(first.email, password);
    await go("/product/qa-cat");
    await waitFor(button + '[aria-pressed="true"]:not(:disabled)');
    await click(button + '[aria-pressed="true"]');
    await until(async () => !(await favorites(firstCookie)).includes("qa_product"), "removal persisted for independent session");
    assert.equal(await db.customerFavorite.count({ where: { userId: first.id, productId: "qa_product" } }), 0);
    return pass("Addition and removal persisted across sessions; another account and anonymous requests could not read the favorite.");
  }

  if (id === "REV-01") {
    await localized(1280, "en");
    await admin();
    const collections = async () => {
      await go("/admin");
      const value = await evaluate(`[...document.querySelectorAll(".glass")].find(el => [...el.querySelectorAll("p")].some(p => p.textContent === "Confirmed collections"))
        ?.querySelector("p")?.textContent`);
      assert.match(value ?? "", /\d/);
      return Math.round(Number(value.replace(/[^\d,]/g, "").replace(",", ".")) * 100);
    };
    const before = await collections();
    const paidAt = new Date("2025-01-01T00:00:00Z");
    const mono = { paymentProvider: "mono", paymentMode: "live", paymentMethod: "card_online" };
    const paid = { ...mono, paymentStatus: "PAID", paidAt };
    const fixtures = [
      ["NEW", { status: "PENDING" }, 333.25, 0],
      ["PENDING", { ...mono, paymentStatus: "PENDING" }, 217.01, 0],
      ["FAILED", { ...mono, paymentStatus: "FAILED" }, 225.03, 0],
      ["PAID", paid, 100.25, 10025],
      ["CANCELLED-UNPAID", { status: "CANCELLED" }, 333.25, 0],
      ["CANCELLED-PAID", { ...paid, status: "CANCELLED" }, 200.50, 20050],
      ["CANCELLED-REFUNDED", { ...paid, status: "CANCELLED", paymentStatus: "REFUNDED" }, 78.18, 0],
      ["REFUNDED", { ...paid, paymentStatus: "REFUNDED" }, 14.12, 0],
      ["REVIEW-REFUND", { ...paid, paymentErrorCode: "REFUND_RECONCILIATION_REQUIRED" }, 80.50, 0],
      ["COD-PAID", { paidAt }, 49.25, 4925],
      ["COMPLETE-UNPAID", { status: "COMPLETED" }, 25.99, 0],
      ["COMPLETE-PAID", { ...paid, status: "COMPLETED" }, 50, 5000],
      ["SANDBOX", { ...paid, paymentMode: "sandbox" }, 100, 0],
    ];
    const ids = [];
    try {
      let expected = before;
      for (const [name, details, amount, delta] of fixtures) {
        const row = await db.order.create({ data: {
          number: "QA-R-" + name, checkoutAcceptance: "ACCEPTED", acceptedAt: paidAt, status: "PENDING",
          customerName: "Synthetic Collections Order", customerPhone: "0501112222", shippingAddress: "Fixture",
          city: "Fixture", postalCode: "0", paymentMethod: "cod", subtotal: amount, total: amount,
          ...details,
        }, select: { id: true } });
        ids.push(row.id);
        expected += delta;
        assert.equal(await collections(), expected, name);
      }
      return pass("The dashboard added exactly ₴400.00 from four confirmed payments across 13 synthetic orders.");
    } finally {
      await db.order.deleteMany({where: {id: {in: ids}}});
    }
  }

  if (id === "PAY-07") {
    const {privateKey, publicKey} = generateKeyPairSync("ec", {namedCurve: "prime256v1"});
    writeFileSync(join(process.env.BATCH19_QA_DIRECTORY, "qa-mono-public.pem"),
      publicKey.export({type: "spki", format: "pem"}), {flag: "wx"});
    const invoiceId = "qa-webhook-invoice";
    const reference = "pay_" + "f".repeat(32);
    const order = await db.order.create({data: {
      paymentReference: reference, paymentInvoiceId: invoiceId, checkoutAcceptance: "PROVISIONAL",
      customerName: "Synthetic Webhook", customerPhone: "0501112222", shippingAddress: "Fixture",
      city: "Fixture", postalCode: "0", paymentMethod: "online", subtotal: 100, total: 100,
      paymentProvider: "mono", paymentMode: "sandbox", paymentStatus: "PENDING",
    }, select: {id: true}});
    const post = async (body, valid) => {
      const signature = sign("sha256", Buffer.from(valid ? body : body + "tampered"), privateKey).toString("base64");
      return (await fetch(origin + "/api/payments/mono/webhook", {method: "POST", headers: {"x-sign": signature}, body})).status;
    };
    const sendWebhook = (status, modifiedDate, valid = true) => post(JSON.stringify({
      invoiceId, reference, amount: 10000, ccy: 980, status, modifiedDate,
    }), valid);
    const readOrder = () => db.order.findUniqueOrThrow({where: {id: order.id}, select: {
      number: true, paidAt: true, paymentStatus: true, checkoutAcceptance: true,
    }});
    const now = Date.now(), paid = new Date(now).toISOString();
    assert.equal(await sendWebhook("success", paid, false), 401);
    assert.equal(await post("{", true), 400);
    assert.equal((await readOrder()).paymentStatus, "PENDING");
    assert.equal(await sendWebhook("success", paid), 200);
    const accepted = await readOrder();
    assert.equal(accepted.paymentStatus, "PAID");
    assert.equal(accepted.checkoutAcceptance, "ACCEPTED");
    assert.ok(accepted.number && accepted.paidAt);
    assert.equal(await sendWebhook("success", paid), 200);
    assert.equal(await sendWebhook("processing", new Date(now - 1000).toISOString()), 200);
    assert.deepEqual(await readOrder(), accepted, "Callback retries must not change acceptance or paid date");
    assert.equal(await db.order.count({where: {paymentReference: reference}}), 1);
    return pass("Real signature verification rejected tampering. Signed success accepted one order; duplicate success and older processing left it unchanged.");
  }

  if (id === "CART-04") {
    await localized(1280, "en");
    const customer = await auth("network");
    await addFixtureProduct();
    const persisted = () => db.customerCart.findUniqueOrThrow({ where: { userId: customer.id } });
    const before = await persisted();
    blockCartReads(true);
    await go("/cart");
    await textIncludes("Your cart could not be synchronized. Try again.", ".sf-cart-page");
    assert.deepEqual(await persisted(), before, "Connection loss must not mutate the authoritative cart");
    blockCartReads(false);
    await clickLabel("Check again");
    await waitFor(".sf-cart-page .sf-cart-item");
    await until(async () => await read(".sf-cart-count", "textContent") === "1", "recovered header cart count");
    assert.deepEqual(await persisted(), before, "Retry must not duplicate or lose the line");
    return pass("A browser connection reset showed a retry message. Recovery displayed the same persisted cart revision and item.");
  }

  if (id === "DEL-01") {
    await go("/checkout");
    const post = (calledMethod, methodProperties) => evaluate(`(async () => {
      const response = await fetch("/api/novaposhta", {method: "POST", headers: {"content-type": "application/json"},
        body: JSON.stringify(${JSON.stringify({modelName: "Address", calledMethod, methodProperties})})});
      return [response.status, await response.json()];
    })()`);
    const [cityStatus, city] = await post("searchSettlements", {CityName: "Synthetic"});
    assert.equal(cityStatus, 200);
    assert.equal(city.data[0].Addresses[0].DeliveryCity, "00000000-0000-4000-8000-000000000031");
    for (const [name, ref] of [["Branch", "00000000-0000-4000-8000-000000000032"], ["Locker", "00000000-0000-4000-8000-000000000033"]]) {
      const [status, response] = await post("getWarehouses", {CityRef: "00000000-0000-4000-8000-000000000031", FindByString: name});
      assert.equal(status, 200);
      assert.equal(response.data[0].Ref, ref);
    }
    const [status, response] = await post("searchSettlements", {CityName: "failure"});
    assert.equal(status, 502);
    assert.equal(response.success, false);
    assert.equal((await post("getWarehouses", {CityRef: "00000000-0000-4000-8000-000000000031", TypeOfWarehouseRef: "unknown"}))[0], 400);
    return pass("Checkout-origin Nova Poshta proxy returned mock city, branch and locker data, rejected an unsafe type and surfaced an upstream failure.");
  }

  if (id === "DEL-02") {
    await localized(390, "en");
    await addFixtureProduct();
    await go("/checkout");
    await fill("#np-city", "Synthetic");
    await clickLabel("Synthetic City");
    await fill("#np-warehouse", "Branch");
    await clickLabel("Synthetic Branch");
    assert.equal(await read("#np-warehouse", "value"), "Synthetic Branch");
    await clickLabel("Parcel Locker", ".sf-delivery-options button");
    assert.equal(await read("#np-warehouse", "value"), "");
    assert.equal(await read('input[name="npWarehouseRef"]', "value"), "");
    await fill("#np-warehouse", "Василя Стуса");
    await clickLabel("Show more");
    await clickLabel("Synthetic Locker");
    assert.equal(await read('input[name="npWarehouseRef"]', "value"), "00000000-0000-4000-8000-000000000033");
    await fill("#np-city", "Synthetic");
    assert.equal(await read('input[name="npWarehouseRef"]', "value"), "");
    await clickLabel("Synthetic City");
    await fill("#np-warehouse", "Locker");
    await clickLabel("Synthetic Locker");
    assert.equal(await read("#np-warehouse", "value"), "Synthetic Locker");
    await fill("#np-warehouse", "failure");
    await textIncludes("Nova Poshta is temporarily unavailable. You can enter the details manually.", "main");
    assert.equal(await read("#np-warehouse", "placeholder"), "Enter parcel locker details manually");
    await fill("#np-warehouse", "Fixture locker 123");
    await fill("#customerName", "QA Delivery");
    await fill("#customerSurname", "Fixture");
    await fill("#customerPhone", "0501112222");
    await submit();
    await path("/checkout/success");
    const order = await db.order.findFirstOrThrow({ where: { customerName: "QA Delivery Fixture" }, include: { items: true } });
    assert.equal(order.customerId, null);
    assert.equal(order.paymentMethod, "Накладений платіж");
    assert.equal(order.deliveryMethod, "np_parcel_locker");
    assert.equal(order.novaPoshtaBranchRef, null);
    assert.equal(order.novaPoshtaCityRef, null);
    assert.match(order.shippingAddress, /Fixture locker 123/);
    assert.equal(order.items.length, 1);
    assert.equal(order.items[0].quantity, 1);
    return pass("Selected a mocked city, branch and locker on mobile. An upstream failure enabled manual locker entry and the COD order persisted it.");
  }

  if (id === "CAT-03") {
    await localized(1280, "en");
    const changed = await db.productVariant.findMany({where: {productId: "qa_native", isAvailable: true}, select: {id: true}});
    assert.ok(changed.length > 0);
    const where = {id: {in: changed.map(({id: variant}) => variant)}};
    await db.productVariant.updateMany({where, data: {isAvailable: false}});
    try {
      await go("/product/qa-colors");
      const addButton = ".sf-product-options button.w-full";
      await waitFor(addButton);
      assert.equal(await read(addButton, "disabled"), true, "Storefront must refuse purchase");
      await admin();
      await go("/admin/products/qa_native/edit");
      await waitFor("form");
      const banner = await evaluate(`[...document.querySelectorAll('[role=alert], [role=status]')].find(el => el.getClientRects().length &&
        /sellable|purchasable|no available variant/i.test(el.textContent))?.textContent ?? null`);
      return banner ? pass("Storefront blocked purchase and the editor showed a prominent warning.")
        : known("UX-12: the storefront disabled purchasing, but the edit screen showed no status or alert about the absence of sellable variants.");
    } finally {
      await db.productVariant.updateMany({where, data: {isAvailable: true}});
    }
  }

  if (id === "PERF-01A" || id === "PERF-01B") {
    if (perfSize) {
      const signedIn = id === "PERF-01B";
      await localized(signedIn ? 390 : 1280, signedIn ? "ua" : "en");
      if (signedIn) await auth(`browse-${perfSize}`);
      await go("/");
      await submit('form.sf-home-search[action="/catalog"]');
      await path("/catalog");
      await waitFor(".sf-product-card");
      const homeToCatalog = await evaluate("performance.getEntriesByType('navigation')[0]?.domContentLoadedEventEnd");
      const measurements = { homeToCatalog, ...await profileNavigation({ size: perfSize, signedIn, evaluate, go, fill, submit, until }) };
      return pass("Repeated browser journeys with rendered-content readiness.", measurements);
    }
    await localized(1280, "en");
    if (id === "PERF-01B") await auth("browse");
    await go("/");
    const measurements = {};
    const timed = async (step, action) => {
      const start = performance.now();
      await action();
      measurements[step] = Math.round(performance.now() - start);
    };
    const catalog = 'header a[href="/catalog"]';
    await timed("homeToCatalog", async () => {
      await submit('form.sf-home-search[action="/catalog"]');
      await path("/catalog");
      await waitFor(".sf-product-card");
    });
    await timed("category", async () => {
      const category = '[class*="sf-pill"]:not(.sf-filter-active)';
      const qaCategory = `[...document.querySelectorAll(${JSON.stringify(category)})].find(el => /^QA$/i.test(el.textContent.trim()))`;
      await until(() => evaluate(`!!${qaCategory}`), "QA category filter");
      await evaluate(`${qaCategory}.click()`);
      await until(() => evaluate("new URLSearchParams(location.search).get('category') === 'qa'"), "category query");
    });
    await timed("autocomplete", async () => {
      await evaluate("document.querySelector('#catalog-product-search').focus()");
      await fill("#catalog-product-search", "Cat");
      await waitFor('[role=listbox] a[href="/product/qa-cat"]');
    });
    await fill("#catalog-product-search", "Col");
    await waitFor('[role=listbox] a[href="/product/qa-colors"]');
    const suggestionRequests = () => evaluate("performance.getEntriesByType('resource').filter(entry => new URL(entry.name).pathname === '/api/products/suggestions').length");
    const beforeRepeat = await suggestionRequests();
    await timed("repeatSuggestion", async () => {
      await fill("#catalog-product-search", "Cat");
      await waitFor('[role=listbox] a[href="/product/qa-cat"]');
    });
    assert.equal(await suggestionRequests(), beforeRepeat, "A recent suggestion term reuses its localized results without another request");
    await timed("searchResults", async () => {
      await submit("form[role=search]");
      await until(() => evaluate("new URLSearchParams(location.search).get('q') === 'Cat'"), "search query");
      await waitFor('.sf-product-card a[href="/product/qa-cat"]');
    });
    const visit = async () => {
      await click('.sf-product-card a[href="/product/qa-cat"]');
      await path("/product/qa-cat");
      await textIncludes("Cat", "h1");
    };
    await timed("product", visit);
    await click(catalog);
    await path("/catalog");
    await waitFor('.sf-product-card a[href="/product/qa-cat"]');
    await timed("repeatProduct", visit);
    assert.equal(await evaluate("document.documentElement.scrollWidth <= innerWidth"), true);
    return pass("Fixed synthetic catalog and isolated EN/desktop profile. Step times are local observations without pass/fail latency budgets.", measurements);
  }

  throw new Error("Unknown browser case " + id);
}
