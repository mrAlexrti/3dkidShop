export const dynamic = "force-dynamic";

import { prisma } from "@/lib/prisma";
import { requireAdmin } from "@/lib/actions/require-admin";
import { confirmedCollectionOrderWhere, operationalOrderWhere } from "@/lib/payments/acceptance";
import { OrderStatusSummary } from "@/components/admin/order-status-summary";
import { formatPrice } from "@/lib/utils";
import { getT, getLocale } from "@/lib/i18n-server";
import { Package, FolderTree, ShoppingCart, TrendingUp } from "lucide-react";
import { formatOrderReference } from "@/lib/order-reference";
import { formatManagerDateTime } from "@/lib/date-time";

export default async function AdminDashboard() {
  await requireAdmin();
  const t = await getT();
  const locale = await getLocale();
  const [productsCount, categoriesCount, ordersCount, orders, collections] = await Promise.all([
    prisma.product.count(),
    prisma.category.count(),
    prisma.order.count({ where: operationalOrderWhere }),
    prisma.order.findMany({ where: operationalOrderWhere, orderBy: { createdAt: "desc" }, take: 5 }),
    prisma.order.aggregate({ where: confirmedCollectionOrderWhere, _sum: { total: true } }),
  ]);

  const stats = [
    { label: t.admin.dashboard.products, value: productsCount, icon: Package },
    { label: t.admin.dashboard.categories, value: categoriesCount, icon: FolderTree },
    { label: t.admin.dashboard.orders, value: ordersCount, icon: ShoppingCart },
    { label: t.admin.dashboard.collections, detail: t.admin.dashboard.collectionsDetail, value: formatPrice(Number(collections._sum.total ?? 0)), icon: TrendingUp },
  ];

  return (
    <div>
      <h1 className="font-display text-3xl">{t.admin.dashboard.title}</h1>

      <div className="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {stats.map((s) => (
          <div key={s.label} className="glass rounded-xl2 p-5 shadow-soft">
            <s.icon className="text-pink-500" size={22} />
            <p className="mt-3 text-2xl font-semibold">{s.value}</p>
            <p className="text-sm text-ink/50">{s.label}</p>
            {s.detail && <p className="mt-1 text-xs text-ink/60">{s.detail}</p>}
          </div>
        ))}
      </div>

      <div className="mt-10">
        <h2 className="mb-4 font-display text-xl">{t.admin.dashboard.recentOrders}</h2>
        <div tabIndex={0} role="region" aria-label={t.admin.dashboard.recentOrders} className="glass overflow-x-auto rounded-xl2 shadow-soft">
          <table className="w-full min-w-[640px] text-left text-sm lg:min-w-0">
            <thead className="bg-pink-50/60 text-ink/60">
              <tr>
                <th className="px-4 py-3">{t.admin.dashboard.thNumber}</th>
                <th className="px-4 py-3">{t.admin.dashboard.thCustomer}</th>
                <th className="px-4 py-3">{t.admin.dashboard.thStatus}</th>
                <th className="px-4 py-3">{t.admin.dashboard.thTotal}</th>
              </tr>
            </thead>
            <tbody>
              {orders.map((o) => (
                <tr key={o.id} className="border-t border-pink-100">
                  <td className="px-4 py-3">{formatOrderReference(o.number, locale)}<time className="mt-1 block text-xs text-ink/60" dateTime={o.createdAt.toISOString()}>{formatManagerDateTime(o.createdAt, locale)}</time></td>
                  <td className="px-4 py-3">{o.customerName}</td>
                  <td className="px-4 py-3"><OrderStatusSummary order={o} locale={locale} /></td>
                  <td className="px-4 py-3 font-medium">{formatPrice(Number(o.total))}</td>
                </tr>
              ))}
              {orders.length === 0 && (
                <tr>
                  <td colSpan={4} className="px-4 py-6 text-center text-ink/40">
                    {t.admin.dashboard.noOrders}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
