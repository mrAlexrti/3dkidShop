"use client";

import { useState, type FormEvent } from "react";
import { saveOrderRecipient } from "@/lib/actions/order-recipient";
import { translations, type Locale } from "@/lib/i18n";
import { warehouseLabel, type WarehouseDelivery } from "@/lib/np-warehouse-types";
import { useCitySearch, useWarehouses } from "@/components/checkout/use-np-lookups";

type Props = {
  id: string;
  revision: number;
  locale: Locale;
  firstName: string;
  lastName: string;
  phone: string;
  email: string;
  pickup: { method: WarehouseDelivery; city: string; cityRef: string; branch: string; branchRef: string } | null;
};

const inputStyle = "w-full rounded-xl border border-ink/10 bg-white px-3 py-2 text-sm";
const buttonStyle = "min-h-11 rounded-xl border border-pink-200 px-3 text-sm font-medium";

export function OrderRecipientEditor(props: Props) {
  const [editing, setEditing] = useState(false);
  const [saved, setSaved] = useState(false);
  const copy = translations[props.locale].orderRecipient;
  return <div>
    <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
      <h2 className="font-display text-lg">{copy.customer}</h2>
      {!editing && <button type="button" className={buttonStyle} onClick={() => { setSaved(false); setEditing(true); }}>{copy.edit}</button>}
    </div>
    {saved && <p role="status" className="mb-3 text-sm text-green-800">{copy.saved}</p>}
    {editing && <RecipientForm {...props} onCancel={() => setEditing(false)}
      onSave={() => { setSaved(true); setEditing(false); }} />}
  </div>;
}

function RecipientForm({ id, revision, locale, firstName, lastName, phone, email, pickup, onCancel, onSave }: Props & {
  onCancel: () => void;
  onSave: () => void;
}) {
  const { checkout, orderRecipient: copy } = translations[locale];
  const cities = useCitySearch();
  const warehouses = useWarehouses();
  const [method, setMethod] = useState<WarehouseDelivery>(pickup?.method ?? "np_warehouse");
  const [city, setCity] = useState({ label: pickup?.city ?? "", ref: pickup?.cityRef ?? "", proof: "" });
  const [branch, setBranch] = useState({ label: pickup?.branch ?? "", ref: pickup?.branchRef ?? "", proof: "" });
  const [deliveryChanged, setDeliveryChanged] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const locker = method === "np_parcel_locker";

  function clearBranch() {
    setBranch({ label: "", ref: "", proof: "" });
    warehouses.clear();
    setDeliveryChanged(true);
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;
    setError("");
    if (deliveryChanged && (!city.ref || !branch.ref || !branch.proof)) {
      setError(!city.ref ? checkout.validation.city : locker ? checkout.validation.locker : checkout.validation.branch);
      return;
    }
    const contact = Object.fromEntries(new FormData(event.currentTarget));
    setPending(true);
    try {
      const result = await saveOrderRecipient(id, revision, {
        ...contact,
        ...(deliveryChanged && { delivery: {
          method, city: city.label, cityRef: city.ref, cityProof: city.proof,
          branch: branch.label, branchRef: branch.ref, branchProof: branch.proof,
        } }),
      }, locale);
      if (result.success) onSave();
      else setError(result.error ?? copy.error);
    } catch {
      setError(copy.error);
    } finally {
      setPending(false);
    }
  }

  return <form onSubmit={submit} noValidate className="mb-4 rounded-xl border border-pink-100 p-3 text-sm">
    <fieldset disabled={pending} className="min-w-0 space-y-3">
      <label className="block">{checkout.contact.name}<input className={inputStyle} name="customerName" defaultValue={firstName} autoComplete="off" /></label>
      <label className="block">{checkout.contact.surname}<input className={inputStyle} name="customerSurname" defaultValue={lastName} autoComplete="off" /></label>
      <label className="block">{checkout.contact.phone}<input className={inputStyle} name="customerPhone" type="tel" defaultValue={phone} autoComplete="off" /></label>
      <label className="block">{copy.email}<input className={inputStyle} name="customerEmail" type="email" defaultValue={email} autoComplete="off" /></label>
      <p className="text-xs text-ink/70">{copy.emailHint}</p>
      {pickup && <>
        <label className="block">{copy.method}
          <select className={inputStyle} value={method} onChange={event => {
            setMethod(event.target.value === "np_parcel_locker" ? "np_parcel_locker" : "np_warehouse");
            clearBranch();
          }}>
            <option value="np_warehouse">{checkout.delivery.warehouse}</option>
            <option value="np_parcel_locker">{checkout.delivery.locker}</option>
          </select>
        </label>
        <label className="block">{checkout.delivery.city}<input className={inputStyle} value={city.label} autoComplete="off"
          placeholder={checkout.delivery.cityHint} onChange={event => {
            setCity({ label: event.target.value, ref: "", proof: "" });
            clearBranch();
            cities.search(event.target.value);
          }} /></label>
        {cities.items.map(option => <button key={option.Ref} type="button" className={`${buttonStyle} block w-full text-left`} onClick={() => {
          setCity({ label: option.Description.trim(), ref: option.Ref, proof: option.selection ?? "" });
          clearBranch();
          cities.clear();
        }}>{option.Description}</button>)}
        {cities.loading && <p role="status">{checkout.delivery.loading}</p>}
        {cities.error && <button type="button" className={buttonStyle} onClick={() => cities.search(city.label)}>{checkout.lookup.retry}</button>}
        {!cities.loading && !cities.error && !city.ref && city.label.trim().length >= 2 && !cities.items.length && <p>{checkout.lookup.noCities}</p>}
        <label className="block">{locker ? checkout.delivery.locker : checkout.delivery.warehouse}
          <input className={inputStyle} value={branch.label} disabled={!city.ref} autoComplete="off"
            placeholder={locker ? checkout.lookup.lockerSearch : checkout.lookup.branchSearch}
            onChange={event => {
              setBranch({ label: event.target.value, ref: "", proof: "" });
              setDeliveryChanged(true);
              warehouses.search(city.ref, event.target.value, method);
            }} />
        </label>
        {warehouses.items.map(option => <button key={option.Ref} type="button" className={`${buttonStyle} block w-full text-left`} onClick={() => {
          setBranch({ label: warehouseLabel(option), ref: option.Ref, proof: option.selection ?? "" });
          warehouses.clear();
        }}>{warehouseLabel(option)}</button>)}
        {warehouses.loading && <p role="status">{checkout.delivery.loading}</p>}
        {warehouses.error && <button type="button" className={buttonStyle}
          onClick={() => warehouses.hasMore ? warehouses.more() : warehouses.search(city.ref, branch.label, method)}>{checkout.lookup.retry}</button>}
        {warehouses.hasMore && !warehouses.loading && !warehouses.error && <button type="button" className={buttonStyle} onClick={warehouses.more}>{checkout.lookup.more}</button>}
        {warehouses.limited && <p>{checkout.lookup.limited}</p>}
        {!warehouses.loading && !warehouses.error && !branch.ref && branch.label.trim() && !warehouses.items.length &&
          <p>{locker ? checkout.lookup.noLockers : checkout.lookup.noBranches}</p>}
      </>}
      {error && <p role="alert" className="text-red-700">{error}</p>}
      <div className="flex flex-wrap gap-2">
        <button type="submit" className={`${buttonStyle} bg-pink-700 text-white`}>{pending ? checkout.submitting : copy.save}</button>
        <button type="button" className={buttonStyle} onClick={onCancel}>{copy.cancel}</button>
      </div>
    </fieldset>
  </form>;
}
