import { randomUUID } from "node:crypto";
import { NextResponse } from "next/server";
import { isOperationalOrder } from "@/lib/payments/acceptance";
import { prisma } from "@/lib/prisma";
import { createNovaPoshtaWaybill } from "@/lib/novaposhta";
import { prepareNovaPoshtaWaybill } from "@/lib/np-waybill-request";
import { canCreateShipment, NP_WAYBILL_REJECTED, NP_WAYBILL_REVIEW, shipmentState } from "@/lib/np-shipment";
import { notifySavedWaybill, shipmentAdministrator, shipmentSnapshot, waybillFields } from "@/lib/np-waybill-admin";

function review() {
  return NextResponse.json({ success: false, error: NP_WAYBILL_REVIEW }, { status: 409 });
}

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const administrator = await shipmentAdministrator(request);
  if (typeof administrator !== "string") return administrator;
  const { id } = await params;
  const order = await prisma.order.findUnique({ where: { id }, include: { items: true } });
  if (!order) return NextResponse.json({ success: false }, { status: 404 });

  if (!isOperationalOrder(order)) return NextResponse.json({ success: false }, { status: 409 });
  if (order.novaPoshtaTtn) {
    return NextResponse.json({ success: true, ttn: order.novaPoshtaTtn, ref: order.novaPoshtaTtnRef, alreadyCreated: true });
  }
  if (!canCreateShipment(order)) return NextResponse.json({ success: false }, { status: 409 });
  const state = shipmentState(order);
  if (state !== "ready" && state !== "rejected") return review();

  const input = await request.json().catch(() => null);
  if (input?.revision !== undefined && input.revision !== order.recipientRevision) return review();
  const attemptId = randomUUID();
  const startedAt = new Date();
  const prepared = prepareNovaPoshtaWaybill(order, input?.packaging, attemptId, startedAt);
  if (!prepared.success) return NextResponse.json(prepared, { status: 400 });

  const { association } = prepared.request;
  const claim = await prisma.order.updateMany({
    where: shipmentSnapshot(order),
    data: {
      novaPoshtaError: NP_WAYBILL_REVIEW, novaPoshtaAttemptId: attemptId,
      novaPoshtaAttemptStartedAt: startedAt, novaPoshtaAttemptFinishedAt: null,
      novaPoshtaAttemptDetails: { association },
    },
  });
  if (claim.count !== 1) return review();

  const inFlight = {
    id, novaPoshtaTtn: null, novaPoshtaError: NP_WAYBILL_REVIEW, novaPoshtaAttemptId: attemptId,
    novaPoshtaAttemptFinishedAt: null, recipientRevision: order.recipientRevision,
  };
  const result = await createNovaPoshtaWaybill(prepared.request);
  try {
    if (!result.success) {
      const rejected = result.diagnostic.classification === "authenticationRejected";
      const error = rejected ? NP_WAYBILL_REJECTED : NP_WAYBILL_REVIEW;
      const write = await prisma.order.updateMany({
        where: inFlight,
        data: { novaPoshtaError: error, novaPoshtaAttemptFinishedAt: new Date(),
          novaPoshtaAttemptDetails: { association, diagnostic: result.diagnostic } },
      });
      if (write.count !== 1) return review();
      return NextResponse.json({ success: false, error }, { status: 502 });
    }
    const fields = waybillFields(result);
    const saved = await prisma.order.updateMany({
      where: inFlight,
      data: { ...fields, novaPoshtaAttemptFinishedAt: new Date(),
        novaPoshtaAttemptDetails: { association, response: result.response } },
    });
    if (saved.count !== 1) return review();
    await notifySavedWaybill(order, fields);
    return NextResponse.json({ success: true, ttn: result.ttn, ref: result.ref });
  } catch {
    // A lost database acknowledgement can occur after a successful commit.
    // Keep the original attempt fence and settle only the still-claimed row.
    try {
      await prisma.order.updateMany({
        where: inFlight,
        data: {
          novaPoshtaAttemptFinishedAt: new Date(),
          novaPoshtaAttemptDetails: {
            association, diagnostic: { ...(result.success ? result.response : result.diagnostic), classification: "persistence" },
            ...(result.success ? { observedTtn: result.ttn, observedRef: result.ref } : {}),
          },
        },
      });
    } catch {
      // The durable in-progress claim remains until operations can verify drainage.
      console.warn("Waybill attempt could not record its outcome", { attemptId });
    }
    return review();
  }
}
