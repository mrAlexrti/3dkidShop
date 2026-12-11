import { createHmac, timingSafeEqual } from "node:crypto";
import { getAuthSecret } from "@/lib/server-env";
import { isProviderRef, type WarehouseDelivery } from "@/lib/np-warehouse-types";

function signature(parts: readonly string[]) {
  const secret = getAuthSecret();
  if (!secret) throw new Error("NP_SELECTION_SECRET_MISSING");
  return createHmac("sha256", secret).update(JSON.stringify(parts)).digest("hex");
}

export function issueWarehouseSelection(city: string, warehouse: string, delivery: WarehouseDelivery, label: string, now = Date.now()) {
  return `${now}.${signature(["np-selection:v1", city, warehouse, delivery, label, String(now)])}`;
}

export function validWarehouseSelection(city: unknown, warehouse: unknown, delivery: WarehouseDelivery, label: string, token = "", now = Date.now()) {
  return isProviderRef(city) && isProviderRef(warehouse) && validSelection(["np-selection:v1", city, warehouse, delivery, label], token, now);
}

export function issueCitySelection(city: string, label: string, now = Date.now()) {
  return `${now}.${signature(["np-city:v1", city, label, String(now)])}`;
}

export function validCitySelection(city: string, label: string, token: string, now = Date.now()) {
  return isProviderRef(city) && validSelection(["np-city:v1", city, label], token, now);
}

function validSelection(parts: string[], token: string, now: number) {
  if (!/^\d{13}\.[a-f\d]{64}$/.test(token)) return false;
  const [issued, actual] = token.split(".");
  if (Number(issued) > now + 60_000 || now - Number(issued) > 24 * 60 * 60_000) return false;
  try {
    return timingSafeEqual(Buffer.from(actual, "hex"), Buffer.from(signature([...parts, issued]), "hex"));
  } catch {
    return false;
  }
}
