"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { translations, type Locale } from "@/lib/i18n";
import { NP_WAYBILL_REVIEW } from "@/lib/np-shipment";

type CreateTtnResponse = {
  success: boolean;
  ttn?: string;
  error?: string;
  missingFields?: string[];
  alreadyCreated?: boolean;
};

export function CreateTtnButton({ orderId, locale }: { orderId: string; locale: Locale }) {
  const router = useRouter();
  const [loading, setLoading] = useState(false);
  const copy = translations[locale].statuses.waybill;

  async function createTtn() {
    setLoading(true);
    try {
      const response = await fetch(`/api/admin/orders/${orderId}/create-ttn`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
      });
      const data = (await response.json()) as CreateTtnResponse;

      if (!response.ok || !data.success) {
        const details = data.missingFields?.length ? ` (${data.missingFields.join(", ")})` : "";
        const message = data.error === NP_WAYBILL_REVIEW ? copy.review : data.missingFields?.length ? copy.details : copy.failed;
        toast.error(`${message}${details}`);
        router.refresh();
        return;
      }

      toast.success(`${data.alreadyCreated ? copy.existing : copy.created} · ${data.ttn}`);
      router.refresh();
    } catch {
      toast.error(copy.review);
      router.refresh();
    } finally {
      setLoading(false);
    }
  }

  return (
    <Button type="button" size="lg" onClick={createTtn} disabled={loading} className="w-full">
      {loading ? copy.creating : copy.create}
    </Button>
  );
}
