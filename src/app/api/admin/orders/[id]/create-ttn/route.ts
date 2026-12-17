import { randomUUID } from "node:crypto";
import type { Prisma } from "@prisma/client";
import { NextResponse } from "next/server";
import { isOperationalOrder } from "@/lib/payments/acceptance";
import { prisma } from "@/lib/prisma";
import { rememberShipmentOrigin, resolveShipmentOrigin } from "@/lib/np-origin-settings";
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

  let input;
  try {
    const body = await request.text();
    input = body ? JSON.parse(body) : {};
    if (!input || typeof input !== "object" || Array.isArray(input)) throw new Error("Invalid shipment input");
  } catch {
    return NextResponse.json({ success: false, error: "NP_ORIGIN_INVALID" }, { status: 400 });
  }
  if (input?.revision !== undefined && input.revision !== order.recipientRevision) return review();
  const origin = await resolveShipmentOrigin(input?.origin);
  if (!origin || (input?.rememberOrigin === true && input?.origin?.choice !== "selected")) {
    return NextResponse.json({ success: false, error: "NP_ORIGIN_INVALID" }, { status: 400 });
  }
  const attemptId = randomUUID();
  const startedAt = new Date();
  const prepared = prepareNovaPoshtaWaybill(order, input?.packaging, attemptId, startedAt, origin);
  if (!prepared.success) return NextResponse.json(prepared, { status: 400 });

  const { association, properties } = prepared.request;
  const attempt = { association, origin, measurements: prepared.request.measurements ?? null };
  const claimed = await prisma.$transaction(async tx => {
    const claim = await tx.order.updateMany({
      where: shipmentSnapshot(order),
      data: {
        novaPoshtaError: NP_WAYBILL_REVIEW, novaPoshtaAttemptId: attemptId,
        novaPoshtaAttemptStartedAt: startedAt, novaPoshtaAttemptFinishedAt: null,
        novaPoshtaAttemptDetails: attempt,
      },
    });
    if (claim.count !== 1) return false;
    await tx.orderWaybillAttempt.createMany({ data: [{
      id: attemptId, orderId: id, adminId: administrator, startedAt,
      snapshot: { ...attempt, recipientRevision: order.recipientRevision, deliveryMethod: order.deliveryMethod,
        destinationCity: order.novaPoshtaCityRef, destinationPoint: order.novaPoshtaBranchRef,
        serviceType: String(properties.ServiceType) },
    }] });
    if (input?.rememberOrigin === true) await rememberShipmentOrigin(tx, origin);
    return true;
  });
  if (!claimed) return review();

  const inFlight = {
    id, novaPoshtaTtn: null, novaPoshtaError: NP_WAYBILL_REVIEW, novaPoshtaAttemptId: attemptId,
    novaPoshtaAttemptFinishedAt: null, recipientRevision: order.recipientRevision,
  };
  const result = await createNovaPoshtaWaybill(prepared.request);
  const settle = (data: Prisma.OrderUpdateManyMutationInput, evidence: Prisma.InputJsonObject) =>
    prisma.$transaction(async tx => {
      const write = await tx.order.updateMany({ where: inFlight, data: { ...data, novaPoshtaAttemptFinishedAt: new Date() } });
      if (write.count !== 1) return false;
      await tx.orderWaybillRecovery.createMany({ data: [{
        orderId: id, adminId: administrator, action: "attemptOutcome", attemptId, evidence,
      }] });
      return true;
    });
  try {
    if (!result.success) {
      const rejected = result.diagnostic.classification === "authenticationRejected";
      const error = rejected ? NP_WAYBILL_REJECTED : NP_WAYBILL_REVIEW;
      const saved = await settle({ novaPoshtaError: error,
        novaPoshtaAttemptDetails: { ...attempt, diagnostic: result.diagnostic } }, { diagnostic: result.diagnostic });
      if (!saved) return review();
      return NextResponse.json({ success: false, error, errorCodes: result.diagnostic.errorCodes }, { status: 502 });
    }
    const fields = waybillFields(result);
    const saved = await settle({ ...fields, novaPoshtaAttemptDetails: { ...attempt, response: result.response } },
      { response: result.response });
    if (!saved) return review();
    await notifySavedWaybill(order, fields);
    return NextResponse.json({ success: true, ttn: result.ttn, ref: result.ref });
  } catch {
    // A lost database acknowledgement can occur after a successful commit.
    // Keep the original attempt fence and settle only the still-claimed row.
    try {
      const diagnostic = { ...(result.success ? result.response : result.diagnostic), classification: "persistence" };
      await settle({
        novaPoshtaAttemptDetails: {
          ...attempt, diagnostic,
          ...(result.success ? { observedTtn: result.ttn, observedRef: result.ref } : {}),
        },
      }, { diagnostic });
    } catch {
      // The durable in-progress claim remains until operations can verify drainage.
      console.warn("Waybill attempt could not record its outcome", { attemptId });
    }
    return review();
  }
}
