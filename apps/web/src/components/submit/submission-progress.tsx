"use client";

import { useEffect, useState } from "react";
import { ArrowLeft, Search } from "lucide-react";
import { credentialPattern, type Progress } from "@ob/contracts/submissions";
import { Button } from "@ob/ui/button";
import { Card } from "@ob/ui/card";
import { Input } from "@ob/ui/input";
import { LocaleLink, useI18n } from "@/components/i18n/i18n-provider";

export function SubmissionProgress() {
  const {
    locale,
    dict: { submit: t, common },
  } = useI18n();
  const [input, setInput] = useState("");
  const [query, setQuery] = useState({ credential: "" });
  const [status, setStatus] = useState<Progress | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    function fromLink() {
      const credential = location.hash.slice(1);
      setInput(credential);
      setQuery({ credential });
    }
    fromLink();
    window.addEventListener("hashchange", fromLink);
    return () => window.removeEventListener("hashchange", fromLink);
  }, []);

  useEffect(() => {
    const { credential } = query;
    setStatus(null);
    setError("");
    setBusy(false);
    if (!credential) return;
    if (!credentialPattern.test(credential)) {
      setError(t.notFound);
      return;
    }
    const controller = new AbortController();
    setBusy(true);
    async function load() {
      try {
        const response = await fetch("/api/public/submissions/status", {
          method: "POST",
          signal: controller.signal,
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ credential }),
        });
        const data = await response.json();
        if (controller.signal.aborted) return;
        if (response.ok) setStatus(data);
        else setError(response.status === 404 ? t.notFound : t.failed);
      } catch {
        if (!controller.signal.aborted) setError(t.failed);
      } finally {
        if (!controller.signal.aborted) setBusy(false);
      }
    }
    void load();
    return () => controller.abort();
  }, [query, t]);

  return (
    <div className="mx-auto max-w-2xl space-y-5 px-4 py-8 text-xs sm:px-6">
      <LocaleLink
        href="/submit"
        className="inline-flex items-center gap-1 text-muted-foreground hover:text-foreground"
      >
        <ArrowLeft className="size-4" />
        {t.title}
      </LocaleLink>
      <Card className="space-y-5 p-4 sm:p-5">
        <h1 className="text-xl font-semibold tracking-tight">{t.lookup}</h1>
        <form
          className="space-y-2"
          onSubmit={(e) => {
            e.preventDefault();
            const credential = input.trim();
            if (credentialPattern.test(credential))
              history.replaceState(history.state, "", "#" + credential);
            setQuery({ credential });
          }}
        >
          <label htmlFor="credential" className="font-medium">
            {t.credential}
          </label>
          <div className="flex flex-col gap-2 sm:flex-row">
            <Input
              id="credential"
              required
              autoComplete="off"
              spellCheck={false}
              className="min-w-0 font-mono text-xs"
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder={t.hint}
            />
            <Button
              variant="baseline"
              className="text-xs"
              disabled={busy || !input.trim()}
            >
              <Search />
              {busy ? common.loading : t.lookup}
            </Button>
          </div>
          <p className="leading-5 text-muted-foreground">
            {t.private} {t.details[0]}
          </p>
        </form>
        {error && (
          <p role="alert" className="text-destructive">
            {error}
          </p>
        )}
        {status && (
          <section className="space-y-4 border-t pt-5" aria-live="polite">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="break-all text-base font-semibold">
                {status.site_name}
              </h2>
              <span className="rounded-full bg-baseline-muted px-3 py-1 font-medium text-indigo-700 dark:text-indigo-300">
                {t.statuses[status.status]}
              </span>
            </div>
            {status.admin_note && (
              <div className="space-y-2 rounded-md bg-muted p-4">
                <h3 className="font-medium">{t.note}</h3>
                <p className="whitespace-pre-wrap break-words text-sm leading-6">
                  {status.admin_note}
                </p>
              </div>
            )}
            <dl className="space-y-2">
              {[
                [t.submitted, status.created_at],
                [t.updated, status.updated_at],
                [t.expiry, status.expires_at],
              ].map(([label, date]) => (
                <div
                  key={label}
                  className="flex flex-wrap justify-between gap-2"
                >
                  <dt className="text-muted-foreground">{label}</dt>
                  <dd className="tabular-nums">
                    {new Date(date).toLocaleString(locale)}
                  </dd>
                </div>
              ))}
            </dl>
          </section>
        )}
      </Card>
    </div>
  );
}
