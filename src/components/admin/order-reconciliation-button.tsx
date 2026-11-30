"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { refreshAdminPayment, refreshAdminShipment, type ReconciliationResult } from "@/lib/actions/admin-reconciliation";
import { translations, type Locale } from "@/lib/i18n";

export function OrderReconciliationButton({ orderId, locale, kind }: {
  orderId: string;
  locale: Locale;
  kind: "payment" | "shipment";
}) {
  const router = useRouter();
  const copy = translations[locale].statuses.reconciliation;
  const [pending, setPending] = useState(false);
  const [result, setResult] = useState<ReconciliationResult | null>(null);

  async function refresh() {
    setPending(true);
    setResult(null);
    try {
      const outcome = await (kind === "payment" ? refreshAdminPayment : refreshAdminShipment)(orderId);
      setResult(outcome);
      router.refresh();
    } catch {
      setResult("unavailable");
    } finally {
      setPending(false);
    }
  }

  return (
    <div className="space-y-2">
      <Button type="button" variant="secondary" disabled={pending} onClick={refresh}>
        {pending ? copy.pending : copy[kind]}
      </Button>
      <p role="status" className="text-sm text-ink/70">{result && copy[result]}</p>
    </div>
  );
}
