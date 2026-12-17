import assert from "node:assert/strict";
import type { Order } from "@prisma/client";
import { randomUUID } from "node:crypto";
import { NextResponse } from "next/server";
import * as acceptance from "../src/lib/payments/acceptance";
import * as shipment from "../src/lib/np-shipment";
import { sourceModule } from "./source-module";
import { createNovaPoshtaWaybill } from "../src/lib/novaposhta";
import { verifyExistingWaybill } from "../src/lib/np-waybill-reconciliation";
import { prepareNovaPoshtaWaybill, type NovaPoshtaOrderInput } from "../src/lib/np-waybill-request";

const branchRef = "2bb8cee8-e1c2-11e3-8c4a-0050568002cf";
const lockerRef = "14e60d67-9082-11ef-98f8-d4f5ef0df2b9";
const cityRef = "db5c88f0-391c-11dd-90d9-001a92567626";
const mockKey = "LOCAL_NP02_MOCK_ONLY";
Object.assign(process.env, {
  NP_API_KEY: mockKey, NP_SENDER_REF: branchRef, NP_CONTACT_SENDER_REF: branchRef,
  NP_SENDER_CITY_REF: cityRef, NP_SENDER_ADDRESS_REF: branchRef, NP_SENDER_PHONE: "0500000001",
  NP_PAYER_TYPE: "Recipient", NP_PAYMENT_METHOD: "Cash", NP_DEFAULT_WEIGHT: "0.5",
  NP_DEFAULT_CARGO_TYPE: "Parcel", NP_DEFAULT_SERVICE_TYPE: "WarehouseWarehouse", NP_DEFAULT_SEATS_AMOUNT: "1",
  NP_LOCKER_PAYMENT_METHOD: "NonCash", NP_LOCKER_PAYER_TYPE: "Sender", NP_LOCKER_COD_MODE: "payment-control", NP_LOCKER_COD_VERIFIED: "1",
  NP_LOCKER_TO_BRANCH_PROFILE: "", NP_LOCKER_TO_LOCKER_PROFILE: "",
});
const base = {
  number: "0004", customerName: "Synthetic Buyer", customerPhone: "380500000002", paymentMethod: "Картка онлайн",
  paymentProvider: "mono", paymentStatus: "PAID", paidAt: new Date(0), total: "275.00",
  deliveryMethod: "np_parcel_locker", novaPoshtaCity: "Дніпро", novaPoshtaCityRef: cityRef, novaPoshtaBranchRef: lockerRef,
};
const packaging = { weight: 0.5, width: 10, length: 12, height: 8 };
const prepare = (order = base, pack: unknown = packaging) =>
  prepareNovaPoshtaWaybill(order, pack, "11111111-1111-4111-8111-111111111111", new Date("2026-12-13T23:00:00Z"));
const branch = prepare({ ...base, deliveryMethod: "np_warehouse", novaPoshtaBranchRef: branchRef });
const prepaid = prepare();
const codInput = { ...base, paymentMethod: "Накладений платіж", paymentProvider: "", paymentStatus: "", paidAt: new Date(0) };
const paymentControl = prepareNovaPoshtaWaybill({ ...codInput, paidAt: null }, packaging,
  "11111111-1111-4111-8111-111111111111", new Date("2026-12-13T23:00:00Z"));
assert.ok(branch.success && prepaid.success && paymentControl.success);
assert.equal(branch.request.properties.OptionsSeat, undefined);
assert.equal(branch.request.properties.RecipientAddress, branchRef);
assert.equal(branch.request.properties.PaymentMethod, "Cash");
assert.equal(prepaid.request.properties.ServiceType, "WarehouseWarehouse");
assert.equal(prepaid.request.properties.RecipientWarehouseRef, lockerRef);
assert.equal(prepaid.request.properties.RecipientContactName, base.customerName);
assert.equal(prepaid.request.properties.RecipientAddressName, undefined);
assert.equal(prepaid.request.properties.PaymentMethod, "NonCash");
assert.equal(prepaid.request.properties.PayerType, "Sender");
assert.deepEqual(prepaid.request.measurements, packaging);
assert.equal(prepaid.request.properties.DateTime, "14.12.2026");
assert.equal(prepaid.request.properties.AfterpaymentOnGoodsCost, undefined);
assert.equal(prepaid.request.properties.BackwardDeliveryData, undefined);
assert.equal(paymentControl.request.properties.AfterpaymentOnGoodsCost, "275.00");
assert.equal(paymentControl.request.properties.BackwardDeliveryData, undefined);
assert.equal(prepare({ ...base, total: "6000.01" }).success, false);
for (const pack of [null, {}, { ...packaging, width: 41 }, { ...packaging, height: 0 }, { ...packaging, weight: "1" }]) {
  assert.equal(prepare(base, pack).success, false);
}

const origin = { method: "np_parcel_locker" as const, city: "Sender city", cityRef,
  point: "Sender locker", pointRef: "00000000-0000-4000-8000-000000000047" };
const lockerOrigin = (order: NovaPoshtaOrderInput = base, pack: unknown = packaging) =>
  prepareNovaPoshtaWaybill(order, pack, "11111111-1111-4111-8111-111111111111", new Date(), origin);
const branchDestination = { ...base, deliveryMethod: "np_warehouse", novaPoshtaBranchRef: branchRef };
assert.deepEqual(lockerOrigin(branchDestination), { success: false, error: "NP_LOCKER_ORIGIN_UNVERIFIED" });
assert.equal(lockerOrigin().success, false);
process.env.NP_LOCKER_TO_BRANCH_PROFILE = "warehouse-inline-v2";
assert.equal(lockerOrigin().success, false);
assert.deepEqual(lockerOrigin(branchDestination, null), { success: false, error: "NP_PACKAGING_REQUIRED" });
const lockerToBranch = lockerOrigin(branchDestination);
assert.ok(lockerToBranch.success);
assert.equal(lockerToBranch.request.properties.RecipientWarehouseRef, branchRef);
process.env.NP_LOCKER_TO_LOCKER_PROFILE = "warehouse-inline-v2";
const lockerToLocker = lockerOrigin();
assert.ok(lockerToLocker.success);
assert.equal(lockerToLocker.request.properties.RecipientWarehouseRef, lockerRef);
for (const { request } of [lockerToBranch, lockerToLocker]) {
  assert.equal(request.properties.SenderAddress, origin.pointRef);
  assert.equal(request.association.senderAddress, origin.pointRef);
  assert.equal(request.properties.ServiceType, "WarehouseWarehouse");
  assert.deepEqual(request.properties.OptionsSeat, [{ weight: "0.5", volumetricLength: "12", volumetricWidth: "10", volumetricHeight: "8" }]);
  assert.equal(request.properties.BackwardDeliveryData, undefined);
  assert.equal(request.properties.AfterpaymentOnGoodsCost, undefined);
}
process.env.NP_LOCKER_COD_VERIFIED = "";
assert.deepEqual(lockerOrigin({ ...codInput, paidAt: null }),
  { success: false, error: "NP_LOCKER_COD_CONFIGURATION_REQUIRED" });

async function testProvider() {
  const original = globalThis.fetch;
  try {
    globalThis.fetch = async (input, init) => {
      assert.equal(input, "https://api.novaposhta.ua/v2.0/json/");
      assert.equal(JSON.parse(String(init?.body)).apiKey, mockKey);
      return Response.json({
        success: false, data: [], errorCodes: ["20000200226", "380500000002", mockKey],
        errors: ["OptionsSeat is empty", base.customerName + " " + base.customerPhone + " " + mockKey],
      });
    };
    if (!prepaid.success) throw new Error("Fixture preflight failed");
    const response = await createNovaPoshtaWaybill(prepaid.request);
    assert.deepEqual(response, { success: false, diagnostic: {
      classification: "providerFailure", httpStatus: 200, providerSuccess: false,
      errorCodes: ["20000200226"], warningCodes: [], errors: ["optionsSeat", "redacted"], warnings: [],
      resultData: "empty", documentIdentifiersReturned: false,
    } });
    const auth = { success: false, data: [], errors: ["API key is invalid"] };
    for (const [body, classification] of [
      [auth, "authenticationRejected"],
      [{ ...auth, errors: ["API key expired"], errorCodes: ["20000201204"] }, "authenticationRejected"],
      [{ ...auth, data: undefined }, "providerFailure"],
      [{ ...auth, data: {} }, "providerFailure"],
      [{ ...auth, errorCodes: ["20000203327"] }, "providerFailure"],
      [{ ...auth, warnings: ["Unknown warning"] }, "providerFailure"],
      [{ ...auth, info: { IntDocNumber: "59000000000000" } }, "providerFailure"],
      [{ ...auth, data: [{ Ref: "returned-reference" }] }, "providerFailure"],
      [{ success: false, data: [], errorCodes: ["20000203327", "20000200165"] }, "providerFailure"],
      [null, "invalidResponse"],
    ] as const) {
      globalThis.fetch = async () => Response.json(body);
      const attempt = await createNovaPoshtaWaybill(prepaid.request);
      assert.ok(!attempt.success);
      assert.equal(attempt.diagnostic.classification, classification);
    }
  } finally {
    globalThis.fetch = original;
  }
}
async function testBillingPreflight() {
  const previous = { payer: process.env.NP_LOCKER_PAYER_TYPE, payment: process.env.NP_LOCKER_PAYMENT_METHOD };
  const order = { ...base, recipientRevision: 1, checkoutAcceptance: "ACCEPTED", status: "PROCESSING" };
  const sideEffect = () => { throw new Error("Preflight must not claim the order or call the carrier"); };
  try {
    process.env.NP_LOCKER_PAYER_TYPE = "Recipient";
    process.env.NP_LOCKER_PAYMENT_METHOD = "NonCash";
    const route = sourceModule<typeof import("../src/app/api/admin/orders/[id]/create-ttn/route")>(
      "src/app/api/admin/orders/[id]/create-ttn/route.ts", {
        "next/server": { NextResponse }, "node:crypto": { randomUUID },
        "@/lib/payments/acceptance": acceptance, "@/lib/np-shipment": shipment,
        "@/lib/prisma": { prisma: { order: { findUnique: async () => order }, $transaction: sideEffect } },
        "@/lib/np-waybill-admin": { shipmentAdministrator: async () => "fixture-admin" },
        "@/lib/np-origin-settings": { resolveShipmentOrigin: async () => ({ method: "np_warehouse", cityRef, pointRef: branchRef }) },
        "@/lib/np-waybill-request": { prepareNovaPoshtaWaybill },
        "@/lib/novaposhta": { createNovaPoshtaWaybill: sideEffect },
      });
    const response = await route.POST(new Request("http://localhost/create-ttn", {
      method: "POST", body: JSON.stringify({ revision: 1, packaging }),
    }), { params: Promise.resolve({ id: "fixture-order" }) });
    assert.equal(response.status, 400);
    assert.deepEqual(await response.json(), { success: false, error: "NP_INCOMPATIBLE_DELIVERY_BILLING" });
    process.env.NP_LOCKER_PAYMENT_METHOD = "Cash";
    const valid = prepare();
    assert.ok(valid.success);
    assert.equal(valid.request.properties.PayerType, "Recipient");
    assert.equal(valid.request.properties.PaymentMethod, "Cash");
    assert.equal(valid.request.properties.RecipientWarehouseRef, lockerRef);
    assert.equal(valid.request.properties.BackwardDeliveryData, undefined);
    assert.equal(valid.request.properties.AfterpaymentOnGoodsCost, undefined);
  } finally {
    process.env.NP_LOCKER_PAYER_TYPE = previous.payer;
    process.env.NP_LOCKER_PAYMENT_METHOD = previous.payment;
  }
}

async function testReconciliation() {
  const ttn = "59000000000000";
  const ref = "4a92b200-ec48-461d-8462-5fd9cb035783";
  const otherRef = "2eb90139-2ac5-43bd-8464-6937cd07ac32";
  const order = {
    ...base, createdAt: new Date("2026-01-01T08:00:00Z"), novaPoshtaAttemptStartedAt: null,
    novaPoshtaAttemptId: null, novaPoshtaAttemptDetails: null,
  } as unknown as Order;
  const legacy = {
    IntDocNumber: ttn, Ref: ref, Description: `3D printed goods ${order.number}`,
    Sender: branchRef, CitySender: cityRef, SenderAddress: branchRef,
    CityRecipient: cityRef, RecipientAddress: lockerRef,
    RecipientContactName: base.customerName, RecipientsPhone: base.customerPhone,
    PayerType: "Recipient", PaymentMethod: "Cash", Cost: "275.00", Redelivery: "0",
    AfterpaymentOnGoodsCost: "0", EWDateCreated: "01.01.2026 12:00:00", StateName: "Created",
  };
  const explicit = {
    ...legacy, Sender: "Synthetic account", CitySender: "Sender city", SenderAddress: "Branch 2",
    CityRecipient: "Recipient city", RecipientAddress: "Locker 47081",
    SenderRef: branchRef.toUpperCase(), CitySenderRef: cityRef, SenderAddressRef: branchRef,
    CityRecipientRef: cityRef, RecipientAddressRef: lockerRef,
  };
  let list: Record<string, unknown> = { IntDocNumber: ttn, Ref: ref };
  let detail: Record<string, unknown> = explicit;
  const original = globalThis.fetch;
  try {
    process.env.NP_DESCRIPTION = "3D printed goods";
    process.env.NP_LEGACY_SENDER_PROFILE_CONFIRMED = "1";
    globalThis.fetch = async (input, init) => {
      assert.equal(input, "https://api.novaposhta.ua/v2.0/json/");
      const body = JSON.parse(String(init?.body));
      assert.equal(body.apiKey, mockKey);
      assert.equal(body.modelName, "InternetDocument");
      assert.ok(["getDocumentList", "getDocument"].includes(body.calledMethod));
      return Response.json({ success: true, data: [body.calledMethod === "getDocumentList" ? list : detail] });
    };
    const check = (target = order) => verifyExistingWaybill(target, ttn, "2026-01-01", 1);
    const verified = { kind: "verified", ttn, ref };
    assert.deepEqual(await check(), verified, "display values and explicit references");
    detail = legacy;
    assert.deepEqual(await check(), verified, "legacy UUID-only fields");
    for (const field of ["SenderRef", "CitySenderRef", "SenderAddressRef", "CityRecipientRef", "RecipientAddressRef"]) {
      detail = { ...explicit, [field]: otherRef };
      assert.equal((await check()).kind, "unverified", `mismatched ${field}`);
      detail = { ...explicit };
      delete detail[field];
      assert.equal((await check()).kind, "unverified", `missing ${field}`);
    }
    detail = { ...explicit, RecipientAddressRef: lockerRef, RecipientWarehouseRef: lockerRef };
    assert.deepEqual(await check(), verified, "consistent warehouse aliases");
    detail = { ...explicit, RecipientAddressRef: undefined, RecipientWarehouseRef: lockerRef };
    assert.deepEqual(await check(), verified, "warehouse reference alone");
    for (const invalid of [
      { ...explicit, Sender: branchRef, SenderRef: null },
      { ...explicit, SenderRef: "invalid-uuid" },
      { ...explicit, Sender: otherRef },
      { ...explicit, RecipientWarehouseRef: otherRef },
      { ...explicit, Ref: otherRef },
      { ...explicit, IntDocNumber: "59000000000001" },
      { ...explicit, PayerType: "Sender" },
      { ...explicit, AfterpaymentOnGoodsCost: "275" },
      { ...explicit, RecipientsPhone: "380500000003" },
      { ...explicit, StateName: "Cancelled" },
    ]) {
      detail = invalid;
      assert.equal((await check()).kind, "unverified");
    }
    detail = explicit;
    list = { ...list, SenderRef: otherRef };
    assert.equal((await check()).kind, "unverified", "list/detail reference conflict");
    list = { IntDocNumber: ttn, Ref: ref, SenderRef: branchRef };
    const attempt = {
      ...order, novaPoshtaAttemptId: "attempt-id", novaPoshtaAttemptDetails: {
        association: { description: legacy.Description, barcode: "attempt-id", sender: branchRef, senderCity: cityRef,
          senderAddress: branchRef, payer: "Recipient", payment: "Cash", declaredValue: "275.00", collection: "0.00", collectionMode: "none" },
        observedTtn: ttn, observedRef: ref.toUpperCase(),
      },
    };
    assert.deepEqual(await check(attempt), verified, "observed TTN/ref association");
    attempt.novaPoshtaAttemptDetails.observedRef = otherRef;
    detail = { ...explicit, InfoRegClientBarcodes: "attempt-id" };
    assert.equal((await check(attempt)).kind, "unverified", "barcode cannot override a conflicting observed ref");
    process.env.NP_LEGACY_SENDER_PROFILE_CONFIRMED = "";
    assert.equal((await check()).kind, "unverified", "legacy sender confirmation is still required");
  } finally {
    globalThis.fetch = original;
  }
}

testBillingPreflight().then(testProvider).then(testReconciliation)
  .then(() => console.log("PASS waybill payload, pre-claim billing validation, definitive and ambiguous response handling, and carrier reference reconciliation."))
  .catch(error => { console.error(error); process.exitCode = 1; });
