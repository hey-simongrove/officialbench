import { cache } from "react";
import { cachePublicRead } from "./public-cache";
import type {
  DisplayCurrency,
  OfficialModelProfile,
  Snapshot,
} from "@ob/contracts/public";
import { readPublicModels } from "@ob/core/public-read";
import {
  loadBenchmarkPeersFromDb,
  loadLatestModelProfilesFromDb,
} from "@ob/core/external-baseline/query";
import {
  convertCurrencyAmount,
  convertProfileCurrency,
  readPageSnapshot,
} from "@/server/currency";
import {
  buildModelDetailHref,
  getLabVisual,
  type CatalogBenchmarkPeer,
} from "@/components/models/model-helpers";

export interface NavModelEntry {
  id: string;
  displayName: string;
  vendor: string;
  href: string;
  intelligenceIndex: number | null;
  createdAt: string | null;
}

/**
 * Loads monitored models and their latest intelligence index / release date
 * directly from MySQL for the navbar dropdown.
 */
export const loadNavModels = cachePublicRead(async (): Promise<NavModelEntry[]> => {
  try {
    const models = await readPublicModels();
    if (models.length === 0) return [];
    const { profiles } = await loadLatestModelProfilesFromDb(
      models.map((m) => m.id)
    );
    return models.map((m) => {
      const profile = profiles[m.id] ?? null;
      const score = profile?.artificialAnalysis?.intelligence_index;
      return {
        id: m.id,
        displayName: m.displayName,
        vendor: m.vendor,
        href: buildModelDetailHref(m, profile),
        intelligenceIndex: typeof score === "number" ? score : null,
        createdAt: profile?.createdAt ?? null,
      };
    });
  } catch {
    return [];
  }
});

/**
 * Loads the published snapshot (converted to the user's currency) and enriches
 * models with profiles + upstream endpoints strictly from MySQL tables
 * populated by the scheduled external-sync worker.
 */
export const loadModelsPageBundle = cache(async (): Promise<{
  snapshot: Snapshot | null;
  currency: DisplayCurrency;
  profiles: Record<string, OfficialModelProfile>;
}> => {
  const { snapshot, currency } = await readPageSnapshot();
  if (!snapshot || snapshot.models.length === 0) {
    return { snapshot, currency, profiles: {} };
  }

  const allModelIds = snapshot.models.map((m) => m.id);
  const profiles: Record<string, OfficialModelProfile> = {};

  // 1. Prefer already-converted profiles embedded in the published snapshot
  for (const om of snapshot.officialModels ?? []) {
    if (om.profile) {
      profiles[om.modelId] = om.profile;
    }
  }

  // 2. Hydrate any missing profiles or endpoint lists strictly from MySQL
  const needDbIds = allModelIds.filter(
    (id) => !profiles[id] || profiles[id].endpoints.length === 0
  );
  if (needDbIds.length > 0) {
    try {
      const { profiles: dbProfiles } = await loadLatestModelProfilesFromDb(needDbIds);
      for (const id of needDbIds) {
        if (!dbProfiles[id]) continue;
        const converted = convertProfileCurrency(dbProfiles[id], currency);
        if (!profiles[id]) {
          profiles[id] = converted;
        } else if (
          profiles[id].endpoints.length === 0 &&
          converted.endpoints.length > 0
        ) {
          profiles[id] = { ...profiles[id], endpoints: converted.endpoints };
        }
      }
    } catch {
      // Return snapshot data without crashing on transient DB read errors
    }
  }

  return { snapshot, currency, profiles };
});

function convertUsdPrice(
  usd: number | null,
  currency: DisplayCurrency
): number | null {
  if (usd === null || !Number.isFinite(usd)) return null;
  const converted = convertCurrencyAmount(usd, "USD", currency);
  return Number(converted.toFixed(converted < 0.1 ? 4 : 2));
}

/**
 * Loads multi-lab benchmark & pricing peers strictly from MySQL
 * (`external_benchmark_peers` + OfficialBench's published snapshot models),
 * converted to the active display currency.
 */
export async function loadBenchmarkPeers(
  snapshot: Snapshot | null,
  profiles: Record<string, OfficialModelProfile>,
  currency: DisplayCurrency
): Promise<CatalogBenchmarkPeer[]> {
  const peersByUpstream = new Map<string, CatalogBenchmarkPeer>();

  // 1. Seed with OfficialBench's monitored models from the published snapshot
  if (snapshot) {
    for (const m of snapshot.models) {
      const profile = profiles[m.id];
      const om = (snapshot.officialModels ?? []).find((o) => o.modelId === m.id);
      const upstreamId =
        profile?.upstreamId ?? `${m.vendor.toLowerCase()}/${m.id}`;
      const lab = upstreamId.split("/")[0].toLowerCase();
      const inputPer1M =
        om?.metrics.inputUsdPer1M?.value ??
        om?.metrics.channelInputUsdPer1M?.value ??
        null;
      const outputPer1M =
        om?.metrics.outputUsdPer1M?.value ??
        om?.metrics.channelOutputUsdPer1M?.value ??
        null;
      const blendedPer1M =
        inputPer1M !== null && outputPer1M !== null
          ? Number(((inputPer1M * 3 + outputPer1M) / 4).toFixed(4))
          : null;

      peersByUpstream.set(upstreamId.toLowerCase(), {
        id: upstreamId,
        localModelId: m.id,
        name: m.displayName,
        lab,
        labLabel: m.vendor,
        inputPer1M,
        outputPer1M,
        blendedPer1M,
        artificialAnalysis: profile?.artificialAnalysis ?? {},
      });
    }
  }

  // 2. Append multi-lab peers persisted in MySQL by scheduled external-sync
  try {
    const dbPeers = await loadBenchmarkPeersFromDb();
    for (const p of dbPeers) {
      const key = p.upstreamModelKey.toLowerCase();
      if (peersByUpstream.has(key)) continue;
      const labMeta = getLabVisual(p.lab);
      peersByUpstream.set(key, {
        id: p.upstreamModelKey,
        name: p.displayName,
        lab: p.lab,
        labLabel: labMeta.label,
        inputPer1M: convertUsdPrice(p.inputUsdPer1M, currency),
        outputPer1M: convertUsdPrice(p.outputUsdPer1M, currency),
        blendedPer1M: convertUsdPrice(p.blendedUsdPer1M, currency),
        artificialAnalysis: p.artificialAnalysis,
      });
    }
  } catch {
    // Graceful degradation if table is not yet populated
  }

  return Array.from(peersByUpstream.values()).sort(
    (a, b) =>
      (b.artificialAnalysis.intelligence_index ?? -1) -
      (a.artificialAnalysis.intelligence_index ?? -1)
  );
}
