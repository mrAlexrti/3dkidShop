const NOVA_POSHTA_API_URL = "https://api.novaposhta.ua/v2.0/json/";
import type { ShipmentDiagnostic } from "@/lib/np-shipment";
import { carrierDate, type WaybillRequest } from "@/lib/np-waybill-request";
import { isProviderRef } from "@/lib/np-warehouse-types";

type NovaPoshtaApiResponse<T> = {
  success: boolean;
  data?: T[];
  errors?: string[];
  warnings?: string[];
  errorCodes?: unknown;
  warningCodes?: unknown;
};

type WaybillData = {
  IntDocNumber?: string;
  Ref?: string;
};

type StatusData = {
  Number?: string;
  Status?: string;
  StatusCode?: string | number;
  ActualDeliveryDate?: string;
  DateScan?: string;
  Redelivery?: string;
  RedeliverySum?: string;
  RedeliveryStatus?: string;
  RedeliveryStatusCode?: string | number;
  RedeliveryNum?: string;
  RedeliveryPaymentCardDescription?: string;
  AfterpaymentOnGoodsCost?: string;
};

export type NovaPoshtaDocumentStatus = {
  ttn: string;
  status: string;
  statusCode: string;
  deliveredAt: Date | null;
  codStatus: string;
  codStatusCode: string;
  codAmount: number | null;
  // Presentation/card-description/amount fields are not payment evidence.
  codStatusReliable: boolean;
  reportedRedeliveryAmount: number | null;
};

function readEnv(name: string) {
  const value = process.env[name]?.trim() ?? "";
  if (
    (value.startsWith('"') && value.endsWith('"')) ||
    (value.startsWith("'") && value.endsWith("'"))
  ) {
    return value.slice(1, -1).trim();
  }

  return value;
}

function parseNovaPoshtaMoney(value: string | number | undefined) {
  const text = String(value ?? "").trim();
  if (!/^\d+(?:[.,]\d{1,2})?$/.test(text)) return null;
  const parsed = Number(text.replace(",", "."));
  return Number.isFinite(parsed) ? parsed : null;
}

function parseNovaPoshtaDate(value: string | undefined) {
  if (typeof value !== "string" || !value.trim()) return null;

  const normalized = value.trim();
  const parsedDate = normalized.match(/^(\d{2})[.\-/](\d{2})[.\-/](\d{4})(?:\s+(\d{2}):(\d{2})(?::(\d{2}))?)?$/);
  if (parsedDate) {
    const [, day, month, year, hour = "00", minute = "00", second = "00"] = parsedDate;
    const date = new Date(Number(year), Number(month) - 1, Number(day), Number(hour), Number(minute), Number(second));
    return Number.isNaN(date.getTime()) ? null : date;
  }

  const date = new Date(normalized);
  return Number.isNaN(date.getTime()) ? null : date;
}

function normalizeRedeliveryStatus(data: StatusData) {
  if (typeof data.RedeliveryStatus === "string" && data.RedeliveryStatus.trim()) return data.RedeliveryStatus;
  if (typeof data.RedeliveryPaymentCardDescription === "string") return data.RedeliveryPaymentCardDescription;
  if (data.Redelivery === "1" || data.RedeliveryNum) return "Очікується післяплата";
  return "";
}

function requestNovaPoshta(apiKey: string, modelName: string, calledMethod: string, methodProperties: Record<string, unknown>) {
  return fetch(NOVA_POSHTA_API_URL, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ apiKey, modelName, calledMethod, methodProperties }),
    cache: "no-store",
    redirect: "error",
    signal: AbortSignal.timeout(12_000),
  });
}

async function callNovaPoshta<T>(apiKey: string, modelName: string, calledMethod: string, methodProperties: Record<string, unknown>) {
  const response = await requestNovaPoshta(apiKey, modelName, calledMethod, methodProperties);
  const data = (await response.json()) as NovaPoshtaApiResponse<T>;

  if (!response.ok || data?.success !== true || !Array.isArray(data.data)) {
    return {
      success: false as const,
      error: "NP_PROVIDER_FAILURE",
    };
  }

  return { success: true as const, data: data.data };
}

function normalizeDocumentStatus(data: StatusData): NovaPoshtaDocumentStatus {
  const statusCode = providerCode(data.StatusCode);
  return {
    ttn: data.Number ?? "",
    status: typeof data.Status === "string" ? data.Status : "",
    statusCode,
    deliveredAt: parseNovaPoshtaDate(data.ActualDeliveryDate || (statusCode === "9" ? data.DateScan : undefined)),
    codStatus: normalizeRedeliveryStatus(data),
    codStatusCode: providerCode(data.RedeliveryStatusCode),
    codAmount: parseNovaPoshtaMoney(data.RedeliverySum || data.AfterpaymentOnGoodsCost),
    codStatusReliable: typeof data.RedeliveryStatus === "string" && Boolean(data.RedeliveryStatus.trim()),
    reportedRedeliveryAmount: parseNovaPoshtaMoney(data.RedeliverySum),
  };
}

function providerCode(value: unknown) {
  return typeof value === "string" || typeof value === "number" ? String(value).trim() : "";
}

// Persist controlled labels only. Provider text may interpolate recipient and request values.
const messagePatterns = {
  optionsSeat: /^(optionsseat is empty|optionsseat is required)[.!]?$/i,
  dimensions: /^(invalid (parcel )?dimensions|volumetric(width|length|height) is invalid)[.!]?$/i,
  weight: /^(weight is invalid|invalid weight|weight is required)[.!]?$/i,
  weightChanged: /^weight is changed[.!]?$/i,
  volumeChanged: /^volume(weight|general) is changed[.!]?$/i,
  service: /^(service type is invalid|servicetype is invalid|invalid service type)[.!]?$/i,
  destination: /^(recipient address is invalid|recipientaddress is invalid|invalid recipient address)[.!]?$/i,
  payment: /^(payment method is invalid|paymentmethod is invalid|invalid payment method)[.!]?$/i,
  authentication: /^api key (is invalid|is incorrect|is missing|is expired|expired|not found)[.!]?$/i,
} as const;

function safeMessages(value: unknown) {
  if (!Array.isArray(value)) return [];
  return [...new Set(value.slice(0, 12).map((message) =>
    typeof message === "string" && message.length <= 120
      ? Object.entries(messagePatterns).find(([, pattern]) => pattern.test(message.trim()))?.[0] ?? "redacted"
      : "redacted",
  ))];
}

function safeCodes(value: unknown, apiKey: string) {
  if (!Array.isArray(value)) return [];
  return [...new Set(value.slice(0, 12).map(providerCode)
    .filter(code => /^[23]\d{10}$/.test(code) && !apiKey.includes(code)))];
}

function transportFailure(error: unknown) {
  return error instanceof Error && ["TimeoutError", "AbortError"].includes(error.name) ? "timeout" : "connection";
}

function hasDocumentIdentifier(value: unknown): boolean {
  const pending = [value];
  while (pending.length) {
    const item = pending.pop();
    if (!item || typeof item !== "object") continue;
    for (const [key, field] of Object.entries(item)) {
      if (/^(?:IntDocNumber|DocumentNumber|TTN|Ref|DocumentRef)$/i.test(key) && field != null && field !== "") return true;
      if (field && typeof field === "object") pending.push(field);
    }
  }
  return false;
}

const missingOrEmpty = (value: unknown) => value === undefined || (Array.isArray(value) && value.length === 0);
const noErrorCodes = (value: unknown) => missingOrEmpty(value) ||
  (Array.isArray(value) && value.length === 1 && value[0] === "");

export type NovaPoshtaWaybillResult =
  | { success: true; ttn: string; ref: string; response: Omit<ShipmentDiagnostic, "classification"> }
  | { success: false; diagnostic: ShipmentDiagnostic };

export async function createNovaPoshtaWaybill(request: WaybillRequest): Promise<NovaPoshtaWaybillResult> {
  let http: Response;
  try {
    http = await requestNovaPoshta(request.apiKey, "InternetDocument", "save", request.properties);
  } catch (error) {
    return { success: false, diagnostic: { classification: transportFailure(error) } };
  }
  let decoded: unknown;
  try {
    decoded = await http.json();
  } catch (error) {
    return { success: false, diagnostic: { httpStatus: http.status,
      classification: error instanceof SyntaxError ? "invalidResponse" : transportFailure(error) } };
  }
  if (!decoded || typeof decoded !== "object" || Array.isArray(decoded)) {
    return { success: false, diagnostic: { httpStatus: http.status, classification: "invalidResponse" } };
  }
  const body = decoded as NovaPoshtaApiResponse<WaybillData>;
  const { data, ...metadata } = body;
  const metadataIdentifiers = hasDocumentIdentifier(metadata);
  const response: Omit<ShipmentDiagnostic, "classification"> = {
    httpStatus: http.status,
    ...(typeof body?.success === "boolean" ? { providerSuccess: body.success } : {}),
    errorCodes: safeCodes(body?.errorCodes, request.apiKey),
    warningCodes: safeCodes(body?.warningCodes, request.apiKey),
    errors: safeMessages(body?.errors),
    warnings: safeMessages(body?.warnings),
    resultData: data === undefined ? "missing" : !Array.isArray(data) ? "invalid" : data.length ? "nonEmpty" : "empty",
    documentIdentifiersReturned: metadataIdentifiers || hasDocumentIdentifier(data),
  };
  if (!http.ok || body?.success !== true) {
    // An explicit API-key rejection with no data is an authentication failure
    // before the save operation. Other provider errors require reconciliation.
    const authenticationCodes = noErrorCodes(body.errorCodes) ||
      (Array.isArray(body.errorCodes) && body.errorCodes.length === 1 && providerCode(body.errorCodes[0]) === "20000201204");
    const authenticationRejected = http.ok && body.success === false && response.resultData === "empty" &&
      !response.documentIdentifiersReturned && Array.isArray(body.errors) && body.errors.length === 1 &&
      response.errors?.[0] === "authentication" && authenticationCodes &&
      missingOrEmpty(body.warnings) && missingOrEmpty(body.warningCodes);
    return { success: false, diagnostic: { ...response, classification: authenticationRejected ?
      "authenticationRejected" : typeof body?.success === "boolean" ? "providerFailure" : "invalidResponse" } };
  }
  const document = !metadataIdentifiers && Array.isArray(data) && data.length === 1 &&
    missingOrEmpty(body.errors) && noErrorCodes(body.errorCodes) ? data[0] : null;
  if (typeof document?.IntDocNumber !== "string" || !/^\d{14}$/.test(document.IntDocNumber) || !isProviderRef(document.Ref)) {
    return { success: false, diagnostic: { ...response, classification: "incompleteSuccess" } };
  }
  return { success: true, ttn: document.IntDocNumber, ref: document.Ref.toLowerCase(), response };
}

// Sender-account lookup is read-only. A missing number on this page says
// nothing about finality of a previous save.
export async function lookupNovaPoshtaWaybill(ttn: string, date: Date, page: number) {
  const apiKey = readEnv("NP_API_KEY");
  if (!apiKey) return { kind: "unavailable" as const };
  try {
    const day = carrierDate(date);
    const list = await callNovaPoshta<Record<string, unknown>>(apiKey, "InternetDocument", "getDocumentList", {
      DateTimeFrom: day, DateTimeTo: day, GetFullList: "0", Page: String(page), IntDocNumber: ttn,
    });
    if (!list.success) return { kind: "unavailable" as const };
    const matches = list.data.filter(row => row?.IntDocNumber === ttn);
    if (!matches.length) return { kind: "notFound" as const };
    const ref = matches[0].Ref;
    if (matches.length !== 1 || !isProviderRef(ref)) return { kind: "unverified" as const };
    const details = await callNovaPoshta<Record<string, unknown>>(apiKey, "InternetDocument", "getDocument", { Ref: ref });
    if (!details.success) return { kind: "unavailable" as const };
    const row = details.data.length === 1 ? details.data[0] : null;
    if (row?.IntDocNumber !== ttn || !isProviderRef(row.Ref) || row.Ref.toLowerCase() !== ref.toLowerCase()) {
      return { kind: "unverified" as const };
    }
    return {
      kind: "found" as const, ttn, ref: ref.toLowerCase(),
      row: { ...matches[0], ...row }, referenceRows: [matches[0], row],
    };
  } catch {
    return { kind: "unavailable" as const };
  }
}

export async function getNovaPoshtaDocumentStatuses(ttns: string[]) {
  const uniqueTtns = Array.from(new Set(ttns.map((ttn) => ttn.trim()).filter(Boolean)));
  if (uniqueTtns.length === 0) {
    return { success: true as const, statuses: [] as NovaPoshtaDocumentStatus[] };
  }

  const apiKey = readEnv("NP_API_KEY");
  if (!apiKey) return { success: false as const, error: "NP_CONFIGURATION_MISSING" };
  try {
    const result = await callNovaPoshta<StatusData>(apiKey, "TrackingDocument", "getStatusDocuments", {
      Documents: uniqueTtns.map((ttn) => ({ DocumentNumber: ttn })),
    });
    if (!result.success) return result;
    const requested = new Set(uniqueTtns);
    const matched = new Map<string, StatusData>();
    const duplicates = new Set<string>();
    for (const row of result.data) {
      if (typeof row?.Number !== "string" || !requested.has(row.Number)) continue;
      if (matched.has(row.Number)) duplicates.add(row.Number);
      matched.set(row.Number, row);
    }
    return { success: true as const, statuses: [...matched.values()]
      .filter(row => !duplicates.has(row.Number!)).map(normalizeDocumentStatus) };
  } catch {
    return { success: false as const, error: "NP_PROVIDER_FAILURE" };
  }
}

export async function getNovaPoshtaDocumentStatus(ttn: string) {
  const result = await getNovaPoshtaDocumentStatuses([ttn]);
  if (!result.success) return result;

  const status = result.statuses[0];
  return {
    success: true as const,
    ttn: status?.ttn ?? ttn,
    status: status?.status ?? "",
    statusCode: status?.statusCode ?? "",
    codStatus: status?.codStatus ?? "",
    codStatusCode: status?.codStatusCode ?? "",
    codAmount: status?.codAmount ?? null,
    deliveredAt: status?.deliveredAt ?? null,
  };
}
