"use client";

import { useId, useState } from "react";
import { useLangStore } from "@/store/lang-store";

export function PaymentDateFilter({ name, value, className }: { name: "from" | "to"; value: string; className: string }) {
  const { t } = useLangStore();
  const copy = t.admin.paymentAttempts;
  const errorId = useId();
  const [invalid, setInvalid] = useState(false);

  return <label className="min-w-0 text-sm">
    {copy[name]}
    <input name={name} type="date" defaultValue={value} className={className}
      aria-invalid={invalid} aria-describedby={invalid ? errorId : undefined}
      onInput={() => setInvalid(false)}
      onInvalid={(event) => {
        event.preventDefault();
        setInvalid(true);
        const field = event.currentTarget;
        if (field.form?.querySelector("input:invalid") === field) field.focus();
      }} />
    {invalid && <span id={errorId} role="alert" className="mt-1 block text-red-700">{copy.invalidDate}</span>}
  </label>;
}
