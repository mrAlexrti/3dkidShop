import { isCashOnDelivery } from "@/lib/payments/payment-method";
import { isProviderRef } from "@/lib/np-warehouse-types";
import { lockerMeasures, type ShipmentOrigin } from "@/lib/np-origin";
import { readServerEnv } from "@/lib/server-env";

export type NovaPoshtaOrderInput = {
  number: string | null;
  customerName: string;
  customerPhone: string;
  paymentMethod: string;
  paymentProvider?: string | null;
  paymentStatus?: string | null;
  paidAt?: Date | null;
  total: number | string | { toString(): string };
  deliveryMethod?: string | null;
  novaPoshtaCity?: string | null;
  novaPoshtaCityRef?: string | null;
  novaPoshtaBranch?: string | null;
  novaPoshtaBranchRef?: string | null;
};

export type WaybillRequest = {
  apiKey: string;
  properties: Record<string, unknown>;
  association: DocumentAssociation;
  origin: ShipmentOrigin;
  measurements?: { weight: number; length?: number; width?: number; height?: number };
};

export type DocumentAssociation = {
  description: string;
  barcode: string;
  sender: string;
  senderCity: string;
  senderAddress: string;
  payer: string;
  payment: string;
  declaredValue: string;
  collection: string;
  collectionMode: string;
};

export function normalizeNovaPoshtaPhone(value: string) {
  const digits = value.replace(/\D/g, "");
  if (digits.length === 9) return `380${digits}`;
  if (digits.length === 10 && digits.startsWith("0")) return `38${digits}`;
  return digits;
}

function shipmentConfig() {
  return {
    apiKey: readServerEnv("NP_API_KEY"),
    senderRef: readServerEnv("NP_SENDER_REF"),
    contactSenderRef: readServerEnv("NP_CONTACT_SENDER_REF"),
    senderCityRef: readServerEnv("NP_SENDER_CITY_REF"),
    senderAddressRef: readServerEnv("NP_SENDER_ADDRESS_REF"),
    senderPhone: readServerEnv("NP_SENDER_PHONE"),
    payerType: readServerEnv("NP_PAYER_TYPE") || "Recipient",
    paymentMethod: readServerEnv("NP_PAYMENT_METHOD") || "Cash",
    weight: readServerEnv("NP_DEFAULT_WEIGHT") || "0.5",
    serviceType: readServerEnv("NP_DEFAULT_SERVICE_TYPE") || "WarehouseWarehouse",
    cargoType: readServerEnv("NP_DEFAULT_CARGO_TYPE") || "Parcel",
    seatsAmount: readServerEnv("NP_DEFAULT_SEATS_AMOUNT") || "1",
    description: readServerEnv("NP_DESCRIPTION") || "3D printed goods",
  };
}

export function documentAssociation(order: NovaPoshtaOrderInput, config = shipmentConfig(), barcode = ""): DocumentAssociation {
  const cod = isCashOnDelivery(order.paymentMethod) && !order.paymentProvider && !order.paidAt &&
    !["PAID", "REFUNDED"].includes(order.paymentStatus ?? "");
  return {
    description: `${config.description} ${order.number ?? ""}`.trim(),
    barcode,
    sender: config.senderRef,
    senderCity: config.senderCityRef,
    senderAddress: config.senderAddressRef,
    payer: config.payerType,
    payment: config.paymentMethod,
    declaredValue: Number(order.total).toFixed(2),
    collection: cod ? Number(order.total).toFixed(2) : "0.00",
    collectionMode: cod ? "money-transfer" : "none",
  };
}

export function carrierDate(date: Date) {
  return new Intl.DateTimeFormat("uk-UA", { timeZone: "Europe/Kyiv" }).format(date);
}

export function lockerOriginEnabled(deliveryMethod: string | null | undefined) {
  const key = deliveryMethod === "np_parcel_locker" ? "NP_LOCKER_TO_LOCKER_PROFILE" : "NP_LOCKER_TO_BRANCH_PROFILE";
  return readServerEnv(key) === "warehouse-inline-v2";
}

// Legacy requests used the environment sender profile before origin selection was available.
export function legacyDocumentAssociation(order: NovaPoshtaOrderInput) {
  return readServerEnv("NP_LEGACY_SENDER_PROFILE_CONFIRMED") === "1" ? documentAssociation(order) : undefined;
}

function packageMeasurements(value: unknown) {
  if (!value || typeof value !== "object") return null;
  const { weight, length, width, height } = value as Record<string, unknown>;
  if (!lockerMeasures.every(({ name, min, max }) => {
    const measurement = (value as Record<string, unknown>)[name];
    return typeof measurement === "number" && Number.isFinite(measurement) && measurement >= min && measurement <= max;
  })) return null;
  return { weight: Number(weight), volumetricLength: Number(length), volumetricWidth: Number(width), volumetricHeight: Number(height) };
}

export function prepareNovaPoshtaWaybill(order: NovaPoshtaOrderInput, packaging: unknown, attemptId: string, startedAt: Date, selectedOrigin?: ShipmentOrigin):
  { success: true; request: WaybillRequest } | { success: false; error: string; missingFields?: string[] } {
  const config = shipmentConfig();
  const origin = selectedOrigin ?? {
    method: "np_warehouse" as const, city: "", point: "", cityRef: config.senderCityRef, pointRef: config.senderAddressRef,
  };
  const lockerOrigin = origin.method === "np_parcel_locker";
  const lockerDestination = order.deliveryMethod === "np_parcel_locker";
  if (lockerOrigin && !lockerOriginEnabled(order.deliveryMethod)) {
    return { success: false, error: "NP_LOCKER_ORIGIN_UNVERIFIED" };
  }
  const total = Number(order.total);
  const missing = {
    NP_API_KEY: !config.apiKey, NP_SENDER_REF: !config.senderRef, NP_CONTACT_SENDER_REF: !config.contactSenderRef,
    NP_SENDER_CITY_REF: !origin.cityRef, NP_SENDER_ADDRESS_REF: !origin.pointRef,
    NP_SENDER_PHONE: !config.senderPhone, customerName: !order.customerName.trim(),
    customerPhone: !/^380\d{9}$/.test(normalizeNovaPoshtaPhone(order.customerPhone)),
    novaPoshtaCityRef: !isProviderRef(order.novaPoshtaCityRef), novaPoshtaBranchRef: !isProviderRef(order.novaPoshtaBranchRef),
    total: !Number.isFinite(total) || total <= 0,
  };
  const missingFields = Object.keys(missing).filter(key => missing[key as keyof typeof missing]);
  if (missingFields.length) return { success: false, error: "NP_SHIPMENT_DETAILS_REQUIRED", missingFields };

  const association = documentAssociation(order, { ...config, senderCityRef: origin.cityRef, senderAddressRef: origin.pointRef }, attemptId);
  const cod = association.collectionMode !== "none";
  const branchWeight = Number(config.weight);
  let measurements: WaybillRequest["measurements"] = Number.isFinite(branchWeight) && branchWeight > 0 ?
    { weight: branchWeight } : undefined;
  const properties: Record<string, unknown> = {
    PayerType: config.payerType,
    PaymentMethod: config.paymentMethod,
    DateTime: new Intl.DateTimeFormat("uk-UA").format(startedAt),
    CargoType: config.cargoType,
    Weight: config.weight,
    ServiceType: origin.point ? "WarehouseWarehouse" : config.serviceType,
    SeatsAmount: config.seatsAmount,
    Description: association.description,
    InfoRegClientBarcodes: attemptId,
    Cost: association.declaredValue,
    CitySender: origin.cityRef,
    Sender: config.senderRef,
    SenderAddress: origin.pointRef,
    ContactSender: config.contactSenderRef,
    SendersPhone: normalizeNovaPoshtaPhone(config.senderPhone),
    CityRecipient: order.novaPoshtaCityRef,
    RecipientCityName: order.novaPoshtaCity,
    RecipientAddress: order.novaPoshtaBranchRef,
    RecipientAddressName: order.novaPoshtaBranch,
    RecipientType: "PrivatePerson",
    RecipientsPhone: normalizeNovaPoshtaPhone(order.customerPhone),
    RecipientName: order.customerName.trim(),
    NewAddress: "1",
    BackwardDeliveryData: cod ? [{ PayerType: "Recipient", CargoType: "Money", RedeliveryString: association.collection }] : undefined,
  };
  if (lockerOrigin || lockerDestination) {
    const seat = packageMeasurements(packaging);
    if (!seat) return { success: false, error: "NP_PACKAGING_REQUIRED" };
    const payment = readServerEnv("NP_LOCKER_PAYMENT_METHOD");
    const payer = readServerEnv("NP_LOCKER_PAYER_TYPE");
    const codMode = readServerEnv("NP_LOCKER_COD_MODE");
    if (!["Cash", "NonCash"].includes(payment) || !["Sender", "Recipient"].includes(payer)) {
      return { success: false, error: "NP_LOCKER_CONFIGURATION_REQUIRED" };
    }
    if (cod && (readServerEnv("NP_LOCKER_COD_VERIFIED") !== "1" || !["money-transfer", "payment-control"].includes(codMode))) {
      return { success: false, error: "NP_LOCKER_COD_CONFIGURATION_REQUIRED" };
    }
    if (total > 6_000) return { success: false, error: "NP_LOCKER_VALUE_LIMIT" };
    measurements = { weight: seat.weight, length: seat.volumetricLength, width: seat.volumetricWidth, height: seat.volumetricHeight };
    Object.assign(association, { payer, payment, collectionMode: cod ? codMode : "none" });
    Object.assign(properties, {
      DateTime: carrierDate(startedAt),
      ServiceType: "WarehouseWarehouse",
      PayerType: payer,
      PaymentMethod: payment,
      CargoType: "Parcel",
      Weight: String(seat.weight),
      SeatsAmount: "1",
      OptionsSeat: [Object.fromEntries(Object.entries(seat).map(([key, value]) => [key, String(value)]))],
      CityRecipient: undefined,
      RecipientCityName: undefined,
      RecipientAddress: undefined,
      RecipientAddressName: undefined,
      RecipientWarehouseRef: order.novaPoshtaBranchRef,
      RecipientContactName: order.customerName.trim(),
      BackwardDeliveryData: codMode === "payment-control" ? undefined : properties.BackwardDeliveryData,
      AfterpaymentOnGoodsCost: cod && codMode === "payment-control" ? association.collection : undefined,
    });
  }
  if (association.payer === "Recipient" && association.payment === "NonCash") {
    return { success: false, error: "NP_INCOMPATIBLE_DELIVERY_BILLING" };
  }
  return { success: true, request: { apiKey: config.apiKey, properties, association, origin, measurements } };
}
