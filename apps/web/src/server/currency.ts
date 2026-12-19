import { GUANGZHOU, NEW_YORK, type ProbeRegion } from "@ob/contracts/probe-region";
import { cache } from "react";
import { cachePublicRead } from "./public-cache";
import { cookies, headers } from "next/headers";
import { readPublishedSnapshot } from "@ob/core/public-read";
import { defaultCurrencyForLocale, normalizeLocale } from "@/i18n/config";
import type {
  DisplayCurrency,
  ListedPrice,
  OfficialDatum,
  OfficialModelMetricKey,
  OfficialModelProfile,
  Snapshot,
} from "@ob/contracts/public";

/**
 * C 端服务端唯一汇率常量：1 USD = 7 CNY。
 * 所有 C 端金额换算均读取该常量并在服务端完成计算。
 */
export const USD_TO_CNY_RATE = 7;

export const CURRENCY_COOKIE_NAME = "ob_currency";
export const DEFAULT_DISPLAY_CURRENCY: DisplayCurrency = "CNY";

export function parseDisplayCurrency(
  raw: string | null | undefined
): DisplayCurrency {
  return raw?.trim().toUpperCase() === "USD" ? "USD" : DEFAULT_DISPLAY_CURRENCY;
}

export async function getServerDisplayCurrency(): Promise<DisplayCurrency> {
  const store = await cookies();
  const raw = store.get(CURRENCY_COOKIE_NAME)?.value;
  if (raw) return parseDisplayCurrency(raw);
  const hdrs = await headers();
  return defaultCurrencyForLocale(normalizeLocale(hdrs.get("x-ob-locale")));
}

function normalizeSourceCurrency(
  raw: string | null | undefined
): DisplayCurrency | null {
  const s = raw?.trim().toUpperCase();
  if (s === "USD" || s === "$") return "USD";
  if (s === "CNY" || s === "RMB" || s === "¥") return "CNY";
  return null;
}

export function convertCurrencyAmount(
  amount: number,
  from: DisplayCurrency,
  to: DisplayCurrency
): number {
  if (from === to) return amount;
  return from === "USD" ? amount * USD_TO_CNY_RATE : amount / USD_TO_CNY_RATE;
}

function roundPrice(value: number): number {
  const digits = Math.abs(value) < 0.1 ? 6 : 4;
  return Number(value.toFixed(digits));
}

function convertDecimalString(
  raw: string | null | undefined,
  from: DisplayCurrency,
  to: DisplayCurrency
): string | null {
  if (raw === null || raw === undefined) return null;
  const num = Number(raw);
  if (!Number.isFinite(num)) return raw;
  const converted = roundPrice(convertCurrencyAmount(num, from, to));
  return String(converted);
}

function convertListedPrice(
  price: ListedPrice,
  target: DisplayCurrency
): ListedPrice {
  const source = normalizeSourceCurrency(price.currency);
  if (!source) return price;
  return {
    ...price,
    currency: target,
    inputAmount: convertDecimalString(price.inputAmount, source, target),
    outputAmount: convertDecimalString(price.outputAmount, source, target),
    ...(price.cacheInputAmount !== undefined
      ? {
          cacheInputAmount: convertDecimalString(
            price.cacheInputAmount,
            source,
            target
          ),
        }
      : {}),
    requestAmount: convertDecimalString(price.requestAmount, source, target),
  };
}

function convertOfficialDatum(
  datum: OfficialDatum,
  target: DisplayCurrency
): OfficialDatum {
  if (datum.unit !== "USD/1M" && datum.unit !== "CNY/1M") return datum;
  const source: DisplayCurrency = datum.unit === "CNY/1M" ? "CNY" : "USD";
  return {
    ...datum,
    value: roundPrice(convertCurrencyAmount(datum.value, source, target)),
    unit: target === "CNY" ? "CNY/1M" : "USD/1M",
  };
}

function convertNullableUsd(
  val: number | null,
  target: DisplayCurrency
): number | null {
  if (val === null || !Number.isFinite(val)) return null;
  return roundPrice(convertCurrencyAmount(val, "USD", target));
}

export function convertProfileCurrency(
  profile: OfficialModelProfile,
  target: DisplayCurrency
): OfficialModelProfile {
  if (target === "USD") return profile;
  return {
    ...profile,
    cacheWrite1hPer1M: convertNullableUsd(profile.cacheWrite1hPer1M, target),
    webSearchPer1K: convertNullableUsd(profile.webSearchPer1K, target),
    pricingTiers: profile.pricingTiers.map((t) => ({
      ...t,
      inputPer1M: convertNullableUsd(t.inputPer1M, target),
      outputPer1M: convertNullableUsd(t.outputPer1M, target),
      cacheReadPer1M: convertNullableUsd(t.cacheReadPer1M, target),
      cacheWritePer1M: convertNullableUsd(t.cacheWritePer1M, target),
    })),
    endpoints: profile.endpoints.map((ep) => ({
      ...ep,
      inputPer1M: convertNullableUsd(ep.inputPer1M, target),
      outputPer1M: convertNullableUsd(ep.outputPer1M, target),
      cacheReadPer1M: convertNullableUsd(ep.cacheReadPer1M, target),
      cacheWritePer1M: convertNullableUsd(ep.cacheWritePer1M, target),
    })),
  };
}

export function convertSnapshotCurrency(
  snapshot: Snapshot | null,
  target: DisplayCurrency
): Snapshot | null {
  if (!snapshot) return null;

  const stations = snapshot.stations.map((station) => ({
    ...station,
    prices: station.prices.map((p) => convertListedPrice(p, target)),
  }));

  const officialModels = (snapshot.officialModels ?? []).map((om) => {
    const metrics: Partial<Record<OfficialModelMetricKey, OfficialDatum>> = {};
    for (const [k, datum] of Object.entries(om.metrics ?? {})) {
      if (!datum) continue;
      metrics[k as OfficialModelMetricKey] = convertOfficialDatum(
        datum,
        target
      );
    }
    return {
      ...om,
      metrics,
      ...(om.profile
        ? { profile: convertProfileCurrency(om.profile, target) }
        : {}),
    };
  });

  return {
    ...snapshot,
    displayCurrency: target,
    stations,
    officialModels,
  };
}

// Keep historical lookups and the public API uncached across requests.
const readLatest = {
  [GUANGZHOU]: cachePublicRead(() => readPublishedSnapshot(undefined, undefined, GUANGZHOU)),
  [NEW_YORK]: cachePublicRead(() => readPublishedSnapshot(undefined, undefined, NEW_YORK)),
};

export const readPageSnapshot = cache(async (snapshotId?: string, region?: ProbeRegion) => {
  if (snapshotId) return readPublicSnapshotForCurrency(snapshotId, undefined, region);
  const [raw, currency] = await Promise.all([readLatest[region ?? GUANGZHOU](), getServerDisplayCurrency()]);
  return { snapshot: convertSnapshotCurrency(raw, currency), currency };
});

export async function readPublicSnapshotForCurrency(
  snapshotId?: string,
  explicitCurrency?: string | null,
  region?: ProbeRegion
): Promise<{ snapshot: Snapshot | null; currency: DisplayCurrency }> {
  const currency = explicitCurrency
    ? parseDisplayCurrency(explicitCurrency)
    : await getServerDisplayCurrency();
  const raw = await readPublishedSnapshot(snapshotId, undefined, region);
  return {
    snapshot: convertSnapshotCurrency(raw, currency),
    currency,
  };
}
