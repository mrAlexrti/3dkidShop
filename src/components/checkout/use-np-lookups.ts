"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { filterWarehousesByDelivery, NP_LOCKER_TYPE, type NPCity, type NPWarehouse } from "@/lib/np-warehouse-types";

type LookupBody = { modelName: string; calledMethod: string; methodProperties: Record<string, unknown> };

function useLookup<T extends { Ref: string }>(delay: number) {
  const [items, setItems] = useState<T[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(false);
  const [hasMore, setHasMore] = useState(false);
  const [limited, setLimited] = useState(false);
  const pages = useRef(new Set<string>());
  const next = useRef<(() => void) | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>();
  const controller = useRef<AbortController>();
  const generation = useRef(0);
  const cancel = useCallback(() => {
    generation.current += 1;
    clearTimeout(timer.current);
    controller.current?.abort();
  }, []);
  const clear = useCallback(() => {
    cancel(); setItems([]); setLoading(false); setError(false); setHasMore(false); setLimited(false);
    pages.current.clear(); next.current = null;
  }, [cancel]);
  useEffect(() => cancel, [cancel]);

  const search = useCallback((body: LookupBody | null, map: (data: unknown[]) => T[]) => {
    clear();
    if (!body) return;
    const requestGeneration = generation.current;
    async function load(page: number) {
      if (requestGeneration !== generation.current || !body) return;
      next.current = null;
      setLoading(true); setError(false);
      const request = new AbortController();
      controller.current = request;
      try {
        const send = () => fetch("/api/novaposhta", {
          method: "POST", headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ ...body, methodProperties: { ...body.methodProperties, Page: page } }), signal: request.signal,
        });
        let response = await send();
        let data = await response.json();
        if (response.status === 429 && data.error === "NP_PROVIDER_RATE_LIMIT") {
          await new Promise(resolve => setTimeout(resolve, 1000));
          if (request.signal.aborted || requestGeneration !== generation.current) return;
          response = await send();
          data = await response.json();
        }
        if (!response.ok || !data.success || !Array.isArray(data.data)) throw new Error("NP_LOOKUP_FAILED");
        if (request.signal.aborted || requestGeneration !== generation.current) return;
        if (data.pageKey && pages.current.has(data.pageKey) && (data.hasMore || data.limited)) {
          setHasMore(false); setLimited(true);
          return;
        }
        if (data.pageKey) pages.current.add(data.pageKey);
        const mapped = map(data.data);
        setItems(previous => Array.from(new Map([...previous, ...mapped].map(item => [item.Ref, item])).values()));
        setHasMore(data.hasMore === true);
        setLimited(data.limited === true);
        if (data.hasMore) next.current = () => void load(page + 1);
      } catch {
        if (!request.signal.aborted && requestGeneration === generation.current) {
          setError(true);
          if (page > 1) next.current = () => void load(page);
        }
      } finally {
        if (!request.signal.aborted && requestGeneration === generation.current) setLoading(false);
      }
    }
    setLoading(true);
    timer.current = setTimeout(() => void load(1), delay);
  }, [clear, delay]);
  return { items, loading, error, hasMore, limited, more: () => next.current?.(), search, clear };
}

export function useCitySearch() {
  const lookup = useLookup<NPCity>(380);
  return { ...lookup, cities: lookup.items, search: (value: string) => {
    const query = value.trim();
    lookup.search(query.length < 2 ? null : {
      modelName: "Address", calledMethod: "searchSettlements",
      methodProperties: { CityName: query, Limit: 12, Page: 1 },
    }, (data) => {
      const addresses = (data as { Addresses: { DeliveryCity: string; Present: string; selection?: string }[] }[]).flatMap(group => group.Addresses);
      return addresses.map((address) => ({ Ref: address.DeliveryCity, Description: address.Present, selection: address.selection }));
    });
  } };
}

export function useWarehouses() {
  const lookup = useLookup<NPWarehouse>(350);
  return { ...lookup, warehouses: lookup.items, search: (cityRef: string, value: string, deliveryType: "np_warehouse" | "np_parcel_locker") => {
    const query = value.trim();
    lookup.search(!cityRef || query.length < 1 ? null : {
      modelName: "Address", calledMethod: "getWarehouses",
      methodProperties: { CityRef: cityRef, FindByString: query, Limit: 50, Page: 1,
        ...(deliveryType === "np_parcel_locker" ? { TypeOfWarehouseRef: NP_LOCKER_TYPE } : {}) },
    }, (data) => filterWarehousesByDelivery(data as NPWarehouse[], deliveryType));
  } };
}
