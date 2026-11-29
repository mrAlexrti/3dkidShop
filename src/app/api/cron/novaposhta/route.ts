import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getNovaPoshtaDocumentStatuses } from "@/lib/novaposhta";
import { emitOrderEvents } from "@/lib/notifications/orders";
import { isNovaPoshtaDelivered, isNovaPoshtaCodPaid } from "@/lib/status";
import { getOrderStatusAfterNovaPoshtaSync } from "@/lib/order-status";
import { readServerEnv } from "@/lib/server-env";
import { CASH_ON_DELIVERY_LABELS, isCashOnDelivery } from "@/lib/payments/payment-method";
import { moneyMinorUnits } from "@/lib/payments/money";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const DEFAULT_SYNC_LIMIT = 50;

function getCronSecret() {
  return readServerEnv("CRON_SECRET");
}

function getSyncLimit() {
  const parsed = Number(readServerEnv("NP_STATUS_SYNC_LIMIT"));
  if (!Number.isFinite(parsed) || parsed <= 0) return DEFAULT_SYNC_LIMIT;
  return Math.min(Math.floor(parsed), 100);
}

function isAuthorized(request: Request) {
  const secret = getCronSecret();
  if (!secret) return false;

  const authorization = request.headers.get("authorization") || "";
  return authorization === `Bearer ${secret}`;
}

function statusByTtnKey(ttn: string) {
  return ttn.replace(/\D/g, "");
}

export async function GET(request: Request) {
  if (!isAuthorized(request)) {
    return NextResponse.json(
      {
        success: false,
        error: getCronSecret() ? "Unauthorized sync request." : "CRON_SECRET is not configured.",
      },
      { status: getCronSecret() ? 401 : 503 },
    );
  }

  const limit = getSyncLimit();
  const orders = await prisma.order.findMany({
    where: {
      novaPoshtaTtn: { not: null },
      status: { not: "CANCELLED" },
      OR: [{ novaPoshtaDeliveredAt: null }, { paymentProvider: null, paidAt: null, paymentMethod: { in: CASH_ON_DELIVERY_LABELS, mode: "insensitive" } }],
    },
    orderBy: [{ novaPoshtaSyncedAt: "asc" }, { createdAt: "desc" }],
    take: limit,
    include: { items: true },
  });

  const ttns = orders.map((order) => order.novaPoshtaTtn).filter(Boolean) as string[];
  if (ttns.length === 0) {
    return NextResponse.json({ success: true, checked: 0, updated: 0, errors: 0, orderStatusChanged: 0 });
  }

  const result = await getNovaPoshtaDocumentStatuses(ttns);
  if (!result.success) {
    return NextResponse.json(
      { success: false, checked: ttns.length, updated: 0, errors: ttns.length, orderStatusChanged: 0, error: result.error },
      { status: 502 },
    );
  }

  const statusesByTtn = new Map(result.statuses.map((status) => [statusByTtnKey(status.ttn), status]));
  let updated = 0;
  let errors = 0;
  let orderStatusChanged = 0;

  for (const order of orders) {
    const ttn = order.novaPoshtaTtn;
    if (!ttn) continue;

    const status = statusesByTtn.get(statusByTtnKey(ttn));
    if (!status) {
      errors += 1;
      await prisma.order.updateMany({
        where: { id: order.id, novaPoshtaTtn: ttn, novaPoshtaSyncedAt: order.novaPoshtaSyncedAt },
        data: {
          novaPoshtaSyncedAt: new Date(),
          novaPoshtaError: "Nova Poshta did not return status for this TTN.",
        },
      });
      continue;
    }

    const deliveredNow = isNovaPoshtaDelivered(status);
    const deliveredPreviously = Boolean(order.novaPoshtaDeliveredAt) ||
      isNovaPoshtaDelivered({ status: order.novaPoshtaStatus ?? "", statusCode: order.novaPoshtaStatusCode ?? "" });
    const codAmountMatches = status.codAmount !== null && moneyMinorUnits(String(status.codAmount)) === moneyMinorUnits(order.total.toString());
    const codPaidNow = !order.paymentProvider && isCashOnDelivery(order.paymentMethod) && status.codStatusReliable && codAmountMatches && isNovaPoshtaCodPaid(status);
    const deliveredAt = status.deliveredAt ?? order.novaPoshtaDeliveredAt;
    const paidAt = order.paidAt ?? (codPaidNow ? new Date() : null);
    const nextOrderStatus = getOrderStatusAfterNovaPoshtaSync({
      currentStatus: order.status,
      isDelivered: Boolean(deliveredAt) || deliveredNow || deliveredPreviously,
      isPaid: Boolean(paidAt) && !["REFUNDED", "FAILED", "CANCELLED"].includes(order.paymentStatus ?? ""),
    });
    const data = {
      ...(nextOrderStatus !== order.status ? { status: nextOrderStatus } : {}),
      paidAt,
      novaPoshtaStatus: deliveredPreviously && !deliveredNow ? order.novaPoshtaStatus : status.status || null,
      novaPoshtaStatusCode: deliveredPreviously && !deliveredNow ? order.novaPoshtaStatusCode : status.statusCode || null,
      novaPoshtaDeliveredAt: deliveredAt,
      novaPoshtaCodStatus: order.paidAt && !codPaidNow ? order.novaPoshtaCodStatus : status.codStatus || null,
      novaPoshtaCodStatusCode: order.paidAt && !codPaidNow ? order.novaPoshtaCodStatusCode : status.codStatusCode || null,
      novaPoshtaCodAmount: order.paidAt && !codPaidNow ? order.novaPoshtaCodAmount : status.codAmount,
      novaPoshtaSyncedAt: new Date(),
      novaPoshtaError: null,
    };
    // Compare every state input used above. Another cron, payment callback or
    // Admin edit can win, but this stale snapshot cannot overwrite it or notify.
    const changed = await prisma.order.updateMany({
      where: {
        id: order.id, status: order.status, paidAt: order.paidAt,
        paymentStatus: order.paymentStatus, novaPoshtaTtn: ttn,
        novaPoshtaStatus: order.novaPoshtaStatus, novaPoshtaStatusCode: order.novaPoshtaStatusCode,
        novaPoshtaDeliveredAt: order.novaPoshtaDeliveredAt, novaPoshtaSyncedAt: order.novaPoshtaSyncedAt,
        novaPoshtaCodStatus: order.novaPoshtaCodStatus, novaPoshtaCodStatusCode: order.novaPoshtaCodStatusCode,
      },
      data,
    });
    if (changed.count !== 1) continue;
    if (nextOrderStatus !== order.status) orderStatusChanged += 1;
    await emitOrderEvents(order, { ...order, ...data });
    updated += 1;
  }

  return NextResponse.json({
    success: true,
    checked: ttns.length,
    updated,
    errors,
    orderStatusChanged,
  });
}
