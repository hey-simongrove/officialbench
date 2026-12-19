"use client";

import React, { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  ArrowLeft,
  Check,
  Copy,
  ExternalLink,
  Pencil,
} from "lucide-react";
import {
  STATION_VENDOR_KEYS,
  STATION_VENDOR_LABELS,
  normalizeStationVendorKey,
  type ApiErrorBody,
  type PriceCurrency,
  type StationAdmin,
  type StationApiBaseUrls,
  type StationApiKeys,
  type StationModelAdmin,
} from "@ob/contracts/op";
import {
  DEFAULT_PROTOCOL_ROUTES,
  type ChannelType,
  type SourceKind,
} from "@ob/contracts/public";
import { OpShell } from "./op-shell";
import {
  OP_SELECT_CLASS,
  OP_TEXTAREA_CLASS,
  OpField,
  OpSwitch,
  publicWebUrl,
} from "./op-form-field";
import { Button } from "@ob/ui/button";
import { Input } from "@ob/ui/input";
import { Badge } from "@ob/ui/badge";
import { Card } from "@ob/ui/card";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@ob/ui/dialog";

const CHANNEL_LABELS: Record<ChannelType, string> = {
  "pure-official": "纯官转",
  hybrid: "官逆混合",
  "reverse-pool": "逆向池",
};

const SOURCE_LABELS: Record<SourceKind, string> = {
  editor: "站长整理",
  station: "站方资料",
  official: "官方资料",
};

function formatModelPrice(
  mp: StationModelAdmin,
  priceCurrency: PriceCurrency
): string | null {
  if (mp.inputPrice === null || mp.outputPrice === null) {
    return null;
  }
  const sym = priceCurrency === "CNY" ? "¥" : "$";
  const base = `${sym}${mp.inputPrice} / ${sym}${mp.outputPrice}`;
  return mp.cacheInputPrice !== null ? `${base} / ${sym}${mp.cacheInputPrice}` : base;
}

export function OpStationDetailClient({
  initialStation,
}: {
  initialStation: StationAdmin;
}) {
  const [station, setStation] = useState<StationAdmin>(initialStation);

  useEffect(() => {
    setStation(initialStation);
  }, [initialStation]);
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [togglingStation, setTogglingStation] = useState(false);
  const [togglingModelId, setTogglingModelId] = useState<string | null>(null);
  const [copiedKeyId, setCopiedKeyId] = useState<string | null>(null);

  // Dialog error state
  const [modalErr, setModalErr] = useState<string | null>(null);
  const [modalFields, setModalFields] = useState<Record<string, string>>({});

  // Dialog 1: Edit station profile (including master-slave API Base URLs & API Keys)
  const [profileOpen, setProfileOpen] = useState(false);
  const [pfName, setPfName] = useState("");
  const [pfWebsiteUrl, setPfWebsiteUrl] = useState("");
  const [pfPricingUrl, setPfPricingUrl] = useState("");
  const [pfChannelType, setPfChannelType] = useState<ChannelType>("hybrid");
  const [pfChannelLabel, setPfChannelLabel] = useState("");
  const [pfSourceKind, setPfSourceKind] = useState<SourceKind>("editor");
  const [pfPriceCurrency, setPfPriceCurrency] = useState<PriceCurrency>("USD");
  const [pfSummary, setPfSummary] = useState("");
  const [pfHighlights, setPfHighlights] = useState("");
  const [pfApiBaseUrls, setPfApiBaseUrls] = useState<StationApiBaseUrls>({});
  const [pfApiKeys, setPfApiKeys] = useState<StationApiKeys>({});

  // Dialog 2: Edit station model config (API Key + simple pricing)
  const [editingModel, setEditingModel] = useState<StationModelAdmin | null>(
    null
  );
  const [mpApiKey, setMpApiKey] = useState("");
  const [mpInputPrice, setMpInputPrice] = useState("");
  const [mpOutputPrice, setMpOutputPrice] = useState("");
  const [mpCacheInputPrice, setMpCacheInputPrice] = useState("");

  const modelConfigs = useMemo(() => station.mappings ?? [], [station.mappings]);

  const clearModalFeedback = () => {
    setModalErr(null);
    setModalFields({});
  };

  const readApiError = async (res: Response) => {
    const d = (await res.json().catch(() => null)) as Partial<ApiErrorBody> | null;
    return {
      message: d?.error?.message || `操作失败 (HTTP ${res.status})`,
      fields: d?.error?.fields ?? {},
    };
  };

  const refreshStation = async (): Promise<StationAdmin | null> => {
    const res = await fetch(`/api/op/stations/${station.id}`);
    if (res.ok) {
      const data = await res.json();
      setStation(data.item);
      return data.item as StationAdmin;
    }
    return null;
  };

  /* -------------------- Handlers -------------------- */

  const handleToggleStation = async () => {
    setTogglingStation(true);
    setErr(null);
    setMsg(null);
    try {
      const res = await fetch(`/api/op/stations/${station.id}/enabled`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          enabled: !station.enabled,
          expectedRevision: station.revision,
        }),
      });
      if (!res.ok) {
        const eObj = await readApiError(res);
        setErr(eObj.message);
        return;
      }
      const data = await res.json();
      setStation((prev) => ({ ...prev, ...data.item }));
      setMsg(
        data.item.enabled
          ? "站点已启用，开启探测的模型将按日程进入探针队列"
          : "站点已停用，已停止后续付费探测任务"
      );
    } finally {
      setTogglingStation(false);
    }
  };

  const openProfileDialog = () => {
    clearModalFeedback();
    setPfName(station.name);
    setPfWebsiteUrl(station.websiteUrl ?? "");
    setPfPricingUrl(station.pricingUrl ?? "");
    setPfChannelType(station.channelType);
    setPfChannelLabel(station.channelLabel ?? "");
    setPfSourceKind(station.sourceKind);
    setPfPriceCurrency(station.priceCurrency);
    setPfSummary(station.summary ?? "");
    setPfHighlights(station.highlights.join("\n"));
    setPfApiBaseUrls({
      default: station.apiBaseUrls?.default ?? "",
      openai: station.apiBaseUrls?.openai ?? "",
      anthropic: station.apiBaseUrls?.anthropic ?? "",
      google: station.apiBaseUrls?.google ?? "",
    });
    setPfApiKeys({
      default: station.apiKeys?.default ?? "",
      openai: station.apiKeys?.openai ?? "",
      anthropic: station.apiKeys?.anthropic ?? "",
      google: station.apiKeys?.google ?? "",
    });
    setProfileOpen(true);
  };

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    clearModalFeedback();
    setErr(null);
    setMsg(null);

    const nextApiBaseUrls = {
      default: (pfApiBaseUrls.default ?? "").trim() || null,
      openai: (pfApiBaseUrls.openai ?? "").trim() || null,
      anthropic: (pfApiBaseUrls.anthropic ?? "").trim() || null,
      google: (pfApiBaseUrls.google ?? "").trim() || null,
    };
    const hasAnyUrl = Object.values(nextApiBaseUrls).some(Boolean);

    try {
      const res = await fetch(`/api/op/stations/${station.id}`, {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          expectedRevision: station.revision,
          name: pfName.trim(),
          websiteUrl: pfWebsiteUrl.trim() || null,
          pricingUrl: pfPricingUrl.trim() || null,
          channelType: pfChannelType,
          channelLabel: pfChannelLabel.trim() || null,
          sourceKind: pfSourceKind,
          priceCurrency: pfPriceCurrency,
          summary: pfSummary.trim() || null,
          highlights: pfHighlights
            .split("\n")
            .map((x) => x.trim())
            .filter(Boolean),
          apiBaseUrls: nextApiBaseUrls,
          ...(hasAnyUrl ? { apiRoutes: DEFAULT_PROTOCOL_ROUTES } : {}),
          apiKeys: {
            default: (pfApiKeys.default ?? "").trim() || null,
            openai: (pfApiKeys.openai ?? "").trim() || null,
            anthropic: (pfApiKeys.anthropic ?? "").trim() || null,
            google: (pfApiKeys.google ?? "").trim() || null,
          },
        }),
      });
      if (!res.ok) {
        const eObj = await readApiError(res);
        setModalErr(eObj.message);
        setModalFields(eObj.fields);
        return;
      }
      const data = await res.json();
      setStation(data.item as StationAdmin);
      setProfileOpen(false);
      window.location.reload();
    } finally {
      setBusy(false);
    }
  };

  const openModelDialog = (mp: StationModelAdmin) => {
    clearModalFeedback();
    setEditingModel(mp);
    setMpApiKey(mp.apiKey ?? "");
    setMpInputPrice(mp.inputPrice ?? "");
    setMpOutputPrice(mp.outputPrice ?? "");
    setMpCacheInputPrice(mp.cacheInputPrice ?? "");
  };

  const handleSaveModel = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingModel) return;
    setBusy(true);
    clearModalFeedback();
    setErr(null);
    setMsg(null);

    try {
      const res = await fetch(
        `/api/op/stations/${station.id}/models/${editingModel.modelId}`,
        {
          method: "PUT",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            expectedVersion: editingModel.configVersion,
            apiKey: mpApiKey.trim(),
            inputPrice: mpInputPrice.trim(),
            outputPrice: mpOutputPrice.trim(),
            cacheInputPrice: mpCacheInputPrice.trim(),
          }),
        }
      );
      if (!res.ok) {
        const eObj = await readApiError(res);
        setModalErr(eObj.message);
        setModalFields(eObj.fields);
        return;
      }
      const data = await res.json();
      const updated = data.item as StationModelAdmin;
      setStation((prev) => ({
        ...prev,
        mappings: (prev.mappings ?? []).map((m) =>
          m.modelId === updated.modelId ? updated : m
        ),
      }));
      setEditingModel(null);
      setMsg(`${updated.displayName} 配置已保存`);
    } finally {
      setBusy(false);
    }
  };

  const handleToggleProbe = async (mp: StationModelAdmin) => {
    setTogglingModelId(mp.modelId);
    setErr(null);
    setMsg(null);
    try {
      const res = await fetch(
        `/api/op/stations/${station.id}/models/${mp.modelId}/apply`,
        {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            enabled: !mp.enabled,
            expectedVersion: mp.configVersion,
          }),
        }
      );
      if (!res.ok) {
        const eObj = await readApiError(res);
        setErr(`${mp.displayName}：${eObj.message}`);
        return;
      }
      const data = await res.json();
      await refreshStation();
      setMsg(
        data.enabled
          ? `已开启 ${mp.displayName} 探测`
          : `已关闭 ${mp.displayName} 探测`
      );
    } finally {
      setTogglingModelId(null);
    }
  };

  const handleCopyKey = async (keyId: string, apiKey: string) => {
    try {
      await navigator.clipboard.writeText(apiKey);
      setCopiedKeyId(keyId);
      setTimeout(() => {
        setCopiedKeyId((cur) => (cur === keyId ? null : cur));
      }, 1500);
    } catch {
      // ignore clipboard errors
    }
  };

  const publicStationUrl = publicWebUrl(`/providers/${station.slug}`);
  const configuredCount = modelConfigs.filter((m) => m.configured).length;
  const enabledCount = modelConfigs.filter((m) => m.enabled).length;

  return (
    <OpShell
      title={station.name}
      subtitle={`标识 ${station.slug} · 修订版 v${station.revision}`}
      actions={
        <>
          <Button asChild variant="outline" size="sm">
            <Link href="/op/stations" prefetch={false}>
              <ArrowLeft className="h-3.5 w-3.5" />
              <span>返回列表</span>
            </Link>
          </Button>
          <Button asChild variant="outline" size="sm">
            <a
              href={publicStationUrl}
              target="_blank"
              rel="noopener noreferrer"
            >
              <span>查看 C 端详情</span>
              <ExternalLink className="h-3.5 w-3.5" />
            </a>
          </Button>
          <OpSwitch
            label="启用站点"
            checked={station.enabled}
            disabled={togglingStation}
            ariaLabel="启用站点"
            onToggle={handleToggleStation}
          />
        </>
      }
    >
      {msg && (
        <div className="rounded-lg border border-emerald-500/35 bg-emerald-500/10 px-3.5 py-2.5 text-xs text-emerald-700 dark:text-emerald-300">
          {msg}
        </div>
      )}
      {err && (
        <div className="rounded-lg border border-rose-500/35 bg-rose-500/10 px-3.5 py-2.5 text-xs text-rose-700 dark:text-rose-300">
          {err}
        </div>
      )}

      {/* STEP 1: Station Basic Info (master-slave API Base URLs & API Keys) */}
      <Card className="p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border/70 pb-3">
          <h2 className="text-sm font-semibold text-foreground">
            1. 站点基础资料
          </h2>
          <Button size="sm" variant="outline" onClick={openProfileDialog}>
            <Pencil className="h-3.5 w-3.5" />
            <span>编辑资料</span>
          </Button>
        </div>

        <dl className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-x-6 gap-y-3 text-xs">
          <div>
            <dt className="text-muted-foreground">站点名称</dt>
            <dd className="mt-0.5 font-medium text-foreground">{station.name}</dd>
          </div>
          <div>
            <dt className="text-muted-foreground">固定标识 (slug)</dt>
            <dd className="mt-0.5 font-mono text-foreground">{station.slug}</dd>
          </div>
          <div>
            <dt className="text-muted-foreground">官网链接</dt>
            <dd className="mt-0.5">
              {station.websiteUrl ? (
                <a
                  href={station.websiteUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-primary hover:underline break-all"
                >
                  {station.websiteUrl}
                </a>
              ) : (
                <span className="text-muted-foreground">未填写</span>
              )}
            </dd>
          </div>
          <div>
            <dt className="text-muted-foreground">模型定价页面链接</dt>
            <dd className="mt-0.5">
              {station.pricingUrl ? (
                <a
                  href={station.pricingUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-primary hover:underline break-all"
                >
                  {station.pricingUrl}
                </a>
              ) : (
                <span className="text-muted-foreground">未填写</span>
              )}
            </dd>
          </div>
          <div>
            <dt className="text-muted-foreground">渠道类型 / 标签</dt>
            <dd className="mt-0.5 flex items-center gap-1.5">
              <Badge variant="outline" className="text-[11px] font-normal">
                {CHANNEL_LABELS[station.channelType]}
              </Badge>
              {station.channelLabel && <span>{station.channelLabel}</span>}
            </dd>
          </div>
          <div>
            <dt className="text-muted-foreground">资料来源</dt>
            <dd className="mt-0.5 font-medium">
              {SOURCE_LABELS[station.sourceKind] ?? station.sourceKind}
            </dd>
          </div>
          <div>
            <dt className="text-muted-foreground">计价币种</dt>
            <dd className="mt-0.5 font-mono font-medium text-foreground">
              {station.priceCurrency === "CNY" ? "CNY (¥)" : "USD ($)"}
            </dd>
          </div>

          <div className="sm:col-span-2 lg:col-span-3">
            <dt className="text-muted-foreground">站点简介</dt>
            <dd className="mt-0.5 text-foreground">
              {station.summary || <span className="text-muted-foreground">未填写</span>}
            </dd>
          </div>
          {station.highlights.length > 0 && (
            <div className="sm:col-span-2 lg:col-span-3">
              <dt className="text-muted-foreground">站点亮点</dt>
              <dd className="mt-1">
                <ul className="list-disc pl-4 space-y-0.5 text-foreground">
                  {station.highlights.map((h, i) => (
                    <li key={i}>{h}</li>
                  ))}
                </ul>
              </dd>
            </div>
          )}

          <div className="sm:col-span-2 lg:col-span-3 space-y-2">
            <dt className="text-muted-foreground">API Base URL（厂商优先，未配则用主 URL）</dt>
            <dd className="space-y-2">
              <div className="rounded-md border border-border/80 bg-muted/25 px-3 py-2 flex flex-wrap items-center gap-2">
                <Badge variant="outline" className="text-[10px] font-normal">
                  主 URL
                </Badge>
                {station.apiBaseUrls?.default ? (
                  <code className="font-mono text-xs font-medium text-foreground break-all">
                    {station.apiBaseUrls.default}
                  </code>
                ) : (
                  <span className="text-[11px] text-muted-foreground">未配置</span>
                )}
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                {STATION_VENDOR_KEYS.map((vendor) => {
                  const vendorUrl = station.apiBaseUrls?.[vendor];
                  return (
                    <div
                      key={vendor}
                      className="rounded-md border border-border/70 bg-muted/15 px-2.5 py-2"
                    >
                      <div className="text-[11px] font-medium text-muted-foreground">
                        {STATION_VENDOR_LABELS[vendor]}
                      </div>
                      {vendorUrl ? (
                        <code className="mt-1 block font-mono text-[11px] text-foreground break-all">
                          {vendorUrl}
                        </code>
                      ) : (
                        <div className="mt-1 text-[11px] text-muted-foreground">
                          {station.apiBaseUrls?.default ? "沿用主 URL" : "未配置"}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </dd>
          </div>

          <div className="sm:col-span-2 lg:col-span-3 space-y-2">
            <dt className="text-muted-foreground">API Key（厂商优先，未配则用主 Key）</dt>
            <dd className="space-y-2">
              <div className="rounded-md border border-border/80 bg-muted/25 px-3 py-2 flex flex-wrap items-center gap-2">
                <Badge variant="outline" className="text-[10px] font-normal">
                  主 Key
                </Badge>
                {station.apiKeys?.default ? (
                  <div className="flex items-center gap-1 min-w-0">
                    <code className="font-mono text-[11px] text-foreground break-all">
                      {station.apiKeys.default}
                    </code>
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      className="h-6 w-6 p-0 shrink-0 text-muted-foreground hover:text-foreground"
                      title="复制主 API Key"
                      onClick={() =>
                        handleCopyKey("station:default", station.apiKeys!.default!)
                      }
                    >
                      {copiedKeyId === "station:default" ? (
                        <Check className="h-3.5 w-3.5 text-emerald-600" />
                      ) : (
                        <Copy className="h-3.5 w-3.5" />
                      )}
                    </Button>
                  </div>
                ) : (
                  <span className="text-[11px] text-muted-foreground">未配置</span>
                )}
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                {STATION_VENDOR_KEYS.map((vendor) => {
                  const keyVal = station.apiKeys?.[vendor];
                  const copyId = `station:${vendor}`;
                  return (
                    <div
                      key={vendor}
                      className="rounded-md border border-border/70 bg-muted/15 px-2.5 py-2"
                    >
                      <div className="text-[11px] font-medium text-muted-foreground">
                        {STATION_VENDOR_LABELS[vendor]}
                      </div>
                      {keyVal ? (
                        <div className="mt-1 flex items-center gap-1">
                          <code className="font-mono text-[11px] text-foreground break-all">
                            {keyVal}
                          </code>
                          <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            className="h-6 w-6 p-0 shrink-0 text-muted-foreground hover:text-foreground"
                            title={`复制 ${STATION_VENDOR_LABELS[vendor]} API Key`}
                            onClick={() => handleCopyKey(copyId, keyVal)}
                          >
                            {copiedKeyId === copyId ? (
                              <Check className="h-3.5 w-3.5 text-emerald-600" />
                            ) : (
                              <Copy className="h-3.5 w-3.5" />
                            )}
                          </Button>
                        </div>
                      ) : (
                        <div className="mt-1 text-[11px] text-muted-foreground">
                          {station.apiKeys?.default ? "沿用主 Key" : "未配置"}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </dd>
          </div>
        </dl>
      </Card>

      {/* STEP 2: Model List (derived directly from global models catalog) */}
      <Card className="p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border/70 pb-3">
          <div>
            <h2 className="text-sm font-semibold text-foreground">
              2. 模型列表
              <span className="ml-2 font-normal text-xs text-muted-foreground">
                共 {modelConfigs.length} 个模型 · {configuredCount} 已配 Key ·{" "}
                {enabledCount} 开启探测
              </span>
            </h2>
            <p className="text-[11px] text-muted-foreground">
              与模型目录保持同步；为每个模型配置 API Key、站方标价并控制是否开启探测。
            </p>
          </div>
        </div>

        {modelConfigs.length === 0 ? (
          <div className="rounded-lg border border-dashed border-border px-4 py-6 text-center text-xs text-muted-foreground">
            模型目录尚无模型，请先在「模型目录」页新增模型。
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-left text-xs">
              <thead>
                <tr className="border-b border-border bg-muted/35 text-muted-foreground">
                  <th className="py-2.5 pl-3 pr-3 font-medium">模型</th>
                  <th className="py-2.5 px-3 font-medium">API Key</th>
                  <th className="py-2.5 px-3 font-medium">
                    站方价格 (入 / 出 / 缓存 · 1M tokens)
                  </th>
                  <th className="py-2.5 px-3 font-medium">开启探测</th>
                  <th className="py-2.5 pl-3 pr-3 font-medium text-right">操作</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border/80">
                {modelConfigs.map((mp) => {
                  const priceText = formatModelPrice(mp, station.priceCurrency);
                  return (
                    <tr
                      key={mp.modelId}
                      className="hover:bg-muted/20 transition-colors"
                    >
                      <td className="py-3 pl-3 pr-3 align-middle">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="font-medium text-foreground">
                            {mp.displayName}
                          </span>
                          {!mp.probeEnabled && (
                            <Badge variant="outline" className="text-[10px]">
                              目录未启探测
                            </Badge>
                          )}
                        </div>
                        <div className="font-mono text-[11px] text-muted-foreground">
                          {mp.apiModel}
                        </div>
                      </td>
                      <td className="py-3 px-3 align-middle max-w-[320px]">
                        {(() => {
                          const vendorKey = normalizeStationVendorKey(mp.vendor);
                          const vendorFallbackKey = vendorKey
                            ? station.apiKeys?.[vendorKey]
                            : undefined;
                          const defaultFallbackKey = station.apiKeys?.default;
                          const effectiveKey =
                            mp.apiKey || vendorFallbackKey || defaultFallbackKey || null;
                          const inheritLabel = mp.apiKey
                            ? null
                            : vendorFallbackKey
                              ? "沿用厂商 Key"
                              : defaultFallbackKey
                                ? "沿用主 Key"
                                : null;
                          if (!effectiveKey) {
                            return (
                              <span className="text-muted-foreground">未配置</span>
                            );
                          }
                          return (
                            <div className="space-y-0.5">
                              {inheritLabel && (
                                <Badge
                                  variant="outline"
                                  className="text-[10px] font-normal text-muted-foreground"
                                >
                                  {inheritLabel}
                                </Badge>
                              )}
                              <div className="flex items-center gap-1.5">
                                <code
                                  className={`font-mono text-[11px] break-all ${
                                    inheritLabel
                                      ? "text-muted-foreground"
                                      : "text-foreground"
                                  }`}
                                >
                                  {effectiveKey}
                                </code>
                                <Button
                                  type="button"
                                  variant="ghost"
                                  size="sm"
                                  className="h-6 w-6 p-0 shrink-0 text-muted-foreground hover:text-foreground"
                                  title="复制 API Key"
                                  onClick={() =>
                                    handleCopyKey(mp.modelId, effectiveKey)
                                  }
                                >
                                  {copiedKeyId === mp.modelId ? (
                                    <Check className="h-3.5 w-3.5 text-emerald-600" />
                                  ) : (
                                    <Copy className="h-3.5 w-3.5" />
                                  )}
                                </Button>
                              </div>
                            </div>
                          );
                        })()}
                      </td>
                      <td className="py-3 px-3 align-middle font-mono">
                        {priceText ? (
                          <span className="text-foreground">{priceText}</span>
                        ) : (
                          <span className="text-muted-foreground">—</span>
                        )}
                      </td>
                      <td className="py-3 px-3 align-middle">
                        <OpSwitch
                          compact
                          checked={mp.enabled}
                          disabled={togglingModelId === mp.modelId}
                          ariaLabel={`${mp.displayName} 开启探测`}
                          onToggle={() => handleToggleProbe(mp)}
                        />
                      </td>
                      <td className="py-3 pl-3 pr-3 align-middle text-right">
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          className="h-7 text-xs"
                          onClick={() => openModelDialog(mp)}
                        >
                          <Pencil className="h-3 w-3" />
                          <span>编辑</span>
                        </Button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      {/* ==================== DIALOGS (2 total) ==================== */}

      {/* Dialog 1: Edit Station Profile (master-slave API Base URLs & API Keys) */}
      <Dialog open={profileOpen} onOpenChange={setProfileOpen}>
        <DialogContent className="max-w-xl max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>编辑站点基础资料</DialogTitle>
            <DialogDescription>
              更新站点基础资料、主从 API Base URL 与主从 API Key（slug 固定不可改）。
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={handleSaveProfile} className="space-y-3.5" autoComplete="off">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <OpField
                id="edit-station-name"
                label="站点名称"
                required
                error={modalFields.name}
              >
                <Input
                  id="edit-station-name"
                  value={pfName}
                  onChange={(e) => setPfName(e.target.value)}
                  required
                />
              </OpField>
              <OpField
                id="edit-station-website"
                label="官网链接 (可选)"
                error={modalFields.websiteUrl}
              >
                <Input
                  id="edit-station-website"
                  type="url"
                  value={pfWebsiteUrl}
                  onChange={(e) => setPfWebsiteUrl(e.target.value)}
                  placeholder="https://example.com"
                />
              </OpField>
            </div>

            <OpField
              id="edit-station-pricing-url"
              label="模型定价页面链接 (可选)"
              error={modalFields.pricingUrl}
            >
              <Input
                id="edit-station-pricing-url"
                type="url"
                value={pfPricingUrl}
                onChange={(e) => setPfPricingUrl(e.target.value)}
                placeholder="https://example.com/pricing"
              />
            </OpField>

            <OpField id="edit-station-summary" label="站点简介 (可选)">
              <Input
                id="edit-station-summary"
                value={pfSummary}
                onChange={(e) => setPfSummary(e.target.value)}
                placeholder="一句话概述站点特点"
              />
            </OpField>

            <OpField
              id="edit-station-highlights"
              label="站点亮点 (可选)"
              hint="纯文本列表，每行一条"
            >
              <textarea
                id="edit-station-highlights"
                className={OP_TEXTAREA_CLASS}
                value={pfHighlights}
                onChange={(e) => setPfHighlights(e.target.value)}
                placeholder="每行一条站点亮点"
              />
            </OpField>

            <div className="rounded-lg border border-border p-3 space-y-2.5">
              <div>
                <div className="text-xs font-medium text-foreground">
                  API Base URL（主从配置）
                </div>
                <p className="text-[11px] text-muted-foreground mt-0.5">
                  优先使用厂商 URL，未配置则沿用主 URL；限公网 HTTPS origin（不含查询串或片段）。
                </p>
              </div>
              <OpField
                id="edit-station-url-default"
                label="主 API Base URL"
                error={modalFields["apiBaseUrls.default"] ?? modalFields.apiBaseUrls}
              >
                <Input
                  id="edit-station-url-default"
                  value={pfApiBaseUrls.default ?? ""}
                  onChange={(e) =>
                    setPfApiBaseUrls((prev) => ({
                      ...prev,
                      default: e.target.value,
                    }))
                  }
                  placeholder="https://api.example.com"
                  className="font-mono text-xs"
                />
              </OpField>
              <div className="space-y-2 pt-1 border-t border-border/60">
                {STATION_VENDOR_KEYS.map((vendor) => (
                  <OpField
                    key={vendor}
                    id={`edit-station-url-${vendor}`}
                    label={`${STATION_VENDOR_LABELS[vendor]} URL (可选)`}
                    error={modalFields[`apiBaseUrls.${vendor}`]}
                  >
                    <Input
                      id={`edit-station-url-${vendor}`}
                      value={pfApiBaseUrls[vendor] ?? ""}
                      onChange={(e) =>
                        setPfApiBaseUrls((prev) => ({
                          ...prev,
                          [vendor]: e.target.value,
                        }))
                      }
                      placeholder="留空则沿用主 URL"
                      className="font-mono text-xs"
                    />
                  </OpField>
                ))}
              </div>
            </div>

            <div className="rounded-lg border border-border p-3 space-y-2.5">
              <div>
                <div className="text-xs font-medium text-foreground">
                  API Key（主从配置，可选）
                </div>
                <p className="text-[11px] text-muted-foreground mt-0.5">
                  优先级：模型单独 Key &gt; 厂商 Key &gt; 主 Key；数据库加密存储，留空表示清除。
                </p>
              </div>
              <OpField
                id="edit-station-apikey-default"
                label="主 API Key"
                error={modalFields["apiKeys.default"] ?? modalFields.apiKeys}
              >
                <Input
                  id="edit-station-apikey-default"
                  value={pfApiKeys.default ?? ""}
                  onChange={(e) =>
                    setPfApiKeys((prev) => ({
                      ...prev,
                      default: e.target.value,
                    }))
                  }
                  placeholder="sk-..."
                  className="font-mono text-xs"
                  autoComplete="off"
                />
              </OpField>
              <div className="space-y-2 pt-1 border-t border-border/60">
                {STATION_VENDOR_KEYS.map((vendor) => (
                  <OpField
                    key={vendor}
                    id={`edit-station-apikey-${vendor}`}
                    label={`${STATION_VENDOR_LABELS[vendor]} Key (可选)`}
                    error={modalFields[`apiKeys.${vendor}`]}
                  >
                    <Input
                      id={`edit-station-apikey-${vendor}`}
                      value={pfApiKeys[vendor] ?? ""}
                      onChange={(e) =>
                        setPfApiKeys((prev) => ({
                          ...prev,
                          [vendor]: e.target.value,
                        }))
                      }
                      placeholder="留空则沿用主 Key"
                      className="font-mono text-xs"
                      autoComplete="off"
                    />
                  </OpField>
                ))}
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <OpField id="edit-station-channel-type" label="渠道类型" required>
                <select
                  id="edit-station-channel-type"
                  className={OP_SELECT_CLASS}
                  value={pfChannelType}
                  onChange={(e) =>
                    setPfChannelType(e.target.value as ChannelType)
                  }
                >
                  <option value="pure-official">纯官转 (pure-official)</option>
                  <option value="hybrid">官逆混合 (hybrid)</option>
                  <option value="reverse-pool">逆向池 (reverse-pool)</option>
                </select>
              </OpField>
              <OpField id="edit-station-channel-label" label="渠道标签 (可选)">
                <Input
                  id="edit-station-channel-label"
                  value={pfChannelLabel}
                  onChange={(e) => setPfChannelLabel(e.target.value)}
                  placeholder="例如 中转"
                />
              </OpField>
              <OpField id="edit-station-source-kind" label="资料来源" required>
                <select
                  id="edit-station-source-kind"
                  className={OP_SELECT_CLASS}
                  value={pfSourceKind}
                  onChange={(e) => setPfSourceKind(e.target.value as SourceKind)}
                >
                  <option value="editor">站长整理 (editor)</option>
                  <option value="station">站方资料 (station)</option>
                </select>
              </OpField>
              <OpField
                id="edit-station-price-currency"
                label="计价币种"
                required
                error={modalFields.priceCurrency}
              >
                <select
                  id="edit-station-price-currency"
                  className={OP_SELECT_CLASS}
                  value={pfPriceCurrency}
                  onChange={(e) =>
                    setPfPriceCurrency(e.target.value as PriceCurrency)
                  }
                >
                  <option value="USD">USD ($)</option>
                  <option value="CNY">CNY (¥)</option>
                </select>
              </OpField>
            </div>

            {modalErr && (
              <div className="rounded-md border border-rose-500/35 bg-rose-500/10 px-3 py-2 text-xs text-rose-700 dark:text-rose-300">
                {modalErr}
              </div>
            )}

            <div className="flex justify-end gap-2 pt-2 border-t border-border">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setProfileOpen(false)}
                disabled={busy}
              >
                取消
              </Button>
              <Button type="submit" size="sm" disabled={busy}>
                {busy ? "保存中..." : "保存"}
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>

      {/* Dialog 2: Edit Model Config (API Key + Pricing) */}
      <Dialog
        open={Boolean(editingModel)}
        onOpenChange={(open) => {
          if (!open) setEditingModel(null);
        }}
      >
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle>
              编辑模型配置：{editingModel?.displayName ?? ""}
            </DialogTitle>
            <DialogDescription>
              模型标识{" "}
              <span className="font-mono">{editingModel?.apiModel ?? ""}</span>
              ；留空则按优先级沿用站点厂商 Key / 主 Key（若均未配置将关闭探测）。
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={handleSaveModel} className="space-y-4" autoComplete="off">
            <OpField
              id="model-api-key"
              label="API Key"
              hint="数据库加密存储，OP 后台明文展示；留空表示清除并沿用站点厂商 Key / 主 Key"
              error={modalFields.apiKey}
            >
              <Input
                id="model-api-key"
                value={mpApiKey}
                onChange={(e) => setMpApiKey(e.target.value)}
                placeholder="sk-..."
                className="font-mono text-xs"
              />
            </OpField>

            <div className="space-y-2">
              <div className="text-xs font-medium text-foreground">
                站方价格（可选，
                {station.priceCurrency === "CNY" ? "CNY ¥" : "USD $"} / 1M tokens）
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <OpField
                  id="model-input-price"
                  label="输入价格"
                  error={modalFields.inputPrice}
                >
                  <Input
                    id="model-input-price"
                    type="number"
                    step="any"
                    min="0"
                    value={mpInputPrice}
                    onChange={(e) => setMpInputPrice(e.target.value)}
                    placeholder="例如 5"
                  />
                </OpField>
                <OpField
                  id="model-output-price"
                  label="输出价格"
                  error={modalFields.outputPrice}
                >
                  <Input
                    id="model-output-price"
                    type="number"
                    step="any"
                    min="0"
                    value={mpOutputPrice}
                    onChange={(e) => setMpOutputPrice(e.target.value)}
                    placeholder="例如 25"
                  />
                </OpField>
                <OpField
                  id="model-cache-input-price"
                  label="缓存读取（可选）"
                  error={modalFields.cacheInputPrice}
                >
                  <Input
                    id="model-cache-input-price"
                    type="number"
                    step="any"
                    min="0"
                    value={mpCacheInputPrice}
                    onChange={(e) => setMpCacheInputPrice(e.target.value)}
                    placeholder="例如 0.5"
                  />
                </OpField>
              </div>
            </div>

            {modalErr && (
              <div className="rounded-md border border-rose-500/35 bg-rose-500/10 px-3 py-2 text-xs text-rose-700 dark:text-rose-300">
                {modalErr}
              </div>
            )}

            <div className="flex justify-end gap-2 pt-2 border-t border-border">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setEditingModel(null)}
                disabled={busy}
              >
                取消
              </Button>
              <Button type="submit" size="sm" disabled={busy}>
                {busy ? "保存中..." : "保存"}
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>
    </OpShell>
  );
}
