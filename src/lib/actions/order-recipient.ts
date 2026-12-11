"use server";

import { randomUUID } from "node:crypto";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { requireAdmin } from "./require-admin";
import { translations, type Locale } from "@/lib/i18n";
import { DELIVERY_LABELS, getCheckoutContactSchema } from "@/lib/validations/checkout";
import { validCitySelection, validWarehouseSelection } from "@/lib/np-selection";
import { canEditOrderRecipient, editableRecipientWhere, orderContactEmail } from "@/lib/order-recipient";

export async function saveOrderRecipient(id: string, revision: number, input: unknown, locale: Locale): Promise<
  { success: true; error?: never } | { success?: never; error: string }
> {
  const admin = await requireAdmin();
  const language = locale === "en" ? "en" : "ua";
  const { orderRecipient: copy, checkout } = translations[language];
  const schema = getCheckoutContactSchema(language).extend({
    delivery: z.object({
      method: z.enum(["np_warehouse", "np_parcel_locker"]),
      city: z.string().trim().min(2).max(500),
      cityRef: z.string().max(36),
      cityProof: z.string().max(80),
      branch: z.string().trim().min(1).max(500),
      branchRef: z.string().max(36),
      branchProof: z.string().max(80),
    }).optional(),
  });
  const parsed = schema.safeParse(input);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    return { error: issue.path[0] === "delivery" ? checkout.lookup.invalidSelection : issue.message };
  }
  if (typeof id !== "string" || !Number.isSafeInteger(revision) || revision < 0) return { error: copy.changed };

  try {
    const result = await prisma.$transaction(async tx => {
      const order = await tx.order.findUnique({ where: { id } });
      if (!order || !canEditOrderRecipient(order)) return { error: copy.locked };
      if (order.recipientRevision !== revision) return { error: copy.changed };

      const { delivery, customerName, customerSurname, customerPhone, customerEmail } = parsed.data;
      let destination = {};
      if (delivery) {
        const { method, city, cityRef, cityProof, branch, branchRef, branchProof } = delivery;
        if ((order.deliveryMethod !== "np_warehouse" && order.deliveryMethod !== "np_parcel_locker") ||
            !order.shippingCost.isZero() || !order.total.equals(order.subtotal)) return { error: copy.deliveryLocked };
        const sameCity = cityRef === order.novaPoshtaCityRef && city === (order.novaPoshtaCity ?? order.city);
        if ((!sameCity && !validCitySelection(cityRef, city, cityProof)) ||
            !validWarehouseSelection(cityRef, branchRef, method, branch, branchProof)) {
          return { error: checkout.lookup.invalidSelection };
        }
        destination = {
          deliveryMethod: method, city, shippingAddress: `${DELIVERY_LABELS[method]}: ${city}, ${branch}`, postalCode: branchRef,
          novaPoshtaCity: city, novaPoshtaCityRef: cityRef, novaPoshtaBranch: branch, novaPoshtaBranchRef: branchRef,
        };
      }

      const email = customerEmail ?? "";
      const data = {
        customerName: `${customerName} ${customerSurname}`, customerFirstName: customerName, customerLastName: customerSurname,
        customerPhone, ...destination,
        ...(email === orderContactEmail(order) ? {} : { orderContactEmail: email }),
      };
      const changes = Object.fromEntries(Object.entries(data).flatMap(([key, after]) => {
        const before = key === "orderContactEmail" ? orderContactEmail(order) : order[key as keyof typeof data];
        return before === after ? [] : [[key, { before, after }]];
      }));
      if (!Object.keys(changes).length) return { success: true } as const;
      const saved = await tx.order.updateMany({
        where: {
          id, recipientRevision: revision, checkoutAcceptance: order.checkoutAcceptance, number: order.number,
          ...(delivery && { shippingCost: order.shippingCost, subtotal: order.subtotal, total: order.total }),
          ...editableRecipientWhere,
        },
        data: { ...data, recipientRevision: { increment: 1 } },
      });
      if (saved.count !== 1) return { error: copy.changed };
      // The application role can append audit rows but cannot read or alter them.
      await tx.orderRecipientCorrection.createMany({ data: { id: randomUUID(), orderId: id, adminId: admin.id, changes } });
      return { success: true } as const;
    });
    if (result.success) revalidatePath(`/admin/orders/${id}`);
    return result;
  } catch {
    return { error: copy.error };
  }
}
