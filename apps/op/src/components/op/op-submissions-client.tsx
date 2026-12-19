"use client";

import { useCallback, useEffect, useState } from "react";
import { Search } from "lucide-react";
import {
  statuses,
  type Submission,
  type SubmissionStatus,
} from "@ob/contracts/submissions";
import { Button } from "@ob/ui/button";
import { Input } from "@ob/ui/input";
import { OpShell } from "@/components/op/op-shell";
import { OP_TEXTAREA_CLASS } from "@/components/op/op-form-field";

type Listing = { rows: Submission[]; hasMore: boolean };
const formatDate = (date: string) => new Date(date).toLocaleString("zh-CN");
const json = (value: unknown): string[] => {
  if (Array.isArray(value)) return value.map(String);
  if (typeof value === "string") {
    try {
      const result = JSON.parse(value);
      return Array.isArray(result) ? result : [];
    } catch {
      return [];
    }
  }
  return [];
};

function SubmissionDetails({
  item,
  close,
}: {
  item: Submission;
  close: () => void;
}) {
  const [status, setStatus] = useState<SubmissionStatus>(item.status);
  const [note, setNote] = useState(item.admin_note || "");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  async function save() {
    setBusy(true);
    setMessage("");
    try {
      const response = await fetch(`/api/op/submissions/${item.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status, adminNote: note }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error?.message || "保存失败");
      setMessage("已保存");
      close();
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "保存失败");
    } finally {
      setBusy(false);
    }
  }
  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-3 sm:p-6"
      role="presentation"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) close();
      }}
    >
      <section
        role="dialog"
        aria-modal="true"
        aria-labelledby="submission-title"
        className="max-h-[90vh] w-full max-w-2xl space-y-4 overflow-y-auto rounded-xl border bg-background p-4 shadow-xl sm:p-6"
      >
        <header className="flex items-start justify-between gap-3">
          <div>
            <p className="text-xs text-muted-foreground">
              #{item.id} · {formatDate(item.created_at)}
            </p>
            <h2 id="submission-title" className="mt-1 text-lg font-semibold">
              {item.site_name}
            </h2>
            <a
              className="break-all text-sm text-indigo-700 underline dark:text-indigo-300"
              href={item.website_url}
              target="_blank"
              rel="noreferrer"
            >
              {item.website_url}
            </a>
          </div>
          <button
            type="button"
            aria-label="关闭"
            className="rounded-md px-3 py-1 hover:bg-muted"
            onClick={close}
          >
            ×
          </button>
        </header>
        <div className="grid gap-3 rounded-lg bg-muted/50 p-3 text-sm sm:grid-cols-2">
          <p>
            邮箱{" "}
            <span className="select-all break-all font-medium">
              {item.email}
            </span>
          </p>
          <p>
            QQ <span className="font-medium">{item.qq || "—"}</span>
          </p>
          <p>
            接口类型{" "}
            <span className="font-medium">
              {json(item.api_types).join("、") || "—"}
            </span>
          </p>
          <p>
            检测分组{" "}
            <span className="font-medium">
              {json(item.groups_json).join("、") || "—"}
            </span>
          </p>
          <p>
            支付方式{" "}
            <span className="font-medium">
              {json(item.payment_methods).join("、") || "—"}
            </span>
          </p>
          <p>
            退款 / 发票{" "}
            <span className="font-medium">
              {item.refund_policy} / {item.invoice_policy}
            </span>
          </p>
          <p className="sm:col-span-2">
            简介{" "}
            <span className="whitespace-pre-wrap font-medium">
              {item.description || "—"}
            </span>
          </p>
          <p className="sm:col-span-2">
            付款备注{" "}
            <span className="whitespace-pre-wrap font-medium">
              {item.payment_note || "—"}
            </span>
          </p>
          <p className="sm:col-span-2">
            补充说明{" "}
            <span className="whitespace-pre-wrap font-medium">
              {item.extra_info || "—"}
            </span>
          </p>
        </div>
        <label className="block space-y-1.5 text-sm font-medium">
          审核状态
          <select
            className="h-9 w-full rounded-md border bg-background px-3"
            value={status}
            onChange={(e) => setStatus(e.target.value as SubmissionStatus)}
          >
            {Object.entries(statuses).map(([key, label]) => (
              <option key={key} value={key}>
                {label}
              </option>
            ))}
          </select>
        </label>
        <label className="block space-y-1.5 text-sm font-medium">
          进度说明{" "}
          <span className="font-normal text-muted-foreground">申请人可见</span>
          <textarea
            className={OP_TEXTAREA_CLASS + " min-h-24"}
            maxLength={1000}
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder="仅填写可公开给申请人的进度信息"
          />
        </label>
        {message && (
          <p role="status" className="text-xs">
            {message}
          </p>
        )}
        <footer className="flex justify-end gap-2">
          <Button variant="outline" onClick={close}>
            取消
          </Button>
          <Button disabled={busy} onClick={() => void save()}>
            {busy ? "保存中…" : "保存审核进度"}
          </Button>
        </footer>
      </section>
    </div>
  );
}

export function OpSubmissionsClient() {
  const [status, setStatus] = useState("all");
  const [search, setSearch] = useState("");
  const [query, setQuery] = useState("");
  const [page, setPage] = useState(1);
  const [data, setData] = useState<Listing | null>(null);
  const [selected, setSelected] = useState<Submission | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(true);
  const load = useCallback(async () => {
    setBusy(true);
    setError("");
    try {
      const params = new URLSearchParams({ page: String(page) });
      if (status !== "all") params.set("status", status);
      if (query) params.set("q", query);
      const response = await fetch("/api/op/submissions?" + params, {
        cache: "no-store",
      });
      const result = await response.json();
      if (!response.ok)
        throw new Error(result.error?.message || "申请列表加载失败");
      setData(result);
    } catch (error) {
      setError(error instanceof Error ? error.message : "申请列表加载失败");
    } finally {
      setBusy(false);
    }
  }, [page, query, status]);
  useEffect(() => {
    void load();
  }, [load]);
  useEffect(() => {
    if (!selected) return;
    function key(e: KeyboardEvent) {
      if (e.key === "Escape") setSelected(null);
    }
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [selected]);

  const filters = ["all", ...(Object.keys(statuses) as SubmissionStatus[])];
  return (
    <OpShell
      title="站长入驻"
      subtitle="申请记录独立存放。审核状态和进度说明会同步显示在申请人的查询页面。"
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap gap-1.5">
          {filters.map((value) => (
            <button
              key={value}
              onClick={() => {
                setStatus(value);
                setPage(1);
              }}
              className={`rounded-md border px-2.5 py-1.5 text-xs transition-colors ${status === value ? "border-indigo-500/40 bg-indigo-500/10 text-foreground" : "text-muted-foreground hover:bg-muted"}`}
            >
              {value === "all" ? "全部" : statuses[value as SubmissionStatus]}
            </button>
          ))}
        </div>
        <form
          className="flex w-full gap-2 sm:w-auto"
          onSubmit={(e) => {
            e.preventDefault();
            setPage(1);
            setQuery(search.trim());
          }}
        >
          <Input
            className="h-8 min-w-0 text-xs sm:w-64"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="搜索站点、网址、邮箱或 QQ"
          />
          <Button size="sm" variant="outline" aria-label="搜索">
            <Search />
          </Button>
        </form>
      </div>
      {error && (
        <div
          role="alert"
          className="rounded-md border border-destructive/30 bg-destructive/5 p-3 text-sm text-destructive"
        >
          {error}
        </div>
      )}
      <div className="space-y-2.5">
        {data?.rows.map((item) => (
          <article
            key={item.id}
            className="rounded-lg border border-border bg-card p-3 sm:p-4"
          >
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="min-w-0 space-y-1">
                <h2 className="break-words text-sm font-semibold">
                  {item.site_name}
                  <span className="ml-2 rounded-full bg-muted px-2 py-0.5 text-[10px] font-normal text-muted-foreground">
                    {statuses[item.status]}
                  </span>
                </h2>
                <a
                  className="block break-all text-xs text-muted-foreground hover:underline"
                  href={item.website_url}
                  target="_blank"
                  rel="noreferrer"
                >
                  {item.website_url}
                </a>
                <p className="text-xs text-muted-foreground">
                  {item.email}
                  {item.qq && ` · QQ ${item.qq}`} ·{" "}
                  {formatDate(item.created_at)}
                </p>
              </div>
              <Button
                size="sm"
                variant="outline"
                onClick={() => setSelected(item)}
              >
                审核与进度
              </Button>
            </div>
            {item.admin_note && (
              <p className="mt-3 border-t pt-2 text-xs text-muted-foreground">
                进度说明：{item.admin_note}
              </p>
            )}
          </article>
        ))}
      </div>
      {!busy && data?.rows.length === 0 && !error && (
        <div className="rounded-lg border border-border bg-card p-10 text-center text-sm text-muted-foreground">
          暂无符合条件的申请
        </div>
      )}
      {busy && (
        <p className="py-3 text-center text-xs text-muted-foreground">
          加载中…
        </p>
      )}
      {data && (
        <div className="flex items-center justify-between text-xs text-muted-foreground">
          <span>第 {page} 页</span>
          <div className="flex gap-2">
            <Button
              size="sm"
              variant="outline"
              disabled={page === 1 || busy}
              onClick={() => setPage(page - 1)}
            >
              上一页
            </Button>
            <Button
              size="sm"
              variant="outline"
              disabled={!data.hasMore || busy}
              onClick={() => setPage(page + 1)}
            >
              下一页
            </Button>
          </div>
        </div>
      )}
      {selected && (
        <SubmissionDetails
          key={selected.id + ":" + selected.updated_at}
          item={selected}
          close={() => {
            setSelected(null);
            void load();
          }}
        />
      )}
    </OpShell>
  );
}
