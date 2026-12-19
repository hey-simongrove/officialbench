import { UPTIME_WINDOW_DAYS } from "@ob/contracts/public";
import { fmt, type Dictionary } from "@/i18n";

export const RANKING_METRICS = [
  "fidelity",
  "ttft",
  "uptime",
  "price",
  "overall",
] as const;

export type RankingMetric = (typeof RANKING_METRICS)[number];

export function isRankingMetric(value: string): value is RankingMetric {
  return (RANKING_METRICS as readonly string[]).includes(value);
}

export function getRankingMeta(
  metric: RankingMetric,
  dict: Dictionary,
  uptimeDays = UPTIME_WINDOW_DAYS
): { title: string; subtitle: string; navLabel: string } {
  const r = dict.rankings;
  const n = dict.nav;
  switch (metric) {
    case "fidelity":
      return {
        title: r.fidelityTitle,
        subtitle: r.fidelitySubtitle,
        navLabel: n.rankFidelity,
      };
    case "ttft":
      return {
        title: r.ttftTitle,
        subtitle: r.ttftSubtitle,
        navLabel: n.rankTtft,
      };
    case "uptime":
      return {
        title: r.uptimeTitle,
        subtitle: fmt(r.uptimeSubtitle, { days: uptimeDays }),
        navLabel: n.rankUptime,
      };
    case "price":
      return {
        title: r.priceTitle,
        subtitle: r.priceSubtitle,
        navLabel: n.rankPrice,
      };
    case "overall":
      return {
        title: r.overallTitle,
        subtitle: r.overallSubtitle,
        navLabel: n.rankOverall,
      };
  }
}
