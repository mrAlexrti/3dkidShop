// Injected only into the privately spawned test server. Denies unknown outbound fetches.
/* eslint-disable @typescript-eslint/no-require-imports -- Node loads this fixture with --require. */
const { assertLocalTooling, providerSandbox, resolveEnvironment } = require("../../src/lib/environment.mjs");
assertLocalTooling(process.env);
if (!process.env.BATCH19_MAIL_LOG || !/^http:\/\/(?:127\.0\.0\.1|localhost):\d+$/.test(process.env.BATCH19_APP_ORIGIN ?? "") ||
    resolveEnvironment(process.env, "regression").kind !== "local") throw new Error("B19_MOCK_PRIVATE_ONLY");
require("../development/no-dotenv.cjs");
const { appendFileSync, readFileSync } = require("node:fs");
const { createHash, generateKeyPairSync, sign } = require("node:crypto");
const { basename, join } = require("node:path");
const google = "https://accounts.google.com";
const { privateKey, publicKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
const jwk = { ...publicKey.export({ format: "jwk" }), kid: "local", alg: "RS256", use: "sig" };
const tokenUrl = "https://oauth2.googleapis.com/token";
const jwks = "https://www.googleapis.com/oauth2/v3/certs";
const original = globalThis.fetch;
const notificationFixture = process.env.BATCH19_NOTIFICATION_FIXTURE === "1";
const recipientFixture = process.env.BATCH19_RECIPIENT_FIXTURE === "1";
const fixturePath = name => join(process.env.BATCH19_QA_DIRECTORY, name);
const encode = (value) => Buffer.from(JSON.stringify(value)).toString("base64url");
// The Blob SDK has its own Undici fetch. Restrict that transport too.
{
  const { MockAgent, setGlobalDispatcher } = require("undici");
  const agent = new MockAgent();
  agent.disableNetConnect();
  agent.enableNetConnect(/^(?:127\.0\.0\.1|localhost):\d+$/);
  setGlobalDispatcher(agent);
}
globalThis[providerSandbox] = "regression";
globalThis.fetch = async (input, init) => {
  const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
  const target = new URL(url);
  if (target.protocol === "http:" && ["127.0.0.1", "localhost"].includes(target.hostname)) return original(input, init);
  if (target.origin === "https://res.cloudinary.com" && target.pathname.startsWith("/fixture/")) {
    return new Response(readFileSync("assets/brand/favicon/favicon-96.png"), { headers: { "Content-Type": "image/png" } });
  }
  if (process.env.BATCH19_BRAND01A === "1") {
    const faviconOrigin = "https://ux07fixture.public.blob.vercel-storage.com";
    if (target.origin === faviconOrigin && /^\/3dkid\/favicon\/[a-f0-9]{32}\.ico$/.test(target.pathname)) {
      return new Response(readFileSync(join(process.env.BATCH19_QA_DIRECTORY, basename(target.pathname))), {
        headers: { "Content-Type": "image/x-icon" },
      });
    }
  }
  if (process.env.BATCH19_UX07 === "1" && target.origin === "https://ux07fixture.public.blob.vercel-storage.com" &&
      /^\/3dkid\/product-media\/image\/[0-9a-f-]{36}\.webp$/.test(target.pathname)) {
    return new Response(readFileSync(join(process.env.BATCH19_QA_DIRECTORY, basename(target.pathname))), {
      headers: { "Content-Type": "image/webp" },
    });
  }
  if (url === google + "/.well-known/openid-configuration") return Response.json({
    issuer: google, authorization_endpoint: google + "/o/oauth2/v2/auth", token_endpoint: tokenUrl, jwks_uri: jwks,
    userinfo_endpoint: "https://openidconnect.googleapis.com/v1/userinfo",
    code_challenge_methods_supported: ["S256"], id_token_signing_alg_values_supported: ["RS256"],
    response_types_supported: ["code"], subject_types_supported: ["public"],
  });
  if (url === jwks) return Response.json({ keys: [jwk] });
  if (url === tokenUrl) {
    const body = new URLSearchParams(init?.body ?? await input.text());
    const [identity, nonce, challenge] = (body.get("code") || "").split(".");
    const verifier = createHash("sha256").update(body.get("code_verifier") || "").digest("base64url");
    if (verifier !== challenge || body.get("redirect_uri") !== process.env.BATCH19_APP_ORIGIN + "/api/customer-auth/callback/google") {
      const callback = new URL(body.get("redirect_uri"));
      console.warn("Mock Google rejected the exchange", { pkce: verifier === challenge, callback: callback.origin + callback.pathname });
      return Response.json({ error: "invalid_grant" }, { status: 400 });
    }
    const email = identity === "new" ? "google.only@gmail.com" : identity === "unhosted" ? "qa.external@example.test" : "qa.customer@gmail.com";
    const now = Math.floor(Date.now() / 1000);
    const jwt = encode({ alg: "RS256", kid: "local" }) + "." + encode({
      iss: google, aud: "local-google-id", sub: identity, nonce, email, email_verified: identity !== "unverified",
      given_name: "Mock", family_name: "Google", iat: now, exp: now + 300,
    });
    return Response.json({ access_token: "mock-access", token_type: "Bearer", expires_in: 300, id_token: jwt + "." + sign("RSA-SHA256", Buffer.from(jwt), privateKey).toString("base64url") });
  }
  if (url === "https://api.resend.com/emails") {
    const message = JSON.parse(init?.body ?? await input.text());
    if (message.to === "qa-delivery-failure@example.test") return Response.json({ message: "Synthetic rejected recipient" }, { status: 422 });
    appendFileSync(process.env.BATCH19_MAIL_LOG, JSON.stringify({ to: message.to, subject: message.subject, html: message.html, text: message.text }) + "\n");
    return Response.json({ id: "mock-resend" });
  }
  if (notificationFixture && url === "https://api.telegram.org/botlocal-mock-only/sendMessage") {
    const message = JSON.parse(init.body);
    if (message.chat_id !== "local-mock-only" || Object.hasOwn(message, "parse_mode")) throw new Error("Invalid synthetic Telegram request");
    const outcome = readFileSync(fixturePath("telegram-outcome"), "utf8");
    appendFileSync(fixturePath("telegram.ndjson"), JSON.stringify({ outcome, message }) + "\n");
    if (outcome === "retry") return Response.json({ ok: false, error_code: 429 }, { status: 429 });
    if (outcome === "unknown") return Response.json({ ok: false, error_code: 503 }, { status: 503 });
    return Response.json({ ok: true, result: { message_id: 800 } });
  }
  if (url === "https://api.novaposhta.ua/v2.0/json/" && process.env.NP_API_KEY === "ops02-mock-only") {
    const { apiKey, modelName, calledMethod, methodProperties } = JSON.parse(init?.body ?? await input.text());
    if (process.env.BATCH19_WAYBILL_FIXTURE === "1" && apiKey === "ops02-mock-only" && modelName === "InternetDocument" &&
        (calledMethod !== "save" || / 920\d{3}$/.test(methodProperties.Description))) {
      const fixture = JSON.parse(readFileSync(fixturePath("np02-scenario.json"), "utf8"));
      if (calledMethod === "getDocumentList") {
        return Response.json({ success: true, data: fixture.document ? [fixture.document] : [] });
      }
      if (calledMethod === "getDocument") {
        return Response.json({ success: true, data: fixture.document?.Ref === methodProperties.Ref ? [fixture.document] : [] });
      }
      if (calledMethod === "save") {
        appendFileSync(fixturePath("np02-saves.ndjson"), JSON.stringify(methodProperties) + "\n");
        if (fixture.delay) await new Promise(resolve => setTimeout(resolve, fixture.delay));
        if (fixture.timeout) throw new DOMException("Synthetic timeout", "TimeoutError");
        if (fixture.badJson) return new Response("not JSON");
        return Response.json(fixture.response, { status: fixture.http ?? 200 });
      }
    }
    if ((notificationFixture || recipientFixture) && apiKey === "ops02-mock-only" && modelName === "InternetDocument" && calledMethod === "save") {
      if (recipientFixture && methodProperties.RecipientName === "Corrected Recipient") {
        appendFileSync(fixturePath("recipient-waybill.json"), JSON.stringify(methodProperties));
        await new Promise(resolve => setTimeout(resolve, 1500));
      } else appendFileSync(fixturePath("waybills.ndjson"), "{}\n");
      return Response.json({ success: true, data: [{ IntDocNumber: "99000000000003", Ref: "00000000-0000-4000-8000-000000000099" }] });
    }
    if (modelName === "TrackingDocument" && calledMethod === "getStatusDocuments" && apiKey === "ops02-mock-only" &&
        init?.method === "POST" && methodProperties.Documents.length === 1 &&
        methodProperties.Documents[0].DocumentNumber === "99000000000001") {
      const status = JSON.parse(readFileSync(join(process.env.BATCH19_QA_DIRECTORY, "qa-tracking.json"), "utf8"));
      return status ? Response.json({ success: true, data: [status] }) : Response.json({}, { status: 503 });
    }
    if (apiKey !== "ops02-mock-only" || modelName !== "Address") throw new Error("Invalid synthetic Nova Poshta request");
    if (calledMethod === "searchSettlements") {
      if (methodProperties.CityName === "Дніпро") return Response.json({ success: true, data: [{ Addresses: [{
        DeliveryCity: "db5c88f0-391c-11dd-90d9-001a92567626", Present: "м. Дніпро, Дніпропетровська обл.",
      }] }] });
      return methodProperties.CityName === "failure"
        ? Response.json({ success: false, errors: ["Synthetic upstream unavailable"] })
          : Response.json({ success: true, data: [{ Addresses: [recipientFixture && methodProperties.CityName === "Alternate"
            ? { DeliveryCity: "00000000-0000-4000-8000-000000000034", Present: "Alternate City" }
            : { DeliveryCity: "00000000-0000-4000-8000-000000000031", Present: "Synthetic City" }] }] });
    }
    if (calledMethod === "getWarehouses" && methodProperties.CityRef === "db5c88f0-391c-11dd-90d9-001a92567626") {
      const number = methodProperties.FindByString;
      if (process.env.BATCH19_WAYBILL_FIXTURE === "1" && number === "Fixture Branch" && !methodProperties.TypeOfWarehouseRef) {
        return Response.json({ success: true, data: [{
          Ref: "00000000-0000-4000-8000-000000000048", CityRef: methodProperties.CityRef, Description: "Fixture Branch East",
          TypeOfWarehouse: "9a68df70-0267-42a8-bb5c-37f427e36ee4",
        }] });
      }
      if (number === "slow") await new Promise(resolve => setTimeout(resolve, 1400));
      const record = {
        CityRef: methodProperties.CityRef, Ref: "14e60d67-9082-11ef-98f8-d4f5ef0df2b9", Number: "47081",
        Description: 'Поштомат "Нова Пошта" №47081: вул. Менахем Мендл Шнеєрсона, 19 (Біля магазину "Продмаркет")',
        TypeOfWarehouse: "f9316480-5f2d-425d-bc2c-ac7cd29decf0",
      };
      const rows = number === "47081" || number === "slow" ? [record] :
        number === "4708" ? [record, { ...record, Ref: "00000000-0000-4000-8000-000000000041", Number: "47082" }] : [];
      return Response.json({ success: true, data: methodProperties.Page === 1 ? rows : [] });
    }
      if (calledMethod === "getWarehouses" && (methodProperties.CityRef === "00000000-0000-4000-8000-000000000031" ||
        (recipientFixture && methodProperties.CityRef === "00000000-0000-4000-8000-000000000034"))) {
      if (methodProperties.FindByString === "failure") return Response.json({ success: false, errors: ["Synthetic warehouse failure"] });
      const street = methodProperties.FindByString === "Василя Стуса";
      if (methodProperties.Page > (street ? 2 : 1)) return Response.json({ success: true, data: [] });
      const locker = methodProperties.FindByString === "Locker" || (street && methodProperties.Page === 2);
      return Response.json({ success: true, data: [{
        CityRef: methodProperties.CityRef, Ref: locker ? "00000000-0000-4000-8000-000000000033" : "00000000-0000-4000-8000-000000000032", Description: locker ? "Synthetic Locker" : "Synthetic Branch",
        TypeOfWarehouse: locker ? "f9316480-5f2d-425d-bc2c-ac7cd29decf0" : "9a68df70-0267-42a8-bb5c-37f427e36ee4",
      }] });
    }
  }
  if (target.origin === "https://api.monobank.ua" && target.pathname === "/api/merchant/invoice/status" && init?.headers?.["X-Token"] === "local-mock-only") {
    const invoiceId = target.searchParams.get("invoiceId");
    if (notificationFixture && /^qa-notice-[\da-f]{12}$/.test(invoiceId ?? "")) {
      return Response.json(JSON.parse(readFileSync(fixturePath(invoiceId + ".json"), "utf8")));
    }
    if (invoiceId === "qa-reconcile-mono" && init.method === "GET") {
      const status = JSON.parse(readFileSync(join(process.env.BATCH19_QA_DIRECTORY, "qa-invoice.json"), "utf8"));
      return status ? Response.json(status) : Response.json({}, { status: 503 });
    }
    if (invoiceId === "cart_browser_en" || invoiceId === "cart_browser_ua") {
      const en = invoiceId.endsWith("_en");
      return Response.json({ invoiceId, reference: "pay_" + (en ? "e" : "a").repeat(32), status: en ? "created" : "expired",
        amount: 10000, ccy: 980, modifiedDate: new Date().toISOString() });
    }
  }
  if (notificationFixture && url === "https://api.monobank.ua/api/merchant/invoice/create" && init?.headers?.["X-Token"] === "local-mock-only") {
    const body = JSON.parse(init.body);
    const reference = body.merchantPaymInfo.reference;
    const invoiceId = "qa-notice-" + createHash("sha256").update(reference).digest("hex").slice(0, 12);
    if (body.ccy !== 980 || body.paymentType !== "debit") throw new Error("Invalid synthetic invoice");
    const result = new URL(body.redirectUrl);
    if (result.origin !== "https://checkout.example.test" || result.pathname !== "/checkout/success") throw new Error("Invalid synthetic redirect");
    appendFileSync(fixturePath("invoices.ndjson"), JSON.stringify({ invoiceId, reference, amount: body.amount, resultPath: result.pathname + result.search }) + "\n");
    return Response.json({ invoiceId, pageUrl: "https://pay.mbnk.biz/" + invoiceId });
  }
  if (url === "https://api.monobank.ua/api/merchant/pubkey" && init?.headers?.["X-Token"] === "local-mock-only") {
    const key = readFileSync(join(process.env.BATCH19_QA_DIRECTORY, "qa-mono-public.pem")).toString("base64");
    return Response.json({ key });
  }
  throw new Error(`B19_UNEXPECTED_EXTERNAL_FETCH ${target.origin}${target.pathname}`);
};
