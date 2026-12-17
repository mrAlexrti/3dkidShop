import type { Order } from "@prisma/client";
import { z } from "zod";
import { translations, type Locale } from "@/lib/i18n";
import { formatManagerDateTime } from "@/lib/date-time";

const envelope = z.object({
  classification: z.string().optional(), httpStatus: z.number().int().min(100).max(599).optional(),
  providerSuccess: z.boolean().optional(), errors: z.array(z.string()).optional(), warnings: z.array(z.string()).optional(),
  resultData: z.enum(["missing", "empty", "nonEmpty", "invalid"]).optional(), documentIdentifiersReturned: z.boolean().optional(),
  errorCodes: z.array(z.string().regex(/^[23]\d{10}$/)).optional(), warningCodes: z.array(z.string().regex(/^[23]\d{10}$/)).optional(),
});
const details = z.object({ diagnostic: envelope.optional(), response: envelope.optional() });

export function WaybillAttemptDetails({ order, locale }: { order: Order; locale: Locale }) {
  if (!order.novaPoshtaAttemptId) return null;
  const copy = translations[locale].waybillRecovery;
  const parsed = details.safeParse(order.novaPoshtaAttemptDetails);
  const diagnostic = parsed.success ? parsed.data.diagnostic ?? parsed.data.response : undefined;
  const label = diagnostic?.classification as keyof typeof copy.classifications | undefined;
  function messages(keys: string[] = [], codes: string[] = []) {
    return [...codes, ...keys.map(key => Object.hasOwn(copy.messages, key) ?
      copy.messages[key as keyof typeof copy.messages] : copy.messages.redacted)].join(" · ");
  }
  const errors = diagnostic?.errorCodes?.map(code => Object.hasOwn(copy.carrierErrors, code) ?
    `${code} · ${copy.carrierErrors[code as keyof typeof copy.carrierErrors]}` : code);
  return (
    <details className="mt-4 text-sm" open={Boolean(label)}>
      <summary className="cursor-pointer font-medium">{copy.diagnostics}</summary>
      <dl className="mt-2 space-y-1">
        <div><dt>{copy.attempt}</dt><dd className="break-all">{order.novaPoshtaAttemptId}</dd></div>
        <div><dt>{copy.started}</dt><dd>{formatManagerDateTime(order.novaPoshtaAttemptStartedAt, locale)}</dd></div>
        <div><dt>{copy.finished}</dt><dd>{formatManagerDateTime(order.novaPoshtaAttemptFinishedAt, locale)}</dd></div>
        {label && Object.hasOwn(copy.classifications, label) && <div><dd>{copy.classifications[label]}</dd></div>}
        {diagnostic?.httpStatus && <div><dt>HTTP</dt><dd>{diagnostic.httpStatus}</dd></div>}
        {diagnostic?.providerSuccess !== undefined && <div><dt>{copy.providerSuccess}</dt><dd>{diagnostic.providerSuccess ? copy.yes : copy.no}</dd></div>}
        {diagnostic?.resultData && <div><dt>{copy.resultData}</dt><dd>{copy.resultDataStates[diagnostic.resultData]}</dd></div>}
        {diagnostic?.documentIdentifiersReturned !== undefined &&
          <div><dt>{copy.documentIdentifiers}</dt><dd>{diagnostic.documentIdentifiersReturned ? copy.yes : copy.no}</dd></div>}
        {Boolean(diagnostic?.errors?.length || diagnostic?.errorCodes?.length) &&
          <div><dt>{copy.errors}</dt><dd>{messages(diagnostic?.errors, errors)}</dd></div>}
        {Boolean(diagnostic?.warnings?.length || diagnostic?.warningCodes?.length) &&
          <div><dt>{copy.warnings}</dt><dd>{messages(diagnostic?.warnings, diagnostic?.warningCodes)}</dd></div>}
      </dl>
    </details>
  );
}
