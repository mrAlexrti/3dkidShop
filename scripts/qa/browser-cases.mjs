import assert from "node:assert/strict";
import { generateKeyPairSync, sign } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import bcrypt from "bcryptjs";
import { profileNavigation } from "../perf/browser.mjs";

const pass = (actual, measurements) => ({ status: "PASS", actual, measurements });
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
    for (const width of [1280, 390]) {
      await localized(width, en ? "en" : "ua");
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
      await browser.signOut();
    }
    return pass("Rejected, remasked, preserved values and signed in after correction at 1280 and 390 CSS pixels.");
  }

  if (id === "PROFILE-01") {
    await send("Emulation.setLocaleOverride", { locale: "ru_RU" });
    await send("Network.setUserAgentOverride", { userAgent: await evaluate("navigator.userAgent"), acceptLanguage: "ru-RU,ru" });
    const checkField = async (selector, message) => {
      await until(() => evaluate("(() => { const field = document.querySelector(" + JSON.stringify(selector) + "); return field?.getAttribute('aria-invalid') === 'true' && document.activeElement === field && field.getAttribute('aria-describedby').split(' ').some(id => document.getElementById(id)?.textContent === " + JSON.stringify(message) + ") })()"), message);
    };
    const required = { ua: "Вкажіть електронну адресу.", en: "Please enter your email address." };
    const invalidEmail = { ua: "Вкажіть коректну електронну адресу.", en: "Please enter a valid email address." };
    const invalidPhone = { ua: "Вкажіть коректний номер телефону.", en: "Please enter a valid phone number." };
    const email = input("email"), phone = input("phone");
    const profile = "main form:has(input[name=phone])", emailForm = "main form:has(input[name=email])";
    const google = "main form:has(.ac-google-button):has(input[name=password])";

    for (const locale of ["ua", "en"]) {
      await send("Network.deleteCookies", { name: cookieName, url: origin });
      await localized(1280, locale);
      assert.match(await evaluate("navigator.language"), /^ru\b/i);
      for (const query of ["", "?mode=register", "?mode=reset"]) {
        await go("/account/sign-in" + query);
        await submit(emailForm);
        await checkField(email, required[locale]);
        await fill(email, "fixture@");
        await until(async () => await read(email, "ariaInvalid") === "false", "editing clears the email error");
        await submit(emailForm);
        await checkField(email, invalidEmail[locale]);
        assert.equal(await read(email, "value"), "fixture@");
      }
      await go("/account/confirm?mode=reset#" + "x".repeat(43));
      await fill(input("password"), password);
      await fill(input("confirmPassword"), password + "?");
      await submit();
      await checkField(input("confirmPassword"), locale === "en" ? "The passwords don’t match. Enter the same password in both fields."
        : "Паролі не збігаються. Введіть однаковий пароль в обох полях.");
      assert.equal(await read(input("password"), "value"), password);
      await fill(input("password"), "short");
      await submit();
      await checkField(input("password"), locale === "en" ? "Use at least 12 characters." : "Використайте щонайменше 12 символів.");

      const customer = await auth(locale);
      await go("/account/profile");
      const persisted = () => db.user.findUniqueOrThrow({ where: { id: customer.id }, select: { firstName: true, phone: true } });
      await fill(input("firstName"), "Edited Fixture");
      await fill(phone, "invalid-number");
      await submit(profile);
      await checkField(phone, invalidPhone[locale]);
      assert.equal(await read(phone, "value"), "invalid-number");
      assert.equal(await read(input("firstName"), "value"), "Edited Fixture");
      assert.deepEqual(await persisted(), { firstName: "Synthetic", phone: "0501112222" });
      await fill(phone, "+44 (20) 7123-4567");
      await submit(profile);
      await until(async () => (await persisted()).phone === "+44 (20) 7123-4567", "corrected international phone saved");
      assert.equal((await persisted()).firstName, "Edited Fixture");

      await evaluate("document.querySelector('main input[name=email]').focus()");
      await send("Input.dispatchKeyEvent", { type: "keyDown", key: "Enter", code: "Enter", windowsVirtualKeyCode: 13, text: "\r" });
      await send("Input.dispatchKeyEvent", { type: "keyUp", key: "Enter", code: "Enter", windowsVirtualKeyCode: 13 });
      await checkField(email, required[locale]);
      await fill(email, "fixture@");
      await submit(emailForm);
      await checkField(email, invalidEmail[locale]);
      await fill(email, customer.email);
      await fill(emailForm + ' input[name=currentPassword]', password);
      await submit(emailForm);
      await checkField(email, locale === "en" ? "Enter an email address different from your current one." : "Вкажіть адресу, відмінну від поточної.");
      assert.equal(await read(email, "value"), customer.email);

      await submit(google);
      const secret = google + " input[name=password]";
      await checkField(secret, locale === "en" ? "Enter your password." : "Введіть пароль.");
      await fill(secret, "wrong-password");
      await submit(google);
      await checkField(secret, locale === "en" ? "Check your current password." : "Перевірте поточний пароль.");
      const direct = await evaluate("(async () => (await fetch('/api/customer-auth/start/google', {method:'POST', body:new URLSearchParams({mode:'link',password:''})})).json())()");
      assert.deepEqual(direct, { error: "signinError" }, "Direct invalid Google link request remains rejected");
    }
    return pass("UA and EN in a Russian-language browser: login, registration, recovery, reset, change email and Google linking showed associated, focused field errors. Invalid phone and other drafts survived; the database changed only after correction.");
  }

  if (id === "PROFILE-02") {
    await localized(1280, "ua");
    const customer = await auth("profile");
    await go("/account/profile");
    const change = "main details form:has(input[name=confirmPassword])";
    const field = (name) => change + " input[name=" + name + "]";
    const nextPassword = "Changed-fixture-password-57!";
    const cookie = await accountCookie();
    const before = browser.currentMail().length;
    await textIncludes("Номер телефону використовується для зв’язку з вами щодо замовлень.", "main");
    await textIncludes("Змінити пароль", "main details summary");
    await evaluate("document.querySelector('main details summary').focus()");
    await send("Input.dispatchKeyEvent", { type: "keyDown", key: "Enter", code: "Enter", windowsVirtualKeyCode: 13, text: "\r" });
    await send("Input.dispatchKeyEvent", { type: "keyUp", key: "Enter", code: "Enter", windowsVirtualKeyCode: 13 });
    await until(() => evaluate("!!document.querySelector('main details[open]')"), "password action opens by keyboard");
    await fill(field("currentPassword"), "wrong-current");
    await fill(field("password"), "short");
    await fill(field("confirmPassword"), "short");
    await submit(change);
    await textIncludes("Використайте щонайменше 12 символів.", change);
    await fill(field("password"), nextPassword);
    await submit(change);
    await textIncludes("Паролі не збігаються.", change);
    await fill(field("confirmPassword"), nextPassword);
    await click(change + " .ac-password-toggle");
    await until(async () => await read(field("currentPassword"), "type") === "text", "current password visibility");
    await submit(change);
    await textIncludes("Перевірте поточний пароль.", change);
    assert.equal(await read(field("currentPassword"), "type"), "password");
    assert.equal(await read(field("password"), "value"), nextPassword);
    assert.equal(await evaluate("document.activeElement.name"), "currentPassword");
    await fill(field("currentPassword"), password);
    await submit(change);
    await textIncludes("Пароль змінено", "main .ac-status-heading");
    assert.equal(await evaluate("document.activeElement.matches('.ac-status-heading')"), true);
    assert.equal(await evaluate("!document.querySelector('main details input')"), true);
    assert.equal(await db.session.count({ where: { userId: customer.id } }), 0);
    const stale = await request("/account/profile", cookie);
    assert.match(stale.headers.get("location") ?? await stale.text(), /account\/sign-in/);
    await until(() => browser.currentMail().slice(before).some(mail => mail.to === customer.email &&
      mail.subject === "Пароль акаунта 3D kid змінено" && !mail.html.includes(nextPassword) && !mail.text.includes(nextPassword)), "localized security notice");
    await signIn(customer.email, password, "Не вдалося увійти.");
    await signIn(customer.email, nextPassword);
    return pass("Ukrainian keyboard-accessible password change validated policy, mismatch and current password. Completion cleared inputs, sent a mock notice, revoked the old session and accepted only the new password.");
  }

  if (id === "ACCOUNT-EMAIL") {
    await localized(1280, "en");
    const google = 'main form[action="/api/customer-auth/start/google"]';
    const credential = await db.user.create({data: { email: "qa.customer@gmail.com", role: "CUSTOMER", emailVerified: new Date(),
      passwordHash: await bcrypt.hash(password, 12) }, select: { id: true, email: true } });
    await browser.googleSignIn("unlinked", "/account/sign-in");
    assert.equal(await db.account.count({ where: { providerAccountId: "unlinked" } }), 0);
    await browser.googleSignIn("same", "/account/sign-in", { forgedState: true });
    await signIn(credential.email, password);
    await go("/account/profile");
    await fill(google + ' input[name=password]', password);
    browser.selectGoogle("same");
    await submit(google);
    await path("/account");
    assert.equal((await db.account.findFirstOrThrow({ where: { providerAccountId: "same" } })).userId, credential.id);
    await browser.signOut();

    await browser.googleSignIn("new", "/account", { register: true });
    const original = "google.only@gmail.com";
    const customer = await db.user.findUniqueOrThrow({ where: { email: original } });
    assert.equal(customer.passwordHash, null);
    const linked = await db.account.findFirstOrThrow({ where: { providerAccountId: "new" } });
    await go("/account/profile");
    assert.equal(await evaluate("!document.querySelector('main details input[name=currentPassword]')"), true);
    assert.equal(await evaluate("!document.querySelector('main form:has(input[name=email]) input[name=currentPassword]')"), true);
    await textIncludes("Your phone number is used to contact you about your orders.", "main");
    const addIndex = browser.currentMail().length;
    await submit("main section form:not(:has(input))");
    assert.equal((await db.user.findUniqueOrThrow({ where: { id: customer.id } })).passwordHash, null);
    await browser.confirm(await browser.messageLink("addPassword", addIndex), password, "Password sign-in is set up");
    await signIn(original, password);
    await addFixtureProduct();
    await db.customerFavorite.create({ data: { userId: customer.id, productId: "qa_product" } });
    const order = await db.order.create({ data: { number: "9017", checkoutAcceptance: "ACCEPTED", acceptedAt: new Date(), customerId: customer.id,
      customerName: "Account fixture", customerEmail: original, customerPhone: "0501112222", shippingAddress: "Local fixture",
      city: "Kyiv", postalCode: "123", paymentMethod: "COD", subtotal: 100, total: 100 } });
    const cart = await db.customerCart.findUniqueOrThrow({ where: { userId: customer.id } });
    const emailForm = "main form:has(input[name=email])";
    const requestChange = async (address, current, expected) => {
      await go("/account/profile");
      const start = browser.currentMail().length;
      await fill(emailForm + ' input[name=email]', address);
      await fill(emailForm + ' input[name=currentPassword]', current);
      await submit(emailForm);
      await textIncludes(expected, emailForm);
      return start;
    };
    await requestChange("declined@example.test", "wrong-password", "Check your current password.");
    const failure = await requestChange("qa-delivery-failure@example.test", password, "We sent a link to your current address");
    await browser.confirm(await browser.messageLink("emailOld", failure), undefined, "We couldn’t confirm email delivery");
    assert.equal(await db.customerChallenge.count({ where: { userId: customer.id, purpose: "emailNew" } }), 0);
    const final = "account-updated@example.test";
    const start = await requestChange(final, password, "We sent a link to your current address");
    assert.equal(await read(emailForm + ' input[name=currentPassword]', "value"), "");
    await browser.confirm(await browser.messageLink("emailOld", start), undefined, "We sent a link to the new address");
    assert.equal((await db.user.findUniqueOrThrow({ where: { id: customer.id } })).email, original);
    const newLink = await browser.messageLink("emailNew", start);
    await browser.confirm(newLink, undefined, "Email address changed");
    await browser.confirm(newLink, undefined, "Check your details.");
    await signIn(original, password, "Sign-in failed.");
    await signIn(final, password);
    await browser.signOut();
    await browser.googleSignIn("new", "/account");
    assert.equal((await db.user.findUniqueOrThrow({ where: { id: customer.id } })).email, final);
    assert.deepEqual(await db.account.findUniqueOrThrow({ where: { id: linked.id } }), linked);
    assert.equal(await db.user.count({ where: { email: original } }), 0);
    assert.equal(await db.customerFavorite.count({ where: { userId: customer.id } }), 1);
    assert.deepEqual((await db.customerCart.findUniqueOrThrow({ where: { userId: customer.id } })).lines, cart.lines);
    assert.equal((await db.order.findUniqueOrThrow({ where: { id: order.id } })).customerEmail, original);
    assert.equal((await db.order.findUniqueOrThrow({ where: { id: order.id } })).customerId, customer.id);
    await until(() => browser.currentMail().slice(start).some(mail => mail.to === original && mail.subject === "Your 3D kid email address changed"), "old mailbox security notice");
    await go("/account/profile");
    await click("main details summary");
    const change = "main details form:has(input[name=confirmPassword])";
    const next = "Linked-fixture-next-password-89!";
    await fill(change + ' input[name=currentPassword]', password);
    await fill(change + ' input[name=password]', next);
    await fill(change + ' input[name=confirmPassword]', next);
    await submit(change);
    await textIncludes("Password changed", "main .ac-status-heading");
    await browser.googleSignIn("new", "/account");
    assert.deepEqual(await db.account.findUniqueOrThrow({ where: { id: linked.id } }), linked);
    return pass("Mock Google collision and forged state failed, explicit linking worked and Google-only setup required mailbox proof. Email change kept the old address through two stages, handled mock delivery failure and preserved customer ID, cart, favorite and order snapshot. The same Google subject signed in after both email and password changes.");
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

  if (id === "FINAL-RECONCILIATION") {
    await localized(1280, "en");
    const base = {
      checkoutAcceptance: "ACCEPTED", acceptedAt: new Date("2026-01-01T00:00:00Z"),
      status: "PROCESSING", customerName: "Synthetic Reconciliation", customerPhone: "0501112222",
      shippingAddress: "Fixture", city: "Fixture", postalCode: "0", subtotal: 100, total: 100,
    };
    const mono = await db.order.create({data: {
      ...base, number: "QA-REFUND", paymentMethod: "card_online", paymentProvider: "mono", paymentMode: "live",
      paymentInvoiceId: "qa-reconcile-mono", paymentStatus: "PAID", paymentModifiedAt: base.acceptedAt, paidAt: base.acceptedAt,
    }});
    const cod = await db.order.create({data: {
      ...base, number: "QA-COD-REFRESH", paymentMethod: "cash_on_delivery", novaPoshtaTtn: "99000000000001",
    }});
    const noRefs = await db.order.create({data: {...base, number: "QA-NO-REFS", paymentMethod: "cash_on_delivery"}});
    const orderPath = order => "/admin/orders/" + order.id;
    await go(orderPath(mono), "/login");
    await admin();
    await go(orderPath(noRefs));
    assert.equal(await evaluate('document.querySelector("#admin-content")?.innerText.includes("Refresh payment status")'), false);
    assert.equal(await evaluate('document.querySelector("#admin-content")?.innerText.includes("Refresh shipment status")'), false);

    const dashboard = async label => {
      await go("/admin");
      const value = await evaluate(`[...document.querySelectorAll(".glass")].find(el => [...el.querySelectorAll("p")].some(p => p.textContent === ${JSON.stringify(label)}))
        ?.querySelector("p")?.textContent`);
      assert.match(value ?? "", /\d/);
      return Math.round(Number(value.replace(/[^\d,]/g, "").replace(",", ".")) * 100);
    };
    const button = (label, result) => clickLabel(label, "#admin-content button").then(() => textIncludes(result, "#admin-content"));
    const initialCollection = await dashboard("Confirmed collections");
    await go(orderPath(mono));
    const put = (file, data) => writeFileSync(join(process.env.BATCH19_QA_DIRECTORY, file), JSON.stringify(data));
    const refund = { invoiceId: mono.paymentInvoiceId, reference: mono.number, amount: 10000, finalAmount: 0, ccy: 980,
      status: "reversed", modifiedDate: "2026-01-02T00:00:00Z" };
    put("qa-invoice.json", {...refund, ccy: 840});
    await button("Refresh payment status", "The provider information does not match this order.");
    assert.equal((await db.order.findUnique({where: {id: mono.id}})).paymentStatus, "PAID");
    put("qa-invoice.json", null);
    await button("Refresh payment status", "Could not check the status. Try again later.");
    put("qa-invoice.json", refund);
    await button("Refresh payment status", "Status updated.");
    await textIncludes("Payment refunded", "#admin-content");
    const refunded = await db.order.findUniqueOrThrow({where: {id: mono.id}});
    assert.equal(refunded.paymentStatus, "REFUNDED");
    assert.equal(refunded.paidAt.getTime(), base.acceptedAt.getTime());
    await button("Refresh payment status", "Status is already current.");
    assert.equal(await dashboard("Confirmed collections"), initialCollection - 10000);

    await localized(390, "ua");
    await go(orderPath(cod));
    const delivered = { Number: cod.novaPoshtaTtn, StatusCode: "9", Status: "Отримано", ActualDeliveryDate: "02.01.2026" };
    put("qa-tracking.json", {...delivered, RedeliveryStatus: "paid", AfterpaymentOnGoodsCost: "100.00"});
    await button("Оновити статус відправлення", "Потрібна ручна перевірка.");
    const unpaid = await db.order.findUniqueOrThrow({where: {id: cod.id}});
    assert.ok(unpaid.novaPoshtaDeliveredAt);
    assert.equal(unpaid.paidAt, null);
    put("qa-tracking.json", {...delivered, RedeliveryStatus: "paid", RedeliverySum: "99.99"});
    await button("Оновити статус відправлення", "Потрібна ручна перевірка.");
    assert.equal((await db.order.findUnique({where: {id: cod.id}})).paidAt, null);
    put("qa-tracking.json", {...delivered, RedeliveryStatus: "paid", RedeliverySum: "100.00"});
    await button("Оновити статус відправлення", "Статус оновлено.");
    const collected = await db.order.findUniqueOrThrow({where: {id: cod.id}});
    assert.equal(collected.status, "COMPLETED");
    assert.ok(collected.paidAt);
    assert.equal(Number(collected.novaPoshtaCodAmount), 100);
    await button("Оновити статус відправлення", "Статус уже актуальний.");
    assert.equal((await db.order.findUnique({where: {id: cod.id}})).paidAt.getTime(), collected.paidAt.getTime());
    await localized(1280, "en");
    await go(orderPath(cod));
    await waitFor("#admin-content button");
    await textIncludes("Refresh shipment status", "#admin-content");
    assert.equal(await dashboard("Confirmed collections"), initialCollection);
    return pass("Authenticated bilingual admin controls used only stored references and fixture lookup methods. Full refund and exact COD changed confirmed collections once, delivered and mismatched COD did not, and repeats preserved history.");
  }

  if (id === "NP-MANUAL-RECOVERY") {
    const initialMailCount = browser.currentMail().length;
    const base = {
      status: "PROCESSING", checkoutAcceptance: "ACCEPTED", customerName: "Synthetic Fixture",
      customerPhone: "380501234567", shippingAddress: "Fixture locker", city: "Dnipro", postalCode: "47081",
      novaPoshtaCityRef: "db5c88f0-391c-11dd-90d9-001a92567626", novaPoshtaBranchRef: "14e60d67-9082-11ef-98f8-d4f5ef0df2b9",
      paymentMethod: "Monobank", paymentStatus: "PAID", paymentProvider: "mono", paidAt: new Date(),
      deliveryMethod: "np_parcel_locker", total: 275, subtotal: 275, recipientRevision: 1,
      novaPoshtaError: "NP_WAYBILL_REVIEW",
    };
    const make = (number, changes = {}) => db.order.create({ data: { ...base, number, ...changes } });
    const legacy = await make("920701");
    const existing = await make("920702", { novaPoshtaTtn: "99000000000702" });
    const active = await make("920703", { novaPoshtaAttemptId: "00000000-0000-4000-8000-000000000703", novaPoshtaAttemptStartedAt: new Date() });
    const finished = await make("920704", { novaPoshtaAttemptId: "00000000-0000-4000-8000-000000000704", novaPoshtaAttemptFinishedAt: new Date() });
    const incomplete = await make("920705", { novaPoshtaAttemptStartedAt: new Date() });
    const attemptId = "00000000-0000-4000-8000-000000000706";
    const startedAt = new Date(Date.now() - 1000);
    const finishedAt = new Date();
    const diagnostic = { classification: "providerFailure", httpStatus: 200, providerSuccess: false,
      errorCodes: ["20000203327", "20000200165"], warningCodes: ["30000200881"] };
    const tracked = await make("920706", {
      novaPoshtaAttemptId: attemptId, novaPoshtaAttemptStartedAt: startedAt, novaPoshtaAttemptFinishedAt: finishedAt,
      novaPoshtaAttemptDetails: { diagnostic },
    });
    const attemptSnapshot = await db.orderWaybillAttempt.create({ data: {
      id: attemptId, orderId: tracked.id, adminId: "fixture-original-admin", startedAt, snapshot: { serviceType: "WarehouseWarehouse" },
    } });
    const withDocument = await Promise.all([
      { diagnostic, observedTtn: "99000000000707" },
      { diagnostic, observedRef: "00000000-0000-4000-8000-000000000708" },
      { diagnostic: { ...diagnostic, documentIdentifiersReturned: true } },
      { diagnostic, response: { providerSuccess: true } },
    ].map((details, index) => make(String(920707 + index), {
      novaPoshtaAttemptId: `00000000-0000-4000-8000-00000000071${index}`,
      novaPoshtaAttemptStartedAt: startedAt, novaPoshtaAttemptFinishedAt: finishedAt, novaPoshtaAttemptDetails: details,
    })));
    const evidence = {
      action: "unlock", evidenceSource: "manual", reason: "Checked the original shipment in the business cabinet.",
      cabinetChecked: true, applicationRequestDrained: true, duplicateRiskAccepted: true,
    };
    const endpoint = row => `/api/admin/orders/${row.id}/recover-ttn`;
    const body = (row, data = evidence) => JSON.stringify({ revision: row.recipientRevision, attemptId: row.novaPoshtaAttemptId, ...data });
    const noAuth = await fetch(origin + endpoint(legacy), {method: "POST", headers: {origin, "Content-Type": "application/json"}, body: body(legacy)});
    assert.equal(noAuth.status, 401);
    await localized(1280, "en");
    await admin();
    const adminId = await evaluate("fetch('/api/auth/session').then(r => r.json()).then(session => session.user.id)");
    assert.ok(adminId);
    const recover = (row, data) => evaluate(`fetch(${JSON.stringify(endpoint(row))}, {method:'POST', headers:{'Content-Type':'application/json'}, body:${JSON.stringify(body(row, data))}}).then(r => r.status)`);
    await go("/admin/orders/" + legacy.id);
    assert.equal(await read('select[name="evidenceSource"] option[value="manual"]', "textContent"), "Manual administrator reconciliation");
    await evaluate(`document.querySelector('select[name="evidenceSource"]').value = 'manual'; document.querySelector('select[name="evidenceSource"]').dispatchEvent(new Event('change', { bubbles:true }));`);
    await waitFor('textarea[name="reason"]');
    assert.equal(await evaluate(`!!document.querySelector('input[name="caseReference"], input[name="recordReference"], input[name="noPendingSave"]')`), false);
    await textIncludes("I accept the residual risk of creating a duplicate waybill.", "#admin-content");
    for (const field of ["cabinetChecked", "applicationRequestDrained", "duplicateRiskAccepted"]) {
      assert.equal(await recover(legacy, { ...evidence, [field]: undefined }), 400);
      assert.equal(await recover(tracked, { ...evidence, [field]: undefined }), 400);
    }
    assert.equal(await recover(legacy, { ...evidence, reason: "   none   " }), 400);
    assert.equal(await recover(legacy, { ...evidence, noPendingSave: true }), 400);
    for (const order of [existing, active, finished, incomplete, ...withDocument]) assert.equal(await recover(order), 409);
    assert.equal(await recover(tracked, { ...evidence, attemptId: active.novaPoshtaAttemptId }), 409);
    await go("/admin/orders/" + finished.id);
    await waitFor('select[name="evidenceSource"]');
    assert.equal(await evaluate(`!!document.querySelector('select[name="evidenceSource"] option[value="manual"]')`), false);
    await go("/admin/orders/" + tracked.id);
    await waitFor('select[name="evidenceSource"] option[value="manual"]');
    assert.equal(await read('select[name="evidenceSource"] option[value="manual"]', "textContent"), "Manual administrator reconciliation");
    await localized(390, "ua");
    await go("/admin/orders/" + legacy.id);
    assert.equal(await read('select[name="evidenceSource"] option[value="manual"]', "textContent"), "Ручна звірка адміністратором");
    const started = Date.now();
    assert.deepEqual((await Promise.all([recover(legacy), recover(legacy)])).sort(), [200, 409]);
    const row = await db.order.findUniqueOrThrow({where: {id: legacy.id}});
    assert.equal(row.recipientRevision, legacy.recipientRevision + 1);
    assert.equal(row.novaPoshtaError, null);
    assert.equal(row.novaPoshtaTtn, null);
    assert.equal(row.novaPoshtaTtnRef, null);
    assert.equal(row.novaPoshtaCreatedAt, null);
    assert.equal(await db.orderWaybillAttempt.count({where: {orderId: legacy.id}}), 0);
    await go("/admin/orders/" + tracked.id);
    await waitFor('select[name="evidenceSource"] option[value="manual"]');
    assert.equal(await read('select[name="evidenceSource"] option[value="manual"]', "textContent"), "Ручна звірка адміністратором");
    assert.deepEqual((await Promise.all([recover(tracked), recover(tracked)])).sort(), [200, 409]);
    const recovered = await db.order.findUniqueOrThrow({ where: { id: tracked.id } });
    assert.equal(recovered.recipientRevision, tracked.recipientRevision + 1);
    assert.equal(recovered.novaPoshtaError, null);
    assert.equal(recovered.novaPoshtaTtn, null);
    assert.equal(recovered.novaPoshtaTtnRef, null);
    assert.equal(recovered.novaPoshtaAttemptId, attemptId);
    assert.deepEqual(recovered.novaPoshtaAttemptDetails, tracked.novaPoshtaAttemptDetails);
    assert.deepEqual(await db.orderWaybillAttempt.findMany({ where: { orderId: tracked.id } }), [attemptSnapshot]);
    const history = await db.orderWaybillRecovery.findMany({
      where: { orderId: { in: [legacy.id, tracked.id, existing.id, active.id, finished.id, incomplete.id, ...withDocument.map(order => order.id)] } },
    });
    assert.equal(history.length, 2);
    assert.ok(history.every(entry => entry.adminId === adminId && entry.action === "unlock" && entry.createdAt.getTime() >= started));
    const legacyAudit = history.find(entry => entry.orderId === legacy.id);
    const trackedAudit = history.find(entry => entry.orderId === tracked.id);
    assert.equal(legacyAudit.attemptId, null);
    assert.equal(trackedAudit.attemptId, attemptId);
    const audited = { ...evidence };
    delete audited.action;
    assert.deepEqual(legacyAudit.evidence, audited);
    assert.deepEqual(trackedAudit.evidence, { ...audited, attemptDiagnostic: diagnostic });
    assert.equal(browser.currentMail().length, initialMailCount);
    return pass("Bilingual legacy and completed tracked recovery, authorization, acknowledgements and document guards. Concurrent unlocks recorded one audit per order and preserved tracked attempt evidence. No shipment was created.");
  }

  if (id === "NP-WAYBILL") {
    const directory = process.env.BATCH19_QA_DIRECTORY;
    const put = (scenario) => writeFileSync(join(directory, "np02-scenario.json"), JSON.stringify(scenario));
    const saves = () => readFileSync(join(directory, "np02-saves.ndjson"), "utf8").trim().split("\n").filter(Boolean).map(JSON.parse);
    writeFileSync(join(directory, "np02-saves.ndjson"), "");
    await localized(390, "ua");
    await admin();
    const customer = await createCustomer("recovery");
    const city = "db5c88f0-391c-11dd-90d9-001a92567626";
    const locker = "14e60d67-9082-11ef-98f8-d4f5ef0df2b9";
    const base = {
      status: "PROCESSING", checkoutAcceptance: "ACCEPTED", customerName: "Synthetic Fixture",
      customerFirstName: "Synthetic", customerLastName: "Fixture", customerPhone: "380501234567",
      customerId: customer.id, customerEmail: customer.email, shippingAddress: "Fixture locker 47081", city: "Dnipro", postalCode: locker,
      novaPoshtaCityRef: city, novaPoshtaBranchRef: locker, novaPoshtaCity: "м. Дніпро", novaPoshtaBranch: "Locker 47081",
      paymentMethod: "Monobank", paymentStatus: "PAID", paymentProvider: "mono", paidAt: new Date(),
      deliveryMethod: "np_parcel_locker", total: 275, subtotal: 275, recipientRevision: 1,
    };
    const make = (number, changes = {}) => db.order.create({ data: { ...base, number, ...changes } });
    const readOrder = row => db.order.findUniqueOrThrow({ where: { id: row.id } });
    const packaging = { weight: 0.6, length: 16, width: 14, height: 9 };
    const query = (row, route, input, headers = {}) => "(async () => {" +
      "const r = await fetch(" + JSON.stringify("/api/admin/orders/" + row.id + "/" + route) +
      ",{method:'POST',headers:" + JSON.stringify({ "Content-Type": "application/json", ...headers }) +
      ",body:" + JSON.stringify(JSON.stringify(input)) + "});return {status:r.status,data:await r.json()};})()";
    const create = (row, body = { revision: row.recipientRevision, packaging }) => evaluate(query(row, "create-ttn", body));
    const recover = (row, evidence) => evaluate(query(row, "recover-ttn", {
      revision: row.recipientRevision, attemptId: row.novaPoshtaAttemptId, ...evidence,
    }));
    const success = (suffix) => ({
      success: true, data: [{ IntDocNumber: "990000000000" + suffix, Ref: "00000000-0000-4000-8000-0000000000" + suffix }],
    });
    const ticket = {
      action: "unlock", caseReference: "NP-000420", reason: "confirmedNotCreated", noPendingSave: true, cabinetChecked: true,
    };

    const settingsKey = "notification_settings_v1";
    const settings = await db.siteContent.findUnique({ where: { key: settingsKey } });
    const value = JSON.stringify({ telegram: { DELIVERY_TTN_CREATED: false }, email: { DELIVERY_TTN_CREATED: true } });
    await db.siteContent.upsert({ where: { key: settingsKey }, create: { key: settingsKey, value }, update: { value } });
    const mailCount = () => browser.currentMail().filter(mail => mail.to === customer.email).length;
    const branch = await make("920003", { deliveryMethod: "np_warehouse", total: 180, subtotal: 180,
      novaPoshtaCityRef: "db5c8911-391c-11dd-90d9-001a92567626", novaPoshtaBranchRef: "2bb8cee8-e1c2-11e3-8c4a-0050568002cf" });
    const legacy = await make("920004", { novaPoshtaError: "NP_WAYBILL_REVIEW" });
    const cancelled = await make("920005", { status: "CANCELLED", paymentProvider: null, paymentStatus: null, paidAt: null, paymentMethod: "Накладений платіж" });
    assert.equal((await create(cancelled)).status, 409);
    put({ response: success("83") });
    assert.equal((await create(branch)).status, 200);
    assert.equal((await create(branch)).data.alreadyCreated, true);
    assert.equal(saves().length, 1);
    assert.equal(mailCount(), 1);
    assert.equal(saves()[0].ServiceType, "WarehouseWarehouse");
    assert.equal(saves()[0].RecipientAddress, branch.novaPoshtaBranchRef);
    assert.equal(saves()[0].OptionsSeat, undefined);

    await go("/admin/orders/" + legacy.id);
    await textIncludes("Попередня спроба потребує звірки", "#admin-content");
    await textIncludes("Підтвердити відсутність ТТН та розблокувати", "#admin-content");
    await browser.capture("np-02e", "uk-mobile-unlock", '#admin-content form:has(input[name="noPendingSave"])');
    assert.equal((await recover(legacy, { ...ticket, noPendingSave: false })).status, 400);
    const independent = { ...ticket, caseReference: undefined, evidenceSource: "carrierRecord",
      recordReference: "AUDIT-0042", originalRequestMatched: true };
    assert.equal((await recover(legacy, { ...independent, originalRequestMatched: false })).status, 400);
    const [unlockOne, unlockTwo] = await Promise.all([recover(legacy, independent), recover(legacy, independent)]);
    assert.deepEqual([unlockOne.status, unlockTwo.status].sort(), [200, 409]);
    assert.equal(saves().length, 1);
    const ready = await readOrder(legacy);
    assert.equal(ready.recipientRevision, 2);
    assert.equal(ready.novaPoshtaError, null);
    assert.equal((await create(ready, { revision: 1, packaging })).status, 409);
    assert.equal((await create(ready, { revision: 2, packaging: { ...packaging, width: 41 } })).data.error, "NP_PACKAGING_REQUIRED");
    assert.equal((await readOrder(ready)).novaPoshtaAttemptId, null);
    await go("/admin/orders/" + ready.id);
    await textIncludes("Місце відправлення", "[data-shipment-create]");
    await browser.capture("np-02e", "uk-mobile-create", "[data-shipment-create]");

    const changeOption = (selector, option) => evaluate("(() => { const el = document.querySelector(" +
      JSON.stringify(selector) + "); el.value = " + JSON.stringify(option) +
      "; el.dispatchEvent(new Event('change', { bubbles: true })); })()");
    const shipmentSettings = body => evaluate("fetch('/api/admin/shipment-settings',{method:'POST',headers:{'Content-Type':'application/json'},body:" +
      JSON.stringify(JSON.stringify(body)) + "}).then(response => response.status)");
    const directoryLookup = (calledMethod, methodProperties) => evaluate("fetch('/api/novaposhta',{method:'POST',headers:{'Content-Type':'application/json'},body:" +
      JSON.stringify(JSON.stringify({modelName:"Address", calledMethod, methodProperties})) + "}).then(response => response.json())");
    async function proof(cityName, pointName, method) {
      const { data: [{ Addresses: [place] }] } = await directoryLookup("searchSettlements", { CityName: cityName, Page: 1 });
      const { data: [point] } = await directoryLookup("getWarehouses", {
        CityRef: place.DeliveryCity, FindByString: pointName, Page: 1,
        ...(method === "np_parcel_locker" ? { TypeOfWarehouseRef: "f9316480-5f2d-425d-bc2c-ac7cd29decf0" } : {}),
      });
      return { method, city: place.Present.trim(), cityRef: place.DeliveryCity, cityProof: place.selection,
        point: point.Number ? "№" + point.Number + " — " + point.Description : point.Description,
        pointRef: point.Ref, pointProof: point.selection };
    }
    const defaultBranch = await proof("Kyiv", "Test branch", "np_warehouse");
    const senderLocker = await proof("Дніпро", "47081", "np_parcel_locker");
    const wrongType = { ...senderLocker, method: "np_warehouse" };
    assert.equal(await shipmentSettings({ action: "origin", selection: wrongType }), 400);
    assert.equal((await create(ready, { revision: 2, packaging, origin: { choice: "selected", selection: wrongType } })).data.error, "NP_ORIGIN_INVALID");

    await localized(1280, "en");
    await go("/admin/content");
    const prefs = "#shipment-settings";
    await fill(prefs + ' input[name="originCity"]', "Kyiv");
    await clickLabel("Synthetic City", prefs + " button");
    await fill(prefs + ' input[name="originPoint"]', "Test branch");
    await clickLabel("Synthetic Branch", prefs + " button");
    await clickLabel("Save default point", prefs + " button");
    await textIncludes("Settings saved.", prefs);
    assert.equal(await shipmentSettings({ action: "origin", selection: senderLocker }), 200);
    assert.equal(await shipmentSettings({ action: "preferred", method: "np_parcel_locker" }), 200);
    const fromLocker = await make("920020", { deliveryMethod: "np_warehouse", customerEmail: null,
      novaPoshtaBranchRef: branch.novaPoshtaBranchRef, novaPoshtaCityRef: branch.novaPoshtaCityRef });
    put({ response: success("87") });
    assert.equal((await create(fromLocker, { revision: 1, packaging, origin: { choice: "saved", method: senderLocker.method,
      cityRef: senderLocker.cityRef, pointRef: senderLocker.pointRef } })).status, 200);
    assert.equal(saves().at(-1).SenderAddress, senderLocker.pointRef);
    assert.equal(saves().at(-1).RecipientWarehouseRef, branch.novaPoshtaBranchRef);
    assert.equal((await readOrder(fromLocker)).novaPoshtaAttemptDetails.origin.method, "np_parcel_locker");
    await fill(prefs + ' input[name="name"]', "Small box");
    await fill(prefs + ' input[name="length"]', "18");
    await fill(prefs + ' input[name="width"]', "14");
    await fill(prefs + ' input[name="height"]', "9");
    await clickLabel("Save preset", prefs + " button");
    await until(async () => !!(await db.siteContent.findFirst({ where: { key: { startsWith: "np_shipment_v1_package_" } } })), "durable packaging preset");
    await browser.capture("np-02e", "en-desktop-origin-settings", prefs);

    await go("/admin/orders/" + ready.id);
    const creator = "[data-shipment-create]";
    await textIncludes("This sender locker route has not been confirmed", creator);
    assert.equal(await read(creator + ' select[name="shipmentOriginType"]', "value"), "np_parcel_locker");
    assert.equal(await read(creator + ' button[type="submit"]', "disabled"), true);
    assert.equal((await create(ready, { revision: 2, packaging, origin: { choice: "selected", selection: senderLocker } })).data.error, "NP_LOCKER_ORIGIN_UNVERIFIED");
    assert.equal((await readOrder(ready)).novaPoshtaAttemptId, null);
    await changeOption(creator + ' select[name="packagePreset"]', "Small box");
    assert.equal(await read(creator + ' input[name="length"]', "value"), "18");
    assert.equal(await read(creator + ' input[name="weight"]', "value"), "");
    await changeOption(creator + ' select[name="shipmentOriginType"]', "np_warehouse");
    await textIncludes(defaultBranch.point, creator);
    assert.equal(await read(creator + ' input[name="length"]', "value"), "18");
    await changeOption(creator + ' select[name="shipmentOriginChoice"]', "selected");
    await fill(creator + ' input[name="originCity"]', "failure");
    await textIncludes("Nova Poshta is temporarily unavailable", creator);
    assert.equal(await read(creator + ' input[name="length"]', "value"), "18");
    await fill(creator + ' input[name="originCity"]', "Дніпро");
    await clickLabel("м. Дніпро", creator + " button");
    await fill(creator + ' input[name="originPoint"]', "47081");
    await until(() => evaluate("!document.querySelector('[data-shipment-create] [role=status]')"), "branch lookup filter settled");
    assert.equal(await evaluate("document.querySelector('[data-shipment-create]').innerText.includes('№47081')"), false);
    await fill(creator + ' input[name="originPoint"]', "Fixture Branch");
    await clickLabel("Fixture Branch East", creator + " button");
    await fill(creator + ' input[name="weight"]', "0.6");
    await fill(creator + ' input[name="length"]', "16");
    assert.equal(await read(creator + ' input[name="width"]', "value"), "14");
    await click(creator + ' input[name="rememberOrigin"]');
    await viewport(390, "en");
    const style = await evaluate("(() => { const root = document.querySelector('[data-shipment-create]'); const button = root.querySelector('button[type=submit]'); return {height: button.getBoundingClientRect().height, width: root.getBoundingClientRect().width, fits: root.scrollWidth <= root.clientWidth, layout: getComputedStyle(root.querySelector('input[name=weight]').closest('fieldset')).display}; })()");
    assert.ok(style.height >= 44 && style.width <= 390 && style.fits && style.layout === "grid", JSON.stringify(style));
    await browser.capture("np-02e", "en-mobile-origin-and-measurements", creator);

    put({ response: { success: false, data: [], errors: ["OptionsSeat is empty", "Synthetic Fixture 380501234567 ops02-mock-only"], errorCodes: ["20000200226", "20000203327", "20000200165"], warnings: ["Weight is changed"], warningCodes: ["30000200881"] } });
    await clickLabel("Create waybill", creator + " button");
    await until(async () => Boolean((await readOrder(ready)).novaPoshtaAttemptFinishedAt), "selected origin attempt settled");
    const held = await readOrder(ready);
    const snapshot = await db.orderWaybillAttempt.findUniqueOrThrow({ where: {id: held.novaPoshtaAttemptId} });
    assert.equal(snapshot.snapshot.origin.point, "Fixture Branch East");
    assert.equal(snapshot.snapshot.destinationPoint, locker);
    assert.deepEqual(snapshot.snapshot.measurements, { weight: 0.6, length: 16, width: 14, height: 9 });
    assert.equal((await db.siteContent.findUnique({ where: { key: "np_shipment_v1_np_warehouse" } })).value.includes("Fixture Branch East"), true);
    assert.equal(await shipmentSettings({ action: "origin", selection: defaultBranch }), 200);
    assert.equal(held.novaPoshtaAttemptDetails.origin.point, "Fixture Branch East");
    assert.equal(held.deliveryMethod, ready.deliveryMethod);
    assert.equal(held.novaPoshtaBranchRef, ready.novaPoshtaBranchRef);
    assert.equal(held.customerId, ready.customerId);
    assert.equal(held.novaPoshtaError, "NP_WAYBILL_REVIEW");
    assert.equal(held.novaPoshtaAttemptDetails.diagnostic.classification, "providerFailure");
    assert.doesNotMatch(JSON.stringify(held.novaPoshtaAttemptDetails), /Synthetic Fixture|380501234567|ops02-mock-only/);
    await localized(1280, "en");
    await go("/admin/orders/" + held.id);
    await textIncludes("Parcel measurements are missing.", "#admin-content");
    await textIncludes("The carrier adjusted the weight.", "#admin-content");
    await textIncludes("20000200226", "#admin-content");
    await textIncludes("The recipient cannot use NonCash contract billing for delivery.", "#admin-content");
    await textIncludes("Nova Poshta requires an EDRPOU code.", "#admin-content");
    await localized(390, "ua");
    await go("/admin/orders/" + held.id);
    await textIncludes("Одержувач не може оплатити доставку договірним безготівковим способом.", "#admin-content");
    await textIncludes("Нова Пошта вимагає код ЄДРПОУ.", "#admin-content");
    await localized(1280, "en");
    await go("/admin/orders/" + held.id);
    await browser.capture("np-02e", "en-desktop-diagnostics", "#admin-content details[open]");
    assert.equal(await evaluate("document.querySelector('#admin-content').innerText.includes('ops02-mock-only')"), false);
    assert.equal((await create(held)).status, 409);
    const sent = saves().at(-1);
    assert.equal(sent.RecipientWarehouseRef, locker);
    assert.equal(sent.SenderAddress, snapshot.snapshot.origin.pointRef);
    assert.notEqual(sent.SenderAddress, defaultBranch.pointRef);
    assert.equal(sent.RecipientContactName, held.customerName);
    assert.equal(sent.CityRecipient, undefined);
    assert.equal(sent.BackwardDeliveryData, undefined);
    assert.equal(sent.AfterpaymentOnGoodsCost, undefined);
    assert.deepEqual(sent.OptionsSeat, [{ weight: "0.6", volumetricLength: "16", volumetricWidth: "14", volumetricHeight: "9" }]);
    assert.equal(sent.InfoRegClientBarcodes, held.novaPoshtaAttemptId);

    const formatDate = (date, locale) => new Intl.DateTimeFormat(locale, { timeZone: "Europe/Kyiv" }).format(date);
    const yyyyMmDd = formatDate(new Date(), "uk-UA").split(".").reverse().join("-");
    const found = { ...success("84").data[0], Description: sent.Description, InfoRegClientBarcodes: sent.InfoRegClientBarcodes,
      Sender: sent.Sender, CitySender: sent.CitySender, SenderAddress: sent.SenderAddress,
      CityRecipient: city, RecipientAddress: locker, RecipientContactName: "Fixture Synthetic",
      RecipientsPhone: base.customerPhone, Cost: "275", PayerType: "Recipient", PaymentMethod: "Cash",
      Redelivery: "0", AfterpaymentOnGoodsCost: "0.00", StateName: "Created", EWDateCreated: formatDate(new Date(), "uk-UA") + " 12:00:00",
    };
    const check = { action: "check", ttn: found.IntDocNumber, day: yyyyMmDd, page: 1 };
    assert.equal((await recover(held, check)).data.error, "notFound");
    put({ document: { ...found, Cost: "274" } });
    assert.equal((await recover(held, { ...check, action: "attach" })).data.error, "unverified");
    put({ document: found });
    await go("/admin/orders/" + held.id);
    await fill('#admin-content input[name="ttn"]', found.IntDocNumber);
    await fill('#admin-content input[name="day"]', yyyyMmDd);
    await clickLabel("Check for a waybill", "#admin-content button");
    await textIncludes("The waybill matches this order.", "#admin-content");
    await clickLabel("Attach existing waybill", "#admin-content button");
    await until(async () => (await readOrder(held)).novaPoshtaTtn === found.IntDocNumber, "saved reconciled TTN");
    assert.equal((await recover(held, { ...check, action: "attach" })).status, 409);
    await until(() => mailCount() === 2, "single mock notification for attached waybill");
    const copied = await make("920014", { novaPoshtaError: "NP_WAYBILL_REVIEW" });
    put({ document: { ...found, SenderAddress: saves()[0].SenderAddress, CitySender: saves()[0].CitySender,
      Description: "3D printed goods " + copied.number } });
    assert.equal((await recover(copied, { ...check, action: "attach" })).data.error, "duplicate");
    assert.equal((await readOrder(held)).paymentStatus, "PAID");
    assert.equal((await readOrder(held)).paidAt.getTime(), legacy.paidAt.getTime());

    const cod = await make("920015", { paymentProvider: null, paymentStatus: null, paidAt: null, paymentMethod: "Накладений платіж" });
    put({ response: { success: false, data: [], errors: ["API key is invalid"] } });
    assert.equal((await create(cod)).data.error, "NP_WAYBILL_REJECTED");
    assert.equal((await readOrder(cod)).novaPoshtaError, "NP_WAYBILL_REJECTED");
    assert.equal(saves().at(-1).BackwardDeliveryData[0].RedeliveryString, "275.00");
    put({ timeout: true, delay: 2500 });
    await evaluate("void (window.np02Request = " + query(cod, "create-ttn", { revision: cod.recipientRevision, packaging }) + ")");
    await until(async () => (await readOrder(cod)).novaPoshtaError === "NP_WAYBILL_REVIEW", "active claim");
    const active = await readOrder(cod);
    assert.equal(active.novaPoshtaAttemptFinishedAt, null);
    assert.equal((await create(cod, { revision: cod.recipientRevision, packaging,
      origin: { choice: "selected", selection: defaultBranch }, rememberOrigin: true })).status, 409);
    assert.equal((await recover(active, ticket)).status, 409);
    assert.equal((await evaluate("window.np02Request")).status, 502);
    const timedOut = await readOrder(cod);
    assert.equal(timedOut.novaPoshtaAttemptDetails.diagnostic.classification, "timeout");
    const outcomes = await db.orderWaybillRecovery.findMany({ where: { orderId: cod.id, action: "attemptOutcome" }, orderBy: { createdAt: "asc" } });
    assert.deepEqual(outcomes.map(row => row.evidence.diagnostic.classification), ["authenticationRejected", "timeout"]);
    assert.equal((await recover(timedOut, ticket)).status, 200);
    assert.equal((await recover(timedOut, ticket)).status, 409);

    for (const [number, outcome, classification] of [
      ["920016", { badJson: true }, "invalidResponse"],
      ["920017", { response: { success: true, data: [{ IntDocNumber: "99000000000085" }] } }, "incompleteSuccess"],
      ["920018", { http: 400, response: { success: false, data: [], errors: ["API key is invalid"] } }, "providerFailure"],
    ]) {
      const order = await make(number);
      put(outcome);
      assert.equal((await create(order)).status, 502);
      assert.equal((await readOrder(order)).novaPoshtaAttemptDetails.diagnostic.classification, classification);
      assert.equal((await create(order)).status, 409);
      if (classification === "incompleteSuccess") {
        const ambiguous = await readOrder(order);
        assert.equal(ambiguous.novaPoshtaAttemptDetails.diagnostic.documentIdentifiersReturned, true);
        assert.equal((await recover(ambiguous, ticket)).data.error, "documentObserved");
      }
    }

    const unsaved = await make("920019");
    await db.$executeRawUnsafe("CREATE FUNCTION qa_fail_np02() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN IF new.number='920019' AND new.\"novaPoshtaTtn\" IS NOT NULL THEN RAISE EXCEPTION 'synthetic write failure'; END IF; RETURN new; END; $$");
    await db.$executeRawUnsafe("CREATE TRIGGER qa_fail_np02 BEFORE UPDATE ON public.\"Order\" FOR EACH ROW EXECUTE FUNCTION qa_fail_np02()");
    put({ response: success("86") });
    assert.equal((await create(unsaved)).status, 409);
    const observed = await readOrder(unsaved);
    assert.equal(observed.novaPoshtaAttemptDetails.observedTtn, "99000000000086");
    assert.equal(observed.novaPoshtaAttemptDetails.diagnostic.classification, "persistence");
    assert.equal((await create(observed)).status, 409);
    assert.equal((await recover(observed, ticket)).data.error, "documentObserved");

    const history = await db.orderWaybillRecovery.findMany({ where: { action: { not: "attemptOutcome" } }, orderBy: { createdAt: "asc" } });
    assert.deepEqual(history.map(row => row.action), ["unlock", "attach", "unlock"]);
    assert.ok(history.every(row => row.adminId === "admin"));
    assert.equal(history[0].evidence.recordReference, "AUDIT-0042");
    assert.equal(history[0].evidence.caseReference, undefined);
    const proofOfOrigin = await db.orderWaybillAttempt.findUniqueOrThrow({ where: { id: held.novaPoshtaAttemptId } });
    assert.deepEqual(proofOfOrigin.snapshot, snapshot.snapshot);
    const noAuth = await fetch(origin + "/api/admin/orders/" + observed.id + "/recover-ttn", { method: "POST", headers: { origin } });
    assert.equal(noAuth.status, 401);
    assert.equal((await fetch(origin + "/api/admin/shipment-settings", { method: "POST", headers: { origin } })).status, 401);
    const { cookies } = await send("Network.getCookies", { urls: [origin] });
    const adminCookie = cookies.find(cookie => cookie.name.endsWith("authjs.session-token") && !cookie.name.includes("customer"));
    assert.ok(adminCookie);
    await send("Network.deleteCookies", { name: adminCookie.name, url: origin });
    await signIn(customer.email, password);
    await go("/account/orders/" + held.id);
    assert.equal((await recover(observed, ticket)).status, 401);
    assert.equal(await shipmentSettings({ action: "preferred", method: "np_warehouse" }), 401);
    assert.equal(await evaluate("document.body.innerText.includes('20000200226')"), false);
    assert.equal((await readOrder(cancelled)).status, "CANCELLED");
    assert.equal(mailCount(), 2);
    if (settings) await db.siteContent.update({ where: { key: settingsKey }, data: { value: settings.value } });
    else await db.siteContent.delete({ where: { key: settingsKey } });
    return pass("Bilingual isolated waybill workflow, preflight, branch and parcel locker payloads, COD, rejection, ambiguous and persistence failures, duplicate and active claim protection, verified attach, explicit legacy recovery, restricted audit and payment preservation.");
  }

  if (id === "ADMIN-RECIPIENT") {
    const recipientInput = name => `#admin-content input[name="${name}"]`;
    const adminClick = label => clickLabel(label, "#admin-content button");
    const owner = await auth("original");
    const customerBefore = await db.user.findUniqueOrThrow({ where: { id: owner.id } });
    const originalCookie = await accountCookie();
    const correctedEmail = "corrected-contact@example.test";
    const dnipro = "м. Дніпро, Дніпропетровська обл.";
    const dniproRef = "db5c88f0-391c-11dd-90d9-001a92567626";
    const lockerRef = "14e60d67-9082-11ef-98f8-d4f5ef0df2b9";
    const fixture = await db.order.create({ data: {
      number: "4004", checkoutAcceptance: "ACCEPTED", acceptedAt: new Date(), status: "PROCESSING",
      customerName: "Wrong Recipient", customerFirstName: "Wrong", customerLastName: "Recipient",
      customerPhone: "0500000000", customerEmail: owner.email, customerId: owner.id,
      deliveryMethod: "np_parcel_locker", city: "Дніпро", postalCode: "—",
      novaPoshtaCity: "Дніпро", novaPoshtaCityRef: null, novaPoshtaBranch: "47081", novaPoshtaBranchRef: null,
      shippingAddress: "Нова Пошта — поштомат: Дніпро, поштомат: 47081", paymentMethod: "Оплата карткою онлайн", paymentProvider: "mono",
      paymentStatus: "PAID", paidAt: new Date(), paymentInvoiceId: "qa-recipient-invoice",
      subtotal: 100, total: 100, comment: "Existing synthetic order comment",
    } });
    const getOrder = () => db.order.findUniqueOrThrow({ where: { id: fixture.id } });
    const history = () => db.orderRecipientCorrection.findMany({ where: { orderId: fixture.id }, orderBy: { createdAt: "asc" } });
    const page = "/admin/orders/" + fixture.id;
    const orderPath = "/account/orders/" + fixture.id;
    await go(page, "/login");
    await localized(390, "ua");
    await admin();
    await go(page);
    await textIncludes("Підтвердьте місто та пункт Нової Пошти", "#admin-content");
    assert.equal(await evaluate("[...document.querySelectorAll('#admin-content button')].some(b => b.textContent.includes('Створити ТТН'))"), false);
    await adminClick("Редагувати");
    assert.equal(await read(recipientInput("customerName"), "value"), "Wrong");
    assert.equal(await read('#admin-content input[placeholder="Адреса або номер поштомата…"]', "value"), "47081");
    await fill(recipientInput("customerName"), "Discarded");
    await adminClick("Скасувати");
    assert.equal((await getOrder()).customerName, fixture.customerName);
    await adminClick("Редагувати");
    await fill(recipientInput("customerEmail"), "invalid");
    await adminClick("Зберегти зміни");
    await textIncludes("Введіть коректний email", "#admin-content form [role=alert]");
    await fill(recipientInput("customerEmail"), correctedEmail);
    await fill(recipientInput("customerName"), "Corrected");
    await fill(recipientInput("customerSurname"), "Recipient");
    await fill(recipientInput("customerPhone"), "123");
    await adminClick("Зберегти зміни");
    await textIncludes("Введіть коректний номер телефону", "#admin-content form [role=alert]");
    await fill(recipientInput("customerPhone"), "+380501112222");
    const city = '#admin-content input[placeholder="Почніть вводити місто..."]';
    const branch = '#admin-content input[placeholder="Адреса або номер відділення…"]';
    const changePickup = method => evaluate(`(() => {
      const select = document.querySelector("#admin-content form select");
      select.value = ${JSON.stringify(method)};
      select.dispatchEvent(new Event("change", { bubbles: true }));
    })()`);
    await changePickup("np_warehouse");
    await fill(city, "Alternate");
    assert.equal(await read(branch, "value"), "");
    assert.equal(await read(branch, "disabled"), true);
    await adminClick("Alternate City");
    await fill(branch, "Branch");
    await adminClick("Synthetic Branch");
    await adminClick("Зберегти зміни");
    await textIncludes("Дані отримувача збережено.", "#admin-content [role=status]");
    const branchSaved = await getOrder();
    assert.equal(branchSaved.recipientRevision, 1);
    assert.equal(branchSaved.novaPoshtaCity, "Alternate City");
    assert.equal(branchSaved.novaPoshtaBranch, "Synthetic Branch");
    await adminClick("Редагувати");
    await fill(recipientInput("customerName"), "Unauthorized");
    const { cookies } = await send("Network.getCookies", { urls: [origin] });
    const adminCookie = cookies.find(cookie => cookie.name.endsWith("authjs.session-token"));
    assert.ok(adminCookie);
    await send("Network.deleteCookies", { name: adminCookie.name, url: origin });
    await adminClick("Зберегти зміни");
    await until(() => evaluate("location.pathname === '/login' || !!document.querySelector('#admin-content form [role=alert]')"), "unauthenticated save refused");
    assert.equal((await getOrder()).recipientRevision, 1);
    await admin();
    await localized(1280, "en");
    await go(page);
    await textIncludes("Corrected Recipient", "#admin-content");
    await textIncludes(correctedEmail, "#admin-content");
    await clickLabel("Edit", "#admin-content button");
    assert.equal(await read(recipientInput("customerPhone"), "value"), "+380501112222");
    await changePickup("np_parcel_locker");
    const locker = '#admin-content input[placeholder="Parcel locker address or number…"]';
    assert.equal(await read(locker, "value"), "");
    await fill('#admin-content input[placeholder="Start typing a city..."]', "Дніпро");
    await adminClick(dnipro);
    await fill(locker, "47081");
    await adminClick("№47081");
    await adminClick("Save changes");
    await textIncludes("Recipient details saved.", "#admin-content [role=status]");
    const saved = await getOrder();
    assert.equal(saved.deliveryMethod, "np_parcel_locker");
    assert.equal(saved.novaPoshtaCity, dnipro);
    assert.equal(saved.novaPoshtaCityRef, dniproRef);
    assert.equal(saved.novaPoshtaBranchRef, lockerRef);
    assert.match(saved.novaPoshtaBranch, /№47081.*Менахем Мендл Шнеєрсона/);
    assert.ok(saved.shippingAddress.includes(saved.novaPoshtaBranch));
    assert.equal(saved.city, dnipro);
    assert.equal(await evaluate("[...document.querySelectorAll('#admin-content button')].some(b => b.textContent.includes('Create waybill'))"), true);
    assert.equal(saved.postalCode, saved.novaPoshtaBranchRef);
    assert.equal(saved.orderContactEmail, correctedEmail);
    for (const key of ["number", "customerEmail", "customerId", "paymentMethod", "paymentStatus", "paymentInvoiceId", "paidAt",
      "shippingCost", "subtotal", "total", "comment"]) assert.deepEqual(saved[key], fixture[key]);
    assert.deepEqual(await db.user.findUniqueOrThrow({ where: { id: owner.id } }), customerBefore);
    assert.equal((await request(orderPath, originalCookie)).status, 200);
    const denied = await request(orderPath);
    assert.match(denied.headers.get("location") ?? await denied.text(), /account\/sign-in/);
    const corrections = await history();
    assert.equal(corrections.length, 2);
    assert.equal(corrections[0].adminId, "admin");
    assert.deepEqual(corrections[0].changes.customerName, { before: "Wrong Recipient", after: "Corrected Recipient" });
    assert.deepEqual(corrections[0].changes.orderContactEmail, { before: owner.email, after: correctedEmail });
    assert.deepEqual(corrections[1].changes.deliveryMethod, { before: "np_warehouse", after: "np_parcel_locker" });

    // Send an already loaded form against each terminal state. The UI snapshot is stale by design.
    for (const state of [{ status: "COMPLETED" }, { status: "CANCELLED" }, { novaPoshtaError: "NP_WAYBILL_REVIEW" },
      { novaPoshtaTtn: "99000000000004" }, { recipientRevision: 3 }]) {
      await go(page);
      await adminClick("Edit");
      await fill(recipientInput("customerName"), "Stale");
      await db.order.update({ where: { id: fixture.id }, data: state });
      await adminClick("Save changes");
      await textIncludes(state.recipientRevision ? "This order has changed." : "This order can no longer be edited.", "#admin-content form [role=alert]");
      await db.order.update({ where: { id: fixture.id }, data: { status: "PROCESSING", novaPoshtaError: null, novaPoshtaTtn: null, recipientRevision: 2 } });
    }
    await go(page);
    await adminClick("Edit");
    await fill(recipientInput("customerName"), "Racing");
    const waybillPath = "/api/admin/orders/" + fixture.id + "/create-ttn";
    await evaluate(`void (window.recipientWaybill = fetch(${JSON.stringify(waybillPath)}, { method: "POST", body: JSON.stringify({ revision: 2, packaging: {weight: 0.5, length: 15, width: 12, height: 5} }) }).then(r => r.status))`);
    await until(async () => (await getOrder()).novaPoshtaError === "NP_WAYBILL_REVIEW", "waybill claim persisted");
    await adminClick("Save changes");
    await textIncludes("This order can no longer be edited.", "#admin-content form [role=alert]");
    assert.equal(await evaluate("window.recipientWaybill"), 200);
    const sent = JSON.parse(readFileSync(join(process.env.BATCH19_QA_DIRECTORY, "recipient-waybill.json"), "utf8"));
    assert.equal(sent.RecipientName, "Corrected Recipient");
    assert.equal(sent.RecipientsPhone, "380501112222");
    assert.equal(sent.RecipientWarehouseRef, saved.novaPoshtaBranchRef);
    assert.equal(sent.OptionsSeat[0].volumetricLength, "15");
    assert.equal(sent.Cost, "100.00");
    assert.equal((await history()).length, 2);
    assert.equal((await getOrder()).customerName, saved.customerName);
    const guest = await db.order.create({ data: {
      number: "4005", checkoutAcceptance: "ACCEPTED", acceptedAt: new Date(), customerName: "Guest Fixture",
      customerEmail: owner.email, orderContactEmail: correctedEmail, customerPhone: "0500000099",
      shippingAddress: "Guest fixture address", city: "Synthetic City", postalCode: "99", paymentMethod: "COD",
      subtotal: 10, total: 10,
    } });
    const correctedContact = await createCustomer("corrected-contact");
    await db.user.update({ where: { id: correctedContact.id }, data: { email: correctedEmail } });
    await browser.signOut();
    await signIn(correctedEmail, password);
    await go("/account/orders");
    const beforeClaim = browser.currentMail().length;
    await fill(input("number"), guest.number);
    await submit("main form:has(input[name=number])");
    await textIncludes("you’ll receive an email", "main");
    assert.equal(await db.customerChallenge.count({ where: { orderId: guest.id } }), 0);
    const privateOrder = await request(orderPath, await accountCookie());
    const privateHtml = await privateOrder.text();
    assert.ok(privateOrder.status === 404 || (privateOrder.status === 200 && privateHtml.includes("NEXT_HTTP_ERROR_FALLBACK;404")));
    assert.doesNotMatch(privateHtml, /Corrected Recipient|Existing synthetic order comment/);
    await browser.signOut();
    await signIn(owner.email, password);
    await go("/account/orders");
    await fill(input("number"), guest.number);
    await submit("main form:has(input[name=number])");
    await browser.messageLink("claim", beforeClaim);
    assert.deepEqual(browser.currentMail().slice(beforeClaim).map(mail => mail.to), [owner.email]);
    return pass("Bilingual paid-order corrections, cancellation and validation, both pickup types, authenticated writes, contact email claim isolation, current waybill snapshot, blocked races and append-only audit.");
  }

  if (id === "NOTIFICATION-FINAL") {
    const { privateKey, publicKey } = generateKeyPairSync("ec", { namedCurve: "prime256v1" });
    const put = (name, value) => writeFileSync(join(process.env.BATCH19_QA_DIRECTORY, name), value);
    const log = name => {
      try { return readFileSync(join(process.env.BATCH19_QA_DIRECTORY, name), "utf8").trim().split("\n").filter(Boolean).map(line => JSON.parse(line)); }
      catch (error) { if (error.code === "ENOENT") return []; throw error; }
    };
    put("qa-mono-public.pem", publicKey.export({ type: "spki", format: "pem" }));
    const telegram = () => log("telegram.ndjson").map(entry => entry.message);
    const row = name => db.order.findFirstOrThrow({ where: { customerName: name + " Fixture" }, include: { notifications: true } });
    const send = async order => {
      const body = JSON.stringify(evidence(order));
      return fetch(origin + "/api/payments/mono/webhook", { method: "POST",
        headers: { "x-sign": sign("sha256", Buffer.from(body), privateKey).toString("base64") }, body });
    };
    const paymentTime = new Date().toISOString();
    const evidence = order => ({ invoiceId: order.paymentInvoiceId, reference: order.paymentReference,
      amount: Number(order.total) * 100, ccy: 980, status: "success", modifiedDate: paymentTime });
    const recover = () => fetch(origin + "/api/cron/payments", { headers: { Authorization: "Bearer local-mock-only" } });
    const state = (order, channel) => order.notifications.find(notice => notice.channel === channel)?.state;
    const attempt = async ({ name, locale, signedIn, online, comment, email, restore, pickupLocker = false }) => {
      await localized(locale === "ua" ? 390 : 1280, locale);
      if (signedIn) await auth(name.toLowerCase().replaceAll(" ", "-"));
      await addFixtureProduct();
      await go("/checkout");
      const input = "#checkout-comment";
      await waitFor(input);
      assert.equal(await read(input, "value"), "");
      assert.equal(await read(input, "maxLength"), 800);
      if (comment) await fill(input, comment);
      if (restore) {
        await go("/catalog");
        await go("/checkout");
        await until(async () => await read(input, "value") === comment, "restored comment");
      }
      assert.equal(await read(input, "value"), comment);
      await fill("#customerName", name);
      await fill("#customerSurname", "Fixture");
      await fill("#customerPhone", "0501112222");
      if (email !== undefined) await fill("#customerEmail", email);
      if (pickupLocker) await clickLabel(locale === "ua" ? "Поштомат" : "Parcel Locker", ".sf-delivery-options button");
      await fill("#np-city", pickupLocker ? "Дніпро" : "Synthetic");
      await clickLabel(pickupLocker ? "м. Дніпро" : "Synthetic City");
      await fill("#np-warehouse", pickupLocker ? "47081" : "Branch");
      await clickLabel(pickupLocker ? "№47081" : "Synthetic Branch");
      const choices = "#checkout-payment-options button";
      if (!online) await click(choices + ":nth-child(2)");
      assert.deepEqual(await evaluate(`[...document.querySelectorAll("${choices}")].map(el => el.getAttribute("aria-pressed"))`), online ? ["true", "false"] : ["false", "true"]);
      await submit(".sf-checkout-form");
      if (online) await until(() => evaluate('location.hostname === "pay.mbnk.biz" && document.body.innerText.includes("Synthetic hosted payment")'), "mocked hosted invoice handoff");
      else await path("/checkout/success");
      const order = await row(name);
      assert.equal(Boolean(order.customerId), signedIn);
      assert.equal(order.comment ?? "", comment);
      assert.equal(order.novaPoshtaCityRef, pickupLocker ? "db5c88f0-391c-11dd-90d9-001a92567626" : "00000000-0000-4000-8000-000000000031");
      assert.equal(order.novaPoshtaBranchRef, pickupLocker ? "14e60d67-9082-11ef-98f8-d4f5ef0df2b9" : "00000000-0000-4000-8000-000000000032");
      assert.equal(order.checkoutAcceptance, online ? "PROVISIONAL" : "ACCEPTED");
      assert.equal(order.notifications.length, online ? 0 : 2);
      return order;
    };

    const literal = "Тест <b> & *literal*\nДругий рядок";
    const maximum = "x".repeat(798) + "\nQ";
    put("telegram-outcome", "retry");
    const guestOnline = await attempt({ name: "Guest Online", locale: "ua", signedIn: false, online: true,
      comment: literal, email: "guest-online@example.test", restore: true });
    assert.deepEqual((await Promise.all([send(guestOnline), send(guestOnline)])).map(r => r.status), [200, 200]);
    const accepted = await row("Guest Online");
    assert.equal(accepted.checkoutAcceptance, "ACCEPTED");
    assert.equal(accepted.paymentStatus, "PAID");
    for (const field of ["novaPoshtaCityRef", "novaPoshtaBranchRef", "novaPoshtaCity", "novaPoshtaBranch", "shippingAddress"]) {
      assert.equal(accepted[field], guestOnline[field]);
    }
    assert.equal(state(accepted, "telegram"), "RETRY");
    assert.equal(state(accepted, "email"), "SENT");
    assert.equal(telegram().filter(m => m.text.includes(literal)).length, 1);
    assert.equal(await db.order.count({ where: { paymentInvoiceId: accepted.paymentInvoiceId } }), 1);
    const resultPath = log("invoices.ndjson").find(invoice => invoice.invoiceId === accepted.paymentInvoiceId).resultPath;
    await go(resultPath);
    await until(() => evaluate('JSON.parse(localStorage.getItem("stikr-cart-v2"))?.state?.items?.length === 0'), "paid guest cart cleared");
    const orderUrl = "/admin/orders/" + accepted.id;
    await admin();
    await go(orderUrl);
    assert.equal(await read("dd.whitespace-pre-wrap", "textContent"), literal);
    assert.equal(await evaluate("!!document.querySelector('dd.whitespace-pre-wrap b')"), false);
    await clickLabel("Взяти в роботу", "#admin-content button");
    await until(async () => (await row("Guest Online")).status === "PROCESSING", "admin takes in work");
    await clickLabel("Створити ТТН", "#admin-content button");
    await until(async () => (await row("Guest Online")).novaPoshtaTtn === "99000000000003", "mock waybill saved");
    assert.equal(log("waybills.ndjson").length, 1);
    await db.orderNotification.updateMany({ where: { orderId: accepted.id, channel: "telegram" }, data: { nextAttemptAt: new Date(0) } });
    put("telegram-outcome", "sent");
    assert.deepEqual((await Promise.all([recover(), recover(), send(guestOnline)])).map(r => r.status), [200, 200, 200]);
    assert.equal(state(await row("Guest Online"), "telegram"), "SENT");
    const initial = telegram().filter(m => m.text.includes(literal));
    assert.equal(initial.length, 2);
    const current = initial.at(-1);
    assert.match(current.text, /Замовлення в роботі/);
    assert.match(current.text, /Створено ТТН/);
    assert.match(current.text, /99000000000003/);
    assert.match(current.text, /Створено: /);
    assert.match(current.text, /Оплату підтверджено: /);
    assert.doesNotMatch(current.text, /Прийнято після оплати/);
    assert.deepEqual(current.reply_markup.inline_keyboard.flat().map(button => new URL(button.url).pathname), [orderUrl]);
    assert.equal(browser.currentMail().filter(m => m.to === "guest-online@example.test").length, 1);

    const guestCod = await attempt({ name: "Guest Cod", locale: "en", signedIn: false, online: false, comment: "", email: "" });
    assert.equal(state(guestCod, "telegram"), "SENT");
    assert.equal(state(guestCod, "email"), "SUPPRESSED");
    assert.doesNotMatch(telegram().at(-1).text, /Коментар клієнта|Оплату підтверджено/);
    assert.equal(telegram().at(-1).reply_markup.inline_keyboard[0].length, 2);
    const signedOnline = await attempt({ name: "Account Online", locale: "en", signedIn: true, online: true,
      comment: maximum, email: "qa-delivery-failure@example.test", restore: true });
    put(signedOnline.paymentInvoiceId + ".json", JSON.stringify(evidence(signedOnline)));
    await db.order.update({ where: { id: signedOnline.id }, data: { paymentNextCheckAt: new Date(0) } });
    assert.deepEqual((await Promise.all([recover(), send(signedOnline)])).map(r => r.status), [200, 200]);
    const paid = await row("Account Online");
    assert.equal(paid.novaPoshtaCityRef, signedOnline.novaPoshtaCityRef);
    assert.equal(paid.novaPoshtaBranchRef, signedOnline.novaPoshtaBranchRef);
    assert.equal(state(paid, "telegram"), "SENT");
    assert.equal(state(paid, "email"), "UNKNOWN");
    assert.equal(telegram().filter(m => m.text.includes(maximum)).length, 1);
    assert.ok(telegram().find(m => m.text.includes(maximum)).reply_markup.inline_keyboard.flat().some(button => button.callback_data));
    await go("/admin/orders/" + paid.id);
    assert.equal(await read("dd.whitespace-pre-wrap", "textContent"), maximum);
    await browser.signOut();
    put("telegram-outcome", "unknown");
    const authCod = await attempt({ name: "Account Cod", locale: "ua", signedIn: true, online: false,
      comment: "Однорядковий <tag>", email: "account-cod@example.test" });
    assert.equal(state(authCod, "telegram"), "UNKNOWN");
    assert.equal(state(authCod, "email"), "SENT");
    const sentBefore = telegram().length;
    await recover();
    assert.equal(telegram().length, sentBefore);
    await go("/admin/orders/" + authCod.id);
    assert.equal(await read("dd.whitespace-pre-wrap", "textContent"), "Однорядковий <tag>");
    assert.equal(log("invoices.ndjson").length, 2);
    await browser.signOut();
    put("telegram-outcome", "sent");
    for (const [name, locale, signedIn, online] of [
      ["Guest COD Locker", "ua", false, false],
      ["Guest Online Locker", "en", false, true],
      ["Account COD Locker", "en", true, false],
      ["Account Online Locker", "ua", true, true],
    ]) {
      const order = await attempt({ name, locale, signedIn, online, comment: "", email: "", pickupLocker: true });
      if (online) {
        assert.equal((await send(order)).status, 200);
        const finalized = await row(name);
        assert.equal(finalized.checkoutAcceptance, "ACCEPTED");
        assert.equal(finalized.paymentStatus, "PAID");
        for (const field of ["novaPoshtaCityRef", "novaPoshtaBranchRef", "novaPoshtaCity", "novaPoshtaBranch", "shippingAddress"]) {
          assert.equal(finalized[field], order[field]);
        }
        const lockerInvoice = log("invoices.ndjson").find(invoice => invoice.invoiceId === order.paymentInvoiceId);
        await go(lockerInvoice.resultPath);
        if (!signedIn) {
          await until(() => evaluate('JSON.parse(localStorage.getItem("stikr-cart-v2"))?.state?.items?.length === 0'), "paid guest locker cart cleared");
        }
      }
      if (signedIn) await browser.signOut();
    }
    assert.equal(log("invoices.ndjson").length, 4);
    return pass("Eight browser checkouts combined guest and account, COD and online, and branch and Dnipro locker. Verified canonical destination through payment, comments, deferred and duplicate callbacks, waybill, notification stages, keyboard eligibility, channel isolation and UNKNOWN handling.");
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
    await textIncludes("Nova Poshta is temporarily unavailable. Please try again.", "main");
    await clickLabel("Try again", "main button");
    await textIncludes("Nova Poshta is temporarily unavailable. Please try again.", "main");
    await fill("#customerName", "QA Delivery");
    await fill("#customerSurname", "Fixture");
    await fill("#customerPhone", "0501112222");
    await submit();
    await textIncludes("Select a parcel locker", "#np-warehouse-error");
    assert.equal(await db.order.count({ where: { customerName: "QA Delivery Fixture" } }), 0);
    await fill("#np-city", "Дніпро");
    assert.equal(await read("#np-warehouse", "value"), undefined);
    await submit();
    await textIncludes("Select a city from the Nova Poshta list.", "#np-city-error");
    await clickLabel("м. Дніпро");
    await fill("#np-warehouse", "slow");
    await new Promise(resolve => setTimeout(resolve, 500));
    await fill("#np-warehouse", "missing");
    await textIncludes("No matching parcel lockers", "main");
    await new Promise(resolve => setTimeout(resolve, 1200));
    assert.equal(await evaluate("[...document.querySelectorAll('main button')].some(b => b.textContent.includes('№47081'))"), false);
    await fill("#np-warehouse", "4708");
    await clickLabel("Show more");
    assert.equal(await read('input[name="npWarehouseRef"]', "value"), "");
    await fill("#np-warehouse", "47081");
    await submit();
    await textIncludes("Select a parcel locker", "#np-warehouse-error");
    assert.equal(await db.order.count({ where: { customerName: "QA Delivery Fixture" } }), 0);
    await clickLabel("№47081");
    await go("/catalog");
    await go("/checkout");
    await until(() => evaluate("document.querySelector('#np-warehouse')?.value.includes('47081')"), "verified pickup draft restored");
    await fill("#customerName", "QA Delivery");
    await fill("#customerSurname", "Fixture");
    await fill("#customerPhone", "0501112222");
    await evaluate("const checkoutForm = document.querySelector('.sf-checkout-form'); checkoutForm.requestSubmit(); checkoutForm.requestSubmit();");
    await path("/checkout/success");
    assert.equal(await db.order.count({ where: { customerName: "QA Delivery Fixture" } }), 1);
    const order = await db.order.findFirstOrThrow({ where: { customerName: "QA Delivery Fixture" }, include: { items: true } });
    assert.equal(order.customerId, null);
    assert.equal(order.paymentMethod, "Накладений платіж");
    assert.equal(order.deliveryMethod, "np_parcel_locker");
    assert.equal(order.novaPoshtaBranchRef, "14e60d67-9082-11ef-98f8-d4f5ef0df2b9");
    assert.equal(order.novaPoshtaCityRef, "db5c88f0-391c-11dd-90d9-001a92567626");
    assert.match(order.shippingAddress, /47081.*Менахем Мендл Шнеєрсона/);
    assert.equal(order.items.length, 1);
    assert.equal(order.items[0].quantity, 1);
    return pass("Mobile branch and locker selections, failed lookup and retry, stale results, ambiguous and missing matches, explicit exact-number selection, restored draft, and canonical COD persistence.");
  }

  if (id === "CHECKOUT-VALIDATION") {
    await localized(1280, "en");
    await addFixtureProduct();
    await go("/checkout");
    await submit();
    await textIncludes("Enter your first name", "#customerName-error");
    assert.equal(await evaluate("document.activeElement.id"), "customerName");
    await fill("#customerName", "Synthetic");
    await fill("#customerSurname", "Customer");
    await fill("#customerPhone", "bad");
    await fill("#customerEmail", "bad@");
    await submit();
    await textIncludes("Enter a valid phone number", "#customerPhone-error");
    await textIncludes("Enter a valid email address", "#customerEmail-error");
    assert.equal(await evaluate("document.activeElement.id"), "customerPhone");
    await fill("#customerPhone", "0501112222");
    await fill("#customerEmail", "");
    await submit();
    await textIncludes("Enter your city", "#np-city-error");
    assert.equal(await evaluate("document.activeElement.id"), "np-city");
    assert.equal(await evaluate("document.querySelector('#np-city').getAttribute('aria-describedby')"), "np-city-error");
    await fill("#np-city", "Synthetic");
    await clickLabel("Parcel Locker", ".sf-delivery-options button");
    await submit();
    await textIncludes("Select a city from the Nova Poshta list.", "#np-city-error");
    await clickLabel("Synthetic City");
    await submit();
    await textIncludes("Select a parcel locker", "#np-warehouse-error");
    assert.equal(await evaluate("document.activeElement.id"), "np-warehouse");
    assert.equal(await read("#customerName", "value"), "Synthetic");
    assert.equal(await read("#customerPhone", "value"), "0501112222");
    assert.equal(await db.order.count({ where: { customerName: "Synthetic Customer" } }), 0);
    return pass("Localized contact, city and locker errors announced and focused the visible fields, kept corrected values and did not create any order.");
  }

  if (id === "ADMIN-FILTER") {
    await localized(1280, "en");
    await admin();
    const filter = '#admin-content form[action="/admin/payment-attempts"]';
    const date = filter + ' input[name="from"]';
    for (const locale of ["en", "ua"]) {
      await localized(1280, locale);
      await go("/admin/payment-attempts");
      await evaluate("document.querySelector(" + JSON.stringify(date) + ").setCustomValidity('fixture')");
      await submit(filter);
      await textIncludes(locale === "en" ? "Enter a valid date." : "Введіть коректну дату.", filter);
      assert.equal(await evaluate("document.activeElement.name"), "from");
      assert.equal(await read(date, "ariaInvalid"), "true");
      await evaluate("document.querySelector(" + JSON.stringify(date) + ").setCustomValidity('')");
      await fill(date, "2026-01-02");
      await until(async () => await read(date, "ariaInvalid") === "false", "editing the date clears its error");
      await go("/admin/payment-attempts?from=2026-01-02&to=2026-01-01");
      await textIncludes(locale === "en" ? "Check the state, search query and date range." : "Перевірте стан, пошуковий запит і діапазон дат.", "#admin-content");
    }
    return pass("In UA and EN, date field constraints show the app locale, focus and clear in place. The server still reports an invalid date range.");
  }

  if (id === "EXTENDED-SIZE") {
    await db.productOption.create({ data: { productId: "qa_product", name: "Size", values: { create: [
      { value: "Великий Кікі", valueEn: "Big Kiki", price: 100, displayPosition: 0 },
      { value: "Маленький Кікі", valueEn: "Little Kiki", price: 225, displayPosition: 1 },
    ] } } });
    await db.productOptionValue.update({ where: { id: "large" }, data: { value: "Великий дракон", valueEn: "Large Dragon", displayPosition: 0 } });
    await db.productOptionValue.update({ where: { id: "medium" }, data: { value: "Середній дракон", valueEn: "Medium Dragon", displayPosition: 1 } });
    await db.productOptionValue.update({ where: { id: "small" }, data: { value: "Маленький дракон", valueEn: "Small Dragon", displayPosition: 2 } });
    for (const [width, locale] of [[390, "ua"], [390, "en"], [1280, "ua"], [1280, "en"]]) {
      await localized(width, locale);
      const en = locale === "en";
      for (const [route, dimension, expected] of [
        ["/product/qa-cat", 1, en ? ["Little Kiki", "Big Kiki"] : ["Маленький Кікі", "Великий Кікі"]],
        ["/product/qa-colors", 2, en ? ["Small Dragon", "Medium Dragon", "Large Dragon", "Mini 3 cm"] : ["Маленький дракон", "Середній дракон", "Великий дракон", "Міні 3 см"]],
      ]) {
        await go(route);
        const buttons = `.sf-product-options fieldset:nth-of-type(${dimension}) button[aria-pressed]`;
        await waitFor(buttons);
        const actual = await evaluate(`[...document.querySelectorAll(${JSON.stringify(buttons)})].map(b => [b.textContent.trim(), b.getAttribute("aria-pressed")])`);
        assert.deepEqual(actual, expected.map(label => [label, "false"]));
        if (dimension === 1) {
          await click(buttons);
          await textIncludes("225", ".sf-product-options p[aria-live]");
        }
      }
    }
    return pass("Actual Kiki labels and extended native Dragon labels render in semantic order at 390 and 1280 px in both languages, with initial selection and size price preserved.");
  }

  if (id === "FINAL-GALLERY") {
    const gif = "https://preview.example.test/a.gif";
    await db.product.update({ where: { id: "qa_product" }, data: { hoverGifUrl: null } });
    await db.product.update({ where: { id: "qa_native" }, data: { hoverGifUrl: gif } });
    await db.productImage.createMany({ data: [
      { id: "qa_gif_pink", productId: "qa_native", url: "/seo/brand-mark.png", order: 0, colorValueId: "pink" },
      { id: "qa_gif_universal", productId: "qa_native", url: "/seo/store-share.jpg", order: 1 },
    ] });
    await db.productOptionValue.update({ where: { id: "medium" }, data: { displayPosition: 0 } });
    await db.productOptionValue.update({ where: { id: "small" }, data: { displayPosition: 90 } });
    const gallery = ".sf-product-gallery";
    const gifImage = `img[src="${gif}"]`;
    const loaded = scope => until(() => evaluate(`[...document.querySelectorAll(${JSON.stringify(scope + " " + gifImage)})].some(image => image.complete && image.naturalWidth > 0 && getComputedStyle(image).opacity === "1")`), "active GIF decoded");
    const absent = () => evaluate(`!document.querySelector(${JSON.stringify(gifImage)})`);
    const resourceCount = () => evaluate(`performance.getEntriesByName(${JSON.stringify(gif)}).length`);
    const thumb = gallery + " .sf-gallery-thumbnails button:last-child";
    const dialog = gallery + " dialog[open]";
    const byAria = (scope, label) => scope + ` button[aria-label="${label}"]`;
    const buttonLabels = scope => evaluate(`[...document.querySelectorAll(${JSON.stringify(scope)})].map(e => e.textContent.trim())`);
    const requests = [];
    const press = async (key, windowsVirtualKeyCode) => {
      await send("Input.dispatchKeyEvent", {type: "keyDown", key, code: key, windowsVirtualKeyCode});
      await send("Input.dispatchKeyEvent", {type: "keyUp", key, code: key, windowsVirtualKeyCode});
    };
    for (const [width, locale] of [[360, "ua"], [390, "en"], [430, "ua"], [1280, "en"]]) {
      const ua = locale === "ua";
      const play = ua ? "Відтворити анімацію" : "Play animation";
      const stop = ua ? "Зупинити анімацію" : "Stop animation";
      const animationLabel = ua ? "Анімація" : "Animation";
      await localized(width, locale);
      await go("/product/qa-colors");
      await waitFor(thumb);
      const beforeActivation = await resourceCount();
      assert.equal(beforeActivation, 0);
      assert.equal(await absent(), true);
      assert.match(await read(thumb, "ariaLabel"), new RegExp("^" + animationLabel + ":"));
      assert.equal(await read(thumb, "ariaPressed"), "false");
      assert.match(decodeURIComponent(await read(thumb + " img", "src")), /brand-mark\.png/);
      const sizeButtons = ".sf-product-options fieldset:nth-of-type(2) button";
      assert.deepEqual(await buttonLabels(sizeButtons), ua ? ["Малий","Середній","Великий","Міні 3 см"] : ["Small","Medium","Large","Mini 3 cm"]);
      assert.equal(await evaluate(`!document.querySelector('${sizeButtons}[aria-pressed="true"]')`), true);
      await clickLabel(ua ? "Рожевий" : "Pink", ".sf-product-options fieldset:first-of-type button");
      assert.equal(await read(sizeButtons + ":nth-child(3)", "disabled"), true);
      await clickLabel(ua ? "Малий" : "Small", sizeButtons);
      await textIncludes("200", ".sf-product-options p[aria-live]");
      await until(async () => /brand-mark\.png/.test(decodeURIComponent(await read(gallery + " button[aria-haspopup] img", "src") ?? "")), "pink variant photo");
      await click(thumb);
      await loaded(gallery);
      const afterActivation = await resourceCount();
      assert.ok(afterActivation >= 1);
      requests.push({width, locale, beforeActivation, afterActivation});
      await click(byAria(gallery, stop));
      assert.equal(await absent(), true);
      await click(byAria(gallery, play));
      await loaded(gallery);
      if (width === 390) await browser.capture("final-qa-fix-04", "gallery-en-390", gallery);
      await evaluate(`window.activeGif = document.querySelector(${JSON.stringify(gifImage)}); void 0`);
      const beforeFullscreen = await resourceCount();
      await click(gallery + " button[aria-haspopup]");
      await loaded(dialog);
      assert.equal(await evaluate(`window.activeGif === document.querySelector(${JSON.stringify(dialog + " " + gifImage)})`), true);
      assert.equal(await resourceCount(), beforeFullscreen);
      assert.equal(await evaluate(`!document.querySelector(${JSON.stringify(dialog + " button[aria-pressed]")})`), true);
      if (width === 1280) await browser.capture("final-qa-fix-04", "fullscreen-en-1280", dialog);
      await click(byAria(dialog, stop));
      assert.equal(await absent(), true);
      await click(byAria(dialog, play));
      await loaded(dialog);
      if (width === 390) {
        const rect = await evaluate(`(()=>{const r=document.querySelector(${JSON.stringify(dialog + " " + gifImage)}).getBoundingClientRect();return {x:r.left,y:r.top,w:r.width,h:r.height}})()`);
        const y = Math.round(rect.y + rect.h/2);
        await send("Input.dispatchTouchEvent", {type:"touchStart",touchPoints:[{x:Math.round(rect.x+rect.w*0.3),y}]});
        await send("Input.dispatchTouchEvent", {type:"touchMove",touchPoints:[{x:Math.round(rect.x+rect.w*0.7),y}]});
        await send("Input.dispatchTouchEvent", {type:"touchEnd",touchPoints:[]});
      } else await press("ArrowLeft", 37);
      await until(absent, "ordinary fullscreen photo restored");
      await clickLabel(ua ? "Збільшити масштаб" : "Zoom in", dialog + " button");
      await textIncludes(ua ? "Зменшити масштаб" : "Zoom out", dialog);
      await press("ArrowRight", 39);
      await loaded(dialog);
      await press("Escape", 27);
      await until(absent, "closing stops playback");
      await until(() => evaluate(`!document.querySelector(${JSON.stringify(dialog)})`), "viewer closed");
      await click(gallery + " button[aria-haspopup]");
      await loaded(dialog);
      await press("Escape", 27);
      await clickLabel(ua ? "Середній" : "Medium", sizeButtons);
      assert.equal(await evaluate(`document.querySelectorAll(${JSON.stringify(gallery + ' button[aria-label^="' + animationLabel + ':"]')}).length`), 1);
    }
    await send("Emulation.setEmulatedMedia", {features:[{name:"prefers-reduced-motion",value:"reduce"}]});
    await go("/product/qa-colors");
    await click(thumb);
    assert.equal(await absent(), true);
    assert.equal(await resourceCount(), 0);
    await click(gallery + " button[aria-haspopup]");
    await waitFor(dialog + ' button[aria-label="Play animation"]');
    assert.equal(await absent(), true);
    assert.equal(await resourceCount(), 0);
    await click(byAria(dialog, "Play animation"));
    await loaded(dialog);
    await send("Emulation.setEmulatedMedia", { features: [] });
    for (const [shape, letter, width, height] of [["portrait", "c", 60, 100], ["landscape", "d", 100, 60]]) {
      await viewport(width < height ? 390 : 1280, "en");
      await db.product.update({ where: { id: "qa_native" }, data: { hoverGifUrl: `https://preview.example.test/${letter}.gif` } });
      await go("/product/qa-colors");
      const openButton = gallery + " button[aria-haspopup]";
      const dimensions = () => evaluate(`[document.querySelector('${openButton}').offsetWidth,document.querySelector('${openButton}').offsetHeight]`);
      const before = await dimensions();
      const active = 'img[data-animation-state="playing"]';
      browser.setMediaResponse({ delay: 900, fail: true });
      await click(thumb);
      await waitFor(byAria(gallery, "Cancel animation loading"));
      assert.equal(await evaluate(`!!document.querySelector('${openButton} img:not([data-animation-state]):not(.invisible)')`), true);
      await click(byAria(gallery, "Cancel animation loading"));
      await waitFor(byAria(gallery, "Play animation"));
      await click(byAria(gallery, "Play animation"));
      await waitFor(byAria(gallery, "Retry animation"));
      browser.setMediaResponse({ delay: 900, fail: false });
      await click(byAria(gallery, "Retry animation"));
      await waitFor(byAria(gallery, "Cancel animation loading"));
      await click(openButton);
      await waitFor(dialog + " " + active);
      assert.deepEqual(await evaluate(`(() => {
        const img = document.querySelector(${JSON.stringify(dialog + " " + active)});
        const style = getComputedStyle(img);
        return [img.naturalWidth, img.naturalHeight, style.objectFit, style.backgroundColor, img.parentElement.parentElement.querySelectorAll('img').length];
      })()`), [width, height, "contain", "rgb(255, 255, 255)", 1]);
      await browser.capture("final-qa-fix-04", shape, dialog);
      await press("Escape", 27);
      assert.deepEqual(await dimensions(), before);
      await click(byAria(gallery, "Play animation"));
      await go("/product/qa-cat");
      assert.equal(await evaluate(`!document.querySelector('img[data-animation-state]')`), true);
    }
    await go("/product/qa-cat");
    assert.equal(await absent(), true);
    assert.equal(await evaluate(`!document.querySelector('${gallery} button[aria-label^="Animation:"]')`), true);
    return pass("UA/EN at 360/390/430/1280 px, variants and photos, deferred request, slow load, cancellation, failure/retry, route exit, square/portrait/landscape, fullscreen request reuse, reduced motion, and keyboard/touch navigation.", { requests });
  }

  if (id === "UX-17-18") {
    const suite = "prelaunch-ux17-ux18";
    const first = '.sf-product-card:has(h3 a[href="/product/qa-cat"]) .sf-product-visual';
    const second = '.sf-product-card:has(h3 a[href="/product/qa-colors"]) .sf-product-visual';
    const still = '.sf-product-card:has(h3 a[href="/product/qa-still"]) .sf-product-visual';
    const favorite = first + " button[aria-pressed]";
    const media = (card) => card + " button:has(.lucide-play, .lucide-square, .lucide-loader-circle, .lucide-rotate-ccw)";
    const overlay = (card) => card + ' img[aria-hidden="true"]';
    const animate = (letter) => `https://preview.example.test/${letter}.gif`;
    const requests = () => evaluate("performance.getEntriesByType('resource').filter(r => r.name.startsWith('https://preview.example.test/')).map(r => r.name)");
    const loaded = (card) => until(() => evaluate(`(() => {
      const image = document.querySelector(${JSON.stringify(overlay(card))});
      return image?.complete && image.naturalWidth > 0 && image.dataset.animationState === 'playing';
    })()`), "decoded GIF overlay");
    const center = (selector) => evaluate(`(() => {
      const el = document.querySelector(${JSON.stringify(selector)});
      el.scrollIntoView({ block: "center", behavior: "instant" });
      const box = el.getBoundingClientRect();
      return { x: Math.round(box.x + box.width / 2), y: Math.round(box.y + box.height / 2) };
    })()`);
    const tap = async (selector) => {
      const point = await evaluate(`(async () => {
        const button = document.querySelector(${JSON.stringify(selector)});
        button.scrollIntoView({ block: "center", behavior: "instant" });
        await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
        const box = button.getBoundingClientRect();
        const x = Math.round(box.x + box.width / 2), y = Math.round(box.y + box.height / 2);
        return button.contains(document.elementFromPoint(x, y)) ? { x, y } : null;
      })()`);
      assert.ok(point, `The touch target is visible and unobstructed: ${selector}`);
      await send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [point] });
      await send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
    };
    const geometry = () => evaluate(`(() => {
      const button = document.querySelector(${JSON.stringify(favorite)});
      const target = button.getBoundingClientRect();
      const face = getComputedStyle(button, "::before");
      const heart = button.querySelector("svg").getBoundingClientRect();
      const overlap = [...button.parentElement.querySelectorAll("button")].some(other => {
        if (other === button) return false;
        const box = other.getBoundingClientRect();
        return target.left < box.right && target.right > box.left && target.top < box.bottom && target.bottom > box.top;
      });
      return [target.width, target.height, face.content === "none" ? target.width : parseFloat(face.width), heart.width, overlap];
    })()`);
    await db.product.update({ where: { id: "qa_product" }, data: { hoverGifUrl: animate("a") } });
    await db.product.update({ where: { id: "qa_native" }, data: { hoverGifUrl: animate("b") } });
    await db.product.create({ data: { id: "qa_still", name: "Static QA", slug: "qa-still", description: "Synthetic",
      categoryId: "qa_category", price: 90, isActive: true } });
    await db.productImage.update({ where: { id: "qa_photo" }, data: { alt: "Fixture poster" } });
    await db.productImage.create({ data: { productId: "qa_product", url: "/images/placeholder.svg", alt: "Fixture second photo", order: 1 } });
    await send("Emulation.setTouchEmulationEnabled", { enabled: true, maxTouchPoints: 1 });
    for (const [width, locale] of [[360, "ua"], [390, "en"], [430, "ua"]]) {
      const play = locale === "ua" ? "Відтворити анімацію" : "Play animation";
      const pause = locale === "ua" ? "Зупинити анімацію" : "Stop animation";
      await localized(width, locale);
      await go("/catalog");
      await center(first + " > a");
      await waitFor(media(first) + ":has(.lucide-play)");
      assert.deepEqual(await geometry(), [44, 44, 34, 19, false]);
      assert.equal(await read(first + " > a > img", "alt"), "Fixture poster");
      assert.equal(await read(media(still), "type"), undefined);
      assert.deepEqual(await requests(), []);
      assert.ok((await read(media(first), "ariaLabel")).startsWith(play));
      await browser.capture(suite, `mobile-${locale}-${width}`, first);

      await tap(media(first));
      await loaded(first);
      assert.deepEqual(await requests(), [animate("a")]);
      assert.ok((await read(media(first), "ariaLabel")).startsWith(pause));
      assert.equal(await read(overlay(second), "src"), undefined);
      await tap(media(first));
      await waitFor(media(first) + ":has(.lucide-play)");
      assert.equal(await read(overlay(first), "src"), undefined);
      await tap(media(first));
      await loaded(first);

      await waitFor(favorite + ":not(:disabled)");
      await tap(favorite);
      await waitFor(favorite + '[aria-pressed="true"]');
      assert.equal(await evaluate("location.pathname"), "/catalog");
      await tap(favorite);
      await waitFor(favorite + '[aria-pressed="false"]');

      await tap(first + " button:has(.lucide-chevron-right)");
      await until(async () => await read(first + " > a > img", "alt") === "Fixture second photo", "gallery arrow");
      assert.equal(await read(overlay(first), "src"), undefined);
      const { x, y } = await center(first + " > a");
      // Swipe across the image just above the gallery arrows' 44 px hit area.
      await send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x: x - 32, y: y - 30 }] });
      await send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x: x + 32, y: y - 30 }] });
      await send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
      await until(async () => await read(first + " > a > img", "alt") === "Fixture poster", "gallery swipe back to poster");
      await waitFor(media(first) + ":has(.lucide-play)");
      assert.equal(await evaluate("location.pathname"), "/catalog");

      await center(second + " > a");
      await waitFor(media(second) + ":has(.lucide-play)");
      assert.ok(!(await requests()).includes(animate("b")));
      await click(media(second));
      await loaded(second);
      assert.ok((await requests()).includes(animate("b")));
      await click(media(second));
      await waitFor(media(second) + ":has(.lucide-play)");
      await click(first + " > a");
      await path("/product/qa-cat");
    }
    await send("Emulation.setEmulatedMedia", { features: [{ name: "prefers-reduced-motion", value: "reduce" }] });
    await go("/catalog");
    assert.equal(await read(media(first), "type"), undefined);
    assert.deepEqual(await requests(), []);
    await send("Emulation.setTouchEmulationEnabled", { enabled: false });
    await localized(1280, "en");
    await go("/catalog");
    const hover = await center(first + " > a");
    await send("Input.dispatchMouseEvent", { type: "mouseMoved", ...hover });
    assert.deepEqual(await geometry(), [44, 44, 44, 20, false]);
    assert.equal(await read(overlay(first), "src"), undefined);
    await send("Emulation.setEmulatedMedia", { features: [] });
    await send("Input.dispatchMouseEvent", { type: "mouseMoved", x: 2, y: 2 });
    await browser.capture(suite, "desktop-en-1280", first);
    await send("Input.dispatchMouseEvent", { type: "mouseMoved", ...hover });
    await loaded(first);
    assert.equal(await read(media(first), "type"), undefined);
    await send("Input.dispatchMouseEvent", { type: "mouseMoved", x: 2, y: 2 });
    await until(async () => await read(overlay(first), "src") === undefined, "desktop mouse leave");
    const customer = await auth("mobile-favorite");
    await send("Emulation.setTouchEmulationEnabled", { enabled: true, maxTouchPoints: 1 });
    await localized(390, "en");
    await go("/catalog");
    await center(first + " > a");
    await waitFor(favorite + ":not(:disabled)");
    await tap(favorite);
    await waitFor(favorite + '[aria-pressed="true"]');
    assert.equal(await db.customerFavorite.count({ where: { userId: customer.id, productId: "qa_product" } }), 1);
    await tap(favorite);
    await waitFor(favorite + '[aria-pressed="false"]');
    assert.equal(await db.customerFavorite.count({ where: { userId: customer.id, productId: "qa_product" } }), 0);
    return pass("Verified 360/390/430 touch and 1280 desktop geometry, guest and account favorites, localized GIF controls, resource timing, galleries, navigation, desktop hover and reduced motion.");
  }

  if (id === "PRELAUNCH-02") {
    const routes = ["/account", "/about", "/delivery-payment", "/privacy"];
    const seller = "ФОП Печериця Анастасія Павлівна";
    const instagram = "https://www.instagram.com/qa.synthetic/";
    const telegram = "https://t.me/qa_broadcast_fixture";
    const youtube = "https://www.youtube.com/@qa-synthetic";
    const aboutCopy = "PRELAUNCH-02 administrator-managed About fixture.";
    const returnContact = ".sf-return-contact";
    const checkoutPanel = "section[aria-labelledby=checkout-lead-time-heading]";
    const suite = "prelaunch-02-information-pages";
    const footer = ".sf-footer";
    const customerLinks = ".sf-footer-customers a";
    const verifyFooterStyle = async (width, locale) => {
      const style = await evaluate(`(() => {
        const footer = document.querySelector("${footer}");
        const shop = footer.closest(".storefront");
        const [catalog, customers] = footer.querySelectorAll("nav");
        const type = (node) => {
          const s = getComputedStyle(node);
          return [s.fontFamily, s.fontSize, s.fontWeight, s.letterSpacing, s.lineHeight, s.color, s.textShadow, s.webkitTextStrokeWidth];
        };
        const headings = [catalog.querySelector("h2"), customers.querySelector("h2"), footer.querySelector(".sf-footer-social h2")];
        const links = [catalog.querySelector("a"), ...customers.querySelectorAll("a")];
        const actual = [...headings, ...links].map(type);
        const original = shop.style.getPropertyValue("--font-body");
        shop.style.setProperty("--font-body", "monospace");
        const inherited = [...headings, ...links].every(element => getComputedStyle(element).fontFamily === "monospace");
        shop.style.setProperty("--font-body", original);
        return { actual, inherited, shopFont: getComputedStyle(shop).fontFamily, background: getComputedStyle(footer).backgroundColor };
      })()`);
      assert.equal(style.inherited, true, "Footer follows the shared storefront font token");
      assert.equal(style.background, "rgb(244, 148, 186)");
      const [catalogHeading, ...headings] = style.actual.slice(0, 3);
      headings.forEach(entry => assert.deepEqual(entry, catalogHeading));
      const [catalogLink, ...links] = style.actual.slice(3);
      links.forEach(entry => assert.deepEqual(entry, catalogLink));
      style.actual.forEach(entry => {
        assert.equal(entry[0], style.shopFont);
        assert.deepEqual(entry.slice(5), ["rgb(255, 255, 255)", "none", "0px"]);
      });
      await evaluate(`document.querySelector("${footer} nav:first-of-type a:last-of-type").focus()`);
      for (const href of routes) {
        await send("Input.dispatchKeyEvent", { type: "rawKeyDown", key: "Tab", code: "Tab", windowsVirtualKeyCode: 9 });
        await send("Input.dispatchKeyEvent", { type: "keyUp", key: "Tab", code: "Tab", windowsVirtualKeyCode: 9 });
        assert.deepEqual(await evaluate(`(() => {
          const link = document.activeElement;
          const s = getComputedStyle(link);
          return [link.matches("${customerLinks}:focus-visible"), link.getAttribute("href"), s.outlineColor, s.outlineWidth];
        })()`), [true, href, "rgb(255, 255, 255)", "3px"]);
      }
      await evaluate("document.activeElement.blur()");
      await browser.capture(suite, `footer-${locale}-${width}`, footer);
    };
    assert.equal(await db.order.count({ where: { customerName: "Draftonly" } }), 0);

    await go("/delivery-payment");
    assert.equal(await read(".sf-policy-contact", "textContent"), undefined);
    await db.siteContent.createMany({ data: [
      { key: "social_instagram", value: instagram },
      { key: "social_telegram", value: telegram },
      { key: "social_tiktok", value: "" },
      { key: "social_youtube", value: youtube },
      { key: "about_slogan_ua", value: aboutCopy },
      { key: "about_slogan_en", value: aboutCopy },
    ] });
    await localized(1280, "en");
    await addFixtureProduct();

    for (const sample of [
      {
        locale: "en", width: 1280, footer: "Customer information",
        labels: ["My account", "About us", "Delivery, payment and returns", "Privacy policy"],
        subtitle: "Everything you need to know about your order", payment: "Payment methods", cod: "cash on delivery",
        carrier: "Delivery within Ukraine", locker: "parcel locker", period: "2–4 business days after your order is confirmed",
        details: ["Recipient", "City", "Carrier", "Branch", "Address"],
        values: [seller, "Irpin", "Nova Poshta", "Branch No. 2 (up to 30 kg per parcel)", "2-D/4 Vyhovskoho Street"],
        where: "Where to send a return", help: "Always happy to help!", localeMeta: ["en_US", "uk_UA"],
      }, {
        locale: "ua", width: 390, footer: "Клієнтам",
        labels: ["Особистий кабінет", "Про нас", "Доставка, оплата та повернення", "Політика конфіденційності"],
        subtitle: "Усе, що потрібно знати про ваше замовлення", payment: "Способи оплати", cod: "післяплата",
        carrier: "Доставка по Україні", locker: "поштомата", period: "2–4 робочі дні після підтвердження замовлення",
        details: ["Отримувач", "Місто", "Перевізник", "Відділення", "Адреса"],
        values: [seller, "Ірпінь", "Нова пошта", "№2 (до 30 кг на одне місце)", "вул. Виговського, 2-Д/4"],
        where: "Куди відправляти повернення?", help: "Завжди раді допомогти!", localeMeta: ["uk_UA", "en_US"],
      },
    ]) {
      const { locale, width, labels, localeMeta } = sample;
      await localized(width, locale);
      await go(routes[2]);
      const heading = await read("main h1", "textContent");
      assert.equal(heading, labels[2]);
      await textIncludes(sample.subtitle, ".sf-policy-header");
      assert.deepEqual(await evaluate(`[...document.querySelector('footer nav[aria-label="${sample.footer}"]').querySelectorAll('a')]
        .map(a => [a.getAttribute('href'), a.textContent])`), routes.map((route, index) => [route, labels[index]]));
      await textIncludes(sample.payment, "#payment-heading");
      await textIncludes(sample.cod, ".sf-policy-summary-payment");
      await textIncludes("NovaPay", ".sf-policy-summary-payment");
      assert.doesNotMatch(await read(".sf-policy-summary-payment", "textContent"), /plata by mono|Visa|Mastercard|Apple Pay|Google Pay|IBAN/i);
      await textIncludes(sample.period, ".sf-policy-timing strong");
      await textIncludes(sample.carrier, "#delivery-heading");
      await textIncludes(sample.locker, ".sf-policy-summary-delivery ul");
      assert.equal(await read(".sf-policy-summary-delivery a", "href"), "https://novaposhta.ua/shipping-cost/");
      await textIncludes(seller, "section[aria-labelledby=order-heading]");
      await textIncludes(locale === "ua" ? "Оформлення замовлення та умови продажу" : "Placing your order and terms of sale", "#order-heading");
      await textIncludes(locale === "ua" ? "Перед тим як надіслати замовлення" : "Before you place your order", "section[aria-labelledby=order-heading]");
      await textIncludes("14", "section[aria-labelledby=returns-heading]");
      assert.equal(await evaluate("document.querySelectorAll('.sf-return-steps > li').length"), 4);
      await textIncludes(sample.where, "#return-details-heading");
      await waitFor('#return-details-heading svg.lucide-package-check[aria-hidden="true"]');
      assert.deepEqual(await evaluate(`[...document.querySelectorAll('.sf-return-details > div')].map(row => [
        row.firstElementChild.textContent, row.lastElementChild.textContent, getComputedStyle(row).borderTopWidth,
      ])`), sample.details.map((label, index) => [label, sample.values[index], index ? "1px" : "0px"]));
      assert.equal(await evaluate(`(() => {
        const rows = document.querySelector(".sf-return-details");
        return getComputedStyle(rows.closest("section")).backgroundColor === "rgba(0, 0, 0, 0)" &&
          [...rows.querySelectorAll("dt")].every(label => {
            const text = document.createRange();
            text.selectNodeContents(label);
            return text.getClientRects().length === 1;
          }) &&
          getComputedStyle(rows.querySelector("dd")).userSelect !== "none" &&
          !rows.querySelector("a[href^='tel:']") && !/\\+?380[ .()\\d-]{9,}/.test(rows.textContent) &&
          document.documentElement.scrollWidth <= innerWidth;
      })()`), true);
      await textIncludes(sample.help, "#return-contact-heading");
      const contact = ".sf-policy-contact-links a";
      assert.deepEqual(await evaluate(`[...document.querySelectorAll("${contact}")].map(a => [a.href, a.target, a.rel])`),
        [instagram, telegram, youtube].map(url => [url, "_blank", "noopener noreferrer"]));
      assert.deepEqual(await evaluate(`[...document.querySelectorAll("${contact}")].map(a => [
        a.children[1].textContent, a.querySelector("svg").getBoundingClientRect().width,
        a.querySelector(".sf-policy-contact-icon").getBoundingClientRect().width,
      ])`), ["Instagram", "Telegram", "YouTube"].map(name => [name, 23, 44]));
      assert.deepEqual(await evaluate("[...document.querySelectorAll('footer .sf-social-icons a')].map(a => a.ariaLabel)"),
        ["Instagram", "Telegram", "YouTube"]);
      await browser.capture(suite, `information-${locale}-${width}`);
      await browser.capture(suite, `returns-contact-${locale}-${width}`, returnContact);
      await verifyFooterStyle(width, locale);

      const verifyMetadata = async (route, title) => {
        assert.match(await evaluate("document.title"), new RegExp(title));
        assert.equal(await read('link[rel="canonical"]', "href"), "https://www.3dkid.shop" + route);
        assert.equal(await read('meta[property="og:locale"]', "content"), localeMeta[0]);
        assert.equal(await read('meta[property="og:locale:alternate"]', "content"), localeMeta[1]);
        assert.ok((await read('meta[name="description"]', "content"))?.length > 40);
      };
      await verifyMetadata(routes[2], labels[2]);
      await go(routes[3]);
      await textIncludes(labels[3], "main h1");
      await textIncludes(seller, ".sf-policy-header");
      await textIncludes(locale === "ua" ? "їх можна змінити для цього замовлення перед надсиланням" : "you can edit them for this order before submitting", "main article");
      await textIncludes(locale === "ua" ? "Гість може замовити без електронної пошти" : "Guests can order without email", "main article");
      for (const provider of ["Google", "Monobank", "Resend", "Telegram", "Vercel", "Neon"]) await textIncludes(provider, "main article");
      assert.doesNotMatch(await read("main article", "textContent"), /Cloudflare|Frankfurt|Франкфурт|Workspace|password hash|хеш/);
      assert.equal(await evaluate("document.querySelectorAll('main article section h2').length"), 7);
      await waitFor('main a[href*="ombudsman.gov.ua"]');
      assert.equal(await evaluate("document.documentElement.scrollWidth <= innerWidth"), true);
      await verifyMetadata(routes[3], labels[3]);
      await browser.capture(suite, `privacy-${locale}-${width}`);
      await go(routes[1]);
      await textIncludes(aboutCopy, "main h1");
      await go(routes[0], "/account/sign-in");
      await go("/account/sign-in?mode=register");
      assert.equal(await read('main a[href="/privacy"]', "target"), "_blank");

      await go("/checkout");
      await waitFor(checkoutPanel);
      await fill("#customerName", "Draftonly");
      await fill("#customerPhone", "0501112222");
      assert.equal(await read("#customerEmail", "required"), false);
      assert.equal(await evaluate("document.querySelectorAll('#checkout-payment-options button').length"), 1);
      assert.equal(await evaluate("document.querySelectorAll('.sf-delivery-options button').length"), 3);
      for (const route of routes.slice(2)) {
        const link = `.sf-checkout-form a[href="${route}"]`;
        assert.equal(await read(link, "target"), "_blank");
        assert.equal(await read(link, "rel"), "noopener noreferrer");
        const { x, y } = await evaluate(`(() => {
          const link = document.querySelector(${JSON.stringify(link)});
          link.scrollIntoView({ block: "center", behavior: "instant" });
          const box = link.getBoundingClientRect();
          return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
        })()`);
        await send("Input.dispatchMouseEvent", { type: "mousePressed", x, y, button: "left", clickCount: 1 });
        await send("Input.dispatchMouseEvent", { type: "mouseReleased", x, y, button: "left", clickCount: 1 });
        let policyTab;
        await until(async () => {
          const { targetInfos } = await send("Target.getTargets");
          policyTab = targetInfos.find(info => info.type === "page" && info.url === origin + route);
          return Boolean(policyTab);
        }, `opened ${route} in a new tab`);
        await send("Target.closeTarget", { targetId: policyTab.targetId });
        assert.equal(await evaluate("location.pathname"), "/checkout");
        assert.equal(await read("#customerName", "value"), "Draftonly");
        assert.equal(await read("#customerPhone", "value"), "0501112222");
      }
    }
    for (const [width, locale, title] of [
      [1280, "ua", "Завжди раді допомогти!"],
      [390, "en", "Always happy to help!"],
    ]) {
      await localized(width, locale);
      await go("/delivery-payment");
      await textIncludes(title, "#return-contact-heading");
      assert.deepEqual(await evaluate(`[...document.querySelectorAll(".sf-policy-contact-links a")].map(a => a.href)`),
        [instagram, telegram, youtube]);
      assert.equal(await evaluate("document.documentElement.scrollWidth <= innerWidth"), true);
      await verifyFooterStyle(width, locale);
      await browser.capture(suite, `returns-contact-${locale}-${width}`, returnContact);
    }
    const sitemap = await (await request("/sitemap.xml")).text();
    for (const route of routes.slice(2)) assert.equal(sitemap.split(`https://www.3dkid.shop${route}</loc>`).length, 2);
    for (const route of ["/terms", "/returns", "/contact"]) assert.equal((await request(route)).status, 404);
    assert.equal(await db.order.count({ where: { customerName: "Draftonly" } }), 0);
    return pass("Matched the exact UA/EN footer, seller and shipping details, optional managed contact profile, localized privacy and SEO, checkout draft across actual new-tab navigation and mobile/desktop evidence.");
  }

  if (id === "UX-15-16") {
    const productId = "qa_product";
    const productPath = "/product/qa-cat";
    const editor = "/admin/products/qa_product/edit";
    const form = "#admin-content form";
    const credit = "#product-designer";
    const designer = "<Fixture & Studio>";
    const key = "3dkid:designer";
    const existing = await db.productAttribute.create({ data: { productId, key: "Fixture characteristic", value: "Keep this" } });
    await db.product.update({ where: { id: productId }, data: {
      descriptionEn: "Synthetic fixture", materials: "Тестовий матеріал", materialsEn: "Fixture material",
    } });
    await db.productImage.update({ where: { id: "qa_photo" }, data: { url: origin + "/images/placeholder.svg" } });
    const initialOrders = await db.order.count();

    await localized(1280, "en");
    await go(productPath);
    assert.equal(await evaluate("!!document.querySelector('.sf-product-designer')"), false);
    await admin();
    await go(editor);
    await textIncludes("Product designer", 'label[for="product-designer"]');
    assert.equal(await read(credit, "value"), "");
    await fill(credit, "x".repeat(121));
    await submit(form);
    await until(async () => await read(credit, "ariaInvalid") === "true", "overlength attribution rejection");
    assert.equal(await db.productAttribute.count({ where: { productId, key } }), 0);
    await fill(credit, "  " + designer + "  ");
    await submit(form);
    await path("/admin/products");
    const saved = await db.productAttribute.findMany({ where: { productId, key }, select: { value: true } });
    assert.deepEqual(saved, [{ value: designer }]);

    for (const [locale, width, period, transit, attribution, heading, intro, lead, emphasis, closing, info] of [
      ["en", 1280, "2–4 business days after order confirmation", "Carrier transit time is additional.", "Design: ",
        "Made especially for you!", "We create our toys in-house using 3D printing, making each item to order.",
        "Production and preparation for shipping take 2–4 business days after your order is confirmed.",
        "2–4 business days after your order is confirmed", "Thank you for supporting our small business!", "Delivery, payment and returns"],
      ["ua", 390, "2–4 робочі дні після підтвердження замовлення", "Час доставки перевізником додається до цього строку.", "Дизайн: ",
        "Створюємо спеціально для вас!", "Ми виготовляємо іграшки на власному 3D-виробництві індивідуально під кожне замовлення.",
        "Термін виготовлення та підготовки до відправлення — 2–4 робочі дні після підтвердження замовлення.",
        "2–4 робочі дні після підтвердження замовлення", "Дякуємо, що підтримуєте наше маленьке виробництво!", "Доставка, оплата та повернення"],
    ]) {
      await localized(width, locale);
      await go(productPath);
      await textIncludes(attribution + designer, ".sf-product-designer");
      await waitFor('.sf-product-designer svg.lucide-palette[aria-hidden="true"]');
      assert.equal(await read(".sf-product-designer span", "textContent"), attribution + designer);
      assert.equal(await evaluate("document.querySelector('.sf-product-designer').previousElementSibling.matches('[data-materials]')"), true);
      assert.equal(await evaluate("document.querySelector('.sf-product-designer').nextElementSibling.matches('.sf-product-options')"), true);
      assert.equal(await evaluate("getComputedStyle(document.querySelector('.sf-product-designer')).fontSize"), "12px");
      await textIncludes(period, ".sf-product-lead-time");
      await textIncludes(transit, ".sf-product-lead-time");
      await textIncludes("Keep this", ".sf-characteristics");
      assert.equal(await evaluate("document.querySelector('.sf-product-lead-time').previousElementSibling.classList.contains('sf-product-options')"), true);
      assert.equal(await evaluate("document.documentElement.scrollWidth <= innerWidth"), true);
      await evaluate("document.querySelector('.sf-product-designer').scrollIntoView({ block: 'center', behavior: 'instant' })");
      await until(() => evaluate("getComputedStyle(document.querySelector('.sf-product-designer').parentElement).opacity === '1'"), "settled product animation");
      await browser.capture("prelaunch-final-readiness", `designer-${locale}-${width}`, ".sf-product-designer");
      await textIncludes(info, 'footer a[href="/delivery-payment"]');
      await go("/delivery-payment");
      await textIncludes(info, "main h1");
      await textIncludes(emphasis, "section[aria-labelledby=manufacturing-heading] strong");
      await textIncludes(locale === "en" ? transit : "Період доставки перевізником не входить у термін виготовлення.", "section[aria-labelledby=manufacturing-heading]");
      await textIncludes(locale === "en" ? "My orders" : "Мої замовлення", "section[aria-labelledby=order-heading]");
      assert.equal(await evaluate("document.documentElement.scrollWidth <= innerWidth"), true);

      if (locale === "en") await addFixtureProduct();
      await go("/checkout");
      const panel = "section[aria-labelledby=checkout-lead-time-heading]";
      for (const copy of [heading, intro, lead, transit, closing]) await textIncludes(copy, panel);
      assert.equal(await read(panel + " strong", "textContent"), emphasis);
      assert.equal(await evaluate(`getComputedStyle(document.querySelector(${JSON.stringify(panel + " strong")})).fontWeight`), "700");
      await waitFor(panel + ' svg.lucide-heart-handshake[aria-hidden="true"]');
      await waitFor(panel + ' svg.lucide-clock[aria-hidden="true"]');
      assert.equal(await evaluate(`document.querySelectorAll(${JSON.stringify(panel + " > hr")}).length`), 2);
      assert.equal(await evaluate(`getComputedStyle(document.querySelector(${JSON.stringify(panel)})).backgroundColor`), "rgb(255, 243, 246)");
      await textIncludes(info, '.sf-checkout-form a[href="/delivery-payment"]');
      assert.equal(await read('.sf-checkout-form a[href="/delivery-payment"]', "target"), "_blank");
      assert.equal(await evaluate("document.querySelector('#checkout-lead-time-heading').closest('section').nextElementSibling.matches('button[type=submit]')"), true);
      assert.equal(await evaluate("document.documentElement.scrollWidth <= innerWidth"), true);
      await fill("#customerSurname", "Fixture");
      await fill("#customerPhone", "0501112222");
      await browser.capture("prelaunch-final-readiness", `checkout-${locale}-${width}`, panel);
      await submit(".sf-checkout-form");
      await textIncludes(locale === "en" ? "Enter your first name" : "Введіть ім’я".replace("’", "'"), "#customerName-error");
    }
    await go(editor);
    await textIncludes("Автор дизайну", 'label[for="product-designer"]');
    assert.equal(await read(credit, "value"), designer);
    await fill(credit, "");
    await submit(form);
    await path("/admin/products");
    await go(productPath);
    assert.equal(await evaluate("!!document.querySelector('.sf-product-designer')"), false);
    assert.equal(await db.productAttribute.count({ where: { productId, key } }), 0);
    assert.equal((await db.productAttribute.findUniqueOrThrow({ where: { id: existing.id } })).value, "Keep this");
    assert.equal(await db.order.count(), initialOrders);

    await go("/checkout");
    await fill("#np-city", "Synthetic");
    await clickLabel("Synthetic City");
    await fill("#np-warehouse", "Branch");
    await clickLabel("Synthetic Branch");
    await fill("#customerName", "QA Acceptance");
    await fill("#customerSurname", "Fixture");
    await fill("#customerPhone", "0501112222");
    await fill("#customerEmail", "qa-cod-outbox@example.test");
    await fill('textarea[name="comment"]', "Fixture <tag> & *markdown*\nSecond line");
    await submit(".sf-checkout-form");
    await path("/checkout/success");
    const order = await db.order.findFirstOrThrow({
      where: { customerName: "QA Acceptance Fixture" },
      include: { notifications: { orderBy: { channel: "asc" } } },
    });
    assert.equal(order.checkoutAcceptance, "ACCEPTED");
    assert.equal(await db.order.count(), initialOrders + 1);
    assert.deepEqual(order.notifications.map(({ channel, event, state }) => [channel, event, state]), [
      ["email", "ORDER_CREATED", "SENT"], ["telegram", "ORDER_CREATED", "RETRY"],
    ]);
    assert.match(order.notifications[1].payload.telegram, /Fixture <tag> & \*markdown\*\nSecond line/);
    assert.equal(order.notifications[1].lastErrorCode, "not_configured");
    assert.ok(order.notifications[1].nextAttemptAt);
    assert.equal(browser.currentMail().filter(message => message.to === "qa-cod-outbox@example.test").length, 1);
    const telegram = order.notifications[1];
    const recover = async () => {
      const result = await fetch(origin + "/api/cron/payments", {
        headers: { Authorization: "Bearer local-mock-only" }, redirect: "error",
      });
      assert.equal(result.status, 200);
      return (await result.json()).notifications;
    };
    await db.orderNotification.update({ where: { id: telegram.id }, data: { nextAttemptAt: new Date(0) } });
    assert.equal((await recover()).retried, 1);
    const retry = await db.orderNotification.findUniqueOrThrow({ where: { id: telegram.id } });
    assert.equal(retry.attemptCount, 2);
    await db.orderNotification.update({ where: { id: telegram.id }, data: {
      state: "SENDING", leaseUntil: new Date(0), nextAttemptAt: null,
    } });
    assert.equal((await recover()).unknown, 1);
    assert.equal((await recover()).unknown, 0);
    const review = await db.orderNotification.findUniqueOrThrow({ where: { id: telegram.id } });
    assert.equal(review.state, "UNKNOWN");
    assert.equal(review.attemptCount, 2);
    assert.equal(browser.currentMail().filter(message => message.to === "qa-cod-outbox@example.test").length, 1);
    return pass("UA mobile and EN desktop rendering, navigation, captures, saved and cleared design credit, and checkout validation passed. Synthetic COD acceptance queued both channels, sent mocked mail once and retained literal multiline Telegram copy. Recovery retried definitely unsent Telegram and never reclaimed an expired ambiguous send.");
  }

  if (id === "CAT-03") {
    await localized(1280, "en");
    await go("/login");
    await submit("form:has(#admin-username)");
    await textIncludes("Enter your administrator username.", "#admin-username-error");
    assert.equal(await evaluate("document.activeElement.id"), "admin-username");
    await admin();
    const editor = "/admin/products/qa_native/edit";
    const editorForm = "#admin-content form";
    const status = editorForm + " [role=status]";
    const heading = status + " h2";
    const firstVariantToggle = async () => {
      const draft = JSON.parse(await read('input[name="configuration"]', "value"));
      const index = draft.combinations.findIndex((row) => row.id === "v1");
      assert.ok(index >= 0);
      return editorForm + ' [data-field-name="configuration.combinations.' + index + '"] input[type=checkbox]';
    };
    const addButton = ".sf-product-options button.w-full";
    const where = { productId: "qa_native" };
    const variants = await db.productVariant.findMany({ where, select: { id: true, isAvailable: true } });
    const makeProduct = (client, id, optionMode) => client.product.create({ data: {
      id, slug: id, name: id, nameEn: id, description: "Synthetic fixture", descriptionEn: "Synthetic fixture",
      categoryId: "qa_category", price: 100, isOrderable: true, optionMode,
    }, select: { id: true } });
    const simple = await makeProduct(db, "qa-ux12-simple", "SIMPLE");
    const empty = await makeProduct(db, "qa-ux12-empty", "COLOR_SIZE");
    // The storefront fixtures use readable IDs, while the admin writer requires CUIDs.
    const editable = await db.$transaction(async (tx) => {
      const product = await makeProduct(tx, "qa-ux12-editable", "COLOR");
      const option = await tx.productOption.create({ data: { productId: product.id, kind: "COLOR", name: "Колір" } });
      const value = await tx.productOptionValue.create({ data: { optionId: option.id, value: "Рожевий", valueEn: "Pink" } });
      const variant = await tx.productVariant.create({ data: {
        productId: product.id, combinationKey: "COLOR=" + value.id, price: 100, isAvailable: false,
      } });
      await tx.productVariantSelection.create({ data: { productId: product.id, optionId: option.id, variantId: variant.id, valueId: value.id } });
      const photo = await tx.productImage.create({ data: { productId: product.id, url: origin + "/images/placeholder.svg" } });
      return { ...product, photo };
    });
    try {
      await go(editor);
      assert.equal(await read(heading, "textContent"), undefined);
      await go("/admin/products/" + simple.id + "/edit");
      assert.equal(await read(heading, "textContent"), undefined);
      await go("/admin/products/" + empty.id + "/edit");
      await textIncludes("No available product combinations", heading);
      await db.product.update({ where: { id: empty.id }, data: { isActive: false } });
      await go("/admin/products/" + empty.id + "/edit");
      assert.equal(await read(heading, "textContent"), undefined);

      await db.productVariant.updateMany({ where, data: { isAvailable: false } });
      await go("/product/qa-colors");
      await waitFor(addButton);
      assert.equal(await read(addButton, "disabled"), true, "Storefront must refuse purchase");
      await textIncludes("Temporarily unavailable to order", ".sf-product-options p[aria-live=polite]");
      await go(editor);
      await textIncludes("No available product combinations", heading);
      const toggle = await firstVariantToggle();
      assert.equal(await read(toggle, "checked"), false);
      await click(toggle);
      await textIncludes("There is an available combination in the draft", status);
      await click(toggle);
      await go("/admin/products/" + editable.id + "/edit");
      await textIncludes("No available product combinations", heading);
      await fill('textarea[name="descriptionEn"]', "Synthetic editor description");
      await fill("#product-price", "0");
      await submit(editorForm);
      await textIncludes("Enter a number within the allowed range.", editorForm);
      assert.equal(await evaluate("document.activeElement.id"), "product-price");
      assert.equal(await read('textarea[name="descriptionEn"]', "value"), "Synthetic editor description");
      assert.equal(await read(editorForm + ' [data-field-name="configuration.combinations.0"] input[type=checkbox]', "checked"), false);
      assert.equal(await read('input[name="isOrderable"]', "checked"), true);
      await fill("#product-price", "100");
      await submit(editorForm);
      await until(async () => (await db.product.findUniqueOrThrow({ where: { id: editable.id } })).descriptionEn === "Synthetic editor description", "valid admin edit persisted");
      await path("/admin/products");
      assert.equal(await db.productVariant.count({ where: { productId: editable.id, isAvailable: true } }), 0, "An unavailable configuration can still be saved");
      assert.equal((await db.product.findUniqueOrThrow({ where: { id: editable.id } })).descriptionEn, "Synthetic editor description");
      assert.equal((await db.productImage.findUniqueOrThrow({ where: { id: editable.photo.id } })).url, editable.photo.url);

      await db.productVariant.updateMany({ where: { ...where, id: { in: ["v1", "v4"] } }, data: { isAvailable: true } });
      await db.filament.update({ where: { id: "f1" }, data: { isAvailable: false } });
      await localized(1280, "ua");
      await go(editor);
      await textIncludes("Немає доступних комбінацій товару", heading);
      assert.equal(await read(await firstVariantToggle(), "checked"), true, "Availability is blocked by materials while the variant remains enabled");
      await db.filament.update({ where: { id: "f1" }, data: { isAvailable: true } });
      await go(editor);
      assert.equal(await read(heading, "textContent"), undefined, "Restoring material availability removes the warning");
      await localized(1280, "en");
      await go("/product/qa-colors");
      assert.equal(await read(addButton, "disabled"), true, "Both dimensions must be chosen");
      await clickLabel("Pink", ".sf-product-options fieldset button");
      assert.equal(await read(addButton, "disabled"), true, "Color alone cannot add an orderable variant");
      await clickLabel("Small", ".sf-product-options fieldset button");
      assert.equal(await read(addButton, "disabled"), false);
      assert.equal(await evaluate("[...document.querySelectorAll('.sf-product-options fieldset button')].find(el => el.textContent === 'Large')?.disabled"), true);
      await db.filament.update({ where: { id: "f2" }, data: { isAvailable: true } });
      await go("/product/qa-colors");
      await clickLabel("Pink", ".sf-product-options fieldset button");
      await clickLabel("Small", ".sf-product-options fieldset button");
      await clickLabel("Light blue", ".sf-product-options fieldset button");
      assert.equal(await read(addButton, "disabled"), true, "Changing color clears an incompatible size without substituting another");
      assert.equal(await evaluate("!!document.querySelector('.sf-product-options fieldset:nth-of-type(2) button[aria-pressed=true]')"), false);
      assert.equal(await evaluate("[...document.querySelectorAll('.sf-product-options fieldset button')].find(el => el.textContent === 'Large')?.disabled"), true);
      return pass("UA and EN editor warning covers disabled, absent and material-blocked variants, distinguishes drafts and inactive/simple products, allows saving, and clears when availability returns. Storefront blocks missing combinations and requires both dimensions after color changes.");
    } finally {
      for (const row of variants) await db.productVariant.update({ where: { id: row.id }, data: { isAvailable: row.isAvailable } });
      await db.filament.update({ where: { id: "f1" }, data: { isAvailable: true } });
      await db.filament.update({ where: { id: "f2" }, data: { isAvailable: false } });
      await db.product.deleteMany({ where: { id: { in: [simple.id, empty.id, editable.id] } } });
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
