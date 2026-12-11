import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { isOperationalOrder } from "@/lib/payments/acceptance";
import { auth } from "@/lib/auth";
import { createNovaPoshtaWaybill, validateNovaPoshtaConfig, validateWaybillOrder } from "@/lib/novaposhta";
import { NP_WAYBILL_REVIEW } from "@/lib/np-shipment";
import { emitOrderEvents } from "@/lib/notifications/orders";
import { readServerEnv } from "@/lib/server-env";

function unauthorized() {
  return NextResponse.json({ success: false, error: "Unauthorized" }, { status: 401 });
}

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const session = await auth();
  const role = (session?.user as { role?: string } | undefined)?.role;
  if (role !== "ADMIN") return unauthorized();
  const origin = request.headers.get("origin");
  const configured = readServerEnv("AUTH_URL") || readServerEnv("NEXTAUTH_URL");
  try {
    if (!origin || new URL(origin).host !== request.headers.get("host") || (configured && origin !== new URL(configured).origin)) {
      return NextResponse.json({ success: false, error: "Forbidden" }, { status: 403 });
    }
  } catch {
    return NextResponse.json({ success: false, error: "Forbidden" }, { status: 403 });
  }

  const { id } = await params;
  const order = await prisma.order.findUnique({ where: { id }, include: { items: true } });
  if (!order) {
    return NextResponse.json({ success: false, error: "Order not found." }, { status: 404 });
  }
  if (!isOperationalOrder(order)) return NextResponse.json({ success: false, error: "Order is not accepted." }, { status: 409 });

  if (order.novaPoshtaTtn) {
    return NextResponse.json({
      success: true,
      ttn: order.novaPoshtaTtn,
      ref: order.novaPoshtaTtnRef,
      alreadyCreated: true,
    });
  }

  if (order.status === "CANCELLED" ||
      (order.paymentProvider && (order.paymentStatus !== "PAID" || !order.paidAt))) {
    return NextResponse.json({ success: false, error: "Order is cancelled or online payment is not confirmed." }, { status: 409 });
  }

  if (order.novaPoshtaError === NP_WAYBILL_REVIEW) {
    return NextResponse.json({ success: false, error: NP_WAYBILL_REVIEW }, { status: 409 });
  }
  if (order.deliveryMethod !== "np_warehouse" && order.deliveryMethod !== "np_parcel_locker") {
    return NextResponse.json({ success: false, error: "NP_UNSUPPORTED_DELIVERY" }, { status: 400 });
  }
  const missingFields = [...validateNovaPoshtaConfig().missingFields, ...validateWaybillOrder(order)];
  if (missingFields.length) {
    return NextResponse.json({ success: false, error: "NP_SHIPMENT_DETAILS_REQUIRED", missingFields }, { status: 400 });
  }
  const claim = await prisma.order.updateMany({
    where: {
      id: order.id, novaPoshtaTtn: null, novaPoshtaError: order.novaPoshtaError,
      status: order.status, checkoutAcceptance: order.checkoutAcceptance, recipientRevision: order.recipientRevision,
      paymentProvider: order.paymentProvider, paymentStatus: order.paymentStatus, paidAt: order.paidAt,
      novaPoshtaCityRef: order.novaPoshtaCityRef, novaPoshtaBranchRef: order.novaPoshtaBranchRef,
    },
    data: { novaPoshtaError: NP_WAYBILL_REVIEW },
  });
  if (claim.count !== 1) return NextResponse.json({ success: false, error: NP_WAYBILL_REVIEW }, { status: 409 });

  try {
    const result = await createNovaPoshtaWaybill(order);

    if (!result.success) {
      return NextResponse.json({ success: false, error: NP_WAYBILL_REVIEW }, { status: 502 });
    }

    const shipment = {
      novaPoshtaTtn: result.ttn,
      novaPoshtaTtnRef: result.ref,
      novaPoshtaStatus: result.status ?? null,
      novaPoshtaStatusCode: result.statusCode ?? null,
      novaPoshtaCreatedAt: new Date(),
      novaPoshtaError: null,
    };
    const saved = await prisma.order.updateMany({
      where: { id: order.id, novaPoshtaTtn: null, novaPoshtaError: NP_WAYBILL_REVIEW },
      data: shipment,
    });
    if (saved.count !== 1) return NextResponse.json({ success: false, error: NP_WAYBILL_REVIEW }, { status: 409 });
    try { await emitOrderEvents(order, { ...order, ...shipment }); }
    catch { console.warn("Waybill saved; notification delivery failed."); }

    return NextResponse.json({ success: true, ttn: result.ttn, ref: result.ref });
  } catch {
    return NextResponse.json({ success: false, error: NP_WAYBILL_REVIEW }, { status: 502 });
  }
}
