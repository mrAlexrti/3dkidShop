// Actual cron source with fail-closed imports and in-memory orders. No DB or network.
import assert from "node:assert/strict";
import { NextResponse } from "next/server";
import type { Order, Prisma } from "@prisma/client";
import type { NovaPoshtaDocumentStatus } from "../src/lib/novaposhta";
import * as orderStatus from "../src/lib/order-status";
import * as statuses from "../src/lib/status";
import { notificationEvents } from "../src/lib/notifications/events";
import { sourceModule } from "./source-module";
import * as methods from "../src/lib/payments/payment-method";
import * as money from "../src/lib/payments/money";
import * as acceptance from "../src/lib/payments/acceptance";

const originalFetch = globalThis.fetch;
let externalCalls = 0;
const blocked = () => { externalCalls++; throw new Error("EXTERNAL_EFFECT_BLOCKED"); };
globalThis.fetch = blocked;
let telegramMessages = 0;
const notifications = { emitOrderEvents: async (before: Order, after: Order) => { telegramMessages += notificationEvents(before, after).length; } };

const fixture = () => ({
  id: "isolated-np", number: "3DK-isolated-np", status: "SHIPPED", paidAt: null, paymentStatus: null, paymentMethod: "cash_on_delivery",
  novaPoshtaTtn: "00000000000000", novaPoshtaDeliveredAt: null, novaPoshtaStatus: null, novaPoshtaStatusCode: null, novaPoshtaCodStatus: null, novaPoshtaCodStatusCode: null,
  novaPoshtaCodAmount: null, novaPoshtaError: null, total: 199, items: [],
} as unknown as Order);
const statusFixture = (): NovaPoshtaDocumentStatus => ({
  ttn: "00000000000000", status: "not delivered", statusCode: "", deliveredAt: null,
  codStatus: "", codStatusCode: "", codAmount: 199, reportedRedeliveryAmount: 199, codStatusReliable: true,
});
let order = fixture();
let providerStatus = statusFixture();
let writes = 0;
let lookups = 0;
let providerAvailable = true;
let administrator = true;
let delayTracking: (() => Promise<void>) | undefined;
const bindings = {
  "next/server": { NextResponse },
  "@/lib/prisma": { prisma: { order: {
    findMany: async () => [{ ...order }],
    findUnique: async ({ where }: Prisma.OrderFindUniqueArgs) => where.id === order.id ? { ...order } : null,
    updateMany: async ({ where, data }: Prisma.OrderUpdateManyArgs) => {
      assert.equal(where?.id, order.id);
      if (!Object.entries(where ?? {}).every(([key, value]) => JSON.stringify(order[key as keyof Order]) === JSON.stringify(value))) return { count: 0 };
      Object.assign(order, data); writes++;
      return { count: 1 };
    },
  } } },
  "@/lib/novaposhta": { getNovaPoshtaDocumentStatuses: async (ttns: string[]) => {
    assert.deepEqual(ttns, [order.novaPoshtaTtn]);
    lookups++;
    const status = { ...providerStatus };
    await delayTracking?.();
    return providerAvailable ? { success: true, statuses: [status] } : { success: false };
  } },
  "@/lib/notifications/orders": notifications,
  "@/lib/order-status": orderStatus,
  "@/lib/status": statuses,
  "@/lib/payments/payment-method": methods, "@/lib/payments/money": money, "@/lib/payments/acceptance": acceptance,
  "@/lib/server-env": { readServerEnv: (name: string) => name === "CRON_SECRET" ? "isolated-cron-secret" : "" },
};
const shared = sourceModule<typeof import("../src/lib/np-tracking-reconciliation")>("src/lib/np-tracking-reconciliation.ts", bindings);
const cron = sourceModule<{ GET(request: Request): Promise<Response> }>("src/app/api/cron/novaposhta/route.ts", {
  ...bindings, "@/lib/np-tracking-reconciliation": shared,
});
const adminReconciliation = sourceModule<typeof import("../src/lib/actions/admin-reconciliation")>("src/lib/actions/admin-reconciliation.ts", {
  ...bindings, "@/lib/np-tracking-reconciliation": shared,
  "@/lib/actions/require-admin": { requireAdmin: async () => { if (!administrator) throw new Error("Unauthorized"); } },
  "@/lib/payments/mono": {}, "@/lib/payments/reconciliation": {}, "@/lib/payments/transitions": {},
});

async function sync() {
  const response = await cron.GET(new Request("http://localhost/api/cron/novaposhta", {
    headers: { authorization: "Bearer isolated-cron-secret" },
  }));
  assert.equal(response.status, 200);
  return response.json();
}

async function verifyProviderNormalization() {
  const keys = ["NP_API_KEY", "NP_SENDER_REF", "NP_CONTACT_SENDER_REF", "NP_SENDER_CITY_REF", "NP_SENDER_ADDRESS_REF", "NP_SENDER_PHONE"];
  const saved = keys.map((key) => [key, process.env[key]] as const);
  let mockRequests = 0;
  try {
    for (const key of keys) process.env[key] = "isolated-not-live";
    globalThis.fetch = async (input, init) => {
      mockRequests++;
      assert.equal(input, "https://api.novaposhta.ua/v2.0/json/");
      const payload = JSON.parse(String(init?.body));
      assert.equal(payload.apiKey, "isolated-not-live");
      assert.equal(payload.modelName, "TrackingDocument");
      assert.equal(payload.calledMethod, "getStatusDocuments", "Shipment creation is never allowed.");
      assert.deepEqual(payload.methodProperties.Documents.map((item: { DocumentNumber: string }) => item.DocumentNumber), numbers);
      return Response.json({ success: true, data: [
        { Number: "00000000000000", StatusCode: "9", Status: "Отримано", DateScan: "02.01.2026 12:34:56", RedeliveryStatus: "paid", RedeliveryStatusCode: "unmapped-code", RedeliverySum: "199,00" },
        { Number: numbers[1], StatusCode: "unmapped-code", Status: "not delivered", DateScan: "02.01.2026", RedeliveryStatus: "not paid" },
        { Number: numbers[2], ActualDeliveryDate: "03.01.2026", Redelivery: "1" },
        { Number: numbers[3], RedeliveryNum: "isolated-redelivery" },
        { Number: numbers[4], RedeliveryPaymentCardDescription: "paid" },
        { StatusCode: "9" }, { Number: numbers[5], StatusCode: "9" }, { Number: numbers[5], StatusCode: "8" },
      ] });
    };
    const provider = sourceModule<typeof import("../src/lib/novaposhta")>("src/lib/novaposhta.ts", { "@/lib/payments/payment-method": methods });
    const numbers = Array.from({ length: 6 }, (_, index) => String(index).padStart(14, "0"));
    const result = await provider.getNovaPoshtaDocumentStatuses(numbers);
    assert.ok(result.success);
    assert.equal(result.statuses.length, 5, "Missing and duplicate TTNs are not associated by position.");
    const [delivered, negative, redelivery, redeliveryNumber, cardDescription] = result.statuses;
    assert.equal(delivered.statusCode, "9");
    assert.equal(delivered.status, "Отримано");
    assert.equal(delivered.deliveredAt?.getTime(), new Date(2026, 0, 2, 12, 34, 56).getTime());
    assert.equal(delivered.codStatus, "paid");
    assert.equal(delivered.codStatusCode, "unmapped-code");
    assert.equal(delivered.codAmount, 199);
    assert.equal(delivered.reportedRedeliveryAmount, 199);
    assert.equal(negative.deliveredAt, null, "DateScan implies delivery only for existing code 9.");
    assert.equal(negative.codStatus, "not paid");
    assert.equal(redelivery.deliveredAt?.getTime(), new Date(2026, 0, 3).getTime());
    assert.equal(redelivery.codStatus, "Очікується післяплата");
    assert.equal(redeliveryNumber.codStatus, "Очікується післяплата");
    assert.equal(cardDescription.codStatus, "paid");
    assert.equal(cardDescription.codStatusReliable, false, "Card description is diagnostic only");
    for (const [status, expected] of [[delivered, "COMPLETED"], [negative, "SHIPPED"], [redelivery, "SHIPPED"], [redeliveryNumber, "SHIPPED"], [cardDescription, "SHIPPED"]] as const) {
      order = fixture(); providerStatus = status;
      // Missing Number fallback is empty for extra synthetic response rows.
      providerStatus = { ...providerStatus, ttn: order.novaPoshtaTtn! };
      await sync();
      assert.equal(order.status, expected);
    }
    assert.equal(mockRequests, 1);
    console.log("PASS provider normalization: code 9/DateScan; ActualDeliveryDate; raw COD code/amount; pending redelivery flags; diagnostic-only card description (mock fetch only).");
  } finally {
    globalThis.fetch = blocked;
    for (const [key, value] of saved) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  }
}

async function verify() {
  assert.equal((await cron.GET(new Request("http://localhost/api/cron/novaposhta"))).status, 401);
  const failures: string[] = [];
  // Text samples exercise legacy semantics; they are not claims about live NP payloads.
  const cases: Array<[string, Partial<NovaPoshtaDocumentStatus>, Order["status"], Partial<Order>?]> = [
    ["paid", { codStatus: "paid" }, "PAID"],
    ["unpaid", { codStatus: "unpaid" }, "SHIPPED"],
    ["not paid", { codStatus: "not paid" }, "SHIPPED"],
    ["delivered", { status: "delivered" }, "DELIVERED"],
    ["not delivered", { status: "not delivered" }, "SHIPPED"],
    ["normalized payment", { codStatus: " \tPAID\n" }, "PAID"],
    ["normalized delivery", { status: " \tDELIVERED\n" }, "DELIVERED"],
    ["normalized negative", { codStatus: " NOT\t PAID ", status: " NOT\nDELIVERED " }, "SHIPPED"],
    ["unknown text", { codStatus: "unrecognized payment", status: "unrecognized delivery" }, "SHIPPED"],
    ["empty", {}, "SHIPPED"],
    ["existing delivery code 9", { statusCode: "9" }, "DELIVERED"],
    ["canonical delivery code takes precedence", { statusCode: "9", status: "not delivered" }, "DELIVERED"],
    ["normalized delivery code", { statusCode: " 9 " }, "DELIVERED"],
    ["unknown delivery code", { statusCode: "unmapped-code" }, "SHIPPED"],
    ["no guessed COD numeric mapping", { codStatusCode: "9" }, "SHIPPED"],
    ["COD text-code fallback", { codStatusCode: " PAID " }, "PAID"],
    ["negative COD text outranks text-code fallback", { codStatus: "not paid", codStatusCode: "paid" }, "SHIPPED"],
    ["unknown COD text outranks text-code fallback", { codStatus: "unknown", codStatusCode: "paid" }, "SHIPPED"],
    ["both positives", { statusCode: "9", codStatus: "paid" }, "COMPLETED"],
    ["negative payment, positive delivery", { statusCode: "9", codStatus: "unpaid" }, "DELIVERED"],
    ["positive payment, negative delivery", { status: "not delivered", codStatus: "paid" }, "PAID"],
    ["negative statuses preserve existing payment", { codStatus: "not paid", status: "not delivered" }, "PAID", { status: "PAID", paidAt: new Date("2026-01-01T00:00:00Z") }],
    ["provider delivery timestamp remains authoritative", { deliveredAt: new Date("2026-01-02T00:00:00Z") }, "DELIVERED"],
    ["stored delivery plus payment", { codStatus: "paid" }, "COMPLETED", { status: "DELIVERED", novaPoshtaDeliveredAt: new Date("2026-01-02T00:00:00Z") }],
    ["stored payment plus delivery", { statusCode: "9" }, "COMPLETED", { status: "PAID", paidAt: new Date("2026-01-01T00:00:00Z") }],
    ["cancelled remains final", { statusCode: "9" }, "CANCELLED", { status: "CANCELLED" }],
    ["completed remains final", {}, "COMPLETED", { status: "COMPLETED", paidAt: new Date("2026-01-01T00:00:00Z") }],
  ];
  for (const text of ["received", "оплачено", "отримано", "получено", "перераховано", "зараховано"]) {
    cases.push([`legacy payment ${text}`, { codStatus: text }, "PAID"]);
  }
  for (const text of ["received", "отримано", "доставлено", "получено"]) {
    cases.push([`legacy delivery ${text}`, { status: text }, "DELIVERED"]);
  }
  for (const text of ["not received", "не оплачено", "неоплачено", "не отримано", "неотримано", "не получено", "неполучено", "не перераховано", "незараховано", "payment will be paid", "paid pending confirmation"]) {
    cases.push([`negative/unknown payment ${text}`, { codStatus: text }, "SHIPPED"]);
    cases.push([`negative/unknown COD text-code ${text}`, { codStatusCode: text }, "SHIPPED"]);
  }
  for (const text of ["undelivered", "not received", "не отримано", "неотримано", "не доставлено", "недоставлено", "не получено", "неполучено", "will be delivered", "delivered pending confirmation"]) {
    cases.push([`negative/unknown delivery ${text}`, { status: text }, "SHIPPED"]);
  }
  // Retain all 69 positive/negative classification expectations, but assert their
  // financial/delivery facts separately from the now-independent operational state.
  for (const [name, status, classification, initial] of cases) {
    order = { ...fixture(), ...initial }; providerStatus = { ...statusFixture(), ...status };
    const originalStatus = order.status;
    const expected = classification === "COMPLETED" ? "COMPLETED" : originalStatus;
    const expectedNotificationCount = originalStatus === expected ? 0 : 1;
    telegramMessages = 0; writes = 0;
    const result = await sync();
    try {
      assert.equal(order.status, expected);
      assert.equal(Boolean(order.paidAt), classification === "PAID" || classification === "COMPLETED");
      if (classification === "DELIVERED") assert.equal(statuses.normalizeDeliveryStage(order), "DELIVERED");
      if (classification === "PAID") assert.equal(statuses.normalizePaymentStage(order), "PAID");
      assert.equal(result.orderStatusChanged, expectedNotificationCount);
      assert.equal(writes, originalStatus === "CANCELLED" ? 0 : 1);
      assert.equal(order.novaPoshtaStatus, originalStatus === "CANCELLED" || initial?.novaPoshtaDeliveredAt ? null : providerStatus.status || null);
      assert.equal(order.novaPoshtaStatusCode, originalStatus === "CANCELLED" ? null : providerStatus.statusCode || null);
      assert.equal(order.novaPoshtaCodStatus, initial?.paidAt ? null : status.codStatus || null);
      assert.equal(order.novaPoshtaCodStatusCode, initial?.paidAt ? null : status.codStatusCode || null);
      assert.equal(order.novaPoshtaDeliveredAt, providerStatus.deliveredAt ?? initial?.novaPoshtaDeliveredAt ?? null);
      const paidAt = order.paidAt;
      const firstNotifications = telegramMessages;
      const repeated = await sync();
      assert.equal(order.status, expected);
      assert.equal(order.paidAt, paidAt, "Repeated sync preserves the payment timestamp.");
      assert.equal(repeated.orderStatusChanged, 0);
      assert.equal(telegramMessages, firstNotifications, "No duplicate semantic notification.");
      console.log(`PASS ${name} => ${expected}; repeated sync stable`);
    } catch (error) {
      failures.push(name);
      console.error(`FAIL ${name}: expected ${expected}, actual ${order.status}, paidAt=${Boolean(order.paidAt)}, mocked Telegram=${telegramMessages}`, error instanceof Error ? error.message : error);
    }
  }
  assert.deepEqual(failures, [], "Classification regression failures");
  order = { ...fixture(), novaPoshtaDeliveredAt: new Date("2026-01-02T00:00:00Z"), novaPoshtaStatusCode: "9" };
  providerStatus = { ...statusFixture(), statusCode: "8" };
  await sync();
  assert.equal(order.novaPoshtaStatusCode, "9", "Older non-delivery status cannot erase confirmed delivery.");
  await verifyProviderNormalization();

  order = fixture();
  const beforeUnauthorized = lookups;
  administrator = false;
  await assert.rejects(adminReconciliation.refreshAdminShipment(order.id), /Unauthorized/);
  administrator = true;
  assert.equal(await adminReconciliation.refreshAdminShipment(order.novaPoshtaTtn!), "ineligible");
  assert.equal(lookups, beforeUnauthorized);
  providerAvailable = false;
  assert.equal(await adminReconciliation.refreshAdminShipment(order.id), "unavailable");
  providerAvailable = true;
  providerStatus = { ...statusFixture(), ttn: "99999999999999", statusCode: "9" };
  assert.equal(await adminReconciliation.refreshAdminShipment(order.id), "inconsistent");
  assert.equal(order.paidAt, null);
  providerStatus = { ...statusFixture(), status: "delivered", statusCode: "9", codStatus: "paid", reportedRedeliveryAmount: null };
  assert.equal(await adminReconciliation.refreshAdminShipment(order.id), "review");
  assert.equal(statuses.normalizeDeliveryStage(order), "DELIVERED");
  assert.equal(order.paidAt, null);
  providerStatus = { ...providerStatus, reportedRedeliveryAmount: 198 };
  assert.equal(await adminReconciliation.refreshAdminShipment(order.id), "review");
  assert.equal(order.paidAt, null);
  providerStatus = { ...providerStatus, reportedRedeliveryAmount: 199 };
  let releaseLookup!: () => void;
  const delayed = new Promise<void>(resolve => { releaseLookup = resolve; });
  delayTracking = () => { delayTracking = undefined; return delayed; };
  const pendingLookup = adminReconciliation.refreshAdminShipment(order.id);
  await new Promise<void>(resolve => setImmediate(resolve));
  const beforeCollectionEvents = telegramMessages;
  assert.equal(await adminReconciliation.refreshAdminShipment(order.id), "updated");
  releaseLookup();
  assert.equal(await pendingLookup, "review");
  const collectedAt = order.paidAt;
  assert.ok(collectedAt);
  assert.equal(order.status, "COMPLETED");
  assert.equal(telegramMessages, beforeCollectionEvents + 2, "Only the committed completion and COD transition notify");
  assert.equal(await adminReconciliation.refreshAdminShipment(order.id), "current");
  assert.equal(order.paidAt, collectedAt);
  providerStatus = { ...providerStatus, status: "returned to sender", statusCode: "" };
  assert.equal(await adminReconciliation.refreshAdminShipment(order.id), "review");
  assert.equal(statuses.normalizeDeliveryStage(order), "RETURNED");
  assert.equal(order.paidAt, collectedAt);
  providerStatus = { ...providerStatus, status: "delivered", statusCode: "9" };
  assert.equal(await adminReconciliation.refreshAdminShipment(order.id), "review");
  assert.equal(statuses.normalizeDeliveryStage(order), "RETURNED");
  order = fixture();
  providerStatus = { ...providerStatus, status: "Видалено", statusCode: "" };
  assert.equal(await adminReconciliation.refreshAdminShipment(order.id), "review");
  assert.equal(order.paidAt, null);
  assert.equal(order.status, "SHIPPED");
  order = { ...order, status: "CANCELLED" };
  const beforeCancelled = lookups;
  assert.equal(await adminReconciliation.refreshAdminShipment(order.id), "ineligible");
  assert.equal(lookups, beforeCancelled);
  console.log("PASS FQA-COD-01: authorized stored-waybill refresh, ambiguous/mismatched COD, exact collection, concurrency, repeats, and returned/cancelled protection.");
  assert.equal(externalCalls, 0);
  console.log(`PASS ${cases.length} Nova Poshta cases. Zero real DB/provider/email/Telegram calls.`);
}

verify().catch((error) => { console.error(error); process.exitCode = 1; }).finally(() => { globalThis.fetch = originalFetch; });
