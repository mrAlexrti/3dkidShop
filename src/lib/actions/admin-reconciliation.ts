"use server";

import { requireAdmin } from "@/lib/actions/require-admin";
import { getNovaPoshtaDocumentStatuses } from "@/lib/novaposhta";
import { applyNovaPoshtaTracking, canRefreshNovaPoshtaShipment, findTrackingStatus } from "@/lib/np-tracking-reconciliation";
import { MonoError } from "@/lib/payments/mono";
import { canRefreshMonoOrder, readMonoOrderEvidence } from "@/lib/payments/reconciliation";
import { applyPaymentEvidence } from "@/lib/payments/transitions";
import { prisma } from "@/lib/prisma";

export type ReconciliationResult = "updated" | "current" | "unavailable" | "inconsistent" | "review" | "ineligible";

export async function refreshAdminPayment(orderId: string): Promise<ReconciliationResult> {
  await requireAdmin();
  const order = await prisma.order.findUnique({ where: { id: orderId } });
  if (!order || !canRefreshMonoOrder(order)) return "ineligible";

  let lookup;
  try { lookup = await readMonoOrderEvidence(order); }
  catch (error) { return error instanceof MonoError && error.code === "MONO_INVALID_RESPONSE" ? "inconsistent" : "unavailable"; }
  if (!lookup) return "inconsistent";

  const { evidence, refundPending } = lookup;
  const outcome = await applyPaymentEvidence(evidence, { authoritativeSnapshot: true, expectedOrderId: order.id });
  if (["mismatch", "not_found", "unbound"].includes(outcome)) return "inconsistent";
  if (outcome === "conflict" || (refundPending && evidence.status !== "REFUNDED") ||
      evidence.status === "UNKNOWN" || evidence.errorCode === "UNEXPECTED_HOLD" ||
      (order.paidAt && !["PAID", "REFUNDED"].includes(evidence.status))) return "review";
  return outcome === "applied" ? "updated" : "current";
}

export async function refreshAdminShipment(orderId: string): Promise<ReconciliationResult> {
  await requireAdmin();
  const order = await prisma.order.findUnique({ where: { id: orderId }, include: { items: true } });
  if (!order || !canRefreshNovaPoshtaShipment(order)) return "ineligible";

  const lookup = await getNovaPoshtaDocumentStatuses([order.novaPoshtaTtn]);
  if (!lookup.success) return "unavailable";
  const tracking = findTrackingStatus(order.novaPoshtaTtn, lookup.statuses);
  if (!tracking) return "inconsistent";
  return (await applyNovaPoshtaTracking(order, tracking)).result;
}
