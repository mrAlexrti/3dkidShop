import { z } from "zod";
import type { Order } from "@prisma/client";
import { lookupNovaPoshtaWaybill } from "@/lib/novaposhta";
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
}).safeParse;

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
  const { row } = found;
  const phone = row.RecipientsPhone ?? row.RecipientPhone;
  const name = row.RecipientContactName ?? row.RecipientContactPerson ?? row.RecipientName;
  const shipmentDate = row.EWDateCreated;
  const state = row.StateName;
  const barcodeMatch = row.InfoRegClientBarcodes === expected.barcode ||
    (evidence?.observedTtn === ttn && evidence.observedRef === found.ref);

  if (
    (expected.barcode && !barcodeMatch) || row.Description !== expected.description ||
    row.Sender !== expected.sender || row.CitySender !== expected.senderCity || row.SenderAddress !== expected.senderAddress ||
    row.CityRecipient !== order.novaPoshtaCityRef || row.RecipientAddress !== order.novaPoshtaBranchRef ||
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
