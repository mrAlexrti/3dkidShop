import { Prisma } from "@prisma/client";
import { NextResponse } from "next/server";
import { z } from "zod";
import { readServerEnv } from "@/lib/server-env";
import { prisma } from "@/lib/prisma";
import { canCreateShipment, NP_WAYBILL_REVIEW, shipmentState } from "@/lib/np-shipment";
import { notifySavedWaybill, shipmentAdministrator, shipmentSnapshot, waybillFields } from "@/lib/np-waybill-admin";
import { manualRecoveryEvidence, storedAttempt, verifyExistingWaybill } from "@/lib/np-waybill-reconciliation";

const scope = z.object({ revision: z.number().int().nonnegative(), attemptId: z.uuid().nullable() });
const lookup = scope.extend({
  action: z.enum(["check", "attach"]),
  ttn: z.string().regex(/^\d{14}$/),
  day: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  page: z.number().int().min(1).max(100),
});
const recoveryReference = z.string().min(3).max(64).regex(/^[A-Za-z0-9]+(?:[-/][A-Za-z0-9]+)+$/);
const carrierUnlock = scope.extend({
  action: z.literal("unlock"),
  cabinetChecked: z.literal(true),
  noPendingSave: z.literal(true),
  evidenceSource: z.enum(["support", "carrierRecord"]).default("support"),
  caseReference: recoveryReference.optional(),
  recordReference: z.string().max(64).regex(/^[A-Za-z0-9]+(?:[-/][A-Za-z0-9]+)*$/).optional(),
  originalRequestMatched: z.literal(true).optional(),
  reason: z.enum(["confirmedNotCreated", "confirmedRejected"]),
}).refine(data => data.evidenceSource === "support" ? Boolean(data.caseReference) :
  Boolean(data.recordReference && data.originalRequestMatched));
const manualUnlock = scope.extend({
  action: z.literal("unlock"),
  evidenceSource: z.literal("manual"),
  reason: z.string().trim().min(20).max(500).refine(reason => (reason.match(/\p{L}{2,}/gu) ?? []).length >= 3),
  cabinetChecked: z.literal(true),
  applicationRequestDrained: z.literal(true),
  duplicateRiskAccepted: z.literal(true),
}).strict();

function reply(error: string, status: number) {
  return NextResponse.json({ success: false, error }, { status });
}

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const administrator = await shipmentAdministrator(request);
  if (typeof administrator !== "string") return administrator;
  const input = z.union([lookup, carrierUnlock, manualUnlock]).safeParse(await request.json().catch(() => null));
  if (!input.success) return reply("invalidEvidence", 400);
  const { id } = await params;
  const data = input.data;
  const order = await prisma.order.findUnique({ where: { id }, include: { items: true } });
  if (!order) return reply("stale", 404);
  const state = shipmentState(order);
  const manual = data.action === "unlock" && data.evidenceSource === "manual";
  const manualEvidence = manual ? manualRecoveryEvidence(order) : null;
  if (order.novaPoshtaError !== NP_WAYBILL_REVIEW || (state !== "legacy" && state !== "unknown") ||
      (state === "legacy" && readServerEnv("NP_LEGACY_RECOVERY_ENABLED") !== "1") ||
      (manual && !manualEvidence) || !canCreateShipment(order) ||
      order.recipientRevision !== data.revision || order.novaPoshtaAttemptId !== data.attemptId) {
    return reply("stale", 409);
  }

  const attempt = storedAttempt(order.novaPoshtaAttemptDetails);
  const document = data.action === "unlock" ? null : await verifyExistingWaybill(order, data.ttn, data.day, data.page);
  if (document && document.kind !== "verified") return reply(document.kind, document.kind === "unavailable" ? 502 : 409);
  if (document && await prisma.order.findFirst({
    where: { id: { not: id }, OR: [{ novaPoshtaTtn: document.ttn },
      { novaPoshtaTtnRef: { equals: document.ref, mode: "insensitive" } }] },
    select: { id: true },
  })) return reply("duplicate", 409);
  if (data.action === "check") return NextResponse.json({ success: true });
  if (data.action === "unlock" && attempt.success &&
      (attempt.data.observedTtn || attempt.data.observedRef || attempt.data.diagnostic?.documentIdentifiersReturned)) {
    return reply("documentObserved", 409);
  }

  const fields = document ? waybillFields(document) : null;
  try {
    const applied = await prisma.$transaction(async (tx) => {
      const updated = await tx.order.updateMany({
        where: { ...shipmentSnapshot(order), ...(manual ? {
          novaPoshtaAttemptStartedAt: order.novaPoshtaAttemptStartedAt,
          novaPoshtaAttemptDetails: { equals: order.novaPoshtaAttemptDetails ?? Prisma.DbNull },
        } : {}) },
        data: fields ?? { novaPoshtaError: null, recipientRevision: { increment: 1 } },
      });
      if (updated.count !== 1) return false;
      await tx.orderWaybillRecovery.createMany({ data: [{
        orderId: id, adminId: administrator, action: data.action, attemptId: order.novaPoshtaAttemptId,
        evidence: data.action !== "unlock" ? { ttn: data.ttn, ref: document?.ref, day: data.day, page: data.page } :
          data.evidenceSource === "manual" ? {
            evidenceSource: data.evidenceSource, reason: data.reason, cabinetChecked: data.cabinetChecked,
            applicationRequestDrained: data.applicationRequestDrained, duplicateRiskAccepted: data.duplicateRiskAccepted,
            ...(manualEvidence?.kind === "tracked" ? { attemptDiagnostic: manualEvidence.attemptDiagnostic } : {}),
          } : {
          evidenceSource: data.evidenceSource, reason: data.reason, cabinetChecked: true, noPendingSave: true,
          ...(data.evidenceSource === "support" ? { caseReference: data.caseReference } :
            { recordReference: data.recordReference, originalRequestMatched: true }),
        },
      }] });
      return true;
    });
    if (!applied) return reply("stale", 409);
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") return reply("duplicate", 409);
    return reply("unavailable", 503);
  }
  if (fields) await notifySavedWaybill(order, fields);
  return NextResponse.json({ success: true });
}
