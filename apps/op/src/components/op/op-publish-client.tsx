"use client";

import React, { useState } from "react";
import { ExternalLink, Eye, Rocket } from "lucide-react";
import type {
  SnapshotHistoryItem,
  SnapshotPreviewResponse,
} from "@ob/contracts/op";
import { METRIC_STATUS_LABELS, type Metric } from "@ob/contracts/public";
import { formatPriceLine } from "@ob/contracts/format-metric";
import { OpShell } from "./op-shell";
import { publicWebUrl } from "./op-form-field";
import { Button } from "@ob/ui/button";
import { Badge } from "@ob/ui/badge";
import { Card } from "@ob/ui/card";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@ob/ui/tabs";

const SOURCE_KIND_LABELS: Record<string, string> = {
  station: "站方资料",
  editor: "站长整理",
  official: "官方直连",
};

const CHANNEL_LABELS: Record<string, string> = {
  "pure-official": "纯官转",
  hybrid: "混合渠道",
  "reverse-pool": "逆向池",
};

function formatMetric(m: Metric, suffix: string): string {
  if (m.status !== "measured" || m.value === null) {
    return METRIC_STATUS_LABELS[m.status] ?? m.status;
  }
  return `${m.value}${suffix}`;
}

export function OpPublishClient({
  initialHistory,
}: {
  initialHistory: SnapshotHistoryItem[];
}) {
  const [history, setHistory] = useState<SnapshotHistoryItem[]>(initialHistory);
  const [preview, setPreview] = useState<SnapshotPreviewResponse | null>(null);
  const [confirmingPublish, setConfirmingPublish] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const refreshHistory = async () => {
    const hRes = await fetch("/api/op/snapshot/preview");
    if (hRes.ok) {
      const hd = await hRes.json();
      setHistory(hd.items);
    }
  };

  const handlePreview = async () => {
    setErr(null);
    setMsg(null);
    setConfirmingPublish(false);
    setBusy(true);
    try {
      const res = await fetch("/api/op/snapshot/preview", { method: "POST" });
      const data = await res.json();
      if (!res.ok) {
        setErr(data?.error?.message || "生成预览失败");
        return;
      }
      setPreview(data);
      await refreshHistory();
      setMsg(
        `已生成候选预览 ${data.previewId.slice(0, 8)}（未发布，线上公开页不受影响）`
      );
    } finally {
      setBusy(false);
    }
  };

  const handleConfirmPublish = async () => {
    if (!preview) return;
    setErr(null);
    setMsg(null);
    setBusy(true);
    try {
      const res = await fetch("/api/op/snapshot/publish", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ previewId: preview.previewId }),
      });
      const data = await res.json();
      if (!res.ok) {
        setErr(data?.error?.message || "发布失败");
        return;
      }
      setConfirmingPublish(false);
      setMsg(`已发布快照 ${data.snapshotId.slice(0, 8)}（asOf ${data.asOf}），公开页已切换`);
      await refreshHistory();
    } finally {
      setBusy(false);
    }
  };

  const stationPriceRows = preview
    ? preview.snapshot.stations.flatMap((st) =>
        st.prices.map((p, idx) => ({
          key: `${st.slug}-${idx}`,
          stationName: st.name,
          sourceKind: st.sourceKind,
          price: p,
        }))
      )
    : [];

  const missingEntries: Array<{
    scope: string;
    metric: string;
    reason: string;
    detail: string;
  }> = [];

  if (preview) {
    for (const obs of preview.snapshot.observations) {
      const checks: Array<[string, Metric]> = [
        ["首字 P50", obs.relay.ttftP50Ms],
        ["首字 P95", obs.relay.ttftP95Ms],
        ["7 天可用率", obs.relay.uptime7d],
        ["30 天可用率", obs.relay.uptime30d],
      ];
      for (const [label, metric] of checks) {
        if (metric.status !== "measured") {
          missingEntries.push({
            scope: `${obs.stationSlug} / ${obs.modelId}`,
            metric: label,
            reason: METRIC_STATUS_LABELS[metric.status] ?? metric.status,
            detail: `有效样本 ${metric.sampleCount} · 已发 ${metric.sent} / 计划 ${metric.planned}`,
          });
        }
      }
    }
    for (const om of preview.snapshot.officialModels) {
      if (om.availability !== "available") {
        missingEntries.push({
          scope: `官方直连 / ${om.modelId}`,
          metric: "官直公开源汇总",
          reason:
            om.availability === "stale"
              ? "数据早于刷新窗口"
              : om.availability === "partial"
                ? "部分公开源缺失"
                : "公开源暂无可用数据",
          detail: om.updatedAt ? `最近采集 ${om.updatedAt}` : "尚无采集记录",
        });
      }
    }
  }

  return (
    <OpShell
      title="快照发布"
      subtitle="先生成不可变候选预览，核对无误后切换线上公开版本。"
      actions={
        <div className="flex items-center gap-2">
          <Button
            size="sm"
            variant={preview ? "outline" : "default"}
            onClick={handlePreview}
            disabled={busy}
          >
            <Eye className="h-3.5 w-3.5" />
            <span>{busy ? "处理中..." : preview ? "重新生成预览" : "生成候选预览"}</span>
          </Button>
          {preview && !confirmingPublish && (
            <Button
              size="sm"
              onClick={() => setConfirmingPublish(true)}
              disabled={busy}
            >
              <Rocket className="h-3.5 w-3.5" />
              <span>发布上线</span>
            </Button>
          )}
          {preview && confirmingPublish && (
            <div className="flex items-center gap-1.5 rounded-md border border-amber-500/40 bg-amber-500/10 px-2 py-1">
              <span className="text-xs text-amber-800 dark:text-amber-200">
                确认切换线上版本？
              </span>
              <Button
                size="sm"
                variant="ghost"
                className="h-6 px-2 text-xs"
                disabled={busy}
                onClick={() => setConfirmingPublish(false)}
              >
                取消
              </Button>
              <Button
                size="sm"
                variant="destructive"
                className="h-6 px-2.5 text-xs"
                disabled={busy}
                onClick={handleConfirmPublish}
              >
                {busy ? "发布中..." : "确认发布"}
              </Button>
            </div>
          )}
        </div>
      }
    >
      {msg && (
        <div className="rounded-md border border-emerald-500/30 bg-emerald-500/10 px-3 py-2 text-xs text-emerald-700 dark:text-emerald-300">
          {msg}
        </div>
      )}
      {err && (
        <div className="rounded-md border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-xs text-rose-700 dark:text-rose-300">
          {err}
        </div>
      )}

      {/* Structured 4-Category Preview */}
      {!preview ? (
        <Card className="p-8 text-center space-y-2">
          <div className="text-sm font-medium text-foreground">
            尚未生成本次发布预览
          </div>
          <p className="text-xs text-muted-foreground max-w-md mx-auto">
            点击右上角「生成候选预览」，系统将按当前已启用站点、模型目录、公开源快照与探针数据生成预览，不会影响线上 C 端展示。
          </p>
        </Card>
      ) : (
        <Card className="p-4 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border pb-3">
            <div className="space-y-0.5">
              <div className="text-sm font-semibold text-foreground">
                候选预览 {preview.previewId.slice(0, 8)}
              </div>
              <div className="font-mono text-[11px] text-muted-foreground">
                截止 {preview.snapshot.asOf} · 24h 探测{" "}
                {preview.snapshot.stats.probes24h} 次 · 方法{" "}
                {preview.snapshot.methodVersion}
              </div>
            </div>
            <Badge variant="outline">预览态（未上线）</Badge>
          </div>

          <Tabs defaultValue="catalog">
            <TabsList className="flex-wrap h-auto">
              <TabsTrigger value="catalog">
                目录信息 ({preview.snapshot.stations.length} 站 /{" "}
                {preview.snapshot.models.length} 模型)
              </TabsTrigger>
              <TabsTrigger value="prices">
                标价来源 ({stationPriceRows.length} 站方 /{" "}
                {preview.snapshot.officialModels.length} 官直)
              </TabsTrigger>
              <TabsTrigger value="facts">
                探针事实 ({preview.snapshot.observations.length})
              </TabsTrigger>
              <TabsTrigger value="missing">
                缺测原因 ({missingEntries.length + (preview.warnings?.length ?? 0)})
              </TabsTrigger>
            </TabsList>

            {/* Tab 1: Catalog Info */}
            <TabsContent value="catalog" className="space-y-4">
              <div className="space-y-2">
                <div className="text-xs font-medium text-foreground">
                  已收录中转站
                </div>
                <div className="overflow-x-auto rounded-md border border-border">
                  <table className="w-full text-left text-xs">
                    <thead>
                      <tr className="border-b border-border bg-muted/40 text-muted-foreground">
                        <th className="px-3 py-2 font-medium">站点 / Slug</th>
                        <th className="px-3 py-2 font-medium">渠道</th>
                        <th className="px-3 py-2 font-medium">资料来源</th>
                        <th className="px-3 py-2 font-medium">已启用模型</th>
                        <th className="px-3 py-2 font-medium text-right">C 端页</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border">
                      {preview.snapshot.stations.map((st) => (
                        <tr key={st.slug}>
                          <td className="px-3 py-2">
                            <span className="font-medium text-foreground">
                              {st.name}
                            </span>{" "}
                            <span className="font-mono text-[11px] text-muted-foreground">
                              ({st.slug})
                            </span>
                          </td>
                          <td className="px-3 py-2">
                            {CHANNEL_LABELS[st.channelType] ?? st.channelType}
                            {st.channelLabel ? ` · ${st.channelLabel}` : ""}
                          </td>
                          <td className="px-3 py-2">
                            <Badge variant="outline">
                              {SOURCE_KIND_LABELS[st.sourceKind] ?? st.sourceKind}
                            </Badge>
                          </td>
                          <td className="px-3 py-2 font-mono text-[11px] text-muted-foreground">
                            {st.modelIds.length} 款
                          </td>
                          <td className="px-3 py-2 text-right">
                            <a
                              href={publicWebUrl(`/providers/${st.slug}`)}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-1 text-primary hover:underline"
                            >
                              查看
                              <ExternalLink className="h-3 w-3" />
                            </a>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>

              <div className="space-y-2">
                <div className="text-xs font-medium text-foreground">目录模型</div>
                <div className="overflow-x-auto rounded-md border border-border">
                  <table className="w-full text-left text-xs">
                    <thead>
                      <tr className="border-b border-border bg-muted/40 text-muted-foreground">
                        <th className="px-3 py-2 font-medium">模型</th>
                        <th className="px-3 py-2 font-medium">厂商</th>
                        <th className="px-3 py-2 font-medium">首页展示</th>
                        <th className="px-3 py-2 font-medium">排序</th>
                        <th className="px-3 py-2 font-medium text-right">
                          C 端官直
                        </th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border">
                      {preview.snapshot.models.map((m) => (
                        <tr key={m.id}>
                          <td className="px-3 py-2">
                            <span className="font-medium text-foreground">
                              {m.displayName}
                            </span>{" "}
                            <span className="font-mono text-[11px] text-muted-foreground">
                              {m.id}
                            </span>
                          </td>
                          <td className="px-3 py-2">{m.vendor}</td>
                          <td className="px-3 py-2">
                            <Badge variant={m.homeVisible ? "success" : "outline"}>
                              {m.homeVisible ? "首页展示" : "仅目录"}
                            </Badge>
                          </td>
                          <td className="px-3 py-2 font-mono text-muted-foreground">
                            #{m.displayOrder}
                          </td>
                          <td className="px-3 py-2 text-right">
                            <a
                              href={publicWebUrl(
                                `/providers/official-direct?model=${encodeURIComponent(m.id)}`
                              )}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-1 text-primary hover:underline"
                            >
                              查看
                              <ExternalLink className="h-3 w-3" />
                            </a>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </TabsContent>

            {/* Tab 2: Price Sources */}
            <TabsContent value="prices" className="space-y-4">
              <div className="space-y-2">
                <div className="text-xs font-medium text-foreground">
                  中转站挂牌单价来源
                </div>
                {stationPriceRows.length === 0 ? (
                  <div className="rounded-md border border-dashed border-border px-4 py-5 text-center text-xs text-muted-foreground">
                    当前快照无站方挂牌标价行。
                  </div>
                ) : (
                  <div className="overflow-x-auto rounded-md border border-border">
                    <table className="w-full text-left text-xs">
                      <thead>
                        <tr className="border-b border-border bg-muted/40 text-muted-foreground">
                          <th className="px-3 py-2 font-medium">站点 / 来源</th>
                          <th className="px-3 py-2 font-medium">模型 / 档位</th>
                          <th className="px-3 py-2 font-medium">价格</th>
                          <th className="px-3 py-2 font-medium">核对日期 / 链接</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-border">
                        {stationPriceRows.map((row) => (
                          <tr key={row.key}>
                            <td className="px-3 py-2">
                              <div className="font-medium">{row.stationName}</div>
                              <div className="text-[11px] text-muted-foreground">
                                {SOURCE_KIND_LABELS[row.sourceKind] ??
                                  row.sourceKind}
                              </div>
                            </td>
                            <td className="px-3 py-2">
                              <div className="font-mono text-[11px]">
                                {row.price.modelId || "全站通用"}
                              </div>
                              <div>{row.price.planLabel}</div>
                            </td>
                            <td className="px-3 py-2 font-mono">
                              {formatPriceLine(row.price)}
                            </td>
                            <td className="px-3 py-2">
                              <div className="font-mono text-[11px] text-muted-foreground">
                                {row.price.checkedAt}
                              </div>
                              <a
                                href={row.price.sourceUrl}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="inline-flex items-center gap-1 text-[11px] text-primary hover:underline"
                              >
                                来源链接
                                <ExternalLink className="h-2.5 w-2.5" />
                              </a>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>

              <div className="space-y-2">
                <div className="text-xs font-medium text-foreground">
                  官直公开源单价参考（USD / 1M tokens）
                </div>
                <div className="overflow-x-auto rounded-md border border-border">
                  <table className="w-full text-left text-xs">
                    <thead>
                      <tr className="border-b border-border bg-muted/40 text-muted-foreground">
                        <th className="px-3 py-2 font-medium">模型</th>
                        <th className="px-3 py-2 font-medium">输入 / 输出</th>
                        <th className="px-3 py-2 font-medium">公开源 / 采集时间</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border">
                      {preview.snapshot.officialModels.map((om) => {
                        const inputD = om.metrics.inputUsdPer1M;
                        const outputD = om.metrics.outputUsdPer1M;
                        const sourceDatum = inputD ?? outputD;
                        return (
                          <tr key={om.modelId}>
                            <td className="px-3 py-2 font-mono">{om.modelId}</td>
                            <td className="px-3 py-2 font-mono">
                              {inputD || outputD
                                ? `$${inputD?.value ?? "—"} / $${outputD?.value ?? "—"}`
                                : "未测"}
                            </td>
                            <td className="px-3 py-2 text-[11px] text-muted-foreground">
                              {sourceDatum ? (
                                <span>
                                  {sourceDatum.sourceId} ·{" "}
                                  {sourceDatum.collectedAt.slice(0, 16)}Z
                                </span>
                              ) : (
                                "无公开源价格记录"
                              )}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>
            </TabsContent>

            {/* Tab 3: Probe Facts */}
            <TabsContent value="facts">
              {preview.snapshot.observations.length === 0 ? (
                <div className="rounded-md border border-dashed border-border px-4 py-6 text-center text-xs text-muted-foreground">
                  当前快照无已完成的中转观测组合。
                </div>
              ) : (
                <div className="overflow-x-auto rounded-md border border-border">
                  <table className="w-full text-left text-xs">
                    <thead>
                      <tr className="border-b border-border bg-muted/40 text-muted-foreground">
                        <th className="px-3 py-2 font-medium">站点 / 模型</th>
                        <th className="px-3 py-2 font-medium">首字 P50 / P95</th>
                        <th className="px-3 py-2 font-medium">7d / 30d 可用率</th>
                        <th className="px-3 py-2 font-medium">30d 样本覆盖</th>
                        <th className="px-3 py-2 font-medium">已验证能力</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border">
                      {preview.snapshot.observations.map((obs) => {
                        const verifiedCaps = obs.capabilities.filter(
                          (c) =>
                            c.status === "verified" || c.status === "partial"
                        ).length;
                        return (
                          <tr key={`${obs.stationSlug}-${obs.modelId}`}>
                            <td className="px-3 py-2">
                              <div className="font-medium text-foreground">
                                {obs.stationSlug}
                              </div>
                              <div className="font-mono text-[11px] text-muted-foreground">
                                {obs.modelId}
                              </div>
                            </td>
                            <td className="px-3 py-2 font-mono">
                              {formatMetric(obs.relay.ttftP50Ms, "ms")} /{" "}
                              {formatMetric(obs.relay.ttftP95Ms, "ms")}
                            </td>
                            <td className="px-3 py-2 font-mono">
                              {formatMetric(obs.relay.uptime7d, "%")} /{" "}
                              {formatMetric(obs.relay.uptime30d, "%")}
                            </td>
                            <td className="px-3 py-2 font-mono text-[11px] text-muted-foreground">
                              有效 {obs.relay.uptime30d.sampleCount} · 已发{" "}
                              {obs.relay.uptime30d.sent} / 计划{" "}
                              {obs.relay.uptime30d.planned}
                            </td>
                            <td className="px-3 py-2">
                              <Badge variant="outline">
                                {verifiedCaps} / {obs.capabilities.length} 项
                              </Badge>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </TabsContent>

            {/* Tab 4: Missing / Unmeasured Reasons */}
            <TabsContent value="missing" className="space-y-3">
              {preview.warnings && preview.warnings.length > 0 && (
                <div className="rounded-md border border-amber-500/30 bg-amber-500/10 p-3 text-xs text-amber-800 dark:text-amber-200 space-y-1">
                  <div className="font-medium">
                    官直公开源告警（不阻塞发布）：
                  </div>
                  {preview.warnings.map((w, i) => (
                    <div key={i}>• {w}</div>
                  ))}
                </div>
              )}

              {missingEntries.length === 0 ? (
                <div className="rounded-md border border-border px-4 py-6 text-center text-xs text-muted-foreground">
                  所有中转观测指标与官直汇总均已处于可用状态。
                </div>
              ) : (
                <div className="overflow-x-auto rounded-md border border-border">
                  <table className="w-full text-left text-xs">
                    <thead>
                      <tr className="border-b border-border bg-muted/40 text-muted-foreground">
                        <th className="px-3 py-2 font-medium">对象</th>
                        <th className="px-3 py-2 font-medium">指标项</th>
                        <th className="px-3 py-2 font-medium">缺测状态</th>
                        <th className="px-3 py-2 font-medium">原因说明</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border">
                      {missingEntries.map((item, idx) => (
                        <tr key={`${item.scope}-${item.metric}-${idx}`}>
                          <td className="px-3 py-2 font-mono text-[11px]">
                            {item.scope}
                          </td>
                          <td className="px-3 py-2">{item.metric}</td>
                          <td className="px-3 py-2">
                            <Badge variant="warning">{item.reason}</Badge>
                          </td>
                          <td className="px-3 py-2 text-muted-foreground">
                            {item.detail}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </TabsContent>
          </Tabs>
        </Card>
      )}

      {/* Snapshot Version History */}
      <Card className="overflow-hidden">
        <div className="px-4 py-3 border-b border-border bg-muted/30">
          <h2 className="text-sm font-semibold text-foreground">
            快照历史（最近 {history.length} 条）
          </h2>
        </div>
        {history.length === 0 ? (
          <p className="text-xs text-muted-foreground p-6 text-center">
            暂无快照记录
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-border bg-muted/20 text-muted-foreground">
                  <th className="px-4 py-2 font-medium">快照 ID</th>
                  <th className="px-4 py-2 font-medium">状态</th>
                  <th className="px-4 py-2 font-medium">截止时间 (UTC)</th>
                  <th className="px-4 py-2 font-medium">发布时间 (UTC)</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {history.map((h) => (
                  <tr key={h.id} className="hover:bg-muted/20">
                    <td className="px-4 py-2.5 font-mono text-[11px]">{h.id}</td>
                    <td className="px-4 py-2.5">
                      <Badge
                        variant={
                          h.state === "published" ? "success" : "outline"
                        }
                      >
                        {h.state === "published" ? "已发布" : "预览"}
                      </Badge>
                    </td>
                    <td className="px-4 py-2.5 font-mono text-[11px] text-muted-foreground">
                      {h.cutoffAt.slice(0, 19).replace("T", " ")}Z
                    </td>
                    <td className="px-4 py-2.5 font-mono text-[11px] text-muted-foreground">
                      {h.publishedAt
                        ? `${h.publishedAt.slice(0, 19).replace("T", " ")}Z`
                        : "—"}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </OpShell>
  );
}
