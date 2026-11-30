import assert from "node:assert/strict";
import { mkdir, writeFile } from "node:fs/promises";
import { performance } from "node:perf_hooks";

const site = "https://www.3dkid.shop";
const product = "/product/monstryk-kiki";
const folder = "coverage/final-qa-evidence";
const localeCode = { ua: "uk_UA", en: "en_US" };
const results = [];

async function check(id, path, locale, verify, expected = 200) {
  const begin = performance.now();
  let evidence = { id, path, locale };
  try {
    const response = await fetch(new URL(path, site), {
      method: "GET", redirect: "manual", headers: { cookie: `locale=${locale}` },
      signal: AbortSignal.timeout(12000),
    });
    const regions = response.headers.get("x-vercel-id")?.split("::").filter(part => /^[a-z]{3}\d$/.test(part)) ?? [];
    evidence = {
      ...evidence, status: response.status, responseMs: Math.round(performance.now() - begin),
      cache: response.headers.get("x-vercel-cache"), regions,
    };
    const body = await response.text();
    evidence.bodyMs = Math.round(performance.now() - begin);
    assert.equal(response.status, expected, "HTTP status");
    verify(body, response);
    results.push({ ...evidence, result: "PASS" });
  } catch (error) {
    results.push({ ...evidence, result: "FAIL", reason: error.message.split("\n")[0] });
  }
}

function has(body, marker) {
  assert.ok(body.includes(marker), `Missing marker ${marker}`);
}

function metadata(body, path, locale) {
  has(body, `rel="canonical" href="${site}${path === "/" ? "" : path}"`);
  has(body, `property="og:locale" content="${localeCode[locale]}"`);
}

for (const locale of ["ua", "en"]) {
  const en = locale === "en";
  await check("home", "/", locale, body => {
    metadata(body, "/", locale);
    has(body, "<h1");
    has(body, 'href="/catalog?category=toys"');
  });
  await check("catalog", "/catalog", locale, body => {
    metadata(body, "/catalog", locale);
    has(body, en ? ">Catalog</h1>" : ">Каталог</h1>");
    has(body, `href="${product}"`);
  });
  await check("category", "/catalog?category=toys", locale, body => {
    metadata(body, "/catalog?category=toys", locale);
    has(body, "sf-catalog-category");
  });
  await check("empty-search", "/catalog?q=qa-final-empty-check-20261130", locale, body => {
    metadata(body, "/catalog", locale);
    has(body, 'content="noindex, follow"');
    assert.ok(!body.includes(`href="${product}"`), "Empty search unexpectedly links the sample product");
  });
  for (const path of [product, "/product/durian"]) {
    await check("product", path, locale, body => {
      metadata(body, path, locale);
      has(body, 'type="application/ld+json"');
      has(body, '"@type":"Product"');
      if (path === product) has(body, en ? "Materials" : "Матеріали");
    });
  }
  await check("missing-product", "/product/qa-no-such-product-20261130", locale, () => {}, 404);
  await check("account-entry", "/account", locale, body => {
    has(body, "__next-page-redirect");
    has(body, "/account/sign-in");
  });
  await check("account-sign-in", "/account/sign-in", locale, body => {
    has(body, en ? "Sign in" : "Увійти");
    has(body, 'content="noindex, nofollow"');
  });
  await check("registration-privacy", "/account/sign-in?mode=register", locale, body => {
    has(body, en ? "Create an account" : "Створити акаунт");
    assert.ok(body.match(/href="\/privacy"/g)?.length >= 2, "Expected registration and footer privacy links");
  });
  await check("checkout-entry", "/checkout", locale, body => {
    has(body, "<main");
    has(body, 'href="/delivery-payment"');
  });
  await check("about", "/about", locale, body => {
    metadata(body, "/about", locale);
    has(body, "<h1");
  });
  await check("delivery", "/delivery-payment", locale, body => {
    metadata(body, "/delivery-payment", locale);
    has(body, en ? "Delivery, payment and returns" : "Доставка, оплата та повернення");
    has(body, en ? "2–4 business days" : "2–4 робочі дні");
    has(body, "ФОП Печериця Анастасія Павлівна");
    has(body, en ? "2-D/4 Vyhovskoho Street" : "вул. Виговського, 2-Д/4");
    for (const name of ["Instagram", "Telegram", "YouTube"]) has(body, name);
    has(body, `property="og:locale:alternate" content="${localeCode[en ? "ua" : "en"]}"`);
  });
  await check("privacy", "/privacy", locale, body => {
    metadata(body, "/privacy", locale);
    has(body, en ? "Privacy policy" : "Політика конфіденційності");
    for (const text of ["Monobank", "Resend", "Telegram"]) has(body, text);
    has(body, `property="og:locale:alternate" content="${localeCode[en ? "ua" : "en"]}"`);
  });
}
await check("sitemap", "/sitemap.xml", "ua", body => {
  for (const path of ["/catalog", product, "/about", "/delivery-payment", "/privacy"]) has(body, `<loc>${site}${path}</loc>`);
  assert.ok(!/<loc>[^<]+\/(?:admin|checkout|account)\b/.test(body), "Private entry in sitemap");
});
await check("robots", "/robots.txt", "ua", body => {
  for (const line of ["Disallow: /admin", "Disallow: /api/", `Sitemap: ${site}/sitemap.xml`]) has(body, line);
});
for (const path of ["/", "/catalog", product]) {
  await check("repeat-response", path, "en", body => metadata(body, path, "en"));
}

await mkdir(folder, { recursive: true });
await writeFile(`${folder}/public-http.json`, JSON.stringify({ recorded: new Date().toISOString(), results }, null, 2));
for (const row of results) console.log(row.result, row.id, row.locale, row.status ?? "-", row.reason ?? "");
if (results.some(row => row.result !== "PASS")) process.exitCode = 1;
