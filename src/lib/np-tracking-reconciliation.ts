import type { Order, OrderItem } from "@prisma/client";
import type { NovaPoshtaDocumentStatus } from "@/lib/novaposhta";
import { emitOrderEvents } from "@/lib/notifications/orders";
import { getOrderStatusAfterNovaPoshtaSync } from "@/lib/order-status";
import { isOperationalOrder } from "@/lib/payments/acceptance";
import { moneyMinorUnits } from "@/lib/payments/money";
import { isCashOnDelivery } from "@/lib/payments/payment-method";
import { prisma } from "@/lib/prisma";
import { isNovaPoshtaCodPaid, isNovaPoshtaDelivered, normalizeDeliveryStage, normalizeStatusText } from "@/lib/status";

type TrackedOrder = Order & { items: OrderItem[] };

export function canRefreshNovaPoshtaShipment(order: Order): order is Order & { novaPoshtaTtn: string } {
  return Boolean(isOperationalOrder(order) && order.status !== "CANCELLED" &&
    order.novaPoshtaTtn && /^\d{14}$/.test(order.novaPoshtaTtn.trim()));
}

export function findTrackingStatus(ttn: string, statuses: NovaPoshtaDocumentStatus[]) {
  const matched = statuses.filter(status => status.ttn === ttn.trim());
  return matched.length === 1 && (matched[0].status.trim() || matched[0].statusCode.trim() || matched[0].deliveredAt)
    ? matched[0] : undefined;
}

export async function applyNovaPoshtaTracking(order: TrackedOrder, status: NovaPoshtaDocumentStatus) {
  if (!order.novaPoshtaTtn || status.ttn !== order.novaPoshtaTtn.trim() || order.status === "CANCELLED") {
    return { result: "inconsistent" as const, changed: false, orderStatusChanged: false };
  }

  const previousDelivery = normalizeDeliveryStage(order);
  const returned = normalizeDeliveryStage({ status: order.status, novaPoshtaStatus: status.status }) === "RETURNED";
  const cancelled = ["скасовано", "видалено", "cancelled", "canceled", "deleted"].includes(normalizeStatusText(status.status));
  const deliveredNow = !returned && !cancelled && (Boolean(status.deliveredAt) || isNovaPoshtaDelivered(status));
  const holdShipmentState = (previousDelivery === "DELIVERED" && !deliveredNow && !returned) ||
    (previousDelivery === "RETURNED" && !returned);
  const isCod = !order.paymentProvider && isCashOnDelivery(order.paymentMethod);
  const terminalFinancialState = ["REFUNDED", "FAILED", "CANCELLED"].includes(order.paymentStatus ?? "");
  const positiveCodStatus = status.codStatusReliable && isNovaPoshtaCodPaid(status);
  const reportedAmount = status.reportedRedeliveryAmount;
  const exactAmount = reportedAmount != null && reportedAmount > 0 &&
    moneyMinorUnits(String(reportedAmount)) === moneyMinorUnits(order.total.toString());
  const collect = isCod && !terminalFinancialState && !returned && !cancelled && previousDelivery !== "RETURNED" &&
    positiveCodStatus && exactAmount;
  const paidAt = order.paidAt ?? (collect ? new Date() : null);
  const paymentStatus = collect && order.paymentStatus !== null ? "PAID" : order.paymentStatus;
  const deliveredAt = order.novaPoshtaDeliveredAt ?? (deliveredNow && !holdShipmentState ? status.deliveredAt : null);
  const delivered = !returned && !cancelled && previousDelivery !== "RETURNED" &&
    (deliveredNow || previousDelivery === "DELIVERED");
  const orderStatus = getOrderStatusAfterNovaPoshtaSync({
    currentStatus: order.status,
    isDelivered: delivered,
    isPaid: Boolean(paidAt) && (paymentStatus === "PAID" || (isCod && paymentStatus === null)),
  });
  const preserveCollection = isCod && Boolean(order.paidAt) && !collect;
  const data = {
    status: orderStatus,
    paidAt,
    paymentStatus,
    novaPoshtaStatus: holdShipmentState ? order.novaPoshtaStatus : status.status || null,
    novaPoshtaStatusCode: holdShipmentState ? order.novaPoshtaStatusCode : status.statusCode || null,
    novaPoshtaDeliveredAt: deliveredAt,
    novaPoshtaCodStatus: preserveCollection ? order.novaPoshtaCodStatus : status.codStatusReliable ? status.codStatus || null : null,
    novaPoshtaCodStatusCode: preserveCollection ? order.novaPoshtaCodStatusCode : status.codStatusCode || null,
    novaPoshtaCodAmount: collect ? reportedAmount : order.novaPoshtaCodAmount,
    novaPoshtaError: null,
  };
  const changed = order.status !== data.status || order.paidAt !== paidAt || order.paymentStatus !== paymentStatus ||
    order.novaPoshtaStatus !== data.novaPoshtaStatus || order.novaPoshtaStatusCode !== data.novaPoshtaStatusCode ||
    order.novaPoshtaDeliveredAt !== deliveredAt || order.novaPoshtaCodStatus !== data.novaPoshtaCodStatus ||
    order.novaPoshtaCodStatusCode !== data.novaPoshtaCodStatusCode ||
    String(order.novaPoshtaCodAmount) !== String(data.novaPoshtaCodAmount) || order.novaPoshtaError !== null;

  // The same write checks the pre-request state and commits the verified facts.
  // Stamp even a current lookup so an overlapping response cannot overwrite it.
  const syncedAt = new Date(Math.max(Date.now(), (order.novaPoshtaSyncedAt?.getTime() ?? 0) + 1));
  const write = await prisma.order.updateMany({
    where: {
      id: order.id, novaPoshtaTtn: order.novaPoshtaTtn, novaPoshtaSyncedAt: order.novaPoshtaSyncedAt,
      novaPoshtaTtnRef: order.novaPoshtaTtnRef, checkoutAcceptance: order.checkoutAcceptance,
      status: order.status, total: order.total, paymentMethod: order.paymentMethod, paymentProvider: order.paymentProvider,
      paymentStatus: order.paymentStatus, paidAt: order.paidAt, novaPoshtaError: order.novaPoshtaError,
      novaPoshtaStatus: order.novaPoshtaStatus, novaPoshtaStatusCode: order.novaPoshtaStatusCode,
      novaPoshtaDeliveredAt: order.novaPoshtaDeliveredAt, novaPoshtaCodStatus: order.novaPoshtaCodStatus,
      novaPoshtaCodStatusCode: order.novaPoshtaCodStatusCode, novaPoshtaCodAmount: order.novaPoshtaCodAmount,
    },
    data: { ...data, novaPoshtaSyncedAt: syncedAt },
  });
  if (write.count !== 1) return { result: "review" as const, changed: false, orderStatusChanged: false };
  if (changed) {
    try { await emitOrderEvents(order, { ...order, ...data }); }
    catch { console.warn("Shipment status saved; notification delivery unavailable."); }
  }
  const review = isCod && ((positiveCodStatus && !collect) || (!paidAt && delivered));
  return { result: review ? "review" as const : changed ? "updated" as const : "current" as const, changed, orderStatusChanged: orderStatus !== order.status };
}
