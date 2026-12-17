import { z } from "zod";
import type { Order } from "@prisma/client";
import { lookupNovaPoshtaWaybill } from "@/lib/novaposhta";
import { canCreateShipment, NP_WAYBILL_REVIEW } from "@/lib/np-shipment";
import { isProviderRef } from "@/lib/np-warehouse-types";
import { carrierDate, legacyDocumentAssociation, normalizeNovaPoshtaPhone } from "@/lib/np-waybill-request";

const associationSchema = z.object({
  description: z.string(), barcode: z.string(), sender: z.string(), senderCity: z.string(), senderAddress: z.string(),
  payer: z.string(), payment: z.string(), declaredValue: z.string(), collection: z.string(), collectionMode: z.string(),
});

export const storedAttempt = z.object({
  origin: z.object({
    method: z.enum(["np_warehouse", "np_parcel_locker"]),
    city: z.string(), cityRef: z.string(), point: z.string(), pointRef: z.string(),
  }).optional(),
  association: associationSchema.optional(), observedTtn: z.string().regex(/^\d{14}$/).optional(), observedRef: z.string().optional(),
  diagnostic: z.object({ documentIdentifiersReturned: z.boolean().optional() }).optional(),
}).safeParse;

const manualTrackedAttempt = z.object({
  observedTtn: z.never().optional(),
  observedRef: z.never().optional(),
  response: z.never().optional(),
  diagnostic: z.object({
    classification: z.enum(["timeout", "connection", "invalidResponse", "incompleteSuccess", "providerFailure", "persistence", "interrupted"]),
    httpStatus: z.number().int().min(100).max(599).optional(),
    providerSuccess: z.boolean().optional(),
    resultData: z.enum(["missing", "empty", "nonEmpty", "invalid"]).optional(),
    documentIdentifiersReturned: z.literal(false).optional(),
    errorCodes: z.array(z.string().regex(/^[23]\d{10}$/)).optional(),
    warningCodes: z.array(z.string().regex(/^[23]\d{10}$/)).optional(),
    errors: z.array(z.string()).optional(),
    warnings: z.array(z.string()).optional(),
  }),
});

export function manualRecoveryEvidence(order: Order) {
  if (order.novaPoshtaError !== NP_WAYBILL_REVIEW || !canCreateShipment(order)) return null;
  const { novaPoshtaAttemptId: id, novaPoshtaAttemptStartedAt: started, novaPoshtaAttemptFinishedAt: finished,
    novaPoshtaAttemptDetails: details } = order;
  if (!id) return !started && !finished && details === null ? { kind: "legacy" as const } : null;
  if (!started || !finished || finished < started) return null;
  const parsed = manualTrackedAttempt.safeParse(details);
  if (!parsed.success) return null;
  return { kind: "tracked" as const, attemptDiagnostic: parsed.data.diagnostic };
}

function normalizedName(value: string) {
  return value.normalize("NFC").toLowerCase().replace(/[’ʼ]/g, "'").trim().split(/\s+/).sort().join(" ");
}

function money(value: unknown) {
  if (typeof value !== "string" && typeof value !== "number") return null;
  const text = String(value).trim();
  return /^\d+(?:[.,]\d{1,2})?$/.test(text) ? Number(text.replace(",", ".")).toFixed(2) : null;
}

function matchesCollection(row: Record<string, unknown>, expected: z.infer<typeof associationSchema>) {
  const control = money(row.AfterpaymentOnGoodsCost);
  const transfer = [0, "0", false].includes(row.Redelivery as string) ? "0.00" : money(row.RedeliverySum);
  if (expected.collectionMode === "payment-control") return control === expected.collection && transfer === "0.00";
  if (expected.collectionMode === "money-transfer") return transfer === expected.collection && control === "0.00";
  return transfer === "0.00" && control === "0.00";
}

function parseCarrierDay(value: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const date = new Date(value + "T12:00:00Z");
  return Number.isFinite(date.getTime()) && date.toISOString().startsWith(value) ? date : null;
}

function matchesCarrierReference(
  rows: Record<string, unknown>[], expected: string, legacyField: string, ...referenceFields: string[]
) {
  if (!isProviderRef(expected)) return false;
  const expectedRef = expected.toLowerCase();
  let matched = false;
  for (const row of rows) {
    // The original field may now contain display text. A UUID there is still evidence.
    const candidates = referenceFields.filter(field => Object.hasOwn(row, field)).map(field => row[field]);
    const legacy = row[legacyField];
    if (isProviderRef(legacy)) candidates.push(legacy);
    for (const ref of candidates) {
      if (!isProviderRef(ref) || ref.toLowerCase() !== expectedRef) return false;
      matched = true;
    }
  }
  return matched;
}

export async function verifyExistingWaybill(order: Order, ttn: string, day: string, page: number) {
  const date = parseCarrierDay(day);
  const earliest = order.novaPoshtaAttemptStartedAt ?? order.createdAt;
  if (!date || day < carrierIsoDay(earliest) || day > carrierIsoDay(new Date())) {
    return { kind: "unverified" as const };
  }
  const attempt = storedAttempt(order.novaPoshtaAttemptDetails);
  const evidence = attempt.success ? attempt.data : undefined;
  const expected = order.novaPoshtaAttemptId ? evidence?.association : legacyDocumentAssociation(order);
  if (!expected || !order.number || !expected.sender || !expected.senderCity || !expected.senderAddress ||
      !order.novaPoshtaCityRef || !order.novaPoshtaBranchRef ||
      (evidence?.observedTtn && evidence.observedTtn !== ttn)) return { kind: "unverified" as const };

  const found = await lookupNovaPoshtaWaybill(ttn, date, page);
  if (found.kind !== "found") return found;
  const { row, referenceRows } = found;
  if (evidence?.observedRef && evidence.observedRef.toLowerCase() !== found.ref) {
    return { kind: "unverified" as const };
  }
  const phone = row.RecipientsPhone ?? row.RecipientPhone;
  const name = row.RecipientContactName ?? row.RecipientContactPerson ?? row.RecipientName;
  const shipmentDate = row.EWDateCreated;
  const state = row.StateName;
  const barcodeMatch = row.InfoRegClientBarcodes === expected.barcode ||
    (evidence?.observedTtn === ttn && evidence.observedRef?.toLowerCase() === found.ref);

  if (
    (expected.barcode && !barcodeMatch) || row.Description !== expected.description ||
    !matchesCarrierReference(referenceRows, expected.sender, "Sender", "SenderRef") ||
    !matchesCarrierReference(referenceRows, expected.senderCity, "CitySender", "CitySenderRef") ||
    !matchesCarrierReference(referenceRows, expected.senderAddress, "SenderAddress", "SenderAddressRef") ||
    !matchesCarrierReference(referenceRows, order.novaPoshtaCityRef, "CityRecipient", "CityRecipientRef") ||
    !matchesCarrierReference(referenceRows, order.novaPoshtaBranchRef, "RecipientAddress", "RecipientAddressRef", "RecipientWarehouseRef") ||
    typeof phone !== "string" || !/^380\d{9}$/.test(normalizeNovaPoshtaPhone(phone)) ||
    normalizeNovaPoshtaPhone(phone) !== normalizeNovaPoshtaPhone(order.customerPhone) ||
    typeof name !== "string" || !name.trim() || normalizedName(name) !== normalizedName(order.customerName) ||
    row.PayerType !== expected.payer || row.PaymentMethod !== expected.payment ||
    money(row.Cost) !== expected.declaredValue || !matchesCollection(row, expected) ||
    typeof shipmentDate !== "string" || ![day, carrierDate(date)].includes(shipmentDate.split(/[ T]/)[0]) ||
    typeof state !== "string" || !state.trim() || /видален|скасован|анульован|deleted|cancelled|canceled/i.test(state)
  ) return { kind: "unverified" as const };

  return { kind: "verified" as const, ttn, ref: found.ref };
}

function carrierIsoDay(value: Date) {
  return carrierDate(value).split(".").reverse().join("-");
}
