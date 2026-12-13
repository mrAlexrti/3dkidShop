import { NextResponse } from "next/server";
import type { Order, OrderItem, Prisma } from "@prisma/client";
import { auth } from "@/lib/auth";
import { emitOrderEvents } from "@/lib/notifications/orders";
import { readServerEnv } from "@/lib/server-env";

export async function shipmentAdministrator(request: Request) {
  const session = await auth();
  if ((session?.user as { role?: string } | undefined)?.role !== "ADMIN" || !session?.user?.id) {
    return NextResponse.json({ success: false }, { status: 401 });
  }
  const origin = request.headers.get("origin");
  const configured = readServerEnv("AUTH_URL") || readServerEnv("NEXTAUTH_URL");
  try {
    if (origin && new URL(origin).host === request.headers.get("host") &&
        (!configured || origin === new URL(configured).origin)) return session.user.id;
  } catch {
    // Invalid origin or configured URL.
  }
  return NextResponse.json({ success: false }, { status: 403 });
}

export function shipmentSnapshot(order: Order): Prisma.OrderWhereInput {
  return {
    id: order.id, number: order.number, status: order.status, checkoutAcceptance: order.checkoutAcceptance,
    recipientRevision: order.recipientRevision, deliveryMethod: order.deliveryMethod,
    novaPoshtaCityRef: order.novaPoshtaCityRef, novaPoshtaBranchRef: order.novaPoshtaBranchRef,
    paymentProvider: order.paymentProvider, paymentStatus: order.paymentStatus, paidAt: order.paidAt,
    paymentMethod: order.paymentMethod, total: order.total,
    novaPoshtaTtn: null, novaPoshtaTtnRef: null, novaPoshtaCreatedAt: null,
    novaPoshtaError: order.novaPoshtaError, novaPoshtaAttemptId: order.novaPoshtaAttemptId,
    novaPoshtaAttemptFinishedAt: order.novaPoshtaAttemptFinishedAt,
  };
}

export function waybillFields(document: { ttn: string; ref: string }, createdAt = new Date()) {
  return {
    novaPoshtaTtn: document.ttn, novaPoshtaTtnRef: document.ref, novaPoshtaCreatedAt: createdAt,
    novaPoshtaStatus: null, novaPoshtaStatusCode: null, novaPoshtaError: null,
  };
}

export async function notifySavedWaybill(order: Order & { items: OrderItem[] }, fields: ReturnType<typeof waybillFields>) {
  try {
    await emitOrderEvents(order, { ...order, ...fields });
  } catch {
    console.warn("Waybill saved; notification delivery unavailable.");
  }
}
