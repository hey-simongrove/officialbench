"use client";

import React from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  Activity,
  ChevronRight,
  Cpu,
  ExternalLink,
  LogOut,
  Send,
  Server,
  TerminalSquare,
  ClipboardList,
} from "lucide-react";
import { cn } from "@ob/contracts/utils";
import { publicWebUrl } from "./op-form-field";

const OP_NAV = [
  { href: "/op/stations", label: "中转站", desc: "站点 / 端点 / 模型 / Key", icon: Server },
  { href: "/op/submissions", label: "站长入驻", desc: "申请审核 / 进度管理", icon: ClipboardList },
  { href: "/op/models", label: "模型目录", desc: "开关 / 排序 / 官直公开源", icon: Cpu },
  { href: "/op/probes", label: "探针与复核", desc: "任务检索 / 手动复核", icon: Activity },
  { href: "/op/publish", label: "快照发布", desc: "分项预览 / 切换版本", icon: Send },
];

export function OpShell({
  title,
  subtitle,
  actions,
  children,
}: {
  title: string;
  subtitle?: string;
  actions?: React.ReactNode;
  children: React.ReactNode;
}) {
  const pathname = usePathname();
  const router = useRouter();

  const currentNav =
    OP_NAV.find(
      (item) => pathname === item.href || pathname.startsWith(`${item.href}/`)
    ) ?? OP_NAV[0];

  const handleLogout = async () => {
    await fetch("/api/op/session", { method: "DELETE" });
    router.push("/op/login");
    router.refresh();
  };

  return (
    <div className="min-h-screen flex flex-col lg:flex-row bg-background text-foreground">
      {/* Independent Full-Height Dark Charcoal Sidebar (Desktop) */}
      <aside className="op-sidebar-surface lg:w-64 lg:shrink-0 lg:sticky lg:top-0 lg:h-screen flex flex-col border-b lg:border-b-0 lg:border-r">
        {/* Console Brand Header */}
        <div className="h-14 px-4 flex items-center justify-between border-b border-[#252a28] shrink-0">
          <Link href="/op/stations" className="flex items-center gap-2.5 group">
            <span className="flex h-7 w-7 items-center justify-center rounded-md bg-teal-600/20 border border-teal-500/40 text-teal-300">
              <TerminalSquare className="h-4 w-4" />
            </span>
            <div className="leading-tight">
              <div className="font-mono text-[11px] font-semibold tracking-wider text-stone-100 uppercase">
                OB · Control Plane
              </div>
              <div className="text-[11px] text-stone-400">站长控制台</div>
            </div>
          </Link>

          <button
            type="button"
            onClick={handleLogout}
            className="lg:hidden inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs text-stone-400 hover:bg-white/5 hover:text-stone-100 transition-colors cursor-pointer"
          >
            <LogOut className="h-3.5 w-3.5" />
            <span>退出</span>
          </button>
        </div>

        {/* Navigation Rail */}
        <div className="px-3 py-3 lg:py-4 flex-1 overflow-y-auto">
          <div className="hidden lg:block px-2.5 pb-2 font-mono text-[10px] font-medium uppercase tracking-widest text-stone-500">
            Workspace
          </div>
          <nav
            aria-label="OP 控制台导航"
            className="flex lg:flex-col gap-1 overflow-x-auto pb-0.5 lg:pb-0"
          >
            {OP_NAV.map((item) => {
              const Icon = item.icon;
              const active =
                pathname === item.href ||
                pathname.startsWith(`${item.href}/`);
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  className={cn(
                    "relative flex items-center gap-2.5 rounded-md px-2.5 py-2 text-xs transition-colors shrink-0",
                    active
                      ? "bg-[#1c2b29] text-stone-50 font-medium ring-1 ring-teal-500/30"
                      : "text-stone-400 hover:bg-white/[0.04] hover:text-stone-100"
                  )}
                >
                  {active && (
                    <span
                      aria-hidden="true"
                      className="hidden lg:block absolute left-0 top-1.5 bottom-1.5 w-0.5 rounded-r bg-teal-400"
                    />
                  )}
                  <Icon
                    className={cn(
                      "h-4 w-4 shrink-0",
                      active ? "text-teal-400" : "text-stone-500"
                    )}
                  />
                  <div className="min-w-0">
                    <div className="leading-tight">{item.label}</div>
                    <div className="hidden lg:block text-[10px] text-stone-500 truncate mt-0.5">
                      {item.desc}
                    </div>
                  </div>
                </Link>
              );
            })}
          </nav>
        </div>

        {/* Bottom Utility Rail (Desktop) */}
        <div className="hidden lg:flex flex-col gap-1 border-t border-[#252a28] p-3 shrink-0">
          <a
            href={publicWebUrl("/")}
            target="_blank"
            rel="noopener noreferrer"
            className="flex items-center justify-between rounded-md px-2.5 py-2 text-xs text-stone-400 hover:bg-white/[0.04] hover:text-stone-100 transition-colors"
          >
            <span>打开公开站</span>
            <ExternalLink className="h-3.5 w-3.5 text-stone-500" />
          </a>
          <button
            type="button"
            onClick={handleLogout}
            className="flex items-center gap-2 rounded-md px-2.5 py-2 text-xs text-stone-400 hover:bg-rose-500/10 hover:text-rose-300 transition-colors cursor-pointer text-left"
          >
            <LogOut className="h-3.5 w-3.5" />
            <span>退出登录</span>
          </button>
        </div>
      </aside>

      {/* Independent Right Workbench Pane */}
      <div className="flex-1 min-w-0 flex flex-col">
        {/* Slim Console Utility Header */}
        <header className="sticky top-0 z-20 h-14 border-b border-border bg-[#faf9f5]/95 backdrop-blur px-5 sm:px-8 flex items-center justify-between gap-3">
          <div className="flex items-center gap-1.5 text-xs text-muted-foreground min-w-0">
            <span className="font-mono text-[11px] uppercase tracking-wider text-muted-foreground/80 hidden sm:inline">
              Control Plane
            </span>
            <ChevronRight className="h-3.5 w-3.5 text-muted-foreground/50 hidden sm:inline shrink-0" />
            <span className="font-medium text-foreground truncate">
              {currentNav.label}
            </span>
            {title !== currentNav.label && (
              <>
                <ChevronRight className="h-3.5 w-3.5 text-muted-foreground/50 shrink-0" />
                <span className="text-muted-foreground truncate">{title}</span>
              </>
            )}
          </div>

          {actions && (
            <div className="flex items-center gap-2 shrink-0">{actions}</div>
          )}
        </header>

        {/* Main Workspace Canvas */}
        <main className="flex-1 px-5 sm:px-8 py-6">
          <div className="mx-auto max-w-[1320px] space-y-5">
            <div className="space-y-1">
              <h1 className="text-xl font-semibold tracking-tight text-foreground">
                {title}
              </h1>
              {subtitle && (
                <p className="text-xs leading-relaxed text-muted-foreground max-w-3xl">
                  {subtitle}
                </p>
              )}
            </div>

            {children}
          </div>
        </main>
      </div>
    </div>
  );
}
