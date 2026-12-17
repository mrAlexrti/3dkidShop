// Disposable loopback PostgreSQL and browser. No existing DATABASE_URL is accepted.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { existsSync, mkdtempSync, readdirSync, readFileSync, unlinkSync, writeFileSync } from "node:fs";
import { createServer as createHttpServer, request as httpRequest } from "node:http";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { basename, join, resolve } from "node:path";
import { setTimeout as pause } from "node:timers/promises";
import bcrypt from "bcryptjs";
import { assertLocalTooling } from "../src/lib/environment.mjs";
import { localMarker } from "../src/lib/dev-target.mjs";
import { cases, fixtureCommands } from "./qa/cases.mjs";
import { profileHttp } from "./perf/http.mjs";

assertLocalTooling(process.env);
const root = process.cwd();
const directory = mkdtempSync(join(tmpdir(), "batch19-qa-"));
const data = join(directory, "data");
const marker = randomBytes(16).toString("hex");
const database = `batch18_review_${marker}`;
const owner = "batch18a_qa";
const ux07 = process.argv.includes("--ux07");
const favicon = process.argv.includes("--brand01a");
const qaRun = process.argv.find(arg => arg.startsWith("--qa-run="))?.slice(9);
const qaStages = process.argv.find(arg => arg.startsWith("--qa-stages="))?.slice(12).split(",") ?? [];
const qaCases = process.argv.find(arg => arg.startsWith("--qa-cases="))?.slice(11).split(",").filter(Boolean) ?? [];
const fixtureIds = process.argv.find(arg => arg.startsWith("--qa-fixtures="))?.slice(14).split(",").filter(Boolean) ?? [];
const perfLabel = process.argv.find(arg => arg.startsWith("--perf-label="))?.slice(13);
assert.ok(!perfLabel || (qaRun && /^[a-z0-9-]{1,24}$/.test(perfLabel) && qaCases.every(id => /^PERF-01[AB]$/.test(id))));
assert.ok(!qaRun || /^[a-f0-9-]{36}$/.test(qaRun), "Invalid QA evidence run");
assert.ok(qaCases.every(id => cases.some(row => row.group === "focused" && row.id === id)), "Invalid browser scenario");
assert.ok(fixtureIds.every(id => Object.hasOwn(fixtureCommands, id)), "Invalid fixture scenario");
const checks = (group) => !qaRun || qaStages.includes(group);
writeFileSync(join(directory, "qa-marker"), marker);
const pgBin = process.env.BATCH19_PG_BIN || "C:/Program Files/PostgreSQL/18/bin";
const pg = (name) => join(pgBin, name + (process.platform === "win32" ? ".exe" : ""));
const safeEnv = Object.fromEntries(Object.entries(process.env).filter(([key]) =>
  /^(SystemRoot|WINDIR|COMSPEC|PATH|PATHEXT|TEMP|TMP|USERPROFILE|APPDATA|LOCALAPPDATA|LANG|NODE_OPTIONS|BATCH19_EDGE)$/i.test(key)));
const env = { ...safeEnv, DATABASE_URL: "postgresql://unused@127.0.0.1:1/unused",
  NEXT_TELEMETRY_DISABLED: "1", PRODUCT_MEDIA_CLEANUP_ENABLED: "false", PRODUCT_VARIANTS_ENABLED: "true",
  BLOB_READ_WRITE_TOKEN: ux07 || favicon ? "vercel_blob_rw_ux07fixture_LOCAL_ONLY" : "", BATCH19_UX07: ux07 ? "1" : "",
  BATCH19_BRAND01A: favicon ? "1" : "", VERCEL_BLOB_API_URL: "", NEXT_PUBLIC_VERCEL_BLOB_API_URL: "",
  ONLINE_PAYMENT_MODE: "disabled", MONO_ACQUIRING_TOKEN: "local-mock-only", TELEGRAM_BOT_TOKEN: "", TELEGRAM_ADMIN_CHAT_ID: "", NP_API_KEY: "", AUTH_DEBUG: "0",
  CRON_SECRET: "local-mock-only",
  AUTH_SECRET: randomBytes(32).toString("hex"), CUSTOMER_AUTH_SECRET: randomBytes(32).toString("hex"),
  RESEND_API_KEY: "local-mock", EMAIL_FROM: "QA <qa@example.test>", CUSTOMER_GOOGLE_CLIENT_ID: "local-google-id",
  CUSTOMER_GOOGLE_CLIENT_SECRET: "local-google-secret", ADMIN_USERNAME: "local-admin",
  // A fixture salt starting with "." keeps dotenv-expand from expanding the hash as a variable.
  ADMIN_PASSWORD_HASH: bcrypt.hashSync("isolated-admin-password", "$2a$10$......................"), BATCH19_MAIL_LOG: join(directory, "mail.ndjson"),
  BATCH19_QA_DIRECTORY: directory, BATCH19_QA_MARKER: marker, VERCEL: "", VERCEL_ENV: "" };
env.PGSSLMODE = "disable";
if (qaCases.some(id => id.startsWith("DEL-") || ["UX-15-16", "FINAL-RECONCILIATION", "NOTIFICATION-FINAL", "ADMIN-RECIPIENT", "NP-WAYBILL"].includes(id))) env.NP_API_KEY = "ops02-mock-only";
if (qaCases.includes("NOTIFICATION-FINAL")) {
  Object.assign(env, {
    BATCH19_NOTIFICATION_FIXTURE: "1", ONLINE_PAYMENT_MODE: "live", SITE_URL: "https://checkout.example.test",
    TELEGRAM_BOT_TOKEN: "local-mock-only", TELEGRAM_ADMIN_CHAT_ID: "local-mock-only",
    NP_SENDER_REF: "local-mock-only", NP_CONTACT_SENDER_REF: "local-mock-only", NP_SENDER_CITY_REF: "local-mock-only",
    NP_SENDER_ADDRESS_REF: "local-mock-only", NP_SENDER_PHONE: "0500000000",
  });
}
if (qaCases.includes("NP-WAYBILL") || qaCases.includes("ADMIN-RECIPIENT")) {
  Object.assign(env, {
    NP_LOCKER_PAYER_TYPE: "Recipient", NP_LOCKER_PAYMENT_METHOD: "Cash", NP_LOCKER_COD_MODE: "money-transfer",
    NP_LEGACY_RECOVERY_ENABLED: "1", NP_LEGACY_SENDER_PROFILE_CONFIRMED: "1", NP_LOCKER_COD_VERIFIED: "1",
    NP_LOCKER_TO_BRANCH_PROFILE: "warehouse-inline-v2",
  });
}
if (qaCases.includes("NP-WAYBILL")) env.BATCH19_WAYBILL_FIXTURE = "1";
if (qaCases.includes("NP-MANUAL-RECOVERY")) env.NP_LEGACY_RECOVERY_ENABLED = "1";
if (qaCases.includes("ADMIN-RECIPIENT")) env.BATCH19_RECIPIENT_FIXTURE = "1";
if (qaCases.some(id => ["ADMIN-RECIPIENT", "NP-WAYBILL"].includes(id)) && !qaCases.includes("NOTIFICATION-FINAL")) {
  Object.assign(env, {
    NP_SENDER_REF: "local-mock-only", NP_CONTACT_SENDER_REF: "local-mock-only", NP_SENDER_CITY_REF: "local-mock-only",
    NP_SENDER_ADDRESS_REF: "local-mock-only", NP_SENDER_PHONE: "0500000000",
  });
}
if (qaCases.includes("NP-WAYBILL")) {
  Object.assign(env, {
    NP_SENDER_REF: "11111111-1111-4111-8111-111111111111", NP_CONTACT_SENDER_REF: "22222222-2222-4222-8222-222222222222",
    NP_SENDER_CITY_REF: "db5c8911-391c-11dd-90d9-001a92567626", NP_SENDER_ADDRESS_REF: "2bb8cee8-e1c2-11e3-8c4a-0050568002cf",
  });
}
writeFileSync(env.BATCH19_MAIL_LOG, "");

function run(file, args, options = {}) {
  return new Promise((done, fail) => {
    const child = spawn(file, args, { cwd: root, env, windowsHide: true, ...options });
    let output = "";
    for (const stream of [child.stdout, child.stderr]) stream?.on("data", (part) => { output += part; });
    child.on("error", fail);
    child.on("close", (code) => code === 0 ? done(output) : fail(new Error(`${file} exited ${code}: ${output}`)));
  });
}

async function freePort() {
  const server = createServer();
  await new Promise((done, fail) => { server.once("error", fail); server.listen(0, "127.0.0.1", done); });
  const port = server.address().port;
  await new Promise((done) => server.close(done));
  return port;
}

const next = resolve("node_modules/next/dist/bin/next");
const prisma = resolve("node_modules/prisma/build/index.js");
const release = "docs/release/batch-1.9-customer-account";
const approved = ["-c", "SET batch19.reviewed_execution='customer-account-reviewed'"];
const cartProfile = process.argv.includes("--cart-profile");
let app;
let blobMock;
function clearMockFaviconCache() {
  const cache = resolve(".next", "cache", "fetch-cache");
  if (!existsSync(cache)) return;
  for (const file of readdirSync(cache, { withFileTypes: true })) {
    if (!file.isFile() || !/^[a-f0-9]{64}$/.test(file.name)) continue;
    const path = join(cache, file.name);
    // Next preserves the Data Cache across builds. A terminated rehearsal may
    // leave a pointer to its mock upload. Only remove our synthetic entry.
    let record;
    try { record = JSON.parse(readFileSync(path, "utf8")); } catch { continue; }
    if (record.kind === "FETCH" && record.tags?.includes("storefront-favicon") &&
        (record.data?.body === '""' || record.data?.body?.startsWith('"https://ux07fixture.public.blob.vercel-storage.com/3dkid/favicon/'))) {
      unlinkSync(path);
    }
  }
}
async function startFaviconStorageMock() {
  clearMockFaviconCache();
  blobMock = createHttpServer(async (request, response) => {
    const target = new URL(request.url, "http://127.0.0.1");
    const pathname = target.searchParams.get("pathname");
    const reply = (status, payload) => response.writeHead(status, { "Content-Type": "application/json" }).end(JSON.stringify(payload));
    if (request.method !== "PUT" || target.pathname !== "/api/blob/" ||
        request.headers["x-content-type"] !== "image/x-icon" || !/^3dkid\/favicon\/[a-f0-9]{32}\.ico$/.test(pathname ?? "") ||
        existsSync(join(directory, "favicon-write-fails"))) {
      request.resume();
      return reply(400, { error: { code: "not_allowed" } });
    }
    try {
      const chunks = [];
      for await (const chunk of request) chunks.push(chunk);
      writeFileSync(join(directory, basename(pathname)), Buffer.concat(chunks), { flag: "wx" });
      const url = "https://ux07fixture.public.blob.vercel-storage.com/" + pathname;
      return reply(200, { url, downloadUrl: url, pathname, contentType: "image/x-icon", contentDisposition: "inline" });
    } catch {
      return reply(400, { error: { code: "not_allowed" } });
    }
  });
  await new Promise((resolve, reject) => { blobMock.once("error", reject); blobMock.listen(0, "127.0.0.1", resolve); });
  env.VERCEL_BLOB_API_URL = `http://127.0.0.1:${blobMock.address().port}/api/blob`;
  env.VERCEL_BLOB_RETRIES = "0";
}
try {
  const port = await freePort();
  await run(pg("initdb"), ["-D", data, "-U", owner, "--auth=trust", "--locale=C", "--encoding=UTF8"], { cwd: directory });
  await run(pg("pg_ctl"), ["-D", data, "-l", join(directory,"postgres.log"), "-o", `-h 127.0.0.1 -p ${port} -c max_connections=25 -c timezone=Europe/Kyiv${cartProfile || perfLabel ? " -c shared_preload_libraries=pg_stat_statements" : ""}`, "-w", "start"], { cwd: directory, stdio: "ignore" });
  const connection = ["-X", "-v", "ON_ERROR_STOP=1", "-h", "127.0.0.1", "-p", String(port), "-U", owner, "-d", "postgres"];
  const sql = (args) => run(pg("psql"), [...connection, ...args]);
  const file = (path, settings = []) => sql([...settings, "-f", resolve(path)]);
  await sql(["-c", `CREATE DATABASE ${database}`]);
  connection[connection.length - 1] = database;
  const baseline = join(directory, "baseline.prisma");
  writeFileSync(baseline, await run("git", ["show", "76621cf01ebe482bfee9a80aaed4a4b5b9dfed22:prisma/schema.prisma"]));
  writeFileSync(join(directory, "baseline.sql"), await run(process.execPath, [prisma, "migrate", "diff", "--from-empty", "--to-schema-datamodel", baseline, "--script"]));
  await file(join(directory, "baseline.sql"));
  await file("docs/review/batch-1.8-variants.sql", ["-c", "SET batch18.disposable_review='synthetic-fixtures-only'"]);
  await file("docs/release/batch-1.8a-color-images.sql", ["-c", "SET batch18a.reviewed_execution='color-images-reviewed'"]);
  await sql(["-c", `CREATE ROLE app_3dkid LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOBYPASSRLS;
    REVOKE CREATE ON SCHEMA public FROM PUBLIC; GRANT USAGE ON SCHEMA public TO app_3dkid;
    GRANT SELECT ON public."Category",public."SiteContent",public."Product",public."ProductImage",public."ProductOption",public."ProductOptionValue",public."ProductVariant",public."ProductVariantSelection",public."ProductAttribute",public."Review" TO app_3dkid;
    GRANT UPDATE (name) ON public."Product" TO app_3dkid;
    GRANT SELECT, INSERT ON public."Order",public."OrderItem" TO app_3dkid;
    GRANT UPDATE (number,status,"paymentInvoiceId","paymentProviderStatus","paymentModifiedAt","paymentErrorCode",
      "paymentStatus","paymentNextCheckAt","paymentExpiresAt","paidAt","checkoutAcceptance","acceptedAt")
      ON public."Order" TO app_3dkid;
    GRANT SELECT, INSERT, UPDATE ON public."OrderNotification" TO app_3dkid;
    INSERT INTO public."User" (id,email,role) VALUES ('qa_existing_admin','admin@example.test','ADMIN');`]);
  // Exercise only the shipment columns already writable in the OPS baseline.
  if (qaCases.includes("FINAL-RECONCILIATION")) await sql(["-c", `GRANT UPDATE ("novaPoshtaStatus","novaPoshtaStatusCode","novaPoshtaDeliveredAt",
    "novaPoshtaCodStatus","novaPoshtaCodStatusCode","novaPoshtaCodAmount","novaPoshtaSyncedAt","novaPoshtaError") ON public."Order" TO app_3dkid`]);
  if (qaCases.some(id => ["NOTIFICATION-FINAL", "ADMIN-RECIPIENT"].includes(id))) await sql(["-c", `GRANT UPDATE ("novaPoshtaStatus","novaPoshtaStatusCode","novaPoshtaTtn","novaPoshtaTtnRef","novaPoshtaCreatedAt","novaPoshtaError") ON public."Order" TO app_3dkid`]);
  // Match the existing Site Content permissions for the isolated admin editor test.
  if (ux07 || favicon) await sql(["-c", 'GRANT INSERT, UPDATE, DELETE ON public."SiteContent" TO app_3dkid']);
  await file("docs/release/batch-1.8.1-filaments.sql", ["-c", "SET batch181.reviewed_execution='filaments-reviewed'"]);
  await sql(["-c", `
    INSERT INTO public."Account" (id,"userId",provider,"providerAccountId",type) VALUES ('legacy_account','qa_existing_admin','legacy','admin-id','oidc');
    INSERT INTO public."Session" (id,"userId","sessionToken",expires) VALUES ('legacy_session','qa_existing_admin','legacy-session-token',now()+interval '1 day');
    INSERT INTO public."Order" (id,number,"checkoutAcceptance","acceptedAt","customerName","customerEmail","customerPhone","shippingAddress",city,"postalCode","paymentMethod",subtotal,total)
      VALUES ('legacy_order','91','ACCEPTED',now(),'Legacy Buyer','legacy@example.test','0500000091','Legacy address','Kyiv','12','COD',7,7);`]);
  await file(release + "-preflight.sql");
  await assert.rejects(file(release + ".sql"), /B19_REVIEW_OR_BASELINE_GUARD_MISSING/);
  await file(release + ".sql", approved);
  await file(release + "-verify.sql");
  const baselineCompatibility = await sql(["-qAt", "-c", `BEGIN; SET LOCAL ROLE app_3dkid;
    SELECT "customerEmail" || '|' || total FROM public."Order" WHERE id = 'legacy_order';
    INSERT INTO public."Order" (id,number,"customerName","customerEmail","customerPhone","shippingAddress",city,"postalCode","paymentMethod",subtotal,total)
      VALUES ('legacy_new','92','Legacy Checkout','older-client@example.test','0500000092','Legacy address','Kyiv','12','COD',8,8);
    SELECT "customerEmail" FROM public."Order" WHERE id='legacy_new'; ROLLBACK;`]);
  assert.match(baselineCompatibility, /legacy@example\.test\|7(?:\.0+)?\s+older-client@example\.test/);
  assert.match(await sql(["-qAt", "-c", `SELECT "sessionToken" FROM public."Session" WHERE id='legacy_session'; SELECT "providerAccountId" FROM public."Account" WHERE id='legacy_account'`]), /legacy-session-token\s+admin-id/);
  await assert.rejects(sql(["-c", `SET ROLE app_3dkid; DELETE FROM public."Session" WHERE id='legacy_session'`]), /B19_RUNTIME_CUSTOMERS_ONLY/);
  await assert.rejects(sql(["-c", `SET ROLE app_3dkid; INSERT INTO public."Account" (id,"userId",provider,"providerAccountId",type) VALUES ('forged_account','qa_existing_admin','google','forged','oidc')`]), /B19_RUNTIME_CUSTOMERS_ONLY/);
  await file(release + "-rollback.sql", approved);
  await file(release + "-preflight.sql");
  await file(release + ".sql", approved);
  const ownerUrl = `postgresql://${owner}@127.0.0.1:${port}/${database}?schema=public&connection_limit=6`;
  const cartRelease = "docs/release/ux-09-10-customer-cart";
  const cartApproval = ["-c", "SET ux0910.reviewed_execution='customer-cart-reviewed'"];
  await sql(["-c", `INSERT INTO public."Category" (id,name,"nameEn",slug) VALUES ('ux0910_before_category','Migration fixture','Migration fixture','ux0910-before-category');
    INSERT INTO public."Product" (id,name,slug,description,price,"categoryId","updatedAt","isActive")
      VALUES ('ux0910_before_product','Existing migration fixture','ux0910-before-product','Synthetic',19,'ux0910_before_category',now(),false);`]);
  const fingerprint = () => sql(["-qAt", "-c", ["User", "Account", "Session", "Product", "Order", "OrderItem"].map(table =>
    `SELECT '${table}' || ':' || count(*) || ':' || md5(COALESCE(string_agg(to_jsonb(fixture_row)::text, '' ORDER BY fixture_row.id), '')) FROM public."${table}" fixture_row`).join(";")]);
  const existingRecords = await fingerprint();
  await file(cartRelease + "-preflight.sql");
  await assert.rejects(file(cartRelease + ".sql"), /UX0910_REVIEW_OR_BASELINE_GUARD_MISSING/);
  await file(cartRelease + ".sql", cartApproval);
  await file(cartRelease + "-verify.sql");
  assert.equal(await fingerprint(), existingRecords, "Cart migration preserves existing records byte for byte");
  assert.equal(await sql(["-qAt", "-c", "BEGIN; SET LOCAL ROLE app_3dkid; SELECT total FROM public.\"Order\" WHERE id='legacy_order'; ROLLBACK;"]).then(output => output.trim()), "7.00");
  await assert.rejects(sql(["-c", `SET ROLE app_3dkid; INSERT INTO public."CustomerCart" ("userId",lines) VALUES ('qa_existing_admin','[]')`]), /UX0910_CUSTOMERS_ONLY/);
  await file(cartRelease + "-rollback.sql", cartApproval);
  await file(cartRelease + ".sql", cartApproval);
  assert.equal(await fingerprint(), existingRecords, "Rollback and reapplication preserve existing records");
  await sql(["-c", `DELETE FROM public."Product" WHERE id='ux0910_before_product';
    DELETE FROM public."Category" WHERE id='ux0910_before_category';`]);
  const recipientMigration = "docs/release/final-qa-fix-04-recipient.sql";
  await assert.rejects(file(recipientMigration), /FINALQA04_REVIEW_OR_BASELINE_GUARD_MISSING/);
  await file(recipientMigration, ["-c", "SET finalqa04.reviewed_execution='recipient-audit-reviewed'"]);
  await assert.rejects(sql(["-c", 'SET ROLE app_3dkid; SELECT changes FROM public."OrderRecipientCorrection"']), /permission denied/);
  await assert.rejects(sql(["-c", 'SET ROLE app_3dkid; UPDATE public."OrderRecipientCorrection" SET changes = NULL']), /permission denied/);
  await assert.rejects(sql(["-c", 'SET ROLE app_3dkid; DELETE FROM public."OrderRecipientCorrection"']), /permission denied/);
  const waybillMigration = "docs/release/np-02-waybill.sql";
  await assert.rejects(file(waybillMigration), /NP02_REVIEW_OR_BASELINE_GUARD_MISSING/);
  await file(waybillMigration, ["-c", "SET np02.reviewed_execution='waybill-recovery-reviewed'"]);
  for (const command of ['SELECT snapshot FROM public."OrderWaybillAttempt"',
    'UPDATE public."OrderWaybillAttempt" SET snapshot = NULL', 'DELETE FROM public."OrderWaybillAttempt"',
    'SELECT evidence FROM public."OrderWaybillRecovery"',
    'UPDATE public."OrderWaybillRecovery" SET evidence = NULL', 'DELETE FROM public."OrderWaybillRecovery"']) {
    await assert.rejects(sql(["-c", "SET ROLE app_3dkid; " + command]), /permission denied/);
  }
  const drift = await run(process.execPath, [prisma, "migrate", "diff", "--from-url", ownerUrl, "--to-schema-datamodel", resolve("prisma/schema.prisma"), "--script"]);
  assert.match(drift, /This is an empty migration/);
  if (cartProfile || perfLabel) {
    await sql(["-c", "CREATE EXTENSION pg_stat_statements"]);
    env.BATCH19_CART_PROFILE = "1";
  } else delete env.BATCH19_CART_PROFILE;
  console.log("PASS baseline guards, sentinel, legacy checkout reads/writes and admin records, transactional migration, empty rollback, reapply and Prisma schema comparison");

  if (process.argv.includes("--commerce-regression")) {
    await sql(["-c", `INSERT INTO public."Category" (id,name,"nameEn",slug) VALUES ('qa_category','QA','QA','qa');
      INSERT INTO public."Product" (id,name,slug,description,price,"categoryId","updatedAt","isOrderable")
      VALUES ('legacy_simple','QA Simple','legacy-simple','Synthetic',123.45,'qa_category',now(),true);`]);
    console.log(await run(process.execPath, [resolve("node_modules/tsx/dist/cli.mjs"), resolve("scripts/verify-batch181-postgres.ts")], {
      env: { ...env, DATABASE_URL: ownerUrl, BATCH18_QA_DATABASE_URL: ownerUrl, BATCH18A_QA_DIRECTORY: directory, BATCH18A_QA_MARKER: marker },
    }));
  }
  await file("scripts/fixtures/batch19-data.sql");
  await assert.rejects(sql(["-c", `SET ROLE app_3dkid; INSERT INTO public."User" (id,email,role) VALUES ('forged','forged@example.test','ADMIN')`]), /B19_RUNTIME_CUSTOMERS_ONLY/);
  await assert.rejects(sql(["-c", `SET ROLE app_3dkid; UPDATE public."User" SET "passwordHash"='fake' WHERE id='qa_existing_admin'`]), /B19_RUNTIME_CUSTOMERS_ONLY/);
  await assert.rejects(sql(["-c", `SET ROLE app_3dkid; UPDATE public."Order" SET "customerId"='qa_existing_admin' WHERE id='claim_order'`]), /B19_ORDER_OWNER_MUST_BE_CUSTOMER/);
  await assert.rejects(sql(["-c", `UPDATE public."OrderItem" SET "productImageUrl"='changed' WHERE id='historic_item'`]), /B19_ORDER_IMAGE_IMMUTABLE/);
  await sql(["-c", `CREATE SCHEMA ops02_guard;
    CREATE TABLE ops02_guard.identity (singleton boolean PRIMARY KEY CHECK(singleton), value text NOT NULL);
    INSERT INTO ops02_guard.identity VALUES (true, '${localMarker}');
    REVOKE ALL ON SCHEMA ops02_guard FROM PUBLIC;
    GRANT USAGE ON SCHEMA ops02_guard TO app_3dkid;
    GRANT SELECT ON ops02_guard.identity TO app_3dkid;`]);
  if (qaCases.some(id => id === "CAT-03" || id === "UX-15-16")) {
    // Match the catalog grants in development/baseline-pre-cart.sql for this
    // guarded disposable database. The older account fixture grants only name updates.
    await sql(["-c", `DO $$ BEGIN
      IF current_database() !~ '^batch18_review_[a-f0-9]{32}$' OR current_user <> 'batch18a_qa'
        OR inet_server_addr() IS DISTINCT FROM '127.0.0.1'::inet
        OR (SELECT value FROM ops02_guard.identity WHERE singleton) IS DISTINCT FROM '${localMarker}'
      THEN RAISE EXCEPTION 'CATALOG_QA_LOCAL_ONLY'; END IF;
    END $$;
    GRANT INSERT, UPDATE, DELETE ON public."Product", public."ProductImage", public."ProductOption",
      public."ProductOptionValue", public."ProductVariant", public."ProductVariantSelection", public."ProductAttribute" TO app_3dkid;`]);
  }
  const runtime = `postgresql://app_3dkid@127.0.0.1:${port}/${database}?schema=public&connection_limit=6`;
  env.DATABASE_URL = runtime;
  env.BATCH19_OWNER_DATABASE_URL = ownerUrl;
  env.OPS02_MODE = "local";

  const appPort = await freePort();
  // Next normalizes 127.0.0.1 to localhost in Route Handler request URLs.
  // Use the same spelling in the browser Origin for the real media CSRF check.
  const origin = `http://${ux07 ? "localhost" : "127.0.0.1"}:${appPort}`;
  Object.assign(env, { CUSTOMER_AUTH_ORIGIN: origin, AUTH_URL: origin, NEXTAUTH_URL: origin, NEXT_PUBLIC_SITE_URL: origin, BATCH19_APP_ORIGIN: origin });
  const sourceTests = { ...env, BATCH19_MAIL_LOG: "", BATCH19_APP_ORIGIN: "", BLOB_READ_WRITE_TOKEN: "",
    ONLINE_PAYMENT_MODE: "disabled", TELEGRAM_BOT_TOKEN: "", TELEGRAM_ADMIN_CHAT_ID: "",
    MONO_ACQUIRING_TOKEN: "", RESEND_API_KEY: "", CUSTOMER_GOOGLE_CLIENT_ID: "", CUSTOMER_GOOGLE_CLIENT_SECRET: "", NP_API_KEY: "", CRON_SECRET: "" };
  // Source-module tests stub the provider functions themselves. They still receive a verified local datasource.
  const sourceChecks = [
    ...(checks("database") || checks("account-security") ? ["scripts/verify-batch19-concurrency.ts"] : []),
    ...(checks("database") ? ["scripts/verify-ux0910-cart.ts"] : []),
  ];
  for (const file of sourceChecks) {
    await run(process.execPath, [resolve("node_modules/tsx/dist/cli.mjs"), resolve(file)], { env: sourceTests }).then(console.log);
  }
  for (const id of fixtureIds) {
    const [file, ...args] = fixtureCommands[id];
    try {
      console.log(await run(process.execPath, [resolve("node_modules/tsx/dist/cli.mjs"), resolve(file), ...args], { env: sourceTests }));
    } catch (error) {
      console.error(error.message);
      console.log("QA_RESULT " + JSON.stringify({ id, status: "FAIL", actual: "Fixture assertions failed. See harness.log.", evidence: "harness.log" }));
      process.exitCode = 1;
    }
  }
  if (checks("database")) await assert.rejects(file(cartRelease + "-rollback.sql", cartApproval), /UX0910_ROLLBACK_REFUSED_AFTER_USE/);

  if (!process.argv.includes("--database-only")) {
  if (favicon) await startFaviconStorageMock();
  const externalMock = resolve("scripts/fixtures/batch19-mock-providers.cjs").replaceAll("\\", "/");
  env.NODE_OPTIONS = `--require "${externalMock}" --use-system-ca`;
  if (!process.argv.includes("--reuse-build")) console.log(await run(process.execPath, [next, "build"]));
  app = spawn(process.execPath, [next, "start", "--hostname", "127.0.0.1", "--port", String(appPort)], { cwd: root, env, stdio: ["ignore", "inherit", "inherit"], windowsHide: true });
  let ready = false;
  for (let i = 0; i < 100; i++) {
    try { ready = (await fetch(`${origin}/api/customer-favorites`)).ok; } catch { /* Wait for bind. */ }
    if (ready) break;
    await pause(100);
  }
  assert.ok(ready, "Private app failed to start");
  const start = origin + "/api/customer-auth/start/google";
  function startRequest(headers, body = new URLSearchParams({ mode: "signin" })) {
    return fetch(start, { method: "POST", headers: { origin, ...headers }, body });
  }
  const unexpectedHost = await new Promise((done, fail) => {
    const body = "mode=signin";
    const request = httpRequest(start, { method: "POST", headers: {
      host: "wrong.example.test", origin, "content-type": "application/x-www-form-urlencoded", "content-length": body.length,
    } }, (response) => { response.resume(); done(response.statusCode); });
    request.on("error", fail);
    request.end(body);
  });
  assert.equal(unexpectedHost, 403);
  assert.equal((await startRequest({ "content-type": "application/json" }, "{}")).status, 400);
  assert.equal((await startRequest({}, new URLSearchParams({ mode: "signin", extra: "a".repeat(1024) }))).status, 400);
  assert.equal((await fetch(start)).status, 404);
  const oauth = await startRequest({ "x-forwarded-host": "wrong.example.test", "x-forwarded-proto": "https", forwarded: "host=wrong.example.test;proto=https" });
  assert.equal(oauth.status, 200, "Local OAuth initiation HTTP status");
  const oauthStart = await oauth.json();
  assert.ok(typeof oauthStart.url === "string", `Local OAuth initiation failed (${oauth.status}, ${oauthStart.error}). Cookie names: ${oauth.headers.getSetCookie().map((cookie) => cookie.split("=")[0]).join(", ")}`);
  assert.equal(new URL(oauthStart.url).searchParams.get("redirect_uri"), origin + "/api/customer-auth/callback/google");
  assert.match(oauth.headers.get("cache-control"), /private.*no-store/);
  console.log("PASS canonical OAuth origin and customer auth method, Host and bounded body checks");
  const screenshots = ["--ux06-screenshots", "--ux08-screenshots"].filter(flag => process.argv.includes(flag));
  if (perfLabel) {
    const results = [];
    const folder = resolve("coverage", "qa-auto-01", qaRun);
    const verifiedRuntime = (await run(pg("psql"), ["-X", "-w", "-At", "-h", "127.0.0.1", "-p", String(port),
      "-U", "app_3dkid", "-d", database, "-c",
      "SELECT inet_server_addr(), inet_server_port(), current_user, value FROM ops02_guard.identity WHERE singleton"])).trim();
    assert.equal(verifiedRuntime, `127.0.0.1|${port}|app_3dkid|${localMarker}`);
    assert.equal(env.OPS02_MODE, "local");
    const pgPid = Number(readFileSync(join(data, "postmaster.pid"), "utf8").split(/\r?\n/)[0]);
    writeFileSync(join(folder, "database-target.json"), JSON.stringify({
      host: "127.0.0.1", port, pid: pgPid, mode: env.OPS02_MODE, role: "app_3dkid", marker: localMarker,
    }, null, 2));
    for (const size of [7, 100, 500, 1000]) {
      if (size > 7) {
        const seed = readFileSync("scripts/development/seed.sql", "utf8").replaceAll("__PRODUCT_COUNT__", String(size))
          .replaceAll("__CUSTOMER_PASSWORD_HASH__", env.ADMIN_PASSWORD_HASH).replace("admin@example.test", "perf-dev-admin@example.test");
        const seedFile = join(directory, "perf-fixtures.sql");
        writeFileSync(seedFile, seed);
        await file(seedFile);
      }
      await sql(["-c", 'ANALYZE public."Product"; ANALYZE public."ProductVariant"; ANALYZE public."ProductVariantSelection";']);
      const products = Number((await sql(["-At", "-c", 'SELECT count(*) FROM public."Product"'])).trim());
      console.log(`PERF ${perfLabel} ${size}: ${products} products`);
      const http = await profileHttp(origin, sql, size);
      results.push({ size, products, http });
      writeFileSync(join(folder, "http.json"), JSON.stringify({ label: perfLabel, results }, null, 2));
      for (const id of qaCases) {
        try {
          console.log(await run(process.execPath, [resolve("scripts/verify-batch19-browser.mjs"),
            `--qa-run=${qaRun}`, `--qa-case=${id}`, `--perf-size=${size}`]));
        } catch (error) {
          console.error(error.message);
          process.exitCode = 1;
        }
      }
    }
  }
  for (const id of perfLabel ? [] : qaCases) {
    try {
      console.log(await run(process.execPath, [resolve("scripts/verify-batch19-browser.mjs"), `--qa-run=${qaRun}`, `--qa-case=${id}`]));
    } catch (error) {
      // Preserve the diagnostic output for the failed case and continue exercising independent cases.
      console.error(error.message);
      process.exitCode = 1;
    }
  }
  if (checks("browser") && process.argv.includes("--seo01")) {
    console.log(await run(process.execPath, [resolve("scripts/verify-seo01-http.mjs")]));
    screenshots.push("--seo01");
  }
  if (checks("browser")) {
    try {
      console.log(await run(process.execPath, [resolve("scripts/verify-batch19-browser.mjs"), ...screenshots, ...(qaRun ? [`--qa-run=${qaRun}`] : [])]));
    } catch (error) {
      if (!qaRun) throw error;
      console.error(error.message);
      process.exitCode = 1;
    }
  }
  }
  await assert.rejects(file(release + "-rollback.sql", approved), /B19_USE_FORWARD_RECOVERY/);
  await sql(["-c", `INSERT INTO public."User" (id,email,role) VALUES ('qa_ownership_customer','ownership@example.test','CUSTOMER');
    INSERT INTO public."Order" (id,number,"customerId","customerName","customerPhone","shippingAddress",city,"postalCode","paymentMethod",subtotal,total)
    VALUES ('qa_ownership_order','9901','qa_ownership_customer','Synthetic recipient','0501234567','Fixture address','Kyiv','123','COD',12,12);`]);
  await assert.rejects(sql(["-c", `SET ROLE app_3dkid; UPDATE public."Order" SET "customerId"=NULL WHERE id='qa_ownership_order'`]), /B19_ORDER_OWNER_IMMUTABLE/);
  await file(release + "-verify.sql");
  console.log("PASS restricted runtime role, immutable order ownership and rollback refusal after customer data");
  if (checks("database")) {
    await file("scripts/fixtures/batch19-workload.sql");
    console.log(await run(process.execPath, [resolve("node_modules/tsx/dist/cli.mjs"), resolve("scripts/verify-batch19-workload.ts")]));
  }
} finally {
  if (app && app.exitCode === null) { const stopped = new Promise((done) => app.once("exit", done)); app.kill(); await stopped; }
  if (blobMock) {
    await new Promise((done) => blobMock.close(done));
    clearMockFaviconCache();
  }
  if (existsSync(join(data, "postmaster.pid")) && readFileSync(join(directory,"qa-marker"),"utf8") === marker)
    await run(pg("pg_ctl"), ["-D", data, "-m", "fast", "-w", "stop"], { cwd: directory, stdio: "ignore" });
}
