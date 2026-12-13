"use client";

import { useState } from "react";
import { useCitySearch, useWarehouses } from "@/components/checkout/use-np-lookups";
import { translations, type Locale } from "@/lib/i18n";
import type { OriginSelection } from "@/lib/np-origin";
import { warehouseLabel, type WarehouseDelivery } from "@/lib/np-warehouse-types";

export const shipmentInput = "w-full min-w-0 rounded-xl border border-ink/20 bg-white px-3 py-2 text-sm";
const optionStyle = "block min-h-11 w-full rounded-xl border border-pink-200 px-3 py-2 text-left text-sm";
const blank = { label: "", ref: "", proof: "" };

export function ShipmentOriginPicker({ method, locale, onSelect }: {
  method: WarehouseDelivery; locale: Locale; onSelect: (selection: OriginSelection | null) => void;
}) {
  const { checkout, shipmentOrigin: copy } = translations[locale];
  const cities = useCitySearch();
  const warehouses = useWarehouses();
  const [city, setCity] = useState(blank);
  const [point, setPoint] = useState("");
  const locker = method === "np_parcel_locker";

  function changeCity(value: typeof blank) {
    setCity(value);
    setPoint("");
    onSelect(null);
    warehouses.clear();
  }

  return (
    <div className="grid min-w-0 gap-2">
      <label className="grid gap-1">{copy.city}
        <input className={shipmentInput} name="originCity" autoComplete="off" value={city.label}
          onChange={event => { changeCity({ ...blank, label: event.target.value }); cities.search(event.target.value); }} />
      </label>
      {cities.items.map(item => <button key={item.Ref} type="button" className={optionStyle} onClick={() => {
        changeCity({ label: item.Description.trim(), ref: item.Ref, proof: item.selection ?? "" });
        cities.clear();
      }}>{item.Description}</button>)}
      {cities.loading && <p role="status">{checkout.delivery.loading}</p>}
      {cities.error && <div role="alert">{checkout.lookup.unavailable}
        <button type="button" className={optionStyle} onClick={() => cities.search(city.label)}>{checkout.lookup.retry}</button>
      </div>}
      <label className="grid gap-1">{locker ? checkout.delivery.locker : checkout.delivery.warehouse}
        <input className={shipmentInput} name="originPoint" autoComplete="off" value={point} disabled={!city.ref}
          placeholder={locker ? checkout.lookup.lockerSearch : checkout.lookup.branchSearch}
          onChange={event => {
            setPoint(event.target.value);
            onSelect(null);
            warehouses.search(city.ref, event.target.value, method);
          }} />
      </label>
      {warehouses.items.map(item => <button key={item.Ref} type="button" className={optionStyle} onClick={() => {
        const label = warehouseLabel(item);
        setPoint(label);
        onSelect({ method, city: city.label, cityRef: city.ref, cityProof: city.proof,
          point: label, pointRef: item.Ref, pointProof: item.selection ?? "" });
        warehouses.clear();
      }}>{warehouseLabel(item)}</button>)}
      {warehouses.loading && <p role="status">{checkout.delivery.loading}</p>}
      {warehouses.error && <div role="alert">{checkout.lookup.unavailable}
        <button type="button" className={optionStyle} onClick={() => warehouses.search(city.ref, point, method)}>{checkout.lookup.retry}</button>
      </div>}
      {warehouses.hasMore && !warehouses.loading && !warehouses.error &&
        <button type="button" className={optionStyle} onClick={warehouses.more}>{checkout.lookup.more}</button>}
      {warehouses.limited && <p role="status">{checkout.lookup.limited}</p>}
    </div>
  );
}
