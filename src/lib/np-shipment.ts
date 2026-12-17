import type { Order } from "@prisma/client";
import { isOperationalOrder } from "@/lib/payments/acceptance";

export const NP_WAYBILL_REVIEW = "NP_WAYBILL_REVIEW";
export const NP_WAYBILL_REJECTED = "NP_WAYBILL_REJECTED";

export function isPickupShipment(method: string | null) {
  return method === "np_warehouse" || method === "np_parcel_locker";
}

export function canCreateShipment(order: Order) {
  return isOperationalOrder(order) && isPickupShipment(order.deliveryMethod) &&
    ["PENDING", "PROCESSING", "PAID"].includes(order.status) &&
    !order.novaPoshtaTtn && !order.novaPoshtaTtnRef && !order.novaPoshtaCreatedAt &&
    !["REFUNDED", "FAILED", "CANCELLED"].includes(order.paymentStatus ?? "") &&
    (!order.paymentProvider || (order.paymentStatus === "PAID" && Boolean(order.paidAt)));
}

export function shipmentState(order: Order) {
  if (order.novaPoshtaTtn) return "created";
  if (order.novaPoshtaError === NP_WAYBILL_REVIEW || order.novaPoshtaTtnRef || order.novaPoshtaCreatedAt) {
    if (!order.novaPoshtaAttemptId) return "legacy";
    return order.novaPoshtaAttemptFinishedAt ? "unknown" : "inProgress";
  }
  return order.novaPoshtaError === NP_WAYBILL_REJECTED ? "rejected" : "ready";
}

export type ShipmentDiagnostic = {
  classification: "timeout" | "connection" | "invalidResponse" | "incompleteSuccess" | "providerFailure" |
    "authenticationRejected" | "persistence" | "interrupted";
  httpStatus?: number;
  providerSuccess?: boolean;
  resultData?: "missing" | "empty" | "nonEmpty" | "invalid";
  documentIdentifiersReturned?: boolean;
  errorCodes?: string[];
  warningCodes?: string[];
  errors?: string[];
  warnings?: string[];
};
