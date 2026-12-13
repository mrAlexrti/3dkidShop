"use client";

import { useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { ShipmentOriginPicker, shipmentInput } from "@/components/admin/shipment-origin-picker";
import { dimensions, savedOrigin, type OriginSelection, type ShipmentPreferences } from "@/lib/np-origin";
import { translations, type Locale } from "@/lib/i18n";
import type { WarehouseDelivery } from "@/lib/np-warehouse-types";

export function ShipmentOriginSettings({ locale, preferences }: { locale: Locale; preferences: ShipmentPreferences }) {
  const copy = translations[locale].shipmentOrigin;
  const measurements = translations[locale].waybillRecovery;
  const router = useRouter();
  const [method, setMethod] = useState<WarehouseDelivery>("np_warehouse");
  const [selection, setSelection] = useState<OriginSelection | null>(null);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState<"saved" | "error">();
  const stored = savedOrigin(preferences, method);

  async function save(data: unknown) {
    if (busy) return;
    setBusy(true);
    setStatus(undefined);
    try {
      const response = await fetch("/api/admin/shipment-settings", {
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(data),
      });
      setStatus(response.ok ? "saved" : "error");
      if (response.ok) router.refresh();
    } catch {
      setStatus("error");
    } finally {
      setBusy(false);
    }
  }

  function savePreset(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const preset = { name: form.get("name"), ...Object.fromEntries(dimensions.map(({ name }) => [name, Number(form.get(name))])) };
    void save({ action: "preset", preset });
  }

  return (
    <section id="shipment-settings" className="glass mt-6 max-w-3xl space-y-6 rounded-xl2 p-4 shadow-soft sm:p-6">
      <h2 className="font-display text-xl">{copy.settings}</h2>
      <div className="grid gap-5 sm:grid-cols-2">
        <fieldset disabled={busy} className="min-w-0 space-y-3">
          <legend className="mb-2 font-medium">{copy.defaultPoint}</legend>
          <label className="grid gap-1">{copy.type}
            <select className={shipmentInput} name="defaultOriginType" value={method} onChange={event => {
              setMethod(event.target.value === "np_parcel_locker" ? "np_parcel_locker" : "np_warehouse");
              setSelection(null);
            }}><option value="np_warehouse">{copy.branch}</option><option value="np_parcel_locker">{copy.locker}</option></select>
          </label>
          <p className="text-sm">{stored ? [stored.city, stored.point].join(" · ") : method === "np_warehouse" ? copy.configured : copy.noDefault}</p>
          <ShipmentOriginPicker key={method} method={method} locale={locale} onSelect={setSelection} />
          <Button type="button" disabled={busy || !selection} onClick={() => void save({ action: "origin", selection })}>{copy.saveDefault}</Button>
        </fieldset>
        <form onSubmit={event => {
          event.preventDefault();
          void save({ action: "preferred", method: new FormData(event.currentTarget).get("preferred") });
        }}>
          <fieldset disabled={busy} className="grid gap-2">
            <label className="grid gap-1">{copy.preferred}
              <select className={shipmentInput} name="preferred" defaultValue={preferences.preferred}>
                <option value="np_warehouse">{copy.branch}</option>
                <option value="np_parcel_locker" disabled={!preferences.locker}>{copy.locker}</option>
              </select>
            </label>
            <Button type="submit" disabled={busy}>{copy.savePreferred}</Button>
          </fieldset>
        </form>
      </div>
      <form onSubmit={savePreset} className="border-t border-ink/10 pt-4">
        <fieldset disabled={busy} className="grid gap-2">
          <legend className="mb-2 font-medium">{copy.presets}</legend>
          <label className="grid gap-1">{copy.presetName}<input name="name" required maxLength={60} className={shipmentInput} /></label>
          <div className="grid grid-cols-3 gap-2">
            {dimensions.map(({ name, ...bounds }) => <label key={name} className="grid min-w-0 gap-1 text-sm">{measurements[name]}
              <input name={name} type="number" step="any" required {...bounds} className={shipmentInput} />
            </label>)}
          </div>
          <Button type="submit" disabled={busy}>{copy.savePreset}</Button>
          {preferences.presets.length > 0 && <ul className="space-y-1 text-sm">
            {preferences.presets.map(preset => <li key={preset.name}>{preset.name} · {preset.length} × {preset.width} × {preset.height} cm</li>)}
          </ul>}
        </fieldset>
      </form>
      {status && <p role={status === "error" ? "alert" : "status"}>{copy[status]}</p>}
    </section>
  );
}
