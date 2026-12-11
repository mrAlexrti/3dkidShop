export type NPCity = { Ref: string; Description: string; selection?: string };
export type WarehouseDelivery = "np_warehouse" | "np_parcel_locker";
export type NPWarehouse = {
  Ref: string; Description: string; Number?: string; CityRef?: string; WarehouseStatus?: string;
  TypeOfWarehouse?: string; TypeOfWarehouseRef?: string; selection?: string;
};

export const NP_WAREHOUSE_TYPE = "9a68df70-0267-42a8-bb5c-37f427e36ee4";
export const NP_POSTAL_BRANCH_TYPE = "841339c7-591a-42e2-8233-7a0a00f0ed6f";
export const NP_LOCKER_TYPE = "f9316480-5f2d-425d-bc2c-ac7cd29decf0";

export function isProviderRef(value: unknown): value is string {
  return typeof value === "string" && /^[a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12}$/i.test(value) &&
    value !== "00000000-0000-0000-0000-000000000000";
}

export function warehouseLabel(warehouse: NPWarehouse) {
  return `${warehouse.Number ? `№${warehouse.Number} — ` : ""}${warehouse.Description}`;
}

function warehouseType(warehouse: NPWarehouse) {
  if (warehouse.TypeOfWarehouse && warehouse.TypeOfWarehouseRef && warehouse.TypeOfWarehouse !== warehouse.TypeOfWarehouseRef) return null;
  return warehouse.TypeOfWarehouse || warehouse.TypeOfWarehouseRef;
}

export function isParcelLocker(warehouse: NPWarehouse) {
  return warehouseType(warehouse) === NP_LOCKER_TYPE;
}

export function filterWarehousesByDelivery(warehouses: NPWarehouse[], deliveryType: WarehouseDelivery) {
  return warehouses.filter(warehouse => {
    if (warehouse.WarehouseStatus && warehouse.WarehouseStatus !== "Working") return false;
    const type = warehouseType(warehouse);
    return deliveryType === "np_parcel_locker" ? type === NP_LOCKER_TYPE :
      type === NP_WAREHOUSE_TYPE || type === NP_POSTAL_BRANCH_TYPE;
  });
}
