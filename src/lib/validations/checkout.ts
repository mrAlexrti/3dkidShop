import { z } from "zod";
import { translations, type Locale } from "@/lib/i18n";
import { validPhone } from "@/lib/customer/form-validation";
import { isProviderRef } from "@/lib/np-warehouse-types";

export const CHECKOUT_COMMENT_LIMIT = 800;

export function getCheckoutContactSchema(locale: Locale = "ua") {
  const message = translations[locale].checkout.validation;
  return z.object({
    customerName: z.string({ error: message.name }).trim().min(2, message.name),
    customerSurname: z.string({ error: message.surname }).trim().min(2, message.surname),
    customerEmail: z.string({ error: message.email }).trim().max(254, message.email).refine((value) => !value || z.string().email().safeParse(value).success, message.email).optional(),
    customerPhone: z.string({ error: message.phone }).trim().refine(validPhone, message.phone),
  });
}

export function getCheckoutSchema(locale: Locale = "ua") {
  const message = translations[locale].checkout.validation;
  return getCheckoutContactSchema(locale).extend({
  deliveryType: z.enum(["np_warehouse", "np_parcel_locker", "np_courier"], { error: message.deliveryType }),

  npCityRef: z.string().optional(),
  npCitySelection: z.string().max(80, message.city).optional(),
  npCityName: z.string({ error: message.city }).trim().min(2, message.city),
  npWarehouseRef: z.string().optional(),
  npWarehouseAddress: z.string().optional(),
  npWarehouseSelection: z.string().max(80, translations[locale].checkout.lookup.invalidSelection).optional(),
  npCourierAddress: z.string().optional(),

  paymentMethod: z.enum(["card_online", "cash_on_delivery", "pay_on_pickup"], { error: message.paymentMethod }),

  comment: z.string().max(CHECKOUT_COMMENT_LIMIT, message.comment).optional(),
}).superRefine((data, ctx) => {
  const pickup = data.deliveryType !== "np_courier";
  if (pickup && (!isProviderRef(data.npCityRef) || !data.npCitySelection)) {
    ctx.addIssue({ code: "custom", path: ["npCityName"], message: translations[locale].checkout.lookup.selectCity });
  }
  if (pickup && (!isProviderRef(data.npWarehouseRef) || !data.npWarehouseSelection)) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ["npWarehouseRef"],
      message: data.deliveryType === "np_parcel_locker" ? message.locker : message.branch,
    });
  }

  if (pickup && !data.npWarehouseAddress?.trim()) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ["npWarehouseAddress"],
      message: data.deliveryType === "np_parcel_locker" ? message.locker : message.branch,
    });
  }

  if (data.deliveryType === "np_courier" && !data.npCourierAddress?.trim()) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ["npCourierAddress"],
      message: message.address,
    });
  }
});
}

export const checkoutSchema = getCheckoutSchema();

export type CheckoutInput = z.infer<typeof checkoutSchema>;
export type CheckoutContact = Pick<CheckoutInput, "customerName" | "customerSurname" | "customerPhone" | "customerEmail">;

const checkoutFieldKeys = {
  customerName: "name", customerSurname: "surname", customerEmail: "email", customerPhone: "phone",
  npCityName: "city", npCourierAddress: "address", npWarehouseRef: "branch", npWarehouseAddress: "branch",
  npWarehouseSelection: "branch", deliveryType: "deliveryType", paymentMethod: "paymentMethod", comment: "comment",
} as const satisfies Partial<Record<keyof CheckoutInput, keyof typeof translations.ua.checkout.validation>>;

export type CheckoutErrorField = keyof typeof checkoutFieldKeys;
export function checkoutErrorField(field: unknown): CheckoutErrorField | undefined {
  return typeof field === "string" && Object.hasOwn(checkoutFieldKeys, field) ? field as CheckoutErrorField : undefined;
}

export function checkoutFieldMessage(locale: Locale, field: CheckoutErrorField, deliveryType: unknown) {
  const { validation, lookup } = translations[locale].checkout;
  if (field === "npWarehouseSelection") return lookup.invalidSelection;
  const key = checkoutFieldKeys[field];
  return validation[key === "branch" && deliveryType === "np_parcel_locker" ? "locker" : key];
}

export const DELIVERY_LABELS: Record<CheckoutInput["deliveryType"], string> = {
  np_warehouse: "Нова Пошта — відділення",
  np_parcel_locker: "Нова Пошта — поштомат",
  np_courier: "Кур'єр Нова Пошта",
};

export const PAYMENT_LABELS: Record<CheckoutInput["paymentMethod"], string> = {
  card_online: "Оплата карткою онлайн",
  cash_on_delivery: "Накладений платіж",
  pay_on_pickup: "Оплата при отриманні",
};
