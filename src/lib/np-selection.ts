import { createHmac, timingSafeEqual } from "node:crypto";
import { getAuthSecret } from "@/lib/server-env";
import { isProviderRef, type WarehouseDelivery } from "@/lib/np-warehouse-types";

function signature(city: string, warehouse: string, delivery: WarehouseDelivery, label: string, issued: string) {
  const secret = getAuthSecret();
  if (!secret) throw new Error("NP_SELECTION_SECRET_MISSING");
  return createHmac("sha256", secret).update(JSON.stringify(["np-selection:v1", city, warehouse, delivery, label, issued])).digest("hex");
}

export function issueWarehouseSelection(city: string, warehouse: string, delivery: WarehouseDelivery, label: string, now = Date.now()) {
  return `${now}.${signature(city, warehouse, delivery, label, String(now))}`;
}

export function validWarehouseSelection(city: unknown, warehouse: unknown, delivery: WarehouseDelivery, label: string, token = "", now = Date.now()) {
  if (!isProviderRef(city) || !isProviderRef(warehouse) || !/^\d{13}\.[a-f\d]{64}$/.test(token)) return false;
  const [issued, actual] = token.split(".");
  if (Number(issued) > now + 60_000 || now - Number(issued) > 24 * 60 * 60_000) return false;
  try {
    return timingSafeEqual(Buffer.from(actual, "hex"), Buffer.from(signature(city, warehouse, delivery, label, issued), "hex"));
  } catch {
    return false;
  }
}
