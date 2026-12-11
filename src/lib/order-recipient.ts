import type { Order, Prisma } from "@prisma/client";
import { NP_WAYBILL_REVIEW } from "@/lib/np-shipment";
import { isOperationalOrder } from "@/lib/payments/acceptance";

export const editableRecipientWhere = {
  status: { notIn: ["COMPLETED", "CANCELLED"] },
  novaPoshtaTtn: null,
  novaPoshtaTtnRef: null,
  novaPoshtaCreatedAt: null,
  OR: [{ novaPoshtaError: null }, { novaPoshtaError: { not: NP_WAYBILL_REVIEW } }],
} satisfies Prisma.OrderWhereInput;

export function canEditOrderRecipient(order: Pick<Order, "number" | "checkoutAcceptance" | "status" |
  "novaPoshtaTtn" | "novaPoshtaTtnRef" | "novaPoshtaCreatedAt" | "novaPoshtaError">) {
  return isOperationalOrder(order) && order.status !== "COMPLETED" && order.status !== "CANCELLED" &&
    order.novaPoshtaTtn === null && order.novaPoshtaTtnRef === null && order.novaPoshtaCreatedAt === null &&
    order.novaPoshtaError !== NP_WAYBILL_REVIEW;
}

export function orderContactEmail(order: { orderContactEmail: string | null; customerEmail: string | null }) {
  return order.orderContactEmail ?? order.customerEmail ?? "";
}
