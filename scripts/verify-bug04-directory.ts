import assert from "node:assert/strict";
import { POST } from "../src/app/api/novaposhta/route";
import { validCitySelection, validWarehouseSelection } from "../src/lib/np-selection";
import { filterWarehousesByDelivery, NP_LOCKER_TYPE, NP_POSTAL_BRANCH_TYPE, NP_WAREHOUSE_TYPE, warehouseLabel } from "../src/lib/np-warehouse-types";
import { translations } from "../src/lib/i18n";
import { sourceModule } from "./source-module";

process.env.NP_API_KEY = "synthetic-bug04";
process.env.AUTH_SECRET = "synthetic-bug04-signing-key";
const city = "00000000-0000-4000-8000-000000000031";
const other = "00000000-0000-4000-8000-000000000041";
const ref = (i: number) => `00000000-0000-4000-8000-${String(i).padStart(12, "0")}`;
const row = (i: number, type: string) => ({ Ref: ref(i), CityRef: city, TypeOfWarehouse: type,
  Number: String(i), Description: "Василя Стуса", WarehouseStatus: "Working" });
let mode = "normal";
const oldFetch = globalThis.fetch;
globalThis.fetch = async (url, init) => {
  assert.equal(url, "https://api.novaposhta.ua/v2.0/json/");
  assert.equal(init?.redirect, "error");
  assert.ok(init?.signal);
  const { apiKey, calledMethod, methodProperties: params } = JSON.parse(String(init?.body));
  assert.equal(apiKey, "synthetic-bug04");
  if (mode === "timeout") throw new DOMException("mock deadline", "TimeoutError");
  if (mode === "provider failure") return Response.json({ success: false, errors: ["synthetic private diagnostic"] });
  if (mode === "throttle") return Response.json({ success: false, data: [], errorCodes: ["20000401501"], info: ["Try again after 0.5 seconds"] });
  if (mode === "broken envelope") return Response.json({ success: true });
  if (mode === "broken row") return Response.json({ success: true, data: [{ Ref: ref(2) }] });
  if (calledMethod === "searchSettlements") {
    assert.equal(params.CityName, "Ірпінь");
    return Response.json({ success: true, data: [{ Addresses: [{ Ref: other, DeliveryCity: city, Present: "Ірпінь" },
      { Ref: other, Present: "Settlement without a delivery city" }] }] });
  }
  assert.equal(calledMethod, "getWarehouses");
  assert.equal(params.CityRef, city);
  if (mode === "large search") {
    assert.equal(params.Limit, 50);
    const type = params.TypeOfWarehouseRef || NP_POSTAL_BRANCH_TYPE;
    const offset = type === NP_LOCKER_TYPE ? 1_000 : 0;
    const exact = String(offset + 51);
    if (params.FindByString === exact) return Response.json({ success: true, data: [row(Number(exact), type)] });
    assert.equal(params.FindByString, "Василя Стуса");
    const rows = params.Page === 1 ? Array.from({ length: 50 }, (_, i) => row(offset + i + 1, type)) :
      params.Page === 2 ? [row(offset + 50, type), row(offset + 51, type)] : [];
    return Response.json({ success: true, data: rows });
  }
  assert.equal(params.FindByString, "Василя Стуса");
  if (params.TypeOfWarehouseRef) assert.equal(params.TypeOfWarehouseRef, NP_LOCKER_TYPE);
  const rows = params.Page === 1 ? [row(1, NP_WAREHOUSE_TYPE), { ...row(2, NP_LOCKER_TYPE), CityRef: other }] :
    params.Page === 2 ? [row(3, NP_LOCKER_TYPE), row(4, NP_POSTAL_BRANCH_TYPE),
      { ...row(5, NP_LOCKER_TYPE), WarehouseStatus: "Closed" }] : [];
  return Response.json({ success: true, data: rows });
};

const post = (calledMethod: string, methodProperties: object) => POST(new Request("http://localhost/api/novaposhta", {
  method: "POST", body: JSON.stringify({ modelName: "Address", calledMethod, methodProperties }),
}));
const search = (Page: number) => post("getWarehouses", { CityRef: city, FindByString: "Василя Стуса", Page, TypeOfWarehouseRef: NP_LOCKER_TYPE });

async function verify() {
  const cities = await (await post("searchSettlements", { CityName: "Ірпінь" })).json();
  assert.equal(cities.data[0].Addresses.length, 1);
  const { DeliveryCity, Present, selection } = cities.data[0].Addresses[0];
  assert.equal(DeliveryCity, city);
  assert.equal(Present, "Ірпінь");
  assert.equal(validCitySelection(city, Present, selection), true);
  assert.equal(validCitySelection(other, Present, selection), false);
  assert.equal(validCitySelection(city, "Different label", selection), false);
  assert.equal(validCitySelection(city, Present, selection, Date.now() + 86_500_000), false);
  const first = await (await search(1)).json();
  assert.equal(first.hasMore, true, "Short mixed page still has more");
  assert.equal(filterWarehousesByDelivery(first.data, "np_parcel_locker").length, 0);
  const second = await (await search(2)).json();
  const lockers = filterWarehousesByDelivery(second.data, "np_parcel_locker");
  assert.deepEqual(lockers.map(item => item.Ref), [ref(3)]);
  assert.equal(second.data.length, 1);
  const unfiltered = await (await post("getWarehouses", { CityRef: city, FindByString: "Василя Стуса", Page: 2 })).json();
  assert.deepEqual(filterWarehousesByDelivery(unfiltered.data, "np_warehouse").map(item => item.Ref), [ref(4)]);
  const [locker] = lockers;
  const label = warehouseLabel(locker);
  assert.equal(validWarehouseSelection(city, locker.Ref, "np_parcel_locker", label, locker.selection), true);
  assert.equal(validWarehouseSelection(other, locker.Ref, "np_parcel_locker", label, locker.selection), false);
  assert.equal(validWarehouseSelection(city, locker.Ref, "np_warehouse", label, locker.selection), false);
  assert.equal(validWarehouseSelection(city, locker.Ref, "np_parcel_locker", label + " changed", locker.selection), false);
  assert.equal(validWarehouseSelection(city, locker.Ref, "np_parcel_locker", label, locker.selection, Date.now() + 86_500_000), false);
  assert.notEqual(first.pageKey, second.pageKey);
  const empty = await (await search(3)).json();
  assert.deepEqual(empty.data, []);
  assert.equal(empty.hasMore, false);
  for (const [failure, status] of [["provider failure", 502], ["broken envelope", 502], ["broken row", 502], ["timeout", 504]] as const) {
    mode = failure;
    const response = await search(1);
    assert.equal(response.status, status);
    assert.equal((await response.json()).success, false);
  }
  mode = "throttle";
  const throttled = await search(1);
  assert.equal(throttled.status, 429);
  assert.equal(throttled.headers.get("Retry-After"), "1");
  assert.equal((await throttled.json()).error, "NP_PROVIDER_RATE_LIMIT");
  assert.equal((await post("getWarehouses", { CityRef: "manual" })).status, 400);
  assert.notEqual(translations.ua.checkout.lookup.noLockers, translations.en.checkout.lookup.noLockers);
  assert.notEqual(translations.ua.statuses.waybill.review, translations.en.statuses.waybill.review);
  mode = "large search";
  for (const [delivery, type, target] of [["np_warehouse", undefined, "51"], ["np_parcel_locker", NP_LOCKER_TYPE, "1051"]] as const) {
    const base = { CityRef: city, TypeOfWarehouseRef: type, Limit: 50 };
    const [page1, page2, page3, exact] = await Promise.all([
      ...[1, 2, 3].map(Page => post("getWarehouses", { ...base, FindByString: "Василя Стуса", Page }).then(response => response.json())),
      post("getWarehouses", { ...base, FindByString: target }).then(response => response.json()),
    ]);
    assert.equal(page1.data.length, 50);
    assert.equal(page1.hasMore, true);
    assert.equal(page1.data.some((item: { Number: string }) => item.Number === target), false);
    assert.equal(page3.hasMore, false);
    assert.notEqual(page1.pageKey, page2.pageKey);
    const point = filterWarehousesByDelivery(page2.data, delivery).find(item => item.Number === target)!;
    assert.equal(exact.data[0].Ref, point.Ref);
    assert.equal(validWarehouseSelection(city, point.Ref, delivery, warehouseLabel(point), point.selection), true);
  }
  await verifyStaleLookup();
  console.log("PASS BUG-04 directory, pagination, type, city, active status, proof, malformed results, timeout and localization. Synthetic transport only.");
}

async function verifyStaleLookup() {
  let cursor = 0;
  const state: unknown[] = [];
  const react = {
    useState(initial: unknown) {
      const index = cursor++;
      if (!(index in state)) state[index] = initial;
      return [state[index], (next: unknown) => {
        state[index] = typeof next === "function" ? next(state[index]) : next;
      }];
    },
    useRef(initial: unknown) {
      const index = cursor++;
      return state[index] ?? (state[index] = { current: initial });
    },
    useCallback: (callback: unknown) => callback,
    useEffect: () => {},
  };
  const { useWarehouses } = sourceModule<typeof import("../src/components/checkout/use-np-lookups")>(
    "src/components/checkout/use-np-lookups.ts", { react });
  const render = () => {
    cursor = 0;
    // This source fixture supplies a deterministic React hook shim.
    // eslint-disable-next-line react-hooks/rules-of-hooks
    return useWarehouses();
  };
  const requests: { signal?: AbortSignal | null; page: number; deliver: (value: Response) => void }[] = [];
  globalThis.fetch = (_url, init) => new Promise(resolve => requests.push({
    signal: init?.signal, page: JSON.parse(String(init?.body)).methodProperties.Page, deliver: resolve,
  }));
  const response = (i: number, type: string) => Response.json({ success: true, data: [row(i, type)] });
  const wait = () => new Promise(resolve => setTimeout(resolve, 400));
  render().search(city, "earlier", "np_warehouse");
  await wait();
  render().search(other, "later", "np_parcel_locker");
  await wait();
  assert.equal(requests.length, 2);
  assert.equal(requests[0].signal?.aborted, true);
  requests[1].deliver(Response.json({ success: false, error: "NP_PROVIDER_RATE_LIMIT" }, { status: 429 }));
  await new Promise(resolve => setTimeout(resolve, 1100));
  assert.equal(requests.length, 3);
  requests[2].deliver(response(9, NP_LOCKER_TYPE));
  await new Promise(resolve => setImmediate(resolve));
  requests[0].deliver(response(8, NP_WAREHOUSE_TYPE));
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(render().warehouses.map(item => item.Ref), [ref(9)]);
  for (const [delivery, type] of [["np_warehouse", NP_POSTAL_BRANCH_TYPE], ["np_parcel_locker", NP_LOCKER_TYPE]] as const) {
    render().search(city, "Василя Стуса", delivery);
    await wait();
    const first = requests.at(-1)!;
    assert.equal(first.page, 1);
    first.deliver(Response.json({ success: true, data: Array.from({ length: 50 }, (_, i) => row(i + 1, type)), hasMore: true, pageKey: "first" }));
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(render().warehouses.length, 50);
    assert.equal(render().hasMore, true);
    render().more();
    const next = requests.at(-1)!;
    assert.equal(next.page, 2);
    next.deliver(Response.json({ success: true, data: [row(50, type), row(51, type)], hasMore: true, pageKey: "second" }));
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(render().warehouses.length, 51);
    assert.equal(render().warehouses.at(-1)?.Ref, ref(51));
  }
  render().clear();
}

verify().catch(error => { console.error(error); process.exitCode = 1; }).finally(() => { globalThis.fetch = oldFetch; });
