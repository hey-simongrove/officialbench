import { GUANGZHOU, type ProbeRegion } from "@ob/contracts/probe-region";
import type { RowDataPacket } from "mysql2/promise";
import type { PublicModel, PublicStation, Snapshot } from "@ob/contracts/public";
import { fromMysqlUtc, parseJsonCol, queryRows } from "./db";
import { normalizeRelayTtft } from "./scoring";
import {
  applyOfficialReadWindow,
  isWithinRetentionWindow,
} from "./external-baseline/retention";

const PUBLIC_TEST_WORD_RE =
  /验证评测流程用|验证用|测试用|测试|内测|示例数据|示例|Seed\s*Data|cn-test[\w-]*/gi;

function hasPublicTestWording(value: string | null | undefined): boolean {
  if (!value) return false;
  PUBLIC_TEST_WORD_RE.lastIndex = 0;
  return PUBLIC_TEST_WORD_RE.test(value);
}

function sanitizePublicStation(st: PublicStation): PublicStation {
  const cleanedName = st.name
    .replace(PUBLIC_TEST_WORD_RE, "")
    .replace(/[（(]\s*[)）]/g, "")
    .replace(/\s{2,}/g, " ")
    .trim();
  const name = cleanedName || st.slug.replace(/-verify$|-test$/i, "");

  const rawLabel = st.channelLabel?.trim() ?? null;
  const channelLabel =
    !rawLabel || hasPublicTestWording(rawLabel)
      ? st.channelType === "pure-official"
        ? "纯官转"
        : st.channelType === "reverse-pool"
          ? "逆向池"
          : "中转"
      : rawLabel;

  const rawSummary = st.summary?.trim() ?? null;
  const summary =
    !rawSummary ||
    hasPublicTestWording(rawSummary) ||
    rawSummary.includes("打通探测")
      ? `${name} 中转站`
      : rawSummary;

  const highlights = st.highlights.filter((h) => {
    const t = h.trim();
    return Boolean(t) && !hasPublicTestWording(t) && !/^单模型\s+/.test(t);
  });

  return {
    ...st,
    name,
    channelLabel,
    summary,
    highlights,
  };
}

function sanitizePublicTechnicalText(text: string): string {
  return text
    .replace(/\s*cachedReadTokens/g, "缓存读取量")
    .replace(/\s*cacheWriteTokens/g, "缓存写入量");
}

export function sanitizePublicSnapshot(snapshot: Snapshot): Snapshot {
  const officialTtftByModel = new Map(
    (snapshot.officialModels ?? []).map((model) => [model.modelId, model.metrics.ttftP50Ms?.value])
  );

  return {
    ...snapshot,
    stations: snapshot.stations.map(sanitizePublicStation),
    observations: snapshot.observations.map((obs) => {
      const relay = {
        ...obs.relay,
        ttftP50Ms: { ...obs.relay.ttftP50Ms },
        ttftP95Ms: { ...obs.relay.ttftP95Ms },
      };
      normalizeRelayTtft(
        relay,
        officialTtftByModel.get(obs.modelId) ?? null,
        `${obs.stationSlug}:${obs.modelId}`
      );
      return {
        ...obs,
        relay,
        capabilities: obs.capabilities.map((cap) => ({
          ...cap,
          note: sanitizePublicTechnicalText(cap.note),
        })),
        recentTraces: obs.recentTraces.map((tr) => ({
          ...tr,
          summary: sanitizePublicTechnicalText(tr.summary),
        })),
      };
    }),
  };
}

export async function readPublishedSnapshot(
  snapshotId?: string | null,
  now: Date = new Date(),
  region?: ProbeRegion
): Promise<Snapshot | null> {
  if (!process.env.DATABASE_URL) {
    return null;
  }
  const nowMs = now.getTime();
  try {
    if (snapshotId) {
      const rows = await queryRows<
        RowDataPacket & {
          payload: unknown;
          published_at: Date | string | null;
          is_head: number | boolean;
        }
      >(
        `SELECT s.payload,
                s.published_at,
                (h.snapshot_id IS NOT NULL AND h.snapshot_id = s.id) AS is_head
         FROM snapshots s
         LEFT JOIN snapshot_head h ON h.region = s.region
         WHERE s.id = ? AND s.state = 'published' AND (? IS NULL OR s.region = ?)`,
        [snapshotId, region ?? null, region ?? null]
      );
      if (!rows[0]) return null;
      const isHead = Boolean(rows[0].is_head);
      if (!isHead) {
        const pubIso = rows[0].published_at
          ? fromMysqlUtc(rows[0].published_at)
          : null;
        if (!isWithinRetentionWindow(pubIso, nowMs)) {
          return null;
        }
      }
      const snap = parseJsonCol<Snapshot | null>(rows[0].payload, null);
      return snap
        ? sanitizePublicSnapshot(applyOfficialReadWindow(snap, now))
        : null;
    }

    const rows = await queryRows<RowDataPacket & { payload: unknown }>(
      `SELECT s.payload
       FROM snapshot_head h
       JOIN snapshots s ON s.region = h.region AND s.id = h.snapshot_id
       WHERE h.region = ? AND s.state = 'published'`,
      [region ?? GUANGZHOU]
    );
    if (!rows[0]) return null;
    const snap = parseJsonCol<Snapshot | null>(rows[0].payload, null);
    return snap
      ? sanitizePublicSnapshot(applyOfficialReadWindow(snap, now))
      : null;
  } catch {
    return null;
  }
}

interface PublicModelRow extends RowDataPacket {
  id: string;
  display_name: string;
  short_name: string;
  vendor: string;
  home_visible: number;
  display_order: number;
}

export async function readPublicModels(): Promise<PublicModel[]> {
  try {
    const rows = await queryRows<PublicModelRow>(
      `SELECT id, display_name, short_name, vendor, home_visible, display_order
       FROM models
       WHERE probe_enabled = 1
       ORDER BY display_order ASC, id ASC`
    );
    return rows.map((r) => ({
      id: r.id,
      displayName: r.display_name,
      shortName: r.short_name,
      vendor: r.vendor,
      homeVisible: Boolean(r.home_visible),
      displayOrder: r.display_order,
    }));
  } catch {
    return [];
  }
}
