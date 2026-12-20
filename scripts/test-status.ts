import assert from "node:assert/strict";
import { isVendorOutage, evaluateDriftDrop } from "../packages/core/src/degradation/detector";
import { advanceTrial } from "../packages/core/src/degradation/gemini-trial";
import { fresh, parseGemini, parseOfficial, statusForModel } from "../packages/core/src/degradation/status";

const now = new Date("2026-12-20T04:01:00Z");
const page = { updated_at: now.toISOString() };
const models = ["claude-opus-5-5", "claude-fable-5-2"].map(id => ({ id, displayName: id }));
const claude = "Claude API (api.anthropic.com)";
const apple = { name: "Apple login unavailable", components: [{ name: "claude.ai" }], status: "investigating" };
const api = { name: "Errors on Claude API for Claude Opus 5.5", components: [{ name: claude }], status: "identified" };
const summary = { page, components: [
  { name: claude, status: "operational" },
  { name: "claude.ai", status: "degraded_performance" },
] };
const login = parseOfficial("anthropic", summary, { incidents: [apple] }, models, now);
assert.equal(login.scope?.notice, apple.name);
assert.equal(isVendorOutage(login), false);
const affected = parseOfficial("anthropic", summary, { incidents: [apple, api] }, models, now);
assert.equal(isVendorOutage(statusForModel(affected, models[0].id)), true);
assert.equal(isVendorOutage(statusForModel(affected, models[1].id)), false);
assert.equal(isVendorOutage({ ...affected, indicator: "unknown" }), false);
assert.equal(statusForModel({ ...affected, scope: undefined }, models[0].id), null);
const outage = parseOfficial("anthropic", summary, { incidents: [{ ...api, name: "Claude API outage" }] }, models, now);
assert.equal(isVendorOutage(statusForModel(outage, models[1].id)), true);
const openai = { page, components: ["Responses", "Chat Completions", "Login"].map(name => ({ name, status: name === "Login" ? "major_outage" : "operational" })) };
const gpt = ["gpt-6-2-sol", "gpt-6-3-astra"].map(id => ({ id, displayName: id }));
assert.equal(isVendorOutage(parseOfficial("openai", openai, { incidents: [apple] }, gpt, now)), false);
openai.components[0].status = "degraded_performance";
const scoped = parseOfficial("openai", openai, { incidents: [
  { name: "Errors in GPT-6.3", status: "monitoring" },
  { name: "API outage", status: "resolved" },
] }, gpt, now);
assert.deepEqual(scoped.scope?.issues[0].modelIds, [gpt[1].id]);
assert.throws(() => parseOfficial("openai", {}, {}, [], now));
const unknown = evaluateDriftDrop({ modelId: "m", modelName: "m", vendor: "google", driftScore: 75,
  recentScores: [99], thresholdPoints: 5, thresholdPct: 10, statuspage: null, runDate: "2026-12-19", sourceUrl: null });
assert.equal(unknown?.statuspageIndicator, null);
assert.match(unknown!.summary, /信息不足/);
assert(!fresh(new Date(+now - 1_800_001), now));
assert(!fresh(new Date(+now + 120_000), now));

function html(name: string, resolved: boolean) {
  const incident = { id: "aistudio-1", key: "api-gemini", components: ["API"], name, resolved,
    started_at: "2026-12-19 23:00:00", impact: "major" };
  const rows = [19, 20].map(day => JSON.stringify({ day: "2026-12-" + day, has_data: true, incidents: [incident] }).replaceAll('"', '&#34;'));
  return `https://aistudio.google.com/status 数据同步于 2026-12-20 12:00:00
  <span class="st-component-name">API</span><i class="st-component-info" title="${resolved ? "正常" : "异常"}"></i>
  ${rows.map(r => '<span data-status-day="' + r + '"></span>').join("")}
  <span class="st-component-name">Google AI Studio</span><span class="st-component-name">Multimodal Live API</span>`;
}
const gemini = [{ id: "gemini-4-neon", displayName: "Gemini 4 Neon" }];
const got = parseGemini(html("Gemini API outage", false), gemini, now);
assert.equal(got.unresolvedCount, 1);
assert.equal(isVendorOutage(statusForModel(got, gemini[0].id)), true);
assert.equal(parseGemini(html("API outage", true), gemini, now).indicator, "none");
assert.equal(isVendorOutage(statusForModel(parseGemini(html("Voice API outage", false), gemini, now), gemini[0].id)), false);
assert.throws(() => parseGemini("captcha", gemini, now));
assert.throws(() => parseGemini(html("x", true), gemini, new Date(+now + 1_800_000)));
assert.throws(() => parseGemini(html("x", false).replace("异常", "正常"), gemini, now));
let trial = advanceTrial(undefined, +now);
for (let i = 1; i < 288; i++) trial = advanceTrial(trial, +now + 600_000 * i);
assert(!trial.live);
assert.equal(advanceTrial(trial, +now + 600_000 * 287).slots.length, 288);
assert(!advanceTrial({ ...trial, slots: trial.slots.slice(16) }, +now + 600_000 * 288).live);
assert(advanceTrial({ ...trial, slots: trial.slots.slice(15) }, +now + 600_000 * 288).live);
console.log("PASS: component scope, freshness, Gemini parser and 48h trial");
