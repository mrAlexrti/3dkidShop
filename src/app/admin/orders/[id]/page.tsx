export const dynamic = "force-dynamic";

import Link from "next/link";
import { requireAdmin } from "@/lib/actions/require-admin";
import { notFound } from "next/navigation";
import { CreateTtnButton } from "@/components/admin/create-ttn-button";
import { canCreateShipment, isPickupShipment, shipmentState } from "@/lib/np-shipment";
import { WaybillRecovery } from "@/components/admin/waybill-recovery";
import { WaybillAttemptDetails } from "@/components/admin/waybill-attempt-details";
import { readServerEnv } from "@/lib/server-env";
import { lockerOriginEnabled } from "@/lib/np-waybill-request";
import { getShipmentPreferences } from "@/lib/np-origin-settings";
import { storedAttempt } from "@/lib/np-waybill-reconciliation";
import { isProviderRef } from "@/lib/np-warehouse-types";
import { OrderStatusSelect } from "@/components/admin/order-status-select";
import { TakeOrderIntoWorkButton } from "@/components/admin/take-order-into-work-button";
import { prisma } from "@/lib/prisma";
import { isOperationalOrder } from "@/lib/payments/acceptance";
import { formatPrice } from "@/lib/utils";

import { orderSizeLabel } from "@/lib/product-variants";
import { OrderStatusSummary } from "@/components/admin/order-status-summary";
import { OrderReconciliationButton } from "@/components/admin/order-reconciliation-button";
import { canRefreshNovaPoshtaShipment } from "@/lib/np-tracking-reconciliation";
import { canRefreshMonoOrder } from "@/lib/payments/reconciliation";
import { getLocale } from "@/lib/i18n-server";
import { translations } from "@/lib/i18n";
import { statusLabels } from "@/lib/status";
import { formatOrderReference } from "@/lib/order-reference";
import { formatManagerDateTime } from "@/lib/date-time";
import { OrderRecipientEditor } from "@/components/admin/order-recipient-editor";
import { canEditOrderRecipient, orderContactEmail } from "@/lib/order-recipient";

function safeOptionLabel(optionsJson: string | null) {
  return orderSizeLabel(optionsJson) || "—";
}

export default async function AdminOrderDetailPage({ params }: { params: Promise<{ id: string }> }) {
  await requireAdmin();
  const { id } = await params;
  const locale = await getLocale();
  const statusCopy = translations[locale].statuses;
  const copy = translations[locale].orderRecipient;
  const contact = translations[locale].checkout.contact;
  const order = await prisma.order.findUnique({
    where: { id },
    include: { items: true },
  });
  if (!order || !isOperationalOrder(order)) notFound();

  const hasNovaPoshtaDelivery = order.deliveryMethod?.startsWith("np_") ?? false;
  const shipmentCopy = translations[locale].waybillRecovery;
  const labels = shipmentCopy.labels;
  const destinations = { np_warehouse: labels.branch, np_parcel_locker: labels.locker, np_courier: labels.courier };
  const method = order.deliveryMethod;
  const deliveryLabel = method && Object.hasOwn(destinations, method) ? destinations[method as keyof typeof destinations] : method || "—";
  const state = shipmentState(order);
  const attempt = storedAttempt(order.novaPoshtaAttemptDetails);
  const canEditRecipient = canEditOrderRecipient(order);
  const mayManageShipment = canCreateShipment(order);
  const hasPickupRefs = isProviderRef(order.novaPoshtaCityRef) && isProviderRef(order.novaPoshtaBranchRef);
  const pickupDelivery = isPickupShipment(order.deliveryMethod);
  const [legacyFirstName, ...legacyLastName] = order.customerName.trim().split(/\s+/);
  const email = orderContactEmail(order);
  const canCreateTtn = mayManageShipment && hasPickupRefs && (state === "ready" || state === "rejected");
  const preferences = canCreateTtn ? await getShipmentPreferences() : null;
  const origin = attempt.success ? attempt.data.origin : undefined;
  const originCopy = translations[locale].shipmentOrigin;
  const trackingUrl = order.novaPoshtaTtn
    ? `https://novaposhta.ua/tracking/?cargo_number=${encodeURIComponent(order.novaPoshtaTtn)}`
    : null;

  return (
    <div>
      <div className="flex flex-col items-start justify-between gap-4 lg:flex-row lg:items-center">
        <h1 className="min-w-0 font-display text-3xl [overflow-wrap:anywhere]">{formatOrderReference(order.number, locale)}</h1>
        <div className="flex flex-wrap items-center gap-3">
          <TakeOrderIntoWorkButton orderId={order.id} status={order.status} />
          <OrderStatusSelect orderId={order.id} status={order.status} />
        </div>
      </div>

      <p className="mt-3 text-sm text-ink/70">{translations[locale].notifications.created}: <time dateTime={order.createdAt.toISOString()}>{formatManagerDateTime(order.createdAt, locale)}</time> · {translations[locale].notifications.timezone}</p>
      <div className="glass mt-6 space-y-3 rounded-xl2 p-4">
        <OrderStatusSummary order={order} locale={locale} />
        {canRefreshMonoOrder(order) && <OrderReconciliationButton orderId={order.id} locale={locale} kind="payment" />}
      </div>
      <div className="mt-6 grid gap-6 lg:grid-cols-3">
        <div className="glass min-w-0 rounded-xl2 p-4 shadow-soft sm:p-6 lg:col-span-2">
          <h2 className="mb-4 font-display text-lg">Товари</h2>
          <div tabIndex={0} role="region" aria-label="Товари" className="overflow-x-auto">
          <table className="w-full min-w-[520px] text-left text-sm lg:min-w-0">
            <thead className="text-ink/50">
              <tr>
                <th className="pb-2">Товар</th>
                <th className="pb-2">Опції</th>
                <th className="pb-2">К-сть</th>
                <th className="pb-2">Сума</th>
              </tr>
            </thead>
            <tbody>
              {order.items.map((item) => (
                <tr key={item.id} className="border-t border-pink-100">
                  <td className="py-2">{item.productName}</td>
                  <td className="py-2 text-ink/50">{safeOptionLabel(item.optionsJson)}</td>
                  <td className="py-2">{item.quantity}</td>
                  <td className="py-2 font-medium">{formatPrice(Number(item.price) * item.quantity)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          </div>

          <div className="mt-4 space-y-1 border-t border-pink-100 pt-4 text-sm">
            <div className="flex justify-between">
              <span className="text-ink/50">Підсумок</span>
              <span>{formatPrice(Number(order.subtotal))}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-ink/50">Доставка</span>
              <span>{formatPrice(Number(order.shippingCost))}</span>
            </div>
            <div className="flex justify-between text-base font-semibold">
              <span>Разом</span>
              <span>{formatPrice(Number(order.total))}</span>
            </div>
          </div>
        </div>

        <div className="min-w-0 space-y-6 [overflow-wrap:anywhere]">
          <div className="glass rounded-xl2 p-4 shadow-soft sm:p-6">
            {canEditRecipient ? <OrderRecipientEditor id={order.id} revision={order.recipientRevision} locale={locale}
              firstName={order.customerFirstName ?? legacyFirstName} lastName={order.customerLastName ?? legacyLastName.join(" ")}
              phone={order.customerPhone} email={email} pickup={pickupDelivery && order.shippingCost.isZero() && order.total.equals(order.subtotal) ? {
                method: order.deliveryMethod as "np_warehouse" | "np_parcel_locker",
                city: order.novaPoshtaCity ?? order.city, cityRef: order.novaPoshtaCityRef ?? "",
                branch: order.novaPoshtaBranch ?? "", branchRef: order.novaPoshtaBranchRef ?? "",
              } : null} /> : <h2 className="mb-4 font-display text-lg">{copy.customer}</h2>}
            {pickupDelivery && !hasPickupRefs && <p className="mb-3 rounded-xl bg-amber-50 p-3 text-sm text-amber-900">{copy.incompletePickup}</p>}
            <dl className="space-y-2 text-sm">
              <div><dt className="text-ink/50">{contact.name}</dt><dd>{order.customerName}</dd></div>
              <div><dt className="text-ink/50">{copy.email}</dt><dd>{email || "—"}</dd></div>
              <div><dt className="text-ink/50">{contact.phone}</dt><dd>{order.customerPhone}</dd></div>
              <div><dt className="text-ink/50">Адреса</dt><dd>{order.shippingAddress}, {order.city}, {order.postalCode}</dd></div>
              <div><dt className="text-ink/50">Оплата</dt><dd>{order.paymentMethod}</dd></div>
              {order.comment && <div><dt className="text-ink/50">{translations[locale].checkout.comment}</dt><dd className="whitespace-pre-wrap">{order.comment}</dd></div>}
            </dl>
          </div>

          <div className="glass rounded-xl2 p-4 shadow-soft sm:p-6">
            <div className="mb-4 flex flex-wrap items-center justify-between gap-3 lg:flex-nowrap">
              <h2 className="font-display text-lg">{shipmentCopy.title}</h2>
              {order.novaPoshtaTtn && <span className="rounded-full bg-green-100 px-3 py-1 text-xs font-semibold text-green-700">{shipmentCopy.states.created}</span>}
            </div>

            <dl className="space-y-2 text-sm">
              <div><dt className="text-ink/50">{labels.type}</dt><dd>{deliveryLabel}</dd></div>
              <div><dt className="text-ink/50">{labels.city}</dt><dd>{order.novaPoshtaCity || order.city || "—"}</dd></div>
              <div><dt className="text-ink/50">City Ref</dt><dd className="break-all">{order.novaPoshtaCityRef || "—"}</dd></div>
              <div><dt className="text-ink/50">{labels.pickup}</dt><dd>{order.novaPoshtaBranch || order.shippingAddress || "—"}</dd></div>
              <div><dt className="text-ink/50">Branch Ref</dt><dd className="break-all">{order.novaPoshtaBranchRef || "—"}</dd></div>
              {(origin || state === "legacy" || state === "created") && <div>
                <dt className="text-ink/50">{state === "created" ? originCopy.used : originCopy.attempted}</dt>
                <dd className="break-words">{origin ? [
                  origin.method === "np_warehouse" ? originCopy.branch : originCopy.locker,
                  origin.city || origin.cityRef, origin.point || origin.pointRef,
                ].join(" · ") : originCopy.unavailable}</dd>
              </div>}
              <div><dt className="text-ink/50">{statusCopy.fields.delivery}</dt><dd>{statusLabels(order, locale).delivery}</dd></div>
              <div><dt className="text-ink/50">{labels.cod}</dt><dd>{order.novaPoshtaCodAmount ? formatPrice(Number(order.novaPoshtaCodAmount)) : "—"}</dd></div>
              <div><dt className="text-ink/50">{labels.delivered}</dt><dd>{formatManagerDateTime(order.novaPoshtaDeliveredAt, locale)}</dd></div>
              <div><dt className="text-ink/50">{labels.created}</dt><dd>{formatManagerDateTime(order.novaPoshtaCreatedAt, locale)}</dd></div>
              <div><dt className="text-ink/50">{labels.synced}</dt><dd>{formatManagerDateTime(order.novaPoshtaSyncedAt, locale)}</dd></div>
            </dl>
            <details className="mt-4 text-sm">
              <summary className="cursor-pointer text-ink/60">{statusCopy.providerDetails}</summary>
              <dl className="mt-2 space-y-2">
                <div><dt className="text-ink/50">{statusCopy.providerStatus}</dt><dd>{order.novaPoshtaStatus || "—"}</dd></div>
                <div><dt className="text-ink/50">{statusCopy.providerCode}</dt><dd>{order.novaPoshtaStatusCode || "—"}</dd></div>
                <div><dt className="text-ink/50">{statusCopy.providerCod}</dt><dd>{order.novaPoshtaCodStatus || "—"}</dd></div>
              </dl>
            </details>

            {order.novaPoshtaTtn ? (
              <div className="mt-4 rounded-2xl bg-pink-50 p-4 text-sm">
                <p className="font-semibold text-ink">{statusCopy.waybill.tracking} · {order.novaPoshtaTtn}</p>
                {trackingUrl && (
                  <Link href={trackingUrl} target="_blank" rel="noreferrer" className="mt-2 inline-block text-hot underline">
                    {statusCopy.waybill.openTracking}
                  </Link>
                )}
                {canRefreshNovaPoshtaShipment(order) && (
                  <div className="mt-3"><OrderReconciliationButton orderId={order.id} locale={locale} kind="shipment" /></div>
                )}
              </div>
            ) : (
              <div className="mt-4 space-y-3">
                {!hasNovaPoshtaDelivery && (
                  <p className="rounded-2xl bg-yellow-50 p-3 text-sm text-yellow-800">
                    {labels.none}
                  </p>
                )}
                {pickupDelivery && !hasPickupRefs && <p className="text-sm text-ink/60">{statusCopy.waybill.details}</p>}
                {pickupDelivery && <>
                  <dl className="space-y-1 text-sm">
                    <div><dt className="inline font-medium">{shipmentCopy.state} · </dt><dd className="inline">{shipmentCopy.states[state]}</dd></div>
                    <div><dt className="inline font-medium">{shipmentCopy.edit} · </dt><dd className="inline">{canEditRecipient ? shipmentCopy.allowed : shipmentCopy.unavailable}</dd></div>
                    <div><dt className="inline font-medium">{shipmentCopy.createAvailability} · </dt><dd className="inline">{canCreateTtn ? shipmentCopy.allowed : shipmentCopy.unavailable}</dd></div>
                  </dl>
                  {state === "inProgress" && <p className="text-sm" role="status">{shipmentCopy.active}</p>}
                  {(state === "unknown" || state === "legacy") && <p className="text-sm">{statusCopy.waybill.review}</p>}
                  {state === "legacy" && readServerEnv("NP_LEGACY_RECOVERY_ENABLED") !== "1" && <p className="text-sm">{shipmentCopy.legacy}</p>}
                  {mayManageShipment && (state === "unknown" || (state === "legacy" && readServerEnv("NP_LEGACY_RECOVERY_ENABLED") === "1")) &&
                    <WaybillRecovery key={order.recipientRevision} orderId={order.id} locale={locale} revision={order.recipientRevision}
                      allowManual={state === "legacy" && !order.novaPoshtaAttemptStartedAt && !order.novaPoshtaAttemptFinishedAt &&
                        order.novaPoshtaAttemptDetails === null}
                      allowLookup={state !== "legacy" || readServerEnv("NP_LEGACY_SENDER_PROFILE_CONFIRMED") === "1"}
                      documentReturned={attempt.success && Boolean(attempt.data.observedTtn || attempt.data.observedRef ||
                        attempt.data.diagnostic?.documentIdentifiersReturned)}
                      attemptId={order.novaPoshtaAttemptId} observedTtn={attempt.success ? attempt.data.observedTtn : undefined} />}
                </>}
                {preferences && <CreateTtnButton key={order.recipientRevision} orderId={order.id} locale={locale} revision={order.recipientRevision}
                  locker={order.deliveryMethod === "np_parcel_locker"} preferences={preferences}
                  allowsLockerOrigin={lockerOriginEnabled(order.deliveryMethod)} />}
              </div>
            )}

            <WaybillAttemptDetails order={order} locale={locale} />
            {order.novaPoshtaError && order.novaPoshtaTtn && (
              <p className="mt-4 rounded-2xl bg-red-50 p-3 text-sm text-red-700">{statusCopy.waybill.failed}</p>
            )}
           </div>
        </div>
      </div>
    </div>
  );
}
