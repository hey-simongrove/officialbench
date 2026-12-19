"use client";

import React, { useState } from "react";
import { useRouter } from "next/navigation";
import { ArrowLeft, KeyRound, ShieldCheck, TerminalSquare } from "lucide-react";
import { Button } from "@ob/ui/button";
import { Input } from "@ob/ui/input";
import { Card } from "@ob/ui/card";

export default function OpLoginPage() {
  const router = useRouter();
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const onSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      const res = await fetch("/api/op/session", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ username, password }),
      });
      setPassword("");
      if (!res.ok) {
        const data = (await res.json().catch(() => null)) as {
          error?: { message?: string };
        } | null;
        setError(data?.error?.message || "登录失败");
        return;
      }
      router.push("/op/stations");
      router.refresh();
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen grid grid-cols-1 lg:grid-cols-12">
      {/* Left Charcoal Brand Panel */}
      <section className="op-login-hero lg:col-span-5 px-8 py-10 lg:px-12 lg:py-14 flex flex-col justify-between text-stone-100 border-b lg:border-b-0 lg:border-r border-[#252a28]">
        <div className="space-y-8">
          <div className="flex items-center gap-3">
            <span className="flex h-9 w-9 items-center justify-center rounded-md bg-teal-600/20 border border-teal-500/40 text-teal-300">
              <TerminalSquare className="h-5 w-5" />
            </span>
            <div>
              <div className="font-mono text-xs font-semibold uppercase tracking-widest text-teal-300">
                OB · Control Plane
              </div>
              <div className="text-xs text-stone-400">OfficialBench 内部控制台</div>
            </div>
          </div>

          <div className="space-y-3 max-w-sm">
            <h1 className="text-2xl font-semibold tracking-tight text-stone-50">
              站长运维与快照发布台
            </h1>
            <p className="text-xs leading-relaxed text-stone-400">
              独立于 C 端公开站的内部操作面，用于维护中转站目录、站方挂牌价、中转端点核验、模型探测开关与快照版本发布。
            </p>
          </div>

          <ul className="space-y-3 text-xs text-stone-300 max-w-sm">
            <li className="flex items-start gap-2.5">
              <ShieldCheck className="h-4 w-4 text-teal-400 shrink-0 mt-0.5" />
              <span>仅限站长单账号认证，无公开注册入口；所有草稿保存不触发付费探针。</span>
            </li>
            <li className="flex items-start gap-2.5">
              <KeyRound className="h-4 w-4 text-teal-400 shrink-0 mt-0.5" />
              <span>中转站 API Key 按模型加密存储，保存后永不明文回显。</span>
            </li>
          </ul>
        </div>

        <div className="pt-8">
          <a
            href={process.env.NEXT_PUBLIC_WEB_URL || "/"}
            className="inline-flex items-center gap-1.5 text-xs text-stone-400 hover:text-stone-100 transition-colors"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            <span>返回公开评测站</span>
          </a>
        </div>
      </section>

      {/* Right Warm Stone Sign-in Workspace */}
      <main className="lg:col-span-7 flex items-center justify-center bg-background px-6 py-12">
        <div className="w-full max-w-sm space-y-5">
          <div className="space-y-1">
            <div className="font-mono text-[11px] uppercase tracking-wider text-primary font-medium">
              Admin Sign In
            </div>
            <h2 className="text-xl font-semibold tracking-tight text-foreground">
              登录站长管理台
            </h2>
            <p className="text-xs text-muted-foreground">
              请输入已配置的 OP 管理员账号与密码。
            </p>
          </div>

          <Card className="p-6 shadow-xs">
            <form onSubmit={onSubmit} className="space-y-4" autoComplete="off">
              <div className="space-y-1.5">
                <label
                  htmlFor="op-login-username"
                  className="block text-xs font-medium text-foreground"
                >
                  管理员账号
                </label>
                <Input
                  id="op-login-username"
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  placeholder="请输入站长账号"
                  required
                />
              </div>

              <div className="space-y-1.5">
                <label
                  htmlFor="op-login-password"
                  className="block text-xs font-medium text-foreground"
                >
                  登录密码
                </label>
                <Input
                  id="op-login-password"
                  type="password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="请输入登录密码"
                  required
                />
              </div>

              {error && (
                <div className="rounded-md border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-xs text-rose-700">
                  {error}
                </div>
              )}

              <Button type="submit" disabled={submitting} className="w-full">
                {submitting ? "验证中..." : "进入管理台"}
              </Button>
            </form>
          </Card>
        </div>
      </main>
    </div>
  );
}
