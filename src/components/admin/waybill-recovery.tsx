"use client";

import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { Button } from "@/components/ui/button";
import { translations, type Locale } from "@/lib/i18n";

const inputClass = "min-w-0 rounded-xl border border-ink/20 bg-white px-3 py-2";

export function WaybillRecovery({ orderId, locale, revision, attemptId, observedTtn, documentReturned, allowLookup, allowManual }: {
  orderId: string; locale: Locale; revision: number; attemptId: string | null; observedTtn?: string;
  documentReturned: boolean; allowLookup: boolean; allowManual: boolean;
}) {
  const router = useRouter();
  const copy = translations[locale].waybillRecovery;
  const originCopy = translations[locale].shipmentOrigin;
  const [evidenceSource, setEvidenceSource] = useState("support");
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<keyof typeof copy.outcomes>();
  const [verified, setVerified] = useState(false);
  const manual = evidenceSource === "manual";

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const action = ((event.nativeEvent as SubmitEvent).submitter as HTMLButtonElement | null)?.value;
    if (!action) return;
    const form = new FormData(event.currentTarget);
    const evidence = action !== "unlock" ? {
      ttn: String(form.get("ttn") ?? "").trim(), day: form.get("day"), page: Number(form.get("page")),
    } : manual ? {
      evidenceSource, reason: String(form.get("reason") ?? "").trim(), cabinetChecked: form.has("cabinetChecked"),
      applicationRequestDrained: form.has("applicationRequestDrained"), duplicateRiskAccepted: form.has("duplicateRiskAccepted"),
    } : {
      evidenceSource, reason: form.get("reason"),
      ...(evidenceSource === "support" ? { caseReference: String(form.get("caseReference") ?? "").trim() } :
        { recordReference: String(form.get("recordReference") ?? "").trim(), originalRequestMatched: form.has("originalRequestMatched") }),
      cabinetChecked: form.has("cabinetChecked"), noPendingSave: form.has("noPendingSave"),
    };
    setBusy(true);
    setVerified(false);
    setResult(undefined);
    try {
      const response = await fetch(`/api/admin/orders/${orderId}/recover-ttn`, {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action, revision, attemptId, ...evidence }),
      });
      const data = await response.json();
      if (response.ok && data.success) {
        setResult(action === "check" ? "verified" : action === "attach" ? "attached" : "unlocked");
        if (action === "check") setVerified(true);
        else router.refresh();
      } else {
        setResult(data.error && Object.hasOwn(copy.outcomes, data.error) ? data.error : "unavailable");
        if (data.error === "stale") router.refresh();
      }
    } catch {
      setResult("unavailable");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-4">
      {!attemptId && <p>{copy.legacy}</p>}
      {!allowLookup && <p>{originCopy.legacyProfile}</p>}
      {allowLookup && <form onSubmit={submit} onChange={() => { setVerified(false); setResult(undefined); }} className="space-y-2">
        <fieldset disabled={busy} className="grid gap-2">
          <legend className="mb-2">{copy.lookupHelp}</legend>
          <label className="grid gap-1">{translations[locale].statuses.waybill.tracking}
            <input className={inputClass} name="ttn" inputMode="numeric" pattern="[0-9]{14}" required defaultValue={observedTtn} />
          </label>
          <div className="grid grid-cols-[minmax(0,1fr)_5rem] gap-2">
            <label className="grid min-w-0 gap-1">{copy.day}<input className={inputClass} name="day" type="date" required /></label>
            <label className="grid gap-1">{copy.page}<input className={inputClass} name="page" type="number" defaultValue={1} min={1} max={100} required /></label>
          </div>
          <Button type="submit" value="check">{copy.check}</Button>
          {verified && <Button type="submit" value="attach">{copy.attach}</Button>}
        </fieldset>
      </form>}
      {!documentReturned && <form onSubmit={submit} className="border-t border-ink/10 pt-4">
        <fieldset disabled={busy} className="grid gap-3">
          <legend className="mb-2">{manual ? copy.manualHelp : copy.unlockHelp}</legend>
          <label className="grid gap-1">{originCopy.evidenceSource}
            <select className={inputClass} name="evidenceSource" value={evidenceSource} onChange={event => setEvidenceSource(event.target.value)}>
              <option value="support">{originCopy.support}</option>
              <option value="carrierRecord">{originCopy.carrierRecord}</option>
              {allowManual && <option value="manual">{copy.manualSource}</option>}
            </select>
          </label>
          {manual ? <label className="grid gap-1">{copy.manualReason}
            <textarea className={inputClass} name="reason" minLength={20} maxLength={500} rows={3} required />
          </label> : <>
            {evidenceSource === "support" ? <label className="grid gap-1">{copy.caseReference}
              <input className={inputClass} name="caseReference" maxLength={64} required />
            </label> : <>
              <label className="grid gap-1">{originCopy.recordReference}
                <input className={inputClass} name="recordReference" maxLength={64} required />
              </label>
              <label className="flex items-start gap-2"><input type="checkbox" className="mt-1" name="originalRequestMatched" required />{originCopy.requestMatched}</label>
            </>}
            <label className="grid gap-1">{copy.resolution}
              <select name="reason" required defaultValue="" className={inputClass}>
                <option value="" disabled>{copy.chooseResolution}</option>
                <option value="confirmedNotCreated">{copy.confirmedNotCreated}</option>
                <option value="confirmedRejected">{copy.confirmedRejected}</option>
              </select>
            </label>
          </>}
          <label className="flex items-start gap-2"><input type="checkbox" className="mt-1" name="cabinetChecked" required />{copy.cabinetChecked}</label>
          {manual ? <>
            <label className="flex items-start gap-2"><input type="checkbox" className="mt-1" name="applicationRequestDrained" required />{copy.applicationRequestDrained}</label>
            <label className="flex items-start gap-2"><input type="checkbox" className="mt-1" name="duplicateRiskAccepted" required />{copy.duplicateRiskAccepted}</label>
          </> : <label className="flex items-start gap-2"><input type="checkbox" className="mt-1" name="noPendingSave" required />{copy.noPendingSave}</label>}
          <Button type="submit" value="unlock" variant="outline">{manual ? copy.manualUnlock : copy.unlock}</Button>
        </fieldset>
      </form>}
      {result && <p role="status" className="rounded-xl bg-white p-3">{copy.outcomes[result]}</p>}
    </div>
  );
}
