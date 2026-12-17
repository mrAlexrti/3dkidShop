"use client";

import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { ShipmentOriginPicker, shipmentInput } from "@/components/admin/shipment-origin-picker";
import { translations, type Locale } from "@/lib/i18n";
import { NP_WAYBILL_REVIEW } from "@/lib/np-shipment";
import { lockerMeasures, savedOrigin, type OriginSelection, type ShipmentPreferences } from "@/lib/np-origin";

export function CreateTtnButton({ orderId, locale, revision, locker, preferences, allowsLockerOrigin }: {
  orderId: string; locale: Locale; revision: number; locker: boolean;
  preferences: ShipmentPreferences; allowsLockerOrigin: boolean;
}) {
  const router = useRouter();
  const [loading, setLoading] = useState(false);
  const [method, setMethod] = useState(preferences.preferred);
  const [choice, setChoice] = useState(savedOrigin(preferences, preferences.preferred) ? "saved" : preferences.preferred === "np_warehouse" ? "configured" : "selected");
  const [selection, setSelection] = useState<OriginSelection | null>(null);
  const [measurements, setMeasurements] = useState({ weight: "", length: "", width: "", height: "" });
  const copy = translations[locale].statuses.waybill;
  const recovery = translations[locale].waybillRecovery;
  const originCopy = translations[locale].shipmentOrigin;
  const saved = savedOrigin(preferences, method);
  const origin = choice === "selected" ? selection && { choice, selection } :
    choice === "saved" ? saved && { choice, method, cityRef: saved.cityRef, pointRef: saved.pointRef } :
      method === "np_warehouse" ? { choice } : null;
  const blocked = method === "np_parcel_locker" && !allowsLockerOrigin;
  const measured = locker || method === "np_parcel_locker";

  async function createTtn(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (loading || blocked || !origin) return;
    const form = new FormData(event.currentTarget);
    const packaging = measured ? Object.fromEntries(lockerMeasures.map(({ name }) => [name, Number(measurements[name])])) : undefined;
    setLoading(true);
    try {
      const response = await fetch(`/api/admin/orders/${orderId}/create-ttn`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ revision, packaging, origin, rememberOrigin: form.has("rememberOrigin") }),
      });
      const data = await response.json();
      if (!response.ok || !data.success) {
        const preflight = recovery.preflight[data.error as keyof typeof recovery.preflight];
        const details = data.missingFields?.length ? ` (${data.missingFields.join(", ")})` : "";
        const carrierErrors = Array.isArray(data.errorCodes) ? data.errorCodes.flatMap((code: unknown) =>
          typeof code === "string" && Object.hasOwn(recovery.carrierErrors, code) ?
            [recovery.carrierErrors[code as keyof typeof recovery.carrierErrors]] : []) : [];
        const message = preflight ?? (data.error === NP_WAYBILL_REVIEW ? copy.review : data.missingFields?.length ? copy.details + details : copy.failed);
        toast.error([...carrierErrors, message].join(" "));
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
    <form onSubmit={createTtn} className="space-y-3" data-shipment-create>
      <fieldset disabled={loading} className="grid min-w-0 gap-2 text-sm">
        <legend className="mb-2 font-medium">{originCopy.origin}</legend>
        <label className="grid gap-1">{originCopy.type}
          <select className={shipmentInput} name="shipmentOriginType" value={method} onChange={event => {
            const next = event.target.value === "np_parcel_locker" ? "np_parcel_locker" : "np_warehouse";
            setMethod(next);
            setChoice(savedOrigin(preferences, next) ? "saved" : next === "np_warehouse" ? "configured" : "selected");
            setSelection(null);
          }}>
            <option value="np_warehouse">{originCopy.branch}</option>
            <option value="np_parcel_locker">{originCopy.locker}</option>
          </select>
        </label>
        <label className="grid gap-1">{originCopy.point}
          <select className={shipmentInput} name="shipmentOriginChoice" value={choice} onChange={event => {
            setChoice(event.target.value);
            setSelection(null);
          }}>
            {method === "np_warehouse" && <option value="configured">{originCopy.configured}</option>}
            {saved && <option value="saved">{originCopy.savedPoint}</option>}
            <option value="selected">{originCopy.override}</option>
          </select>
        </label>
        {choice === "saved" && saved && <p className="break-words">{[saved.city, saved.point].join(" · ")}</p>}
        {choice === "selected" && <>
          <ShipmentOriginPicker key={method} method={method} locale={locale} onSelect={setSelection} />
          <label className="flex items-start gap-2">
            <input type="checkbox" name="rememberOrigin" disabled={!selection} className="mt-1" />{originCopy.remember}
          </label>
        </>}
        {blocked && <p role="alert">{recovery.preflight.NP_LOCKER_ORIGIN_UNVERIFIED}</p>}
      </fieldset>
      {measured && (
        <fieldset disabled={loading} className="grid min-w-0 grid-cols-2 gap-2">
          <legend className="mb-2 text-sm font-medium">{recovery.package}</legend>
          {preferences.presets.length > 0 && <label className="col-span-2 grid gap-1 text-sm">{originCopy.preset}
            <select name="packagePreset" className={shipmentInput} defaultValue="" onChange={event => {
              const preset = preferences.presets.find(item => item.name === event.target.value);
              if (preset) setMeasurements(current => ({
                ...current, length: String(preset.length), width: String(preset.width), height: String(preset.height),
              }));
            }}>
              <option value="">{originCopy.manualMeasurements}</option>
              {preferences.presets.map(item => <option key={item.name} value={item.name}>{item.name}</option>)}
            </select>
          </label>}
          {lockerMeasures.map(({ name, ...limits }) =>
            <label key={name} className="grid gap-1 text-sm">
              {recovery[name]}
              <input required name={name} type="number" step="any" {...limits} className={shipmentInput}
                value={measurements[name]} onChange={event => setMeasurements({ ...measurements, [name]: event.target.value })} />
            </label>
          )}
        </fieldset>
      )}
      <Button type="submit" size="lg" disabled={loading || blocked || !origin} className="w-full">{loading ? copy.creating : copy.create}</Button>
    </form>
  );
}
