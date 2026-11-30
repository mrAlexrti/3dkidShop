"use client";

import { useForm, useWatch } from "react-hook-form";
import type { Control, FieldErrors } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { CHECKOUT_COMMENT_LIMIT, checkoutFieldMessage, getCheckoutSchema, type CheckoutErrorField, type CheckoutInput } from "@/lib/validations/checkout";
import { Button } from "@/components/ui/button";
import { CartAmount } from "@/components/cart/cart-readiness";
import { refreshAccountCart, useCartStore } from "@/store/cart-store";
import { broadcastCart, CART_SYNC_KEY } from "@/lib/customer/guest-cart";
import { createOrder } from "@/lib/actions/create-order";
import { onlineCheckoutKey, rememberCheckoutResult, checkoutRetrySource } from "@/lib/payments/checkout-session";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { toast } from "sonner";
import { useEffect, useState, useMemo, useRef } from "react";
import { Clock, HeartHandshake, MapPin, Loader2, Search } from "lucide-react";
import { cn } from "@/lib/utils";

import { useLangStore } from "@/store/lang-store";
import { useCitySearch, useWarehouses } from "./use-np-lookups";
import { warehouseLabel } from "@/lib/np-warehouse-types";
import type { NPCity, NPWarehouse } from "@/lib/np-warehouse-types";

function PaymentBtn({
  id, label, icon, control, setValue,
}: {
  id: CheckoutInput["paymentMethod"];
  label: string;
  icon: string;
  control: Control<CheckoutInput>;
  setValue: (name: "paymentMethod", v: CheckoutInput["paymentMethod"]) => void;
}) {
  const current = useWatch({ control, name: "paymentMethod" });
  return (
    <button
      type="button"
      aria-pressed={current === id}
      onClick={() => setValue("paymentMethod", id)}
      className={cn(
        "flex flex-col items-center gap-1 rounded-xl border-2 px-3 py-3 text-xs font-medium transition-all",
        current === id
          ? "border-pink-500 bg-pink-50 text-pink-600"
          : "border-ink/10 bg-white text-ink/60 hover:border-pink-300"
      )}
    >
      <span className="text-2xl">{icon}</span>
      {label}
    </button>
  );
}

function DeliveryBtn({
  id, label, icon, control, setValue,
}: {
  id: CheckoutInput["deliveryType"];
  label: string;
  icon: string;
  control: Control<CheckoutInput>;
  setValue: (id: CheckoutInput["deliveryType"]) => void;
}) {
  const current = useWatch({ control, name: "deliveryType" });
  return (
    <button
      type="button"
      aria-pressed={current === id}
      onClick={() => setValue(id)}
      className={cn(
        "flex flex-col items-center gap-1 rounded-xl border-2 px-3 py-3 text-xs font-medium transition-all",
        current === id
          ? "border-pink-500 bg-pink-50 text-pink-600"
          : "border-ink/10 bg-white text-ink/60 hover:border-pink-300"
      )}
    >
      <span className="text-2xl">{icon}</span>
      {label}
    </button>
  );
}

const inp =
  "w-full rounded-xl border border-ink/10 bg-white px-4 py-2.5 text-sm outline-none focus:border-pink-400 disabled:opacity-60";

const NUM_STYLES = "flex h-7 w-7 items-center justify-center rounded-full bg-pink-500 text-xs font-bold text-white";
const fieldTargets = {
  customerName: "#customerName", customerSurname: "#customerSurname", customerPhone: "#customerPhone", customerEmail: "#customerEmail",
  deliveryType: ".sf-delivery-options button", npCityName: "#np-city", npWarehouseRef: "#np-warehouse",
  npWarehouseAddress: "#np-warehouse", npWarehouseSelection: "#np-warehouse", npCourierAddress: "#np-courier",
  paymentMethod: "#checkout-payment-options button", comment: "#checkout-comment",
} satisfies Record<CheckoutErrorField, string>;

const commentDraftKey = "3dkid:checkout-comment";
function commentDraftContext() {
  const cart = useCartStore.getState();
  return { scope: cart.accountScope, revision: cart.checkoutRevision };
}

export function CheckoutForm({ onlineCardEnabled, contact }: { onlineCardEnabled: boolean; contact?: import("@/lib/validations/checkout").CheckoutContact }) {
  const { t, locale } = useLangStore();
  const c = t.checkout;
  const schema = useMemo(() => getCheckoutSchema(locale), [locale]);
  const { clear, ready, verifyCart } = useCartStore();
  const router = useRouter();
  const submitLock = useRef(false);
  const form = useRef<HTMLFormElement>(null);
  const [submitting, setSubmitting] = useState(false);

  const citySearch = useCitySearch();
  const wh = useWarehouses();

  const [cityText, setCityText] = useState("");
  const [cityPicked, setCityPicked] = useState(false);
  const [warehouseText, setWarehouseText] = useState("");
  const [warehousePicked, setWarehousePicked] = useState(false);

  const {
    register,
    handleSubmit,
    setValue,
    setError,
    clearErrors,
    control,
    formState: { errors },
  } = useForm<CheckoutInput>({
    resolver: zodResolver(schema),
    shouldFocusError: false,
    defaultValues: {
      ...contact,
      deliveryType:  "np_warehouse",
      paymentMethod: onlineCardEnabled ? "card_online" : "cash_on_delivery",
    },
  });

  const deliveryType = useWatch({ control, name: "deliveryType" });
  const npCityRef    = useWatch({ control, name: "npCityRef" }) ?? "";
  const warehouseDeliveryType = deliveryType === "np_parcel_locker" ? "np_parcel_locker" : "np_warehouse";
  const comment = register("comment");

  useEffect(() => {
    const { scope, revision } = commentDraftContext();
    try {
      const draft = JSON.parse(sessionStorage.getItem(commentDraftKey) ?? "null");
      if (scope !== undefined && draft?.scope === scope && draft?.revision === revision &&
          typeof draft.comment === "string" && draft.comment.length <= CHECKOUT_COMMENT_LIMIT) setValue("comment", draft.comment);
    } catch { /* The form still works if tab storage is unavailable. */ }
  }, [setValue]);

  function pickCity(c: NPCity) {
    clearErrors(["npWarehouseRef", "npWarehouseAddress", "npWarehouseSelection"]);
    setValue("npCityRef",  c.Ref,         { shouldValidate: true });
    setValue("npCityName", c.Description, { shouldValidate: true });
    setValue("npWarehouseRef", "");
    setValue("npWarehouseSelection", "");
    setValue("npWarehouseAddress", "");
    setCityText(c.Description);
    setCityPicked(true);
    setWarehouseText("");
    setWarehousePicked(false);
    citySearch.clear();
    wh.clear();

  }

  function changeDelivery(id: CheckoutInput["deliveryType"]) {
    clearErrors(["deliveryType", "npWarehouseRef", "npWarehouseAddress", "npWarehouseSelection", "npCourierAddress"]);
    setValue("deliveryType", id);
    setValue("npWarehouseRef", "");
    setValue("npWarehouseSelection", "");
    setValue("npWarehouseAddress", "");
    setWarehouseText("");
    setWarehousePicked(false);
    wh.clear();
  }

  function pickWarehouse(w: NPWarehouse) {
    const label = warehouseLabel(w);
    setValue("npWarehouseRef", w.Ref, { shouldValidate: true });
    setValue("npWarehouseSelection", w.selection ?? "", { shouldValidate: true });
    setValue("npWarehouseAddress", label, { shouldValidate: true });
    setWarehouseText(label);
    setWarehousePicked(true);
    wh.clear();
  }

  const onSubmit = async (data: CheckoutInput) => {
    const reviewed = useCartStore.getState();
    if (submitLock.current || !reviewed.ready()) return;
    submitLock.current = true;
    setSubmitting(true);
    try {
      const verified = await verifyCart(locale, true);
      const snapshot = useCartStore.getState();
      if (reviewed.accountScope !== snapshot.accountScope) return;
      if (reviewed.accountScope && reviewed.accountRevision !== snapshot.accountRevision) {
        toast.error(t.cart.sync.conflict);
        return;
      }
      if (!verified) return;
      const items = snapshot.items;
      const checkoutRevision = snapshot.checkoutRevision;
      const retryKey = data.paymentMethod === "card_online" && !snapshot.accountScope
        ? await onlineCheckoutKey(data, items, checkoutRevision) : undefined;
      if (!useCartStore.getState().ready() || useCartStore.getState().checkoutRevision !== checkoutRevision || useCartStore.getState().items !== items) return;
      const proof = snapshot.accountScope ? { scope: snapshot.accountScope, revision: snapshot.accountRevision } : undefined;
      const result = await createOrder(data, items, locale, retryKey, proof ? undefined : checkoutRetrySource(retryKey), true, proof);
      if (snapshot.accountScope !== useCartStore.getState().accountScope) return;
      if (result.success) {
        if (retryKey) rememberCheckoutResult(retryKey, result.resultUrl);
        if (proof) {
          broadcastCart(CART_SYNC_KEY);
          if (!result.payment) void refreshAccountCart();
        }
        if (result.payment) {
          toast.message(c.feedback.redirect);
          window.location.assign(result.payment.pageUrl);
          return;
        }
        try { sessionStorage.removeItem(commentDraftKey); } catch { /* Storage is optional. */ }
        if (data.paymentMethod === "card_online") { router.push(result.resultUrl); return; }
        if (!proof && useCartStore.getState().accountScope === null && useCartStore.getState().checkoutRevision === checkoutRevision && useCartStore.getState().items === items) clear();
        toast.success(result.emailSent ? c.feedback.emailed : c.feedback.created);
        router.push(result.resultUrl);
      } else {
        const pendingPaymentUrl = result.pendingPaymentUrl;
        if (result.field) {
          setError(result.field, { type: "server" });
          form.current?.querySelector<HTMLElement>(fieldTargets[result.field])?.focus();
        } else if (pendingPaymentUrl) {
          toast.error(result.error, { action: { label: c.pendingPaymentStatus, onClick: () => router.push(pendingPaymentUrl) } });
        } else toast.error(result.error);
        void verifyCart(locale, true);
      }
    } catch {
      toast.error(c.feedback.failed);
    } finally {
      submitLock.current = false;
      setSubmitting(false);
    }
  };

  const errorText = (field: CheckoutErrorField) => checkoutFieldMessage(locale, field, deliveryType);
  const warehouseError = errors.npWarehouseSelection ? "npWarehouseSelection" :
    errors.npWarehouseRef || errors.npWarehouseAddress ? "npWarehouseRef" : null;
  const errorAttributes = (id: string, invalid: boolean) => ({ "aria-invalid": invalid, "aria-describedby": invalid ? id + "-error" : undefined });
  const focusInvalid = (invalid: FieldErrors<CheckoutInput>) => {
    for (const field of Object.keys(fieldTargets) as CheckoutErrorField[]) {
      const target = invalid[field] && form.current?.querySelector<HTMLElement>(fieldTargets[field]);
      if (target) {
        target.focus();
        return;
      }
    }
  };

  return (
    <form ref={form} noValidate onSubmit={handleSubmit(onSubmit, focusInvalid)} className="sf-checkout-form space-y-6">

      {/* 1. Контактні дані */}
      <section className="glass rounded-xl2 p-6 shadow-soft">
        <h2 className="mb-5 font-display text-xl flex items-center gap-2">
          <span className={NUM_STYLES}>1</span> {c.contact.title}
        </h2>
        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <label htmlFor="customerName" className="mb-1 block text-xs font-medium text-ink/60">{c.contact.name}</label>
            <input required placeholder={c.contact.name} className={inp} id="customerName" autoComplete="given-name" aria-invalid={!!errors.customerName} aria-describedby={errors.customerName ? "customerName-error" : undefined} {...register("customerName")} />
            {errors.customerName && <p id="customerName-error" role="alert" className="mt-1 text-xs text-pink-600">{errorText("customerName")}</p>}
          </div>
          <div>
            <label htmlFor="customerSurname" className="mb-1 block text-xs font-medium text-ink/60">{c.contact.surname}</label>
            <input required placeholder={c.contact.surname} className={inp} id="customerSurname" autoComplete="family-name" aria-invalid={!!errors.customerSurname} aria-describedby={errors.customerSurname ? "customerSurname-error" : undefined} {...register("customerSurname")} />
            {errors.customerSurname && <p id="customerSurname-error" role="alert" className="mt-1 text-xs text-pink-600">{errorText("customerSurname")}</p>}
          </div>
          <div>
            <label htmlFor="customerPhone" className="mb-1 block text-xs font-medium text-ink/60">{c.contact.phone}</label>
            <input required type="tel" placeholder="+380 XX XXX XX XX" className={inp} id="customerPhone" autoComplete="tel" aria-invalid={!!errors.customerPhone} aria-describedby={errors.customerPhone ? "customerPhone-error" : undefined} {...register("customerPhone")} />
            {errors.customerPhone && <p id="customerPhone-error" role="alert" className="mt-1 text-xs text-pink-600">{errorText("customerPhone")}</p>}
          </div>
          <div>
            <label htmlFor="customerEmail" className="mb-1 block text-xs font-medium text-ink/60">{t.account.optionalEmail}</label>
            <input type="email" placeholder="you@example.com" className={inp} id="customerEmail" autoComplete="email" aria-invalid={!!errors.customerEmail} aria-describedby={errors.customerEmail ? "customerEmail-error" : undefined} {...register("customerEmail")} />
            {errors.customerEmail && <p id="customerEmail-error" role="alert" className="mt-1 text-xs text-pink-600">{errorText("customerEmail")}</p>}
          </div>
        </div>
      </section>

      {/* 2. Доставка */}
      <section className="glass rounded-xl2 p-6 shadow-soft">
        <h2 className="mb-5 font-display text-xl flex items-center gap-2">
          <span className={NUM_STYLES}>2</span> {c.delivery.title}
        </h2>

        {/* Тип */}
        <div role="group" aria-label={c.delivery.title} {...errorAttributes("checkout-delivery-options", !!errors.deliveryType)} className="sf-delivery-options mb-5 grid grid-cols-3 gap-2">
          <DeliveryBtn id="np_warehouse"     label={c.delivery.warehouse} icon="🏢" control={control} setValue={changeDelivery} />
          <DeliveryBtn id="np_parcel_locker" label={c.delivery.locker}   icon="📦" control={control} setValue={changeDelivery} />
          <DeliveryBtn id="np_courier"       label={c.delivery.courier}  icon="🚚" control={control} setValue={changeDelivery} />
        </div>

        {errors.deliveryType && <p id="checkout-delivery-options-error" role="alert" className="mb-4 text-xs text-pink-600">{errorText("deliveryType")}</p>}
        {/* Поиск города */}
        <div className="relative mb-4">
          <label htmlFor="np-city" className="mb-1 flex items-center gap-1 text-xs font-medium text-ink/60">
            <MapPin size={12} /> {c.delivery.city}
          </label>
          <div className="relative">
            <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-ink/30" />
            <input
              value={cityText}
              onChange={(e) => {
                clearErrors(["npWarehouseRef", "npWarehouseAddress", "npWarehouseSelection"]);
                setCityText(e.target.value);
                setCityPicked(false);
                setValue("npCityRef", "");
                setValue("npCityName", e.target.value, { shouldValidate: true });
                setValue("npWarehouseRef", "");
                setValue("npWarehouseSelection", "");
                setValue("npWarehouseAddress", "");
                setWarehouseText("");
                setWarehousePicked(false);
                wh.clear();
                citySearch.search(e.target.value);
              }}
              required id="np-city" placeholder={c.delivery.cityHint} {...errorAttributes("np-city", !!errors.npCityName)}
              className={cn(inp, "pl-9")}
              autoComplete="off"
            />
            {citySearch.loading && (
              <span role="status" className="absolute right-3 top-1/2 -translate-y-1/2">
                <Loader2 size={14} aria-hidden="true" className="animate-spin text-pink-400" />
                <span className="sr-only">{c.delivery.loading}</span>
              </span>
            )}
          </div>
          {errors.npCityName && <p id="np-city-error" role="alert" className="mt-1 text-xs text-pink-600">{errorText("npCityName")}</p>}
          {citySearch.error && <p className="mt-1 text-xs text-pink-600">{c.lookup.unavailable}</p>}
          {citySearch.error && <button type="button" className="text-sm underline" onClick={() => citySearch.search(cityText)}>{c.lookup.retry}</button>}
          {!cityPicked && !citySearch.error && !citySearch.loading && cityText.trim().length >= 2 && citySearch.cities.length === 0 &&
            <p className="mt-1 text-xs text-ink/60">{c.lookup.noCities}</p>}

          {citySearch.cities.length > 0 && !cityPicked && (
            <ul className="absolute left-0 right-0 top-full z-30 mt-1 max-h-52 overflow-y-auto rounded-xl border border-pink-100 bg-white shadow-lg">
              {citySearch.cities.map((c, i) => (
                <li key={i}>
                  <button
                    type="button"
                    className="w-full px-4 py-2.5 text-left text-sm hover:bg-pink-50"
                    onClick={() => pickCity(c)}
                  >
                    {c.Description}
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>

        {/* Відділення / поштомат */}
        {(npCityRef || cityText.trim().length >= 2) && deliveryType !== "np_courier" && (
          <div className="mb-3">
            <label htmlFor="np-warehouse" className="mb-1 block text-xs font-medium text-ink/60">
              {deliveryType === "np_parcel_locker" ? c.delivery.locker : c.delivery.warehouse}
            </label>
            {wh.loading && <p role="status" className="mb-1 flex items-center gap-2 text-xs text-ink/60"><Loader2 size={14} className="animate-spin" />{c.delivery.loading}</p>}
            {(wh.error && !wh.hasMore) || !npCityRef ? (
              <input
                className={inp}
                required id="np-warehouse" {...errorAttributes("np-warehouse", !!warehouseError)} placeholder={deliveryType === "np_parcel_locker" ? c.lookup.manualLocker : c.lookup.manualBranch}
                value={warehouseText}
                onChange={(e) => {
                  clearErrors("npWarehouseSelection");
                  setWarehouseText(e.target.value);
                  setValue("npWarehouseRef", e.target.value ? "manual" : "", { shouldValidate: true });
                  setValue("npWarehouseSelection", "");
                  setValue("npWarehouseAddress", e.target.value, { shouldValidate: true });
                }}
              />
            ) : (
              <>
                <div className="relative">
                  <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-ink/30" />
                  <input
                    required id="np-warehouse" value={warehouseText} {...errorAttributes("np-warehouse", !!warehouseError)}
                    className={cn(inp, "pl-9")}
                    placeholder={
                      deliveryType === "np_parcel_locker"
                        ? c.lookup.lockerSearch
                        : c.lookup.branchSearch
                    }
                    autoComplete="off"
                    onChange={(e) => {
                      clearErrors("npWarehouseSelection");
                      const nextValue = e.target.value;
                      setWarehouseText(nextValue);
                      setWarehousePicked(false);
                      setValue("npWarehouseRef", "");
                      setValue("npWarehouseSelection", "");
                      setValue("npWarehouseAddress", nextValue, { shouldValidate: true });
                      wh.search(npCityRef, nextValue, warehouseDeliveryType);
                    }}
                  />
                  {wh.warehouses.length > 0 && !warehousePicked && (
                    <ul className="absolute left-0 right-0 top-full z-30 mt-1 max-h-60 overflow-y-auto rounded-xl border border-pink-100 bg-white shadow-lg">
                      {wh.warehouses.map((w) => (
                        <li key={w.Ref}>
                          <button
                            type="button"
                            className="w-full px-4 py-2.5 text-left text-sm hover:bg-pink-50"
                            onClick={() => pickWarehouse(w)}
                          >
                            {warehouseLabel(w)}
                          </button>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
                {warehouseText.trim().length > 0 && !wh.loading && !warehousePicked && wh.warehouses.length === 0 && !wh.error && !wh.hasMore && !wh.limited && (
                  <p className="mt-1 text-xs text-ink/60">{deliveryType === "np_parcel_locker" ? c.lookup.noLockers : c.lookup.noBranches}</p>
                )}
              </>
            )}
            {wh.error && <p className="mt-1 text-xs text-pink-600">{c.lookup.unavailable}</p>}
            {(wh.hasMore || wh.error) && !wh.loading && npCityRef && <button type="button" className="mt-1 text-sm underline" onClick={() => {
              if (wh.hasMore) wh.more();
              else {
                setValue("npWarehouseRef", "");
                setValue("npWarehouseSelection", "");
                wh.search(npCityRef, warehouseText, warehouseDeliveryType);
              }
            }}>{wh.error ? c.lookup.retry : c.lookup.more}</button>}
            {wh.limited && <p className="mt-1 text-xs text-ink/60">{c.lookup.limited}</p>}
            {warehouseError && (
              <p id="np-warehouse-error" role="alert" className="mt-1 text-xs text-pink-600">
                {errorText(warehouseError)}
              </p>
            )}
          </div>
        )}

        {deliveryType === "np_courier" && (
          <div>
            <label htmlFor="np-courier" className="mb-1 block text-xs font-medium text-ink/60">{c.delivery.address}</label>
            <input
              required id="np-courier" placeholder={c.delivery.addressHint} {...errorAttributes("np-courier", !!errors.npCourierAddress)}
              className={inp}
              {...register("npCourierAddress")}
            />
            {errors.npCourierAddress && <p id="np-courier-error" role="alert" className="mt-1 text-xs text-pink-600">{errorText("npCourierAddress")}</p>}
          </div>
        )}

        {/* Hidden fields */}
        <input type="hidden" {...register("npCityRef")} />
        <input type="hidden" {...register("npCityName")} />
        <input type="hidden" {...register("npWarehouseRef")} />
        <input type="hidden" {...register("npWarehouseSelection")} />
        <input type="hidden" {...register("npWarehouseAddress")} />
        <input type="hidden" {...register("deliveryType")} />

        <p className="mt-4 text-xs text-ink/40">
          {c.delivery.npNote}
        </p>
      </section>

      {/* 3. Оплата */}
      <section className="glass rounded-xl2 p-6 shadow-soft">
        <h2 className="mb-5 font-display text-xl flex items-center gap-2">
          <span className={NUM_STYLES}>3</span> {c.payment.title}
        </h2>
        <div id="checkout-payment-options" role="group" aria-label={c.payment.title} {...errorAttributes("checkout-payment-options", !!errors.paymentMethod)} className="grid gap-3 sm:grid-cols-2">
          {onlineCardEnabled && <PaymentBtn id="card_online"      label={c.payment.card} icon="💳" control={control} setValue={(_, v) => setValue("paymentMethod", v)} />}
          <PaymentBtn id="cash_on_delivery" label={c.payment.cash}    icon="💵" control={control} setValue={(_, v) => setValue("paymentMethod", v)} />
        </div>
        {errors.paymentMethod && <p id="checkout-payment-options-error" role="alert" className="mt-1 text-xs text-pink-600">{errorText("paymentMethod")}</p>}
        <input type="hidden" {...register("paymentMethod")} />
        <p className="mt-4 text-xs text-ink/40">
          {onlineCardEnabled ? c.payment.note : c.payment.unavailable}
        </p>
      </section>

      {/* 4. Коментар */}
      <section className="glass rounded-xl2 p-6 shadow-soft">
        <h2 className="mb-4 font-display text-xl flex items-center gap-2">
          <span className={NUM_STYLES}>4</span> {c.comment}
        </h2>
        <textarea
          id="checkout-comment" aria-label={c.comment} placeholder={c.commentHint}
          maxLength={CHECKOUT_COMMENT_LIMIT} {...errorAttributes("checkout-comment-error", !!errors.comment)}
          rows={3}
          className={inp}
          {...comment}
          onChange={(event) => {
            void comment.onChange(event);
            const context = commentDraftContext();
            if (context.scope === undefined) return;
            try {
              const value = event.target.value;
              if (value) sessionStorage.setItem(commentDraftKey, JSON.stringify({ ...context, comment: value }));
              else sessionStorage.removeItem(commentDraftKey);
            } catch { /* Keep the entered value in the active form. */ }
          }}
        />
        {errors.comment && <p id="checkout-comment-error" role="alert" className="mt-1 text-xs text-pink-600">{errorText("comment")}</p>}
      </section>

      <div className="sf-checkout-information">
        {(["/delivery-payment", "/privacy"] as const).map((href) => {
          const title = href === "/delivery-payment" ? t.pages.deliveryPayment.title : t.pages.privacy.title;
          return <Link key={href} href={href} target="_blank" rel="noopener noreferrer" prefetch={false}>
            {title}<span className="sr-only"> ({t.pages.opensInNewTab})</span>
          </Link>;
        })}
      </div>
      <section aria-labelledby="checkout-lead-time-heading" className="space-y-2.5 rounded-xl border border-pink-100 bg-pink-50 p-4 text-sm leading-relaxed text-ink/80">
        <h2 id="checkout-lead-time-heading" className="flex items-center gap-2 font-semibold text-pink-900">
          <HeartHandshake size={16} className="shrink-0" aria-hidden="true" />
          {t.checkoutManufacturing.heading}
        </h2>
        <p>{t.checkoutManufacturing.intro}</p>
        <hr className="border-pink-200/60" />
        <div className="flex items-start gap-2">
          <Clock size={16} className="mt-0.5 shrink-0 text-pink-900" aria-hidden="true" />
          <div>
            <p>{t.checkoutManufacturing.leadPrefix}<strong className="font-bold text-ink">{t.checkoutManufacturing.leadEmphasis}</strong>.</p>
            <p className="mt-0.5 text-xs text-ink/70">{t.madeToOrder.transit}</p>
          </div>
        </div>
        <hr className="border-pink-200/60" />
        <p>{t.checkoutManufacturing.thanks}</p>
      </section>
      <Button type="submit" size="lg" className="w-full text-base" disabled={submitting || !ready()}>
        {submitting ? (
          <><Loader2 size={18} className="animate-spin" /> {c.submitting}</>
        ) : (
          <>{c.submit} — <CartAmount /></>
        )}
      </Button>
    </form>
  );
}
