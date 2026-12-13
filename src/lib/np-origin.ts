import type { WarehouseDelivery } from "@/lib/np-warehouse-types";

export type ShipmentOrigin = {
  method: WarehouseDelivery;
  city: string;
  cityRef: string;
  point: string;
  pointRef: string;
};

export type OriginSelection = ShipmentOrigin & { cityProof: string; pointProof: string };
export type Dimensions = { length: number; width: number; height: number };
export type PackagingPreset = Dimensions & { name: string };
export type ShipmentPreferences = {
  preferred: WarehouseDelivery;
  branch: ShipmentOrigin | null;
  locker: ShipmentOrigin | null;
  presets: PackagingPreset[];
};

export const lockerMeasures = [
  { name: "weight", min: 0.1, max: 20 },
  { name: "length", min: 1, max: 60 },
  { name: "width", min: 1, max: 40 },
  { name: "height", min: 1, max: 30 },
] as const;

export const dimensions = [lockerMeasures[1], lockerMeasures[2], lockerMeasures[3]];

export function savedOrigin(preferences: ShipmentPreferences, method: WarehouseDelivery) {
  return method === "np_warehouse" ? preferences.branch : preferences.locker;
}
