import assert from "node:assert/strict";
import { createNovaPoshtaWaybill } from "../src/lib/novaposhta";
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
    } });
  } finally {
    globalThis.fetch = original;
  }
}
testProvider().then(() => console.log("PASS NP-02E four payload combinations, disabled origin routes and locker COD gates, measured packaging, and response sanitization."))
  .catch(error => { console.error(error); process.exitCode = 1; });
