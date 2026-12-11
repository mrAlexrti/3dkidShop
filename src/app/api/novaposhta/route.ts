import { NextResponse } from "next/server";
import { createHash } from "node:crypto";
import { readServerEnv } from "@/lib/server-env";
import { issueCitySelection, issueWarehouseSelection } from "@/lib/np-selection";
import { filterWarehousesByDelivery, isProviderRef, NP_LOCKER_TYPE, NP_POSTAL_BRANCH_TYPE, NP_WAREHOUSE_TYPE, warehouseLabel, type NPWarehouse } from "@/lib/np-warehouse-types";

const NOVA_POSHTA_API_URL = "https://api.novaposhta.ua/v2.0/json/";
const ALLOWED_WAREHOUSE_TYPES = new Set([NP_WAREHOUSE_TYPE, NP_POSTAL_BRANCH_TYPE, NP_LOCKER_TYPE]);
const RATE_LIMIT_WINDOW_MS = 60_000;
const RATE_LIMIT_MAX_REQUESTS = 60;

const rateLimitStore = new Map<string, { count: number; resetAt: number }>();

type NovaPoshtaRequestBody = {
  modelName?: unknown;
  calledMethod?: unknown;
  methodProperties?: unknown;
};

type MethodProperties = Record<string, unknown>;

function getMethodProperties(body: NovaPoshtaRequestBody): MethodProperties {
  if (!body.methodProperties || typeof body.methodProperties !== "object" || Array.isArray(body.methodProperties)) {
    return {};
  }

  return body.methodProperties as MethodProperties;
}

function readString(value: unknown) {
  return typeof value === "string" ? value.trim() : "";
}

function readPositiveInt(value: unknown, fallback: number, max: number) {
  const parsed = Number(value);
  if (!Number.isFinite(parsed) || parsed < 1) return fallback;
  return Math.min(Math.floor(parsed), max);
}

function getClientKey(req: Request) {
  return req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "local";
}

function isRateLimited(req: Request) {
  const key = getClientKey(req);
  const now = Date.now();
  const current = rateLimitStore.get(key);

  if (!current || current.resetAt <= now) {
    if (rateLimitStore.size >= 5000) {
      for (const [entry, limit] of rateLimitStore) if (limit.resetAt <= now) rateLimitStore.delete(entry);
      if (rateLimitStore.size >= 5000) return true;
    }
    rateLimitStore.set(key, { count: 1, resetAt: now + RATE_LIMIT_WINDOW_MS });
    return false;
  }

  current.count += 1;
  return current.count > RATE_LIMIT_MAX_REQUESTS;
}

function makeSearchSettlementsRequest(body: NovaPoshtaRequestBody) {
  const source = getMethodProperties(body);
  const cityName = readString(source.CityName);

  if (cityName.length < 2 || cityName.length > 100) {
    return { error: "CityName must contain at least 2 characters." };
  }

  return {
    methodProperties: {
      CityName: cityName,
      Limit: readPositiveInt(source.Limit, 12, 20),
      Page: readPositiveInt(source.Page, 1, 100),
    },
  };
}

function makeWarehousesRequest(body: NovaPoshtaRequestBody) {
  const source = getMethodProperties(body);
  const cityRef = readString(source.CityRef);
  const typeOfWarehouseRef = readString(source.TypeOfWarehouseRef);
  const findByString = readString(source.FindByString);

  if (!isProviderRef(cityRef) || findByString.length > 120) {
    return { error: "CityRef is required for warehouse search." };
  }

  if (typeOfWarehouseRef && !ALLOWED_WAREHOUSE_TYPES.has(typeOfWarehouseRef)) {
    return { error: "Unsupported warehouse type." };
  }

  return {
    methodProperties: {
      CityRef: cityRef,
      ...(findByString ? { FindByString: findByString } : {}),
      ...(typeOfWarehouseRef ? { TypeOfWarehouseRef: typeOfWarehouseRef } : {}),
      Limit: readPositiveInt(source.Limit, 50, 100),
      Page: readPositiveInt(source.Page, 1, 100),
    },
  };
}

function makeAllowedRequest(body: NovaPoshtaRequestBody, apiKey: string) {
  if (body.modelName !== "Address") {
    return { error: "Unsupported Nova Poshta model." };
  }

  if (body.calledMethod === "searchSettlements") {
    const result = makeSearchSettlementsRequest(body);
    if ("error" in result) return result;

    return {
      request: {
        apiKey,
        modelName: "Address",
        calledMethod: "searchSettlements",
        methodProperties: result.methodProperties,
      },
    };
  }

  if (body.calledMethod === "getWarehouses") {
    const result = makeWarehousesRequest(body);
    if ("error" in result) return result;

    return {
      request: {
        apiKey,
        modelName: "Address",
        calledMethod: "getWarehouses",
        methodProperties: result.methodProperties,
      },
    };
  }

  return { error: "Unsupported Nova Poshta method." };
}

function directoryResult(body: NovaPoshtaRequestBody, rows: unknown[]) {
  if (body.calledMethod === "searchSettlements") {
    const data = rows.map(group => {
      if (!group || !Array.isArray((group as { Addresses?: unknown }).Addresses)) throw new Error("NP_CITY_RESPONSE");
      const addresses = (group as { Addresses: { DeliveryCity?: string; Present?: string }[] }).Addresses;
      return { Addresses: addresses.filter(row => isProviderRef(row?.DeliveryCity) && typeof row.Present === "string" && row.Present.trim())
        .map(({ DeliveryCity, Present }) => ({ DeliveryCity, Present, selection: issueCitySelection(DeliveryCity!, Present!.trim()) })) };
    });
    return { data };
  }
  const source = getMethodProperties(body);
  const city = readString(source.CityRef);
  const requestedType = readString(source.TypeOfWarehouseRef);
  const page = readPositiveInt(source.Page, 1, 100);
  const warehouses = rows.map(raw => {
    const row = raw as NPWarehouse | null;
    if (!row || !isProviderRef(row.Ref) || !isProviderRef(row.CityRef) ||
        typeof row.Description !== "string" || !row.Description.trim() ||
        !isProviderRef(row.TypeOfWarehouse || row.TypeOfWarehouseRef)) {
      throw new Error("NP_WAREHOUSE_RESPONSE");
    }
    return row;
  });
  const cityWarehouses = warehouses.filter(row => row.CityRef!.toLowerCase() === city.toLowerCase() &&
    (!requestedType || (row.TypeOfWarehouse || row.TypeOfWarehouseRef) === requestedType));
  const data = (["np_warehouse", "np_parcel_locker"] as const).flatMap(delivery =>
    filterWarehousesByDelivery(cityWarehouses, delivery).map(row => {
      const option = { Ref: row.Ref, Description: row.Description,
        Number: typeof row.Number === "string" || typeof row.Number === "number" ? String(row.Number) : undefined,
        TypeOfWarehouse: row.TypeOfWarehouse || row.TypeOfWarehouseRef };
      return { ...option, selection: issueWarehouseSelection(city, row.Ref, delivery, warehouseLabel(option)) };
    }));
  const pageKey = createHash("sha256").update(warehouses.map(row => row.Ref).sort().join(",")).digest("hex");
  return { data, pageKey, hasMore: rows.length > 0 && page < 100, limited: rows.length > 0 && page === 100 };
}

export async function POST(req: Request) {
  if (isRateLimited(req)) {
    return NextResponse.json({ success: false, error: "Too many Nova Poshta requests." }, { status: 429 });
  }

  const apiKey = readServerEnv("NP_API_KEY");
  if (!apiKey) {
    return NextResponse.json(
      { success: false, error: "NP_API_KEY is not configured on the server." },
      { status: 500 },
    );
  }

  let body: NovaPoshtaRequestBody;
  try {
    body = await req.json();
    if (!body || typeof body !== "object" || Array.isArray(body)) throw new Error("NP_REQUEST");
  } catch {
    return NextResponse.json({ success: false, error: "Invalid JSON request body." }, { status: 400 });
  }

  const allowedRequest = makeAllowedRequest(body, apiKey);
  if (!("request" in allowedRequest)) {
    return NextResponse.json({ success: false, error: allowedRequest.error }, { status: 400 });
  }

  try {
    const response = await fetch(NOVA_POSHTA_API_URL, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(allowedRequest.request),
      cache: "no-store",
      redirect: "error",
      signal: AbortSignal.timeout(6000),
    });
    const data = response.status === 429 ? null : await response.json();

    if (response.status === 429 || (Array.isArray(data?.errorCodes) && data.errorCodes.some(
      (code: unknown) => code === "20000401501" || code === 20000401501,
    ))) {
      return NextResponse.json({ success: false, error: "NP_PROVIDER_RATE_LIMIT" }, {
        status: 429, headers: { "Retry-After": "1" },
      });
    }
    if (!response.ok || data?.success !== true || !Array.isArray(data.data)) {
      return NextResponse.json({ success: false, error: "NP_PROVIDER_FAILURE" }, { status: 502 });
    }
    return NextResponse.json({ success: true, ...directoryResult(body, data.data) });
  } catch (error) {
    const timeout = error instanceof Error && error.name === "TimeoutError";
    return NextResponse.json({ success: false, error: timeout ? "NP_TIMEOUT" : "NP_PROVIDER_FAILURE" }, { status: timeout ? 504 : 502 });
  }
}
