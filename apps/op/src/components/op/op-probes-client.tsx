"use client";

import React, { useState } from "react";
import { AlertTriangle, RefreshCw, RotateCcw } from "lucide-react";
import type {
  ProbeDetail,
  ProbeListItem,
  ReviewAdmin,
  ReviewState,
} from "@ob/contracts/op";
import { OpShell } from "./op-shell";
import { OP_SELECT_CLASS, OP_TEXTAREA_CLASS, OpField } from "./op-form-field";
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

interface StationOption {
  id: string;
  slug: string;
  name: string;
}

interface ModelOption {
  id: string;
  displayName: string;
}

const OUTCOME_BADGE: Record<
  string,
  "success" | "outline" | "warning" | "danger"
> = {
  ok: "success",
  rate_limit: "warning",
  truncated: "warning",
  timeout: "danger",
  upstream_error: "danger",
  protocol_error: "danger",
  network_error: "danger",
  invalid_probe: "outline",
};

const REVIEW_STATE_LABEL: Record<ReviewState, string> = {
  open: "待处理",
  confirmed: "已确认",
  closed: "已关闭",
};

export function OpProbesClient({
  initialItems,
  initialNextCursor,
  stations,
  models,
}: {
  initialItems: ProbeListItem[];
  initialNextCursor: string | null;
  stations: StationOption[];
  models: ModelOption[];
}) {
  const [items, setItems] = useState<ProbeListItem[]>(initialItems);
  const [nextCursor, setNextCursor] = useState<string | null>(initialNextCursor);
  const [selected, setSelected] = useState<ProbeDetail | null>(null);

  // Instant-apply filter controls
  const [stationId, setStationId] = useState("");
  const [modelId, setModelId] = useState("");
  const [source, setSource] = useState<"" | "scheduled" | "manual">("");

  const [loadingList, setLoadingList] = useState(false);
  const [loadingDetail, setLoadingDetail] = useState(false);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);

  // Manual retest confirm dialog (idempotency ID handled automatically)
  const [retestOpen, setRetestOpen] = useState(false);
  const [retestReason, setRetestReason] = useState("人工复核异常样本");
  const [clientReqId, setClientReqId] = useState("");
  const [retestErr, setRetestErr] = useState<string | null>(null);

  // Inline review editor (keeps Trace visible while editing conclusion)
  const [editingReviewId, setEditingReviewId] = useState<string | null>(null);
  const [reviewState, setReviewState] = useState<ReviewState>("confirmed");
  const [reviewNote, setReviewNote] = useState("");

  const buildQueryString = (opts: {
    stationId?: string;
    modelId?: string;
    source?: string;
    cursor?: string | null;
  }) => {
    const sp = new URLSearchParams();
    if (opts.stationId) sp.set("stationId", opts.stationId);
    if (opts.modelId) sp.set("modelId", opts.modelId);
    if (opts.source) sp.set("source", opts.source);
    if (opts.cursor) sp.set("cursor", opts.cursor);
    const qs = sp.toString();
    return qs ? `/api/op/probes?${qs}` : "/api/op/probes";
  };

  const fetchProbes = async (opts: {
    stationId: string;
    modelId: string;
    source: string;
    cursor?: string | null;
    append?: boolean;
  }) => {
    setLoadingList(true);
    setErr(null);
    try {
      const res = await fetch(buildQueryString(opts));
      const data = await res.json();
      if (!res.ok) {
        setErr(data?.error?.message || "查询探针任务失败");
        return;
      }
      setItems((prev) => (opts.append ? [...prev, ...data.items] : data.items));
      setNextCursor(data.nextCursor ?? null);
    } finally {
      setLoadingList(false);
    }
  };

  const updateFilter = (next: {
    stationId?: string;
    modelId?: string;
    source?: "" | "scheduled" | "manual";
  }) => {
    const nextStation = next.stationId ?? stationId;
    const nextModel = next.modelId ?? modelId;
    const nextSource = next.source ?? source;
    setStationId(nextStation);
    setModelId(nextModel);
    setSource(nextSource);
    void fetchProbes({
      stationId: nextStation,
      modelId: nextModel,
      source: nextSource,
      append: false,
    });
  };

  const handleResetFilters = () => {
    updateFilter({ stationId: "", modelId: "", source: "" });
  };

  const handleLoadMore = async () => {
    if (!nextCursor) return;
    await fetchProbes({
      stationId,
      modelId,
      source,
      cursor: nextCursor,
      append: true,
    });
  };

  const loadDetail = async (taskId: string) => {
    setLoadingDetail(true);
    setEditingReviewId(null);
    setErr(null);
    try {
      const res = await fetch(`/api/op/probes/${taskId}`);
      const data = await res.json();
      if (!res.ok) {
        setErr(data?.error?.message || "读取任务详情失败");
        return;
      }
      setSelected(data.item);
    } finally {
      setLoadingDetail(false);
    }
  };

  const openRetestDialog = () => {
    if (!selected) return;
    setRetestReason("人工复核异常样本");
    setClientReqId(`retest-${selected.taskId.slice(0, 8)}-${Date.now()}`);
    setRetestErr(null);
    setRetestOpen(true);
  };

  const handleConfirmRetest = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selected) return;
    setRetestErr(null);
    setMsg(null);
    setBusy(true);
    try {
      const res = await fetch("/api/op/retests", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          parentTaskId: selected.taskId,
          reason: retestReason.trim(),
          clientRequestId:
            clientReqId || `retest-${selected.taskId.slice(0, 8)}-${Date.now()}`,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setRetestErr(data?.error?.message || "派发手动复核任务失败");
        return;
      }
      setRetestOpen(false);
      setMsg(`已派发手动复核任务 ${data.taskId.slice(0, 8)}（独立存档，不影响原定时样本）`);
      await Promise.all([
        fetchProbes({ stationId, modelId, source, append: false }),
        loadDetail(selected.taskId),
      ]);
    } finally {
      setBusy(false);
    }
  };

  const startEditReview = (rv: ReviewAdmin) => {
    setEditingReviewId(rv.id);
    setReviewState(rv.state === "open" ? "confirmed" : rv.state);
    setReviewNote(rv.note ?? "");
  };

  const handleSaveReview = async (e: React.FormEvent, reviewId: string) => {
    e.preventDefault();
    if (!selected) return;
    setErr(null);
    setMsg(null);
    setBusy(true);
    try {
      const res = await fetch(`/api/op/reviews/${reviewId}`, {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          state: reviewState,
          note: reviewNote.trim(),
        }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        setErr(data?.error?.message || "更新复核状态失败");
        return;
      }
      setEditingReviewId(null);
      setMsg(`已更新复核状态为「${REVIEW_STATE_LABEL[reviewState]}」`);
      await loadDetail(selected.taskId);
    } finally {
      setBusy(false);
    }
  };

  const hasFilters = Boolean(stationId || modelId || source);

  return (
    <OpShell
      title="探针与复核"
      subtitle="按站点、模型或来源即时检索探测记录与脱敏 Trace，支持发起手动复核与记录结论。"
      actions={
        <Button
          size="sm"
          variant="outline"
          disabled={loadingList}
          onClick={() =>
            void fetchProbes({ stationId, modelId, source, append: false })
          }
        >
          <RefreshCw
            className={`h-3.5 w-3.5 ${loadingList ? "animate-spin" : ""}`}
          />
          <span>刷新</span>
        </Button>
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

      {/* Instant Filter Bar */}
      <Card className="p-3.5">
        <div className="flex flex-wrap items-center gap-2.5">
          <select
            aria-label="筛选中转站"
            className={`${OP_SELECT_CLASS} sm:w-52`}
            value={stationId}
            onChange={(e) => updateFilter({ stationId: e.target.value })}
          >
            <option value="">全部中转站</option>
            {stations.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name} ({s.slug})
              </option>
            ))}
          </select>

          <select
            aria-label="筛选模型"
            className={`${OP_SELECT_CLASS} sm:w-52`}
            value={modelId}
            onChange={(e) => updateFilter({ modelId: e.target.value })}
          >
            <option value="">全部模型</option>
            {models.map((m) => (
              <option key={m.id} value={m.id}>
                {m.displayName} ({m.id})
              </option>
            ))}
          </select>

          <select
            aria-label="筛选任务来源"
            className={`${OP_SELECT_CLASS} sm:w-40`}
            value={source}
            onChange={(e) =>
              updateFilter({
                source: e.target.value as "" | "scheduled" | "manual",
              })
            }
          >
            <option value="">全部来源</option>
            <option value="scheduled">定时调度</option>
            <option value="manual">手动复核</option>
          </select>

          {hasFilters && (
            <Button
              type="button"
              size="sm"
              variant="ghost"
              disabled={loadingList}
              onClick={handleResetFilters}
            >
              <RotateCcw className="h-3.5 w-3.5" />
              <span>重置</span>
            </Button>
          )}
        </div>
      </Card>

      {/* Split Master-Detail */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
        {/* Task List */}
        <Card className="lg:col-span-7 overflow-hidden">
          <div className="flex items-center justify-between px-4 py-3 border-b border-border bg-muted/30">
            <h2 className="text-sm font-semibold text-foreground">
              探针任务（{items.length} 条）
            </h2>
            {loadingList && (
              <span className="text-[11px] text-muted-foreground">加载中...</span>
            )}
          </div>

          {items.length === 0 ? (
            <div className="px-4 py-12 text-center text-xs text-muted-foreground">
              当前条件下暂无探针任务记录。
            </div>
          ) : (
            <div className="overflow-x-auto max-h-[600px] overflow-y-auto">
              <table className="w-full text-left text-xs">
                <thead className="sticky top-0 bg-card border-b border-border text-muted-foreground">
                  <tr>
                    <th className="px-3 py-2 font-medium">站点 / 模型</th>
                    <th className="px-3 py-2 font-medium">场景 / 来源</th>
                    <th className="px-3 py-2 font-medium">状态 / 结果</th>
                    <th className="px-3 py-2 font-medium text-right">时间 (UTC)</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {items.map((it) => {
                    const isSelected = selected?.taskId === it.taskId;
                    const outcomeVariant = it.relayOutcome
                      ? OUTCOME_BADGE[it.relayOutcome] ?? "outline"
                      : "outline";
                    return (
                      <tr
                        key={it.taskId}
                        onClick={() => loadDetail(it.taskId)}
                        className={`cursor-pointer transition-colors ${
                          isSelected ? "bg-primary/10" : "hover:bg-muted/30"
                        }`}
                      >
                        <td className="px-3 py-2.5">
                          <div className="font-medium text-foreground">
                            {it.stationSlug}
                          </div>
                          <div className="font-mono text-[11px] text-muted-foreground">
                            {it.modelId}
                          </div>
                        </td>
                        <td className="px-3 py-2.5 whitespace-nowrap">
                          <div className="font-mono text-foreground">
                            {it.scenario}
                          </div>
                          <div className="text-[11px] text-muted-foreground">
                            {it.source === "manual" ? "手动复核" : "定时任务"}
                          </div>
                        </td>
                        <td className="px-3 py-2.5 whitespace-nowrap">
                          <div className="flex flex-wrap items-center gap-1">
                            <Badge variant="outline" className="text-[10px]">
                              {it.state}
                            </Badge>
                            <Badge
                              variant={outcomeVariant}
                              className="text-[10px]"
                            >
                              {it.relayOutcome ?? "未完成"}
                            </Badge>
                          </div>
                        </td>
                        <td className="px-3 py-2.5 text-right font-mono text-[11px] text-muted-foreground whitespace-nowrap">
                          {it.dueAt.slice(0, 19).replace("T", " ")}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}

          {nextCursor && (
            <div className="border-t border-border p-3 text-center">
              <Button
                size="sm"
                variant="outline"
                disabled={loadingList}
                onClick={handleLoadMore}
              >
                {loadingList ? "加载中..." : "加载更多"}
              </Button>
            </div>
          )}
        </Card>

        {/* Detail & Reviews Panel */}
        <Card className="lg:col-span-5 p-4 space-y-4">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-sm font-semibold text-foreground">
              任务详情与复核
            </h2>
            {selected && (
              <Button size="sm" variant="outline" onClick={openRetestDialog}>
                <RefreshCw className="h-3.5 w-3.5" />
                <span>发起手动复核</span>
              </Button>
            )}
          </div>

          {loadingDetail ? (
            <p className="text-xs text-muted-foreground py-10 text-center">
              正在读取详情...
            </p>
          ) : !selected ? (
            <p className="text-xs text-muted-foreground py-10 text-center">
              点击左侧任一任务查看脱敏 Trace 与复核记录。
            </p>
          ) : (
            <div className="space-y-4 text-xs">
              <div className="rounded-md border border-border bg-muted/20 p-3 space-y-1.5">
                <div className="font-medium text-foreground">
                  {selected.stationSlug} / {selected.modelId} · {selected.scenario}
                </div>
                <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-muted-foreground">
                  <Badge variant="outline">
                    {selected.source === "manual" ? "手动复核" : "定时任务"}
                  </Badge>
                  <Badge variant="outline">{selected.state}</Badge>
                  <span className="font-mono">
                    ID {selected.taskId.slice(0, 8)}
                  </span>
                </div>
              </div>

              <div className="space-y-2">
                <div className="font-medium text-foreground">
                  脱敏 Trace（{selected.traces.length}）
                </div>
                {selected.traces.length === 0 ? (
                  <p className="text-muted-foreground">暂无 Trace 记录。</p>
                ) : (
                  <div className="space-y-2 max-h-[280px] overflow-y-auto">
                    {selected.traces.map((tr) => (
                      <div
                        key={tr.id}
                        className="rounded-md border border-border p-2.5 space-y-1"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-1 font-mono text-[11px]">
                          <span>
                            step {tr.step} · HTTP {tr.httpCode ?? "—"} · TTFT{" "}
                            {tr.ttftMs ?? "—"}ms
                          </span>
                          <Badge
                            variant={OUTCOME_BADGE[tr.outcome] ?? "outline"}
                            className="text-[10px]"
                          >
                            {tr.outcome}
                          </Badge>
                        </div>
                        <div className="text-muted-foreground leading-relaxed">
                          {tr.summary}
                        </div>
                        {tr.usage && (
                          <div className="font-mono text-[10px] text-muted-foreground">
                            in={tr.usage.inputTokens ?? "—"} / out=
                            {tr.usage.outputTokens ?? "—"} / cacheRead=
                            {tr.usage.cachedReadTokens ?? "—"}
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div className="border-t border-border pt-3 space-y-2">
                <div className="font-medium text-foreground">
                  关联复核记录（{selected.reviews.length}）
                </div>
                {selected.reviews.length === 0 ? (
                  <p className="text-muted-foreground">暂无关联复核单。</p>
                ) : (
                  <div className="space-y-2">
                    {selected.reviews.map((rv) => {
                      const isEditing = editingReviewId === rv.id;
                      return (
                        <div
                          key={rv.id}
                          className="rounded-md border border-border p-2.5 space-y-2"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <Badge variant="outline">
                              {REVIEW_STATE_LABEL[rv.state] ?? rv.state}
                            </Badge>
                            {!isEditing && (
                              <Button
                                size="sm"
                                variant="outline"
                                className="h-7 text-xs"
                                onClick={() => startEditReview(rv)}
                              >
                                更新结论
                              </Button>
                            )}
                          </div>
                          <div className="text-foreground">原因：{rv.reason}</div>

                          {isEditing ? (
                            <form
                              onSubmit={(e) => handleSaveReview(e, rv.id)}
                              className="space-y-2 pt-1 border-t border-border/70"
                            >
                              <select
                                aria-label="复核状态"
                                className={OP_SELECT_CLASS}
                                value={reviewState}
                                onChange={(e) =>
                                  setReviewState(e.target.value as ReviewState)
                                }
                              >
                                <option value="open">待处理</option>
                                <option value="confirmed">已确认</option>
                                <option value="closed">已关闭</option>
                              </select>
                              <textarea
                                rows={3}
                                className={OP_TEXTAREA_CLASS}
                                placeholder="填写处理结论（仅 OP 可见）"
                                value={reviewNote}
                                onChange={(e) => setReviewNote(e.target.value)}
                              />
                              <div className="flex justify-end gap-1.5">
                                <Button
                                  type="button"
                                  size="sm"
                                  variant="outline"
                                  className="h-7 text-xs"
                                  onClick={() => setEditingReviewId(null)}
                                  disabled={busy}
                                >
                                  取消
                                </Button>
                                <Button
                                  type="submit"
                                  size="sm"
                                  className="h-7 text-xs"
                                  disabled={busy}
                                >
                                  {busy ? "保存中..." : "保存结论"}
                                </Button>
                              </div>
                            </form>
                          ) : (
                            <>
                              {rv.note && (
                                <div className="text-muted-foreground">
                                  结论：{rv.note}
                                </div>
                              )}
                              <div className="font-mono text-[10px] text-muted-foreground">
                                更新于 {rv.updatedAt.slice(0, 19).replace("T", " ")}Z
                                {rv.retestTaskId
                                  ? ` · 复核任务 ${rv.retestTaskId.slice(0, 8)}`
                                  : ""}
                              </div>
                            </>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>
          )}
        </Card>
      </div>

      {/* Manual Retest Confirm Dialog */}
      <Dialog open={retestOpen} onOpenChange={setRetestOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>发起手动复核（产生上游费用）</DialogTitle>
            <DialogDescription>
              针对 {selected?.stationSlug} / {selected?.modelId} ·{" "}
              {selected?.scenario} 创建独立复核任务。
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={handleConfirmRetest} className="space-y-3.5">
            <div className="rounded-md border border-amber-500/40 bg-amber-500/10 p-3 text-xs text-amber-800 dark:text-amber-200 flex items-start gap-2">
              <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" />
              <p>
                将真实调用中转站上游 API 并产生费用；复核结果独立存档，不覆盖原定时样本分母。
              </p>
            </div>

            {retestErr && (
              <div className="rounded-md border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-xs text-rose-700 dark:text-rose-300">
                {retestErr}
              </div>
            )}

            <OpField id="retest-reason" label="复核原因" required>
              <Input
                id="retest-reason"
                placeholder="例如：人工复核超时或协议异常样本"
                value={retestReason}
                onChange={(e) => setRetestReason(e.target.value)}
                required
              />
            </OpField>

            <div className="flex items-center justify-end gap-2 pt-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setRetestOpen(false)}
              >
                取消
              </Button>
              <Button
                type="submit"
                size="sm"
                variant="destructive"
                disabled={busy}
              >
                {busy ? "派发中..." : "确认派发复核"}
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>
    </OpShell>
  );
}
