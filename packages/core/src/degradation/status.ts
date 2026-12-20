import { z } from "zod";
import type { StatusVendor, VendorStatusResult } from "./fetchers";

export type Target = { id: string; displayName: string };
export interface ApiScope {
  issues: { name: string; modelIds: string[] }[];
  notice?: string;
}
const TTL = 30 * 60_000;

export function fresh(checked: Date, now: Date) {
  const age = now.getTime() - checked.getTime();
  return age >= -60_000 && age <= TTL;
}

export function statusForModel(status: VendorStatusResult | undefined, id: string) {
  if (!status?.scope) return null;
  const affected = status.scope.issues.filter(i => i.modelIds.includes(id));
  return {
    ...status,
    indicator: affected.length ? status.indicator : "none",
    unresolvedCount: affected.length,
    summary: affected.map(i => i.name).join(" · ").slice(0, 250),
  };
}

const normalize = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();

// An affected API component alone does not imply every model is affected.
function targets(text: string, models: Target[]) {
  if (/\b(batch|voice|speech|audio|image|embeddings?|realtime|live api|fine[- ]tuning|sign[- ]?in|login|billing|webhooks?|dashboard|console)\b/i.test(text)) return [];
  const words = " " + normalize(text) + " ";
  if (/\b(mini|nano|lite|codex|preview|turbo|regional|region|tier)\b/i.test(text)) {
    return models.filter(m => words.includes(" " + normalize(m.id) + " ")).map(m => m.id);
  }
  const matches = models.filter(m => [m.id, m.displayName].some(value => {
    const name = normalize(value);
    const family = name.match(/(?:gpt|gemini|opus|sonnet|haiku|fable) \d+(?: \d+)?/)?.[0];
    return name && (words.includes(" " + name + " ") || (family && words.includes(" " + family + " ")));
  }));
  if (matches.length) return matches.map(m => m.id);
  if (/\b(gpt[- ]?\d|o[1-9]|opus|sonnet|haiku|fable|gemini[- ]?\d|flash|pro|specific|certain|some models|subset)\b/i.test(text)) return [];
  return /\b(all models|api[- ]wide|(?:claude |gemini |openai )?api (?:outage|unavailable)|across (?:the |all )?(?:claude |gemini |openai )?apis?|(?:on|for|in|affecting) (?:the )?(?:claude |gemini |openai )?api)\b/i.test(text)
    ? models.map(m => m.id) : [];
}

type Issue = { name: string; detail?: string; api: boolean; major: boolean };
function summarize(vendor: StatusVendor, models: Target[], active: Issue[], collectedAt: Date, updatedAt: string | null): VendorStatusResult {
  const relevant = active.filter(i => i.api);
  const issues = relevant.map(i => ({
    name: i.name.slice(0, 180),
    modelIds: targets(i.name + " " + (i.detail ?? ""), models),
  }));
  const notice = active.find(i => !i.api)?.name.slice(0, 180);
  return {
    vendor, collectedAt, updatedAt,
    indicator: relevant.length ? relevant.some(i => i.major) ? "major" : "minor" : "none",
    unresolvedCount: relevant.length,
    summary: issues.map(i => i.name).join(" · ").slice(0, 250),
    scope: { issues, notice },
  };
}

const component = z.object({ name: z.string(), status: z.enum(["operational", "degraded_performance", "partial_outage", "major_outage", "under_maintenance"]) });
const incident = z.object({
  name: z.string().min(1), status: z.string(), impact: z.string().optional(),
  resolved_at: z.string().nullish(),
  components: z.array(z.object({ name: z.string() })).optional(),
  incident_updates: z.array(z.object({ body: z.string().nullish() })).optional(),
});
const summary = z.object({
  page: z.object({ updated_at: z.string() }),
  components: z.array(component),
});

export function parseOfficial(vendor: "openai" | "anthropic", data: unknown, feed: unknown, models: Target[], now: Date) {
  const { page, components } = summary.parse(data);
  const incidents = z.object({ incidents: z.array(incident) }).parse(feed).incidents;
  const apiName = vendor === "anthropic" ? /^Claude API\b/i : /^(Chat Completions|Responses)$/i;
  const api = components.filter(c => apiName.test(c.name));
  if (api.length < (vendor === "openai" ? 2 : 1)) throw Error("Missing inference components");
  const down = api.filter(c => c.status !== "operational" && c.status !== "under_maintenance");
  const active: Issue[] = [];
  for (const i of incidents) {
    if (i.resolved_at || ["resolved", "postmortem"].includes(i.status)) continue;
    if (!["investigating", "identified", "monitoring"].includes(i.status)) throw Error("Unknown incident status");
    const detail = i.incident_updates?.at(-1)?.body ?? "";
    const linked = i.components?.length ? i.components.some(c => apiName.test(c.name))
      : down.length > 0 && /\b(apis?|chat completions|responses|gpt[- ]?\d)\b/i.test(i.name + " " + detail);
    active.push({ name: i.name, detail, api: linked, major: ["major", "critical"].includes(i.impact ?? "") });
  }
  if (down.length && !active.some(i => i.api)) {
    active.push({ name: down.map(c => c.name + " · " + c.status).join(", "), api: true, major: down.some(c => c.status === "major_outage") });
  }
  return summarize(vendor, models, active, now, page.updated_at);
}

const day = z.object({
  day: z.iso.date(), has_data: z.boolean(),
  incidents: z.array(z.object({
    id: z.string(), key: z.string(), name: z.string(), resolved: z.boolean(),
    started_at: z.string(), resolved_at: z.string().nullish(), impact: z.string(),
    components: z.array(z.string()).nullable(),
  })).optional(),
});

export function parseGemini(html: string, models: Target[], now: Date) {
  const stamp = html.match(/数据同步于 (\d{4}-\d\d-\d\d \d\d:\d\d:\d\d)/)?.[1];
  const checked = new Date((stamp ?? "").replace(" ", "T") + "+08:00");
  if (!stamp || !fresh(checked, now) || !html.includes("https://aistudio.google.com/status")) throw Error("Invalid or stale Gemini source");
  const blocks = html.split('class="st-component-name">').slice(1);
  const api = blocks.find(b => b.startsWith("API<"));
  const state = api?.match(/class="st-component-info" title="([^"]+)"/)?.[1];
  if (!api || !state || !blocks.some(b => b.startsWith("Google AI Studio<")) || !blocks.some(b => b.startsWith("Multimodal Live API<"))) throw Error("Missing Gemini components");
  const active = new Map<string, Issue>();
  const days = new Set<string>();
  for (const [, raw] of api.matchAll(/data-status-day="([^"]+)"/g)) {
    const entry = day.parse(JSON.parse(raw.replace(/&#34;|&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, "&")));
    if (entry.has_data) days.add(entry.day);
    for (const item of entry.incidents ?? []) {
      if (item.key !== "api-gemini" || item.resolved || item.resolved_at || item.id.startsWith("official-")) continue;
      if (!item.started_at || !item.components?.length || !item.id || !item.name) throw Error("Incomplete Gemini incident");
      if (!item.components.includes("API")) continue;
      // Keep only the impact and scope, not the syndicated article.
      const limited = /\b(batch|voice|audio|live|image|speech|embedding|specific|subset)\b/i.test(item.name);
      const name = limited ? "Gemini API · feature incident" : "Gemini API · incident";
      active.set(item.id, { name, detail: limited ? "specific" : item.name, major: item.impact === "major", api: true });
    }
  }
  if (days.size < 2 || !days.has(stamp.slice(0, 10)) || (state === "正常") !== (active.size === 0)) throw Error("Inconsistent Gemini component data");
  const issues = [...active.values()];
  if (blocks.some(b => !b.startsWith("API<") && /class="st-component-info" title="(?!正常")/.test(b))) {
    issues.push({ name: "AI Studio / Live API", api: false, major: false });
  }
  return summarize("google", models, issues, checked, checked.toISOString());
}
