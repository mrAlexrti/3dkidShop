"use client";

import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { translations, type Locale } from "@/lib/i18n";
import { NP_WAYBILL_REVIEW } from "@/lib/np-shipment";

const packageFields = [
  { name: "weight", min: 0.1, max: 20, step: "any" },
  { name: "length", min: 1, max: 60, step: "any" },
  { name: "width", min: 1, max: 40, step: "any" },
  { name: "height", min: 1, max: 30, step: "any" },
] as const;

export function CreateTtnButton({ orderId, locale, revision, locker }: {
  orderId: string; locale: Locale; revision: number; locker: boolean;
}) {
  const router = useRouter();
  const [loading, setLoading] = useState(false);
  const copy = translations[locale].statuses.waybill;
  const recovery = translations[locale].waybillRecovery;

  async function createTtn(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (loading) return;
    const form = new FormData(event.currentTarget);
    const packaging = locker ? Object.fromEntries(packageFields.map(({ name }) => [name, Number(form.get(name))])) : undefined;
    setLoading(true);
    try {
      const response = await fetch(`/api/admin/orders/${orderId}/create-ttn`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ revision, packaging }),
      });
      const data = await response.json();
      if (!response.ok || !data.success) {
        const preflight = recovery.preflight[data.error as keyof typeof recovery.preflight];
        const details = data.missingFields?.length ? ` (${data.missingFields.join(", ")})` : "";
        toast.error(preflight ?? (data.error === NP_WAYBILL_REVIEW ? copy.review : data.missingFields?.length ? copy.details + details : copy.failed));
        return;
      }
      toast.success(`${data.alreadyCreated ? copy.existing : copy.created} · ${data.ttn}`);
    } catch {
      toast.error(copy.review);
    } finally {
      router.refresh();
      setLoading(false);
    }
  }

  return (
    <form onSubmit={createTtn} className="space-y-3">
      {locker && (
        <fieldset disabled={loading} className="grid grid-cols-2 gap-2">
          <legend className="mb-2 text-sm font-medium">{recovery.package}</legend>
          {packageFields.map(({ name, ...limits }) =>
            <label key={name} className="grid gap-1 text-sm">
              {recovery[name]}
              <input required name={name} type="number" {...limits} className="min-w-0 rounded-xl border border-ink/20 bg-white px-3 py-2" />
            </label>
          )}
        </fieldset>
      )}
      <Button type="submit" size="lg" disabled={loading} className="w-full">{loading ? copy.creating : copy.create}</Button>
    </form>
  );
}
