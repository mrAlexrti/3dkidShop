import { z } from "zod";
import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { validCitySelection, validWarehouseSelection } from "@/lib/np-selection";
import { isProviderRef } from "@/lib/np-warehouse-types";
import { lockerMeasures, savedOrigin, type ShipmentOrigin, type ShipmentPreferences } from "@/lib/np-origin";
import { readServerEnv } from "@/lib/server-env";

const prefix = "np_shipment_v1_";
const preferredKey = prefix + "preferred";
const presetPrefix = prefix + "package_";
const method = z.enum(["np_warehouse", "np_parcel_locker"]);
const ref = z.string().refine(isProviderRef);
const originSchema = z.object({
  method, city: z.string().trim().min(2).max(500), cityRef: ref,
  point: z.string().trim().min(1).max(500), pointRef: ref,
});
const selectionSchema = originSchema.extend({
  cityProof: z.string().max(80),
  pointProof: z.string().max(80),
});
const presetSchema = z.object({
  name: z.string().trim().min(1).max(60),
  length: z.number().min(lockerMeasures[1].min).max(lockerMeasures[1].max),
  width: z.number().min(lockerMeasures[2].min).max(lockerMeasures[2].max),
  height: z.number().min(lockerMeasures[3].min).max(lockerMeasures[3].max),
});
const originInput = z.union([
  z.object({ choice: z.literal("configured") }),
  z.object({ choice: z.literal("saved"), method, cityRef: ref, pointRef: ref }),
  z.object({ choice: z.literal("selected"), selection: selectionSchema }),
]);

function verifiedSelection(selection: z.infer<typeof selectionSchema>) {
  const { city, cityRef, cityProof, point, pointRef, pointProof, method } = selection;
  if (!validCitySelection(cityRef, city, cityProof) ||
      !validWarehouseSelection(cityRef, pointRef, method, point, pointProof)) return null;
  return { method, city, cityRef, point, pointRef } satisfies ShipmentOrigin;
}

function parseStored(value: string | undefined): unknown {
  try { return value ? JSON.parse(value) : null; } catch { return null; }
}

export function readShipmentPreferences(rows: { key: string; value: string }[]): ShipmentPreferences {
  const entries = new Map(rows.map(({ key, value }) => [key, value]));
  const branch = originSchema.safeParse(parseStored(entries.get(prefix + "np_warehouse")));
  const locker = originSchema.safeParse(parseStored(entries.get(prefix + "np_parcel_locker")));
  const presets = rows.filter(row => row.key.startsWith(presetPrefix)).flatMap(row => {
    const parsed = presetSchema.safeParse(parseStored(row.value));
    return parsed.success ? [parsed.data] : [];
  }).sort((a, b) => a.name.localeCompare(b.name));
  return {
    preferred: entries.get(preferredKey) === "np_parcel_locker" ? "np_parcel_locker" : "np_warehouse",
    branch: branch.success && branch.data.method === "np_warehouse" ? branch.data : null,
    locker: locker.success && locker.data.method === "np_parcel_locker" ? locker.data : null,
    presets,
  };
}

export async function getShipmentPreferences() {
  return readShipmentPreferences(await prisma.siteContent.findMany({
    where: { key: { startsWith: prefix } }, select: { key: true, value: true },
  }));
}

export async function resolveShipmentOrigin(input: unknown) {
  const parsed = originInput.safeParse(input === undefined ? { choice: "configured" } : input);
  if (!parsed.success) return null;
  const data = parsed.data;
  if (data.choice === "configured") return {
    method: "np_warehouse" as const, city: "", point: "",
    cityRef: readServerEnv("NP_SENDER_CITY_REF"), pointRef: readServerEnv("NP_SENDER_ADDRESS_REF"),
  };
  if (data.choice === "selected") return verifiedSelection(data.selection);
  const stored = savedOrigin(await getShipmentPreferences(), data.method);
  return stored?.cityRef === data.cityRef && stored.pointRef === data.pointRef ? stored : null;
}

function writeSetting(db: Pick<Prisma.TransactionClient, "siteContent">, key: string, value: string) {
  return db.siteContent.upsert({ where: { key }, create: { key, value }, update: { value } });
}

export function rememberShipmentOrigin(db: Pick<Prisma.TransactionClient, "siteContent">, origin: ShipmentOrigin) {
  return writeSetting(db, prefix + origin.method, JSON.stringify(origin));
}

const settingSchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("origin"), selection: selectionSchema }),
  z.object({ action: z.literal("preferred"), method }),
  z.object({ action: z.literal("preset"), preset: presetSchema }),
]);

export async function saveShipmentPreference(input: unknown) {
  const parsed = settingSchema.safeParse(input);
  if (!parsed.success) return false;
  const data = parsed.data;
  if (data.action === "origin") {
    const origin = verifiedSelection(data.selection);
    if (!origin) return false;
    await rememberShipmentOrigin(prisma, origin);
  } else if (data.action === "preferred") {
    if (data.method === "np_parcel_locker" && !(await getShipmentPreferences()).locker) return false;
    await writeSetting(prisma, preferredKey, data.method);
  } else {
    await writeSetting(prisma, presetPrefix + encodeURIComponent(data.preset.name.normalize("NFC").toLowerCase()), JSON.stringify(data.preset));
  }
  return true;
}
