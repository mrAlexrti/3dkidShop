import { prisma } from "@/lib/prisma";
import { queryMonoInvoice, validInvoiceId } from "@/lib/payments/mono";
import { monoEvidence } from "@/lib/payments/mono-state";
import { applyPaymentEvidence, cancelPendingPayment } from "@/lib/payments/transitions";
import { isUnacceptedOnlineOrder } from "@/lib/payments/initialization-state";
import { markInitializationUncertain } from "@/lib/payments/initialization";
import { moneyMinorUnits } from "@/lib/payments/money";
import type { Order } from "@prisma/client";
import { isOperationalOrder, paymentReference } from "./acceptance";

export function canRefreshMonoOrder(order: Order) {
  return isOperationalOrder(order) && order.paymentProvider === "mono" &&
    validInvoiceId(order.paymentInvoiceId) && ["live", "sandbox"].includes(order.paymentMode ?? "");
}

export async function readMonoOrderEvidence(order: Pick<Order, "paymentInvoiceId" | "paymentReference" | "number" | "total">) {
  if (!order.paymentInvoiceId) return null;
  const snapshot = await queryMonoInvoice(order.paymentInvoiceId);
  if (snapshot.invoiceId !== order.paymentInvoiceId || snapshot.reference !== paymentReference(order) ||
      snapshot.ccy !== 980 || snapshot.amount !== moneyMinorUnits(order.total.toString())) return null;
  return { evidence: monoEvidence(snapshot), refundPending: snapshot.cancelList?.some(entry => entry.status === "processing") ?? false };
}

// Called by an authorized scheduler, never from a browser return. No schedule is
// created here. Claims expire after five minutes if this worker crashes.
export async function reconcilePendingPayments(now = new Date()) {
  const orders = await prisma.order.findMany({
    where: { paymentProvider: "mono", paymentNextCheckAt: { lte: now } },
    orderBy: [{ paymentNextCheckAt: "asc" }, { createdAt: "asc" }], take: 3,
  });
  let checked = 0; let updated = 0; let errors = 0;
  for (const order of orders) {
    const lease = new Date(now.getTime() + 300000);
    const claimed = await prisma.order.updateMany({
      where: { id: order.id, paymentProvider: "mono", paymentNextCheckAt: order.paymentNextCheckAt },
      data: { paymentNextCheckAt: lease },
    });
    if (claimed.count !== 1) continue;
    checked++;
    try {
      if (!order.paymentInvoiceId) {
        if (order.paymentExpiresAt && order.paymentExpiresAt <= now) {
          if (isUnacceptedOnlineOrder(order)) { await markInitializationUncertain(paymentReference(order)); updated++; }
          else if (await cancelPendingPayment(paymentReference(order), "INITIALIZATION_EXPIRED")) updated++;
        }
        continue;
      }
      const lookup = await readMonoOrderEvidence(order);
      if (!lookup) throw new Error("PAYMENT_MISMATCH");
      const outcome = await applyPaymentEvidence(lookup.evidence, { authoritativeSnapshot: true });
      if (outcome === "applied") updated++;
      if (["conflict", "mismatch", "not_found"].includes(outcome)) throw new Error("PAYMENT_RECONCILIATION_REQUIRED");
      if (outcome === "duplicate" && ["FAILED", "CANCELLED"].includes(order.paymentStatus ?? "") && order.checkoutAcceptance === "PROVISIONAL") {
        await prisma.order.updateMany({ where: { id: order.id, checkoutAcceptance: "PROVISIONAL", paymentModifiedAt: order.paymentModifiedAt, paymentNextCheckAt: lease }, data: { paymentNextCheckAt: new Date(now.getTime() + 3600000) } });
      }
    } catch {
      errors++;
      // Do not overwrite a newer financial transition/error/schedule.
      await prisma.order.updateMany({
        where: { id: order.id, paymentModifiedAt: order.paymentModifiedAt, paymentNextCheckAt: lease, paymentInvoiceId: order.paymentInvoiceId },
        data: { paymentErrorCode: isUnacceptedOnlineOrder(order) ? order.paymentErrorCode : "RECONCILIATION_UNAVAILABLE", paymentNextCheckAt: new Date(now.getTime() + 600000) },
      });
    }
  }
  const reviewRequired = await prisma.order.count({ where: { checkoutAcceptance: "REVIEW" } });
  const dueRemaining = await prisma.order.count({ where: { paymentProvider: "mono", paymentNextCheckAt: { lte: now } } });
  const overdue = await prisma.order.count({ where: { paymentProvider: "mono", paymentNextCheckAt: { lte: new Date(now.getTime() - 600000) } } });
  return { checked, updated, errors, reviewRequired, dueRemaining, overdue };
}
