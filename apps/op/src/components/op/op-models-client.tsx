"use client";

import React, { useState } from "react";
import { ExternalLink, GripVertical, Pencil, Plus, Trash2 } from "lucide-react";
import type {
  ExternalSourceKeys,
  ModelAdmin,
  OfficialSource,
  OfficialSourceKind,
} from "@ob/contracts/op";
import type { LlmStatusVendorKey } from "@ob/contracts/public";
import { OpShell } from "./op-shell";
import {
  OP_SELECT_CLASS,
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

function buildExtKeys(
  openrouter: string,
  litellm: string,
  llmstatus: string
): ExternalSourceKeys | null {
  const orVal = openrouter.trim() || null;
  const ltVal = litellm.trim() || null;
  const lsVal = (llmstatus.trim() || null) as LlmStatusVendorKey | null;
  if (!orVal && !ltVal && !lsVal) return null;
  return { openrouter: orVal, litellm: ltVal, llmstatus: lsVal };
}

const SYNC_STATUS_LABELS: Record<
  ModelAdmin["externalSync"]["status"],
  { label: string; variant: "success" | "outline" | "warning" | "danger" }
> = {
  ok: { label: "同步正常", variant: "success" },
  partial: { label: "部分同步", variant: "warning" },
  error: { label: "同步异常", variant: "danger" },
  never: { label: "未同步", variant: "outline" },
};

const SOURCE_KIND_LABELS: Record<OfficialSourceKind, string> = {
  pricing: "官方定价页",
  catalog: "模型目录页",
  deprecation: "弃用/下线公告",
  counting: "Token 计费说明",
  status: "官方状态页",
};

interface ModelFormState {
  id: string;
  apiModel: string;
  displayName: string;
  shortName: string;
  vendor: string;
  displayOrder: string;
  officialVersion: string;
  openrouter: string;
  litellm: string;
  llmstatus: string;
  probeEnabled: boolean;
  homeVisible: boolean;
  officialSources: OfficialSource[];
}

function emptyModelForm(): ModelFormState {
  return {
    id: "",
    apiModel: "",
    displayName: "",
    shortName: "",
    vendor: "OpenAI",
    displayOrder: "100",
    officialVersion: "",
    openrouter: "",
    litellm: "",
    llmstatus: "",
    probeEnabled: false,
    homeVisible: false,
    officialSources: [],
  };
}

function emptyOfficialSource(): OfficialSource {
  return {
    kind: "pricing",
    url: "",
    checkedAt: new Date().toISOString().slice(0, 10),
    summary: "",
  };
}

export function OpModelsClient({
  initialModels,
}: {
  initialModels: ModelAdmin[];
}) {
  const [models, setModels] = useState<ModelAdmin[]>(initialModels);
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [togglingKey, setTogglingKey] = useState<string | null>(null);
  const [draggingId, setDraggingId] = useState<string | null>(null);
  const [dragOverId, setDragOverId] = useState<string | null>(null);
  const [reordering, setReordering] = useState(false);

  // Unified create / edit modal
  const [dialogOpen, setDialogOpen] = useState(false);
  const [editingModel, setEditingModel] = useState<ModelAdmin | null>(null);
  const [form, setForm] = useState<ModelFormState>(emptyModelForm);
  const [modalErr, setModalErr] = useState<string | null>(null);
  const [modalFields, setModalFields] = useState<Record<string, string>>({});

  const openCreateModal = () => {
    setEditingModel(null);
    setForm(emptyModelForm());
    setModalErr(null);
    setModalFields({});
    setDialogOpen(true);
  };

  const openEditModal = (m: ModelAdmin) => {
    setEditingModel(m);
    setForm({
      id: m.id,
      apiModel: m.apiModel,
      displayName: m.displayName,
      shortName: m.shortName,
      vendor: m.vendor,
      displayOrder: String(m.displayOrder),
      officialVersion: m.officialVersion ?? "",
      openrouter: m.externalSourceKeys?.openrouter ?? "",
      litellm: m.externalSourceKeys?.litellm ?? "",
      llmstatus: m.externalSourceKeys?.llmstatus ?? "",
      probeEnabled: m.probeEnabled,
      homeVisible: m.homeVisible,
      officialSources: m.officialSources.map((s) => ({ ...s })),
    });
    setModalErr(null);
    setModalFields({});
    setDialogOpen(true);
  };

  const handleToggleFlag = async (
    m: ModelAdmin,
    field: "probeEnabled" | "homeVisible"
  ) => {
    const key = `${m.id}:${field}`;
    setTogglingKey(key);
    setErr(null);
    setMsg(null);
    try {
      const nextVal = !m[field];
      const res = await fetch(`/api/op/models/${m.id}`, {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          expectedRevision: m.revision,
          [field]: nextVal,
        }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        setErr(`${m.displayName}：${data?.error?.message || "切换失败"}`);
        return;
      }
      const updated = data.item as ModelAdmin;
      setModels((prev) => prev.map((x) => (x.id === m.id ? updated : x)));
      setMsg(
        `已${nextVal ? "开启" : "关闭"} ${updated.displayName} 的「${
          field === "probeEnabled" ? "允许探测" : "首页展示"
        }」`
      );
    } finally {
      setTogglingKey(null);
    }
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setModalErr(null);
    setModalFields({});
    setErr(null);
    setMsg(null);
    setBusy(true);

    const displayName = form.displayName.trim();
    const shortName = form.shortName.trim() || displayName;
    const officialSources = form.officialSources.map((s) => ({
      kind: s.kind,
      url: s.url.trim(),
      checkedAt: s.checkedAt.trim(),
      summary: s.summary.trim(),
    }));
    const extKeys = buildExtKeys(form.openrouter, form.litellm, form.llmstatus);

    try {
      if (!editingModel) {
        const res = await fetch("/api/op/models", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            id: form.id.trim(),
            apiModel: form.apiModel.trim() || form.id.trim(),
            displayName,
            shortName,
            vendor: form.vendor.trim(),
            displayOrder: Number(form.displayOrder) || 100,
            officialVersion: form.officialVersion.trim() || null,
            probeEnabled: form.probeEnabled,
            homeVisible: form.homeVisible,
            externalSourceKeys: extKeys,
            officialSources,
          }),
        });
        const data = await res.json();
        if (!res.ok) {
          setModalErr(data?.error?.message || "创建模型失败");
          if (data?.error?.fields) setModalFields(data.error.fields);
          return;
        }
        const created = data.item as ModelAdmin;
        setModels((prev) =>
          [...prev, created].sort((a, b) => a.displayOrder - b.displayOrder)
        );
        setDialogOpen(false);
        setMsg(`已新增模型 ${created.displayName}（${created.id}）`);
      } else {
        const res = await fetch(
          `/api/op/models/${encodeURIComponent(editingModel.id)}`,
          {
            method: "PATCH",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({
              expectedRevision: editingModel.revision,
              apiModel: form.apiModel.trim(),
              displayName,
              shortName,
              vendor: form.vendor.trim(),
              displayOrder: Number(form.displayOrder),
              officialVersion: form.officialVersion.trim() || null,
              probeEnabled: form.probeEnabled,
              homeVisible: form.homeVisible,
              externalSourceKeys: extKeys,
              officialSources,
            }),
          }
        );
        const data = await res.json();
        if (!res.ok) {
          setModalErr(data?.error?.message || "保存模型配置失败");
          if (data?.error?.fields) setModalFields(data.error.fields);
          return;
        }
        const updated = data.item as ModelAdmin;
        setModels((prev) =>
          prev
            .map((x) => (x.id === editingModel.id ? updated : x))
            .sort((a, b) => a.displayOrder - b.displayOrder)
        );
        setDialogOpen(false);
        setMsg(`已保存模型 ${updated.displayName}`);
      }
    } finally {
      setBusy(false);
    }
  };

  const handleDropModel = async (targetId: string) => {
    const sourceId = draggingId;
    setDraggingId(null);
    setDragOverId(null);
    if (!sourceId || sourceId === targetId || reordering) return;

    const fromIdx = models.findIndex((m) => m.id === sourceId);
    const toIdx = models.findIndex((m) => m.id === targetId);
    if (fromIdx < 0 || toIdx < 0) return;

    const prevModels = models;
    const nextModels = [...models];
    const [moved] = nextModels.splice(fromIdx, 1);
    nextModels.splice(toIdx, 0, moved);
    setModels(nextModels);
    setReordering(true);
    setErr(null);
    setMsg(null);

    try {
      const res = await fetch("/api/op/models/reorder", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ modelIds: nextModels.map((m) => m.id) }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok || !Array.isArray(data?.items)) {
        setModels(prevModels);
        setErr(data?.error?.message || "保存排序失败");
        return;
      }
      setModels(data.items as ModelAdmin[]);
      setMsg("模型排序已保存");
    } catch {
      setModels(prevModels);
      setErr("保存排序失败");
    } finally {
      setReordering(false);
    }
  };

  const probeEnabledCount = models.filter((m) => m.probeEnabled).length;
  const homeVisibleCount = models.filter((m) => m.homeVisible).length;

  return (
    <OpShell
      title="模型目录"
      subtitle={`共 ${models.length} 个模型 · ${probeEnabledCount} 允许探测 · ${homeVisibleCount} 首页展示（含官直公开源映射与文档佐证）`}
      actions={
        <div className="flex items-center gap-2">
          <Button asChild size="sm" variant="outline">
            <a
              href={publicWebUrl("/providers/official-direct")}
              target="_blank"
              rel="noopener noreferrer"
            >
              <span>C 端官直页</span>
              <ExternalLink className="h-3.5 w-3.5" />
            </a>
          </Button>
          <Button size="sm" onClick={openCreateModal}>
            <Plus className="h-3.5 w-3.5" />
            <span>新增模型</span>
          </Button>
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

      {/* Models Table */}
      <Card className="overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b border-border bg-muted/40 text-muted-foreground">
                <th className="w-9 pl-3 pr-1 py-2.5 font-medium" aria-label="排序" />
                <th className="px-3 py-2.5 font-medium">模型 / ID</th>
                <th className="px-4 py-2.5 font-medium">厂商 / 排序</th>
                <th className="px-4 py-2.5 font-medium">允许探测</th>
                <th className="px-4 py-2.5 font-medium">首页展示</th>
                <th className="px-4 py-2.5 font-medium">官直公开源</th>
                <th className="px-4 py-2.5 font-medium text-right">操作</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {models.length === 0 ? (
                <tr>
                  <td colSpan={7} className="px-4 py-10 text-center text-muted-foreground">
                    暂无模型记录，点击右上角「新增模型」创建。
                  </td>
                </tr>
              ) : (
                models.map((m) => {
                  const syncMeta = SYNC_STATUS_LABELS[m.externalSync.status];
                  const isDragging = draggingId === m.id;
                  const isDragOver = dragOverId === m.id && draggingId !== m.id;
                  return (
                    <tr
                      key={m.id}
                      draggable={!reordering}
                      onDragStart={(e) => {
                        setDraggingId(m.id);
                        e.dataTransfer.effectAllowed = "move";
                        e.dataTransfer.setData("text/plain", m.id);
                      }}
                      onDragOver={(e) => {
                        if (!draggingId || draggingId === m.id) return;
                        e.preventDefault();
                        e.dataTransfer.dropEffect = "move";
                        if (dragOverId !== m.id) setDragOverId(m.id);
                      }}
                      onDragLeave={() => {
                        if (dragOverId === m.id) setDragOverId(null);
                      }}
                      onDrop={(e) => {
                        e.preventDefault();
                        void handleDropModel(m.id);
                      }}
                      onDragEnd={() => {
                        setDraggingId(null);
                        setDragOverId(null);
                      }}
                      className={`hover:bg-muted/20 transition-colors ${
                        isDragging ? "opacity-50" : ""
                      } ${isDragOver ? "bg-primary/5 ring-1 ring-inset ring-primary/40" : ""}`}
                    >
                      <td className="pl-3 pr-1 py-3 align-middle">
                        <span
                          title="拖拽调整排序"
                          className="inline-flex cursor-grab active:cursor-grabbing text-muted-foreground hover:text-foreground"
                        >
                          <GripVertical className="h-4 w-4" />
                        </span>
                      </td>
                      <td className="px-3 py-3">
                        <div className="font-medium text-foreground">{m.displayName}</div>
                        <div className="font-mono text-[11px] text-muted-foreground">
                          {m.apiModel}
                          {m.shortName !== m.displayName ? ` · 简称 ${m.shortName}` : ""}
                        </div>
                        {m.officialVersion && (
                          <div className="text-[11px] text-muted-foreground">
                            版本：{m.officialVersion}
                          </div>
                        )}
                      </td>
                      <td className="px-4 py-3 whitespace-nowrap">
                        <Badge variant="outline">{m.vendor}</Badge>
                        <div className="mt-1 font-mono text-[11px] text-muted-foreground">
                          #{m.displayOrder}
                        </div>
                      </td>
                      <td className="px-4 py-3 whitespace-nowrap">
                        <OpSwitch
                          compact
                          checked={m.probeEnabled}
                          disabled={togglingKey === `${m.id}:probeEnabled`}
                          ariaLabel={`${m.displayName} 允许探测`}
                          onToggle={() => handleToggleFlag(m, "probeEnabled")}
                        />
                      </td>
                      <td className="px-4 py-3 whitespace-nowrap">
                        <OpSwitch
                          compact
                          checked={m.homeVisible}
                          disabled={togglingKey === `${m.id}:homeVisible`}
                          ariaLabel={`${m.displayName} 首页展示`}
                          onToggle={() => handleToggleFlag(m, "homeVisible")}
                        />
                      </td>
                      <td className="px-4 py-3">
                        <div className="flex flex-wrap items-center gap-1.5 mb-1">
                          <Badge variant={syncMeta.variant}>{syncMeta.label}</Badge>
                          {m.officialSources.length > 0 && (
                            <span className="text-[11px] text-muted-foreground">
                              {m.officialSources.length} 条官方文档
                            </span>
                          )}
                        </div>
                        <div className="font-mono text-[11px] text-muted-foreground space-y-0.5">
                          {m.externalSourceKeys?.openrouter && (
                            <div>OR: {m.externalSourceKeys.openrouter}</div>
                          )}
                          {m.externalSourceKeys?.litellm && (
                            <div>LT: {m.externalSourceKeys.litellm}</div>
                          )}
                          {m.externalSourceKeys?.llmstatus && (
                            <div>LS: {m.externalSourceKeys.llmstatus}</div>
                          )}
                          {!m.externalSourceKeys?.openrouter &&
                            !m.externalSourceKeys?.litellm &&
                            !m.externalSourceKeys?.llmstatus && <div>未映射</div>}
                        </div>
                      </td>
                      <td className="px-4 py-3 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1.5">
                          <Button
                            asChild
                            size="sm"
                            variant="ghost"
                            className="h-7 px-2 text-xs text-muted-foreground hover:text-foreground"
                          >
                            <a
                              href={publicWebUrl(
                                `/providers/official-direct?model=${encodeURIComponent(m.id)}`
                              )}
                              target="_blank"
                              rel="noopener noreferrer"
                            >
                              <span>C 端</span>
                              <ExternalLink className="h-3 w-3" />
                            </a>
                          </Button>
                          <Button
                            size="sm"
                            variant="outline"
                            className="h-7 text-xs"
                            onClick={() => openEditModal(m)}
                          >
                            <Pencil className="h-3 w-3" />
                            <span>编辑</span>
                          </Button>
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </Card>

      {/* Unified Create / Edit Model Dialog (Catalog + Official Public Sources + Official Docs) */}
      <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
        <DialogContent className="max-w-2xl max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>
              {editingModel ? `编辑模型 · ${editingModel.displayName}` : "新增模型"}
            </DialogTitle>
            <DialogDescription>
              {editingModel
                ? `内部主键 ${editingModel.id}（不可改）；可随时修改请求模型标识、显示信息及官直公开源映射。`
                : "同一表单维护模型基础信息、官直公开源 Key 映射（OpenRouter / LiteLLM / LLMStatus）及官方佐证文档。"}
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={handleSave} className="space-y-4">
            {modalErr && (
              <div className="rounded-md border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-xs text-rose-700 dark:text-rose-300">
                {modalErr}
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {!editingModel && (
                <OpField
                  id="model-id"
                  label="模型稳定 ID（内部主键）"
                  required
                  hint="小写字母、数字和短横线，创建后不可改"
                  error={modalFields.id}
                >
                  <Input
                    id="model-id"
                    placeholder="例如：gpt-6-2-sol"
                    value={form.id}
                    onChange={(e) =>
                      setForm((prev) => ({ ...prev, id: e.target.value }))
                    }
                    className="font-mono text-xs"
                    required
                  />
                </OpField>
              )}
              <OpField
                id="model-api-model"
                label="请求模型标识 (API Model)"
                required={Boolean(editingModel)}
                hint={
                  editingModel
                    ? "探测请求上游的 model 参数，也是列表小字展示值，可随时修改"
                    : "探测请求上游的 model 参数，留空则默认同稳定 ID"
                }
                error={modalFields.apiModel}
              >
                <Input
                  id="model-api-model"
                  placeholder="例如：gpt-6.3-astra"
                  value={form.apiModel}
                  onChange={(e) =>
                    setForm((prev) => ({ ...prev, apiModel: e.target.value }))
                  }
                  className="font-mono text-xs"
                  required={Boolean(editingModel)}
                />
              </OpField>
              <OpField
                id="model-display-name"
                label="完整显示名称"
                required
                error={modalFields.displayName}
              >
                <Input
                  id="model-display-name"
                  placeholder="例如：GPT-6.2 Sol"
                  value={form.displayName}
                  onChange={(e) =>
                    setForm((prev) => ({ ...prev, displayName: e.target.value }))
                  }
                  required
                />
              </OpField>
              <OpField
                id="model-short-name"
                label="简称（留空则同显示名）"
                error={modalFields.shortName}
              >
                <Input
                  id="model-short-name"
                  placeholder="例如：GPT-6.2"
                  value={form.shortName}
                  onChange={(e) =>
                    setForm((prev) => ({ ...prev, shortName: e.target.value }))
                  }
                />
              </OpField>
              <OpField
                id="model-vendor"
                label="所属原厂"
                required
                error={modalFields.vendor}
              >
                <Input
                  id="model-vendor"
                  placeholder="OpenAI / Anthropic / Google"
                  value={form.vendor}
                  onChange={(e) =>
                    setForm((prev) => ({ ...prev, vendor: e.target.value }))
                  }
                  required
                />
              </OpField>
              <OpField
                id="model-order"
                label="展示排序值（越小越靠前）"
                error={modalFields.displayOrder}
              >
                <Input
                  id="model-order"
                  type="number"
                  min={0}
                  max={100000}
                  value={form.displayOrder}
                  onChange={(e) =>
                    setForm((prev) => ({ ...prev, displayOrder: e.target.value }))
                  }
                />
              </OpField>
              <OpField
                id="model-official-version"
                label="官方版本说明（可选）"
                error={modalFields.officialVersion}
              >
                <Input
                  id="model-official-version"
                  placeholder="例如：claude-opus-4-20250514"
                  value={form.officialVersion}
                  onChange={(e) =>
                    setForm((prev) => ({
                      ...prev,
                      officialVersion: e.target.value,
                    }))
                  }
                />
              </OpField>
            </div>

            {/* Official Public Source Keys */}
            <div className="rounded-lg border border-border p-3 space-y-3">
              <div className="text-xs font-medium text-foreground">
                官直公开源标识映射（可选）
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <OpField
                  id="model-or-key"
                  label="OpenRouter Key"
                  error={modalFields.externalSourceKeys}
                >
                  <Input
                    id="model-or-key"
                    placeholder="openai/gpt-5"
                    value={form.openrouter}
                    onChange={(e) =>
                      setForm((prev) => ({ ...prev, openrouter: e.target.value }))
                    }
                  />
                </OpField>
                <OpField id="model-lt-key" label="LiteLLM 价格表 Key">
                  <Input
                    id="model-lt-key"
                    placeholder="gpt-5"
                    value={form.litellm}
                    onChange={(e) =>
                      setForm((prev) => ({ ...prev, litellm: e.target.value }))
                    }
                  />
                </OpField>
                <OpField id="model-ls-key" label="LLMStatus 厂商">
                  <select
                    id="model-ls-key"
                    className={OP_SELECT_CLASS}
                    value={form.llmstatus}
                    onChange={(e) =>
                      setForm((prev) => ({ ...prev, llmstatus: e.target.value }))
                    }
                  >
                    <option value="">不映射</option>
                    <option value="openai">openai（OpenAI）</option>
                    <option value="anthropic">anthropic（Anthropic）</option>
                    <option value="gemini">gemini（Google）</option>
                  </select>
                </OpField>
              </div>
            </div>

            {/* Official Docs / Evidence Links */}
            <div className="rounded-lg border border-border p-3 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-medium text-foreground">
                  官方佐证文档（可选）
                </span>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  className="h-7 px-2 text-xs"
                  onClick={() =>
                    setForm((prev) => ({
                      ...prev,
                      officialSources: [
                        ...prev.officialSources,
                        emptyOfficialSource(),
                      ],
                    }))
                  }
                >
                  <Plus className="h-3 w-3" />
                  <span>添加文档</span>
                </Button>
              </div>

              {form.officialSources.length > 0 && (
                <div className="space-y-2.5">
                  {form.officialSources.map((src, idx) => (
                    <div
                      key={idx}
                      className="rounded-md border border-border/80 bg-muted/15 p-2.5 space-y-2"
                    >
                      <div className="grid grid-cols-1 sm:grid-cols-12 gap-2 items-end">
                        <OpField
                          id={`src-kind-${idx}`}
                          label="类别"
                          required
                          className="sm:col-span-4"
                        >
                          <select
                            id={`src-kind-${idx}`}
                            className={OP_SELECT_CLASS}
                            value={src.kind}
                            onChange={(e) =>
                              setForm((prev) => ({
                                ...prev,
                                officialSources: prev.officialSources.map(
                                  (item, i) =>
                                    i === idx
                                      ? {
                                          ...item,
                                          kind: e.target.value as OfficialSourceKind,
                                        }
                                      : item
                                ),
                              }))
                            }
                          >
                            {(
                              Object.keys(
                                SOURCE_KIND_LABELS
                              ) as OfficialSourceKind[]
                            ).map((k) => (
                              <option key={k} value={k}>
                                {SOURCE_KIND_LABELS[k]}
                              </option>
                            ))}
                          </select>
                        </OpField>
                        <OpField
                          id={`src-date-${idx}`}
                          label="核对日期"
                          required
                          className="sm:col-span-3"
                        >
                          <Input
                            id={`src-date-${idx}`}
                            type="date"
                            value={src.checkedAt}
                            onChange={(e) =>
                              setForm((prev) => ({
                                ...prev,
                                officialSources: prev.officialSources.map(
                                  (item, i) =>
                                    i === idx
                                      ? { ...item, checkedAt: e.target.value }
                                      : item
                                ),
                              }))
                            }
                            required
                          />
                        </OpField>
                        <OpField
                          id={`src-url-${idx}`}
                          label="链接"
                          required
                          className="sm:col-span-4"
                        >
                          <Input
                            id={`src-url-${idx}`}
                            type="url"
                            placeholder="https://..."
                            value={src.url}
                            onChange={(e) =>
                              setForm((prev) => ({
                                ...prev,
                                officialSources: prev.officialSources.map(
                                  (item, i) =>
                                    i === idx
                                      ? { ...item, url: e.target.value }
                                      : item
                                ),
                              }))
                            }
                            required
                          />
                        </OpField>
                        <div className="sm:col-span-1 flex justify-end">
                          <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            className="h-9 w-9 p-0 text-rose-600 hover:text-rose-700"
                            title="移除文档"
                            onClick={() =>
                              setForm((prev) => ({
                                ...prev,
                                officialSources: prev.officialSources.filter(
                                  (_, i) => i !== idx
                                ),
                              }))
                            }
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </Button>
                        </div>
                      </div>
                      <Input
                        placeholder="核对摘要（例如：核对官方定价与缓存折扣口径）"
                        value={src.summary}
                        onChange={(e) =>
                          setForm((prev) => ({
                            ...prev,
                            officialSources: prev.officialSources.map((item, i) =>
                              i === idx
                                ? { ...item, summary: e.target.value }
                                : item
                            ),
                          }))
                        }
                        required
                      />
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-border">
              <div className="flex flex-wrap items-center gap-4 text-xs text-muted-foreground">
                <label className="inline-flex items-center gap-1.5 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={form.probeEnabled}
                    onChange={(e) =>
                      setForm((prev) => ({
                        ...prev,
                        probeEnabled: e.target.checked,
                      }))
                    }
                  />
                  <span>允许探测</span>
                </label>
                <label className="inline-flex items-center gap-1.5 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={form.homeVisible}
                    onChange={(e) =>
                      setForm((prev) => ({
                        ...prev,
                        homeVisible: e.target.checked,
                      }))
                    }
                  />
                  <span>首页展示</span>
                </label>
              </div>
              <div className="flex items-center gap-2">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => setDialogOpen(false)}
                  disabled={busy}
                >
                  取消
                </Button>
                <Button type="submit" size="sm" disabled={busy}>
                  {busy ? "保存中..." : "保存"}
                </Button>
              </div>
            </div>
          </form>
        </DialogContent>
      </Dialog>
    </OpShell>
  );
}
