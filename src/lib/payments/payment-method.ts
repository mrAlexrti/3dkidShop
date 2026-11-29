// Stored checkout labels predate a machine payment-method column. Exact aliases
// preserve historical orders without treating arbitrary text containing "cod" as COD.
export const CASH_ON_DELIVERY_LABELS = ["cash_on_delivery", "накладений платіж", "cash on delivery", "cod"];

export function isCashOnDelivery(method: string | null | undefined): boolean {
  return CASH_ON_DELIVERY_LABELS.includes((method ?? "").trim().replace(/\s+/g, " ").toLowerCase());
}
