"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  GripVertical,
  Plus,
  Settings2,
} from "lucide-react";
import type {
  ApiErrorBody,
  PriceCurrency,
  StationAdmin,
} from "@ob/contracts/op";
import type { ChannelType, SourceKind } from "@ob/contracts/public";
import { OpShell } from "./op-shell";
import {
  OP_SELECT_CLASS,
  OP_TEXTAREA_CLASS,
  OpField,
  OpSwitch,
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

export function OpStationsClient({
  initialStations,
}: {
  initialStations: StationAdmin[];
}) {
  const router = useRouter();
  const [stations, setStations] = useState<StationAdmin[]>(initialStations);

  const refreshStations = useCallback(async () => {
    const res = await fetch("/api/op/stations", { cache: "no-store" });
    if (!res.ok) return;
    const data = (await res.json().catch(() => null)) as
      | { items?: StationAdmin[] }
      | null;
    if (Array.isArray(data?.items)) {
      setStations(data.items);
    }
  }, []);

  useEffect(() => {
    setStations(initialStations);
  }, [initialStations]);

  useEffect(() => {
    void refreshStations();
    const onFocus = () => void refreshStations();
    window.addEventListener("focus", onFocus);
    return () => window.removeEventListener("focus", onFocus);
  }, [refreshStations]);
  const [createOpen, setCreateOpen] = useState(false);

  const [slug, setSlug] = useState("");
  const [name, setName] = useState("");
  const [websiteUrl, setWebsiteUrl] = useState("");
  const [pricingUrl, setPricingUrl] = useState("");
  const [channelType, setChannelType] = useState<ChannelType>("hybrid");
  const [channelLabel, setChannelLabel] = useState("");
  const [sourceKind, setSourceKind] = useState<SourceKind>("editor");
  const [priceCurrency, setPriceCurrency] = useState<PriceCurrency>("USD");
  const [summary, setSummary] = useState("");

  const [error, setError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [pageErr, setPageErr] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [togglingId, setTogglingId] = useState<string | null>(null);
  const [pinningId, setPinningId] = useState<string | null>(null);
  const [draggingId, setDraggingId] = useState<string | null>(null);
  const [dragOverId, setDragOverId] = useState<string | null>(null);
  const [reordering, setReordering] = useState(false);

  const resetForm = () => {
    setSlug("");
    setName("");
    setWebsiteUrl("");
    setPricingUrl("");
    setChannelType("hybrid");
    setChannelLabel("");
    setSourceKind("editor");
    setPriceCurrency("USD");
    setSummary("");
    setError(null);
    setFieldErrors({});
  };

  const handleOpenCreate = () => {
    resetForm();
    setCreateOpen(true);
  };

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setFieldErrors({});
    setBusy(true);
    try {
      const res = await fetch("/api/op/stations", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          slug: slug.trim(),
          name: name.trim(),
          websiteUrl: websiteUrl.trim() || null,
          pricingUrl: pricingUrl.trim() || null,
          channelType,
          channelLabel: channelLabel.trim() || null,
          summary: summary.trim() || null,
          sourceKind,
          priceCurrency,
          highlights: [],
        }),
      });
      const data = (await res.json().catch(() => null)) as
        | ({ item?: StationAdmin } & Partial<ApiErrorBody>)
        | null;
      if (!res.ok || !data?.item) {
        setError(data?.error?.message || "创建失败");
        if (data?.error?.fields) setFieldErrors(data.error.fields);
        return;
      }
      const created = data.item;
      setStations((prev) =>
        [...prev, created].sort((a, b) => {
          const aPinned = a.pinOrder !== null ? 0 : 1;
          const bPinned = b.pinOrder !== null ? 0 : 1;
          if (aPinned !== bPinned) return aPinned - bPinned;
          if (a.pinOrder !== null && b.pinOrder !== null) {
            return a.pinOrder - b.pinOrder;
          }
          return a.name.localeCompare(b.name);
        })
      );
      setCreateOpen(false);
      resetForm();
      router.push(`/op/stations/${created.id}`);
    } finally {
      setBusy(false);
    }
  };

  const handleToggleStation = async (s: StationAdmin) => {
    setTogglingId(s.id);
    setPageErr(null);
    setNotice(null);
    try {
      const res = await fetch(`/api/op/stations/${s.id}/enabled`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          enabled: !s.enabled,
          expectedRevision: s.revision,
        }),
      });
      const data = (await res.json().catch(() => null)) as
        | ({ item?: StationAdmin } & Partial<ApiErrorBody>)
        | null;
      if (!res.ok || !data?.item) {
        if (res.status === 409) {
          await refreshStations();
          setPageErr(`${s.name}：数据已更新，已自动刷新列表，请重试`);
          return;
        }
        setPageErr(`${s.name}：${data?.error?.message || "操作失败"}`);
        return;
      }
      const updated = data.item;
      setStations((prev) =>
        prev.map((x) => (x.id === s.id ? { ...x, ...updated } : x))
      );
      setNotice(
        updated.enabled ? `已启用「${s.name}」` : `已停用「${s.name}」`
      );
    } finally {
      setTogglingId(null);
    }
  };

  const handleTogglePin = async (s: StationAdmin) => {
    const nextPinned = s.pinOrder === null;
    setPinningId(s.id);
    setPageErr(null);
    setNotice(null);
    try {
      const res = await fetch(`/api/op/stations/${s.id}/pin`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ pinned: nextPinned }),
      });
      const data = (await res.json().catch(() => null)) as
        | ({ items?: StationAdmin[] } & Partial<ApiErrorBody>)
        | null;
      if (!res.ok || !Array.isArray(data?.items)) {
        setPageErr(`${s.name}：${data?.error?.message || "操作失败"}`);
        return;
      }
      setStations(data.items);
      setNotice(nextPinned ? `已置顶「${s.name}」到首位` : `已取消置顶「${s.name}」`);
    } finally {
      setPinningId(null);
    }
  };

  const handleDropPinnedStation = async (target: StationAdmin) => {
    const sourceId = draggingId;
    setDraggingId(null);
    setDragOverId(null);
    if (!sourceId || sourceId === target.id || target.pinOrder === null || reordering) {
      return;
    }

    const pinned = stations.filter((s) => s.pinOrder !== null);
    const unpinned = stations.filter((s) => s.pinOrder === null);
    const fromIdx = pinned.findIndex((s) => s.id === sourceId);
    const toIdx = pinned.findIndex((s) => s.id === target.id);
    if (fromIdx < 0 || toIdx < 0) return;

    const prevStations = stations;
    const nextPinned = [...pinned];
    const [moved] = nextPinned.splice(fromIdx, 1);
    nextPinned.splice(toIdx, 0, moved);
    setStations([
      ...nextPinned.map((s, idx) => ({ ...s, pinOrder: idx + 1 })),
      ...unpinned,
    ]);
    setReordering(true);
    setPageErr(null);
    setNotice(null);

    try {
      const res = await fetch("/api/op/stations/reorder-pinned", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ stationIds: nextPinned.map((s) => s.id) }),
      });
      const data = (await res.json().catch(() => null)) as
        | ({ items?: StationAdmin[] } & Partial<ApiErrorBody>)
        | null;
      if (!res.ok || !Array.isArray(data?.items)) {
        setStations(prevStations);
        setPageErr(data?.error?.message || "保存置顶排序失败");
        return;
      }
      setStations(data.items);
      setNotice("置顶站点排序已保存");
    } catch {
      setStations(prevStations);
      setPageErr("保存置顶排序失败");
    } finally {
      setReordering(false);
    }
  };

  const enabledCount = stations.filter((s) => s.enabled).length;
  const pinnedCount = stations.filter((s) => s.pinOrder !== null).length;

  return (
    <OpShell
      title="中转站管理"
      subtitle={`共 ${stations.length} 个站点 · ${enabledCount} 已启用${pinnedCount > 0 ? ` · ${pinnedCount} 已置顶（置顶项可拖拽排序）` : ""}`}
      actions={
        <Button size="sm" onClick={handleOpenCreate}>
          <Plus className="h-3.5 w-3.5" />
          <span>新建中转站</span>
        </Button>
      }
    >
      {notice && (
        <div className="rounded-lg border border-emerald-500/35 bg-emerald-500/10 px-3.5 py-2.5 text-xs text-emerald-700 dark:text-emerald-300">
          {notice}
        </div>
      )}
      {pageErr && (
        <div className="rounded-lg border border-rose-500/35 bg-rose-500/10 px-3.5 py-2.5 text-xs text-rose-700 dark:text-rose-300">
          {pageErr}
        </div>
      )}

      {/* Stations table */}
      <Card className="overflow-hidden">
        {stations.length === 0 ? (
          <div className="p-10 text-center space-y-3">
            <p className="text-sm font-medium text-foreground">
              当前尚无中转站记录
            </p>
            <Button size="sm" variant="outline" onClick={handleOpenCreate}>
              <Plus className="h-3.5 w-3.5" />
              <span>新建中转站</span>
            </Button>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-left text-xs">
              <thead>
                <tr className="border-b border-border bg-muted/35 text-muted-foreground">
                  <th className="w-9 pl-3 pr-1 py-2.5 font-medium" aria-label="排序" />
                  <th className="py-2.5 px-3 font-medium">站点名称 / Slug</th>
                  <th className="py-2.5 px-3 font-medium">渠道</th>
                  <th className="py-2.5 px-3 font-medium">资料来源</th>
                  <th className="py-2.5 px-3 font-medium">启用</th>
                  <th className="py-2.5 pl-3 pr-4 font-medium text-right">操作</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border/80">
                {stations.map((s) => {
                  const isPinned = s.pinOrder !== null;
                  const isDragging = draggingId === s.id;
                  const isDragOver =
                    isPinned && dragOverId === s.id && draggingId !== s.id;
                  return (
                    <tr
                      key={s.id}
                      draggable={isPinned && !reordering}
                      onDragStart={(e) => {
                        if (!isPinned) {
                          e.preventDefault();
                          return;
                        }
                        setDraggingId(s.id);
                        e.dataTransfer.effectAllowed = "move";
                        e.dataTransfer.setData("text/plain", s.id);
                      }}
                      onDragOver={(e) => {
                        if (!isPinned || !draggingId || draggingId === s.id) return;
                        e.preventDefault();
                        e.dataTransfer.dropEffect = "move";
                        if (dragOverId !== s.id) setDragOverId(s.id);
                      }}
                      onDragLeave={() => {
                        if (dragOverId === s.id) setDragOverId(null);
                      }}
                      onDrop={(e) => {
                        if (!isPinned) return;
                        e.preventDefault();
                        void handleDropPinnedStation(s);
                      }}
                      onDragEnd={() => {
                        setDraggingId(null);
                        setDragOverId(null);
                      }}
                      className={`hover:bg-muted/25 transition-colors ${
                        isPinned ? "bg-amber-500/[0.04]" : ""
                      } ${isDragging ? "opacity-50" : ""} ${
                        isDragOver ? "bg-primary/5 ring-1 ring-inset ring-primary/40" : ""
                      }`}
                    >
                      <td className="py-3 pl-3 pr-1 align-middle">
                        {isPinned ? (
                          <span
                            title="拖拽调整置顶顺序"
                            className="inline-flex cursor-grab active:cursor-grabbing text-muted-foreground hover:text-foreground"
                          >
                            <GripVertical className="h-4 w-4" />
                          </span>
                        ) : null}
                      </td>
                      <td className="py-3 px-3">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <Link
                            href={`/op/stations/${s.id}`}
                            className="font-medium text-sm text-foreground hover:text-primary transition-colors"
                          >
                            {s.name}
                          </Link>
                          {isPinned && (
                            <Badge
                              variant="outline"
                              className="border-amber-500/40 bg-amber-500/10 text-[10px] font-normal text-amber-700 dark:text-amber-300"
                            >
                              置顶 #{s.pinOrder}
                            </Badge>
                          )}
                        </div>
                        <div className="font-mono text-[11px] text-muted-foreground">
                          {s.slug}
                        </div>
                      </td>
                      <td className="py-3 px-3">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <Badge variant="outline" className="text-[11px] font-normal">
                            {CHANNEL_LABELS[s.channelType]}
                          </Badge>
                          {s.channelLabel && (
                            <span className="text-muted-foreground">
                              {s.channelLabel}
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="py-3 px-3 text-muted-foreground">
                        {SOURCE_LABELS[s.sourceKind] ?? s.sourceKind}
                      </td>
                      <td className="py-3 px-3">
                        <OpSwitch
                          compact
                          checked={s.enabled}
                          disabled={togglingId === s.id}
                          ariaLabel={`启用 ${s.name}`}
                          onToggle={() => handleToggleStation(s)}
                        />
                      </td>
                      <td className="py-3 pl-3 pr-4">
                        <div className="flex items-center justify-end gap-2">
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            className="h-7 text-xs"
                            disabled={pinningId === s.id || reordering}
                            onClick={() => handleTogglePin(s)}
                          >
                            {isPinned ? "取消置顶" : "置顶"}
                          </Button>
                          <Button
                            asChild
                            variant="outline"
                            size="sm"
                            className="h-7 text-xs"
                          >
                            <Link href={`/op/stations/${s.id}`}>
                              <Settings2 className="h-3.5 w-3.5" />
                              <span>管理配置</span>
                            </Link>
                          </Button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      {/* Create Station Dialog */}
      <Dialog open={createOpen} onOpenChange={setCreateOpen}>
        <DialogContent className="max-w-xl max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>新建中转站</DialogTitle>
            <DialogDescription>
              创建后将直接进入配置页，继续填写 API Base URL 与模型列表。
            </DialogDescription>
          </DialogHeader>

          <form onSubmit={handleCreate} className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              <OpField
                id="create-station-slug"
                label="站点标识 (slug)"
                required
                hint="小写字母、数字和短横线，创建后不可改"
                error={fieldErrors.slug}
              >
                <Input
                  id="create-station-slug"
                  value={slug}
                  onChange={(e) => setSlug(e.target.value)}
                  placeholder="例如 my-relay"
                  required
                />
              </OpField>

              <OpField
                id="create-station-name"
                label="站点名称"
                required
                error={fieldErrors.name}
              >
                <Input
                  id="create-station-name"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="例如 Acme Relay"
                  required
                />
              </OpField>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              <OpField
                id="create-station-website"
                label="官网链接 (可选)"
                error={fieldErrors.websiteUrl}
              >
                <Input
                  id="create-station-website"
                  type="url"
                  value={websiteUrl}
                  onChange={(e) => setWebsiteUrl(e.target.value)}
                  placeholder="https://example.com"
                />
              </OpField>

              <OpField
                id="create-station-pricing-url"
                label="模型定价页面链接 (可选)"
                error={fieldErrors.pricingUrl}
              >
                <Input
                  id="create-station-pricing-url"
                  type="url"
                  value={pricingUrl}
                  onChange={(e) => setPricingUrl(e.target.value)}
                  placeholder="https://example.com/pricing"
                />
              </OpField>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              <OpField
                id="create-station-channel-type"
                label="渠道类型"
                required
                error={fieldErrors.channelType}
              >
                <select
                  id="create-station-channel-type"
                  className={OP_SELECT_CLASS}
                  value={channelType}
                  onChange={(e) => setChannelType(e.target.value as ChannelType)}
                >
                  <option value="pure-official">纯官转 (pure-official)</option>
                  <option value="hybrid">官逆混合 (hybrid)</option>
                  <option value="reverse-pool">逆向池 (reverse-pool)</option>
                </select>
              </OpField>

              <OpField
                id="create-station-channel-label"
                label="渠道标签 (可选)"
                error={fieldErrors.channelLabel}
              >
                <Input
                  id="create-station-channel-label"
                  value={channelLabel}
                  onChange={(e) => setChannelLabel(e.target.value)}
                  placeholder="例如 中转 / 纯官转"
                />
              </OpField>

              <OpField
                id="create-station-source-kind"
                label="资料来源"
                required
                error={fieldErrors.sourceKind}
              >
                <select
                  id="create-station-source-kind"
                  className={OP_SELECT_CLASS}
                  value={sourceKind}
                  onChange={(e) => setSourceKind(e.target.value as SourceKind)}
                >
                  <option value="editor">站长整理 (editor)</option>
                  <option value="station">站方资料 (station)</option>
                </select>
              </OpField>

              <OpField
                id="create-station-price-currency"
                label="计价币种"
                required
                error={fieldErrors.priceCurrency}
              >
                <select
                  id="create-station-price-currency"
                  className={OP_SELECT_CLASS}
                  value={priceCurrency}
                  onChange={(e) =>
                    setPriceCurrency(e.target.value as PriceCurrency)
                  }
                >
                  <option value="USD">USD ($)</option>
                  <option value="CNY">CNY (¥)</option>
                </select>
              </OpField>
            </div>

            <OpField
              id="create-station-summary"
              label="站点简介 (可选)"
              error={fieldErrors.summary}
            >
              <textarea
                id="create-station-summary"
                className={OP_TEXTAREA_CLASS}
                value={summary}
                onChange={(e) => setSummary(e.target.value)}
                placeholder="简要说明站点定位与适用场景"
              />
            </OpField>

            {error && (
              <div className="rounded-md border border-rose-500/35 bg-rose-500/10 px-3 py-2 text-xs text-rose-700 dark:text-rose-300">
                {error}
              </div>
            )}

            <div className="flex items-center justify-end gap-2 pt-2 border-t border-border">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setCreateOpen(false)}
                disabled={busy}
              >
                取消
              </Button>
              <Button type="submit" size="sm" disabled={busy}>
                {busy ? "创建中..." : "创建并前往配置"}
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>
    </OpShell>
  );
}
