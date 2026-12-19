"use client";

import { useState, type FormEvent } from "react";
import { useSearchParams } from "next/navigation";
import {
  ArrowRight,
  CheckCircle2,
  ClipboardCheck,
  Copy,
  Search,
  ShieldCheck,
} from "lucide-react";
import {
  apiTypes,
  paymentMethods,
  refunds,
  invoices,
} from "@ob/contracts/submissions";
import { Button } from "@ob/ui/button";
import { Card } from "@ob/ui/card";
import { Input } from "@ob/ui/input";
import { useSnapshot } from "@/components/snapshot-provider";
import { LocaleLink, useI18n } from "@/components/i18n/i18n-provider";
import { Turnstile } from "./turnstile";

const section = "space-y-4 p-4 sm:p-5";
const grid = "grid gap-4 sm:grid-cols-2";
const field = "block min-w-0 space-y-1.5 font-medium";
const textarea =
  "block w-full rounded-md border bg-card px-3 py-2 text-sm font-normal placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring";
const internationalPaymentPriority: readonly (typeof paymentMethods)[number][] = [
  "信用卡",
  "PayPal",
  "对公转账",
];
const internationalPaymentMethods = [
  ...internationalPaymentPriority,
  ...paymentMethods.filter(
    (method) => !internationalPaymentPriority.includes(method)
  ),
];

function Choices({
  name,
  label,
  values,
  labels,
  single = false,
}: {
  name: string;
  label: string;
  values: readonly string[];
  labels: readonly string[];
  single?: boolean;
}) {
  const {
    dict: { submit: t },
  } = useI18n();
  return (
    <fieldset>
      <legend className="mb-2 font-medium">
        {label}
        {!single && (
          <span className="ml-2 font-normal text-muted-foreground">
            {t.multiple}
          </span>
        )}
      </legend>
      <div className="flex flex-wrap gap-2">
        {values.map((v, i) => (
          <label key={v} className="cursor-pointer">
            <input
              className="peer sr-only"
              name={name}
              type={single ? "radio" : "checkbox"}
              value={v}
              defaultChecked={
                single
                  ? i === values.length - 1
                  : name === "apiTypes" && i === 0
              }
            />
            <span className="block rounded-full border px-3 py-1.5 transition-colors hover:bg-muted peer-checked:border-indigo-500/40 peer-checked:bg-baseline-muted peer-checked:font-medium peer-checked:text-indigo-700 peer-focus-visible:ring-2 peer-focus-visible:ring-ring dark:peer-checked:text-indigo-300">
              {labels[i]}
            </span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}

function Notes({
  name,
  label,
  limit,
  placeholder,
  required,
}: {
  name: string;
  label: string;
  limit: number;
  placeholder?: string;
  required?: boolean;
}) {
  const [length, setLength] = useState(0);
  return (
    <label className={field}>
      <span className="flex justify-between gap-2">
        {label}
        {required && " *"}
        <span className="font-mono font-normal text-muted-foreground">
          {length} / {limit}
        </span>
      </span>
      <textarea
        className={textarea}
        name={name}
        rows={2}
        placeholder={placeholder}
        maxLength={limit}
        required={required}
        onChange={(e) => setLength(e.target.value.length)}
      />
    </label>
  );
}

type Receipt = { credential: string; expiresAt: string };
function ReceiptCard({ result }: { result: Receipt }) {
  const {
    lp,
    locale,
    dict: { submit: t },
  } = useI18n();
  const [copied, setCopied] = useState("");
  const link = location.origin + lp("/submit/status") + "#" + result.credential;
  async function copy(value: string) {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(value);
    } catch {
      setCopied("manual");
    }
  }
  return (
    <Card
      className="mx-auto my-8 max-w-xl space-y-5 p-5 text-sm sm:p-6"
      role="status"
    >
      <div className="flex items-center gap-2">
        <CheckCircle2 className="size-5 text-emerald-600" />
        <h1 className="text-xl font-semibold">{t.success}</h1>
      </div>
      <p className="text-xs leading-5 text-muted-foreground">
        {t.save}. {t.expiry} {new Date(result.expiresAt).toLocaleString(locale)}
      </p>
      {[
        [t.credential, result.credential],
        [t.link, link],
      ].map(([label, value]) => (
        <div key={label} className="space-y-1.5">
          <div className="flex items-center justify-between text-xs font-medium">
            {label}
            <Button
              type="button"
              size="sm"
              variant="ghost"
              onClick={() => copy(value)}
            >
              {copied === value ? (
                <>
                  <ClipboardCheck />
                  {t.copied}
                </>
              ) : (
                <>
                  <Copy />
                  {t.copy}
                </>
              )}
            </Button>
          </div>
          <div className="select-all break-all rounded-md bg-muted p-3 font-mono text-xs leading-5">
            {value}
          </div>
        </div>
      ))}
      {copied === "manual" && <p className="text-xs">{t.manual}</p>}
      <Button variant="baseline" asChild>
        <a href={link}>
          {t.lookup}
          <ArrowRight />
        </a>
      </Button>
    </Card>
  );
}

export function SubmitClient({ siteKey }: { siteKey?: string }) {
  const params = useSearchParams();
  const {
    locale,
    dict: { submit: t, common, nav },
  } = useI18n();
  const feedback = params.get("tab") === "feedback";
  const isChinese = locale === "zh-cn" || locale === "zh-tw";
  const orderedPaymentMethods = isChinese
    ? paymentMethods
    : internationalPaymentMethods;
  const providerSlug = feedback ? params.get("provider") : null;
  const feedbackStation = useSnapshot()?.stations.find((s) => s.slug === providerSlug);
  const siteNamePrefix = feedback ? "[纠错] " : "";
  const [result, setResult] = useState<Receipt | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [token, setToken] = useState("");
  const [reset, setReset] = useState(0);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!token || busy) return;
    const form = new FormData(event.currentTarget);
    const groups = String(form.get("groups") ?? "")
      .split(/[,，、\n]/)
      .map((v) => v.trim())
      .filter(Boolean);
    if (groups.length > 20 || groups.some((v) => v.length > 100)) {
      setError(t.groupHint);
      return;
    }
    const body = {
      ...Object.fromEntries(form),
      siteName: siteNamePrefix + String(form.get("siteName") ?? "").trim(),
      groups,
      apiTypes: form.getAll("apiTypes"),
      paymentMethods: form.getAll("paymentMethods"),
      turnstileToken: token,
    };
    setBusy(true);
    setError("");
    try {
      const response = await fetch("/api/public/submissions", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const data = await response.json();
      if (!response.ok) {
        setError(data.error?.message || t.failed);
        setToken("");
        setReset((n) => n + 1);
        return;
      }
      setResult(data);
      window.scrollTo(0, 0);
    } catch {
      setError(t.failed);
      setToken("");
      setReset((n) => n + 1);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="mx-auto max-w-[1200px] space-y-6 px-4 py-8 text-xs sm:px-6 lg:px-8">
      {result ? (
        <ReceiptCard result={result} />
      ) : (
        <>
          <header className="flex flex-wrap items-end justify-between gap-4 border-b pb-5">
            <div className="space-y-1.5">
              <h1 className="text-2xl font-semibold tracking-tight">
                {feedback ? t.feedback : t.title}
              </h1>
              <p className="leading-5 text-muted-foreground">
                {feedback ? nav.reportFeedbackDesc : t.subtitle}
              </p>
            </div>
            <Button asChild size="sm" variant="outline">
              <LocaleLink href="/submit/status">
                <Search />
                {t.lookup}
              </LocaleLink>
            </Button>
          </header>
          <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,2fr)_minmax(280px,1fr)]">
            <Card className="min-w-0">
              <form
                onSubmit={submit}
                className="divide-y"
                key={String(feedback)}
              >
                <div className={section}>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h2 className="text-sm font-semibold">
                      {feedback ? t.feedback : t.basic}
                    </h2>
                    <span className="text-muted-foreground">{t.required}</span>
                  </div>
                  <div className={grid} key={feedbackStation?.slug}>
                    <label className={field}>
                      <span>{t.site} *</span>
                      <Input
                        name="siteName"
                        required
                        pattern={".*\\S.*"}
                        maxLength={160 - siteNamePrefix.length}
                        defaultValue={feedbackStation?.name}
                        placeholder="Acme Relay"
                        className="font-normal"
                      />
                    </label>
                    <label className={field}>
                      <span>{t.url} *</span>
                      <Input
                        name="websiteUrl"
                        type="url"
                        required
                        maxLength={512}
                        pattern="https://.+"
                        defaultValue={feedbackStation?.websiteUrl ?? undefined}
                        placeholder="https://api.example.com"
                        className="font-normal"
                      />
                    </label>
                  </div>
                  {!feedback && (
                    <>
                      <Choices
                        name="apiTypes"
                        label={t.api}
                        values={apiTypes}
                        labels={t.apis}
                      />
                      <label className={field}>
                        <span className="flex flex-wrap justify-between gap-1">
                          {t.groups}
                          <span className="font-normal text-muted-foreground">
                            {t.groupHint}
                          </span>
                        </span>
                        <textarea
                          className={textarea}
                          rows={2}
                          name="groups"
                          placeholder="Claude Pro, GPT"
                          maxLength={2020}
                        />
                      </label>
                    </>
                  )}
                </div>
                {!feedback && (
                  <div className={section}>
                    <h2 className="text-sm font-semibold">{t.profile}</h2>
                    <Notes
                      name="description"
                      label={t.description}
                      placeholder={t.descHint}
                      limit={500}
                    />
                    <Choices
                      name="paymentMethods"
                      label={t.payment}
                      values={orderedPaymentMethods}
                      labels={orderedPaymentMethods.map(
                        (method) => t.methods[paymentMethods.indexOf(method)]
                      )}
                    />
                    <div className={grid}>
                      <Choices
                        single
                        name="refundPolicy"
                        label={t.refund}
                        values={refunds}
                        labels={t.refunds}
                      />
                      <Choices
                        single
                        name="invoicePolicy"
                        label={t.invoice}
                        values={invoices}
                        labels={t.invoices}
                      />
                    </div>
                  </div>
                )}
                <div className={section}>
                  <h2 className="flex items-center gap-2 text-sm font-semibold">
                    <ShieldCheck className="size-4 text-baseline" />
                    {t.contact}
                  </h2>
                  <div className={isChinese ? grid : undefined}>
                    <label className={field}>
                      <span>{t.email} *</span>
                      <Input
                        name="email"
                        type="email"
                        autoComplete="email"
                        required
                        maxLength={254}
                        placeholder="name@example.com"
                        className="font-normal"
                      />
                    </label>
                    {isChinese && (
                      <label className={field}>
                        <span>QQ</span>
                        <Input
                          name="qq"
                          inputMode="numeric"
                          pattern="[1-9][0-9]{4,11}"
                          maxLength={12}
                          placeholder={t.optional}
                          className="font-normal"
                        />
                      </label>
                    )}
                  </div>
                  <Notes
                    name="extraInfo"
                    label={feedback ? t.correction : t.extra}
                    required={feedback}
                    limit={1000}
                  />
                  <Turnstile key={reset} siteKey={siteKey} onToken={setToken} />
                  {error && (
                    <p role="alert" className="text-destructive">
                      {error}
                    </p>
                  )}
                </div>
                <div className="flex flex-wrap items-center justify-between gap-3 p-4 sm:p-5">
                  <p className="max-w-md leading-5 text-muted-foreground">
                    {t.privacy}
                  </p>
                  <Button
                    type="submit"
                    disabled={!token || busy}
                    variant="baseline"
                    className="w-full text-xs sm:w-auto"
                  >
                    {busy ? common.loading : feedback ? t.feedback : t.submit}
                    <ArrowRight />
                  </Button>
                </div>
              </form>
            </Card>
            <Card className="space-y-4 p-5">
              <h2 className="text-sm font-semibold">{t.process}</h2>
              <ol className="space-y-5">
                {t.steps.map((step, i) => (
                  <li key={step} className="flex gap-3">
                    <span className="flex size-6 shrink-0 items-center justify-center rounded-full bg-baseline-muted font-mono text-indigo-700 dark:text-indigo-300">
                      {i + 1}
                    </span>
                    <div>
                      <h3 className="font-semibold leading-6">{step}</h3>
                      <p className="mt-0.5 leading-5 text-muted-foreground">
                        {t.details[i]}
                      </p>
                    </div>
                  </li>
                ))}
              </ol>
              <div className="border-t pt-4">
                <LocaleLink
                  className="font-medium text-indigo-700 hover:underline dark:text-indigo-300"
                  href={feedback ? "/submit" : "/submit?tab=feedback"}
                >
                  {feedback ? t.title : t.feedback} →
                </LocaleLink>
              </div>
            </Card>
          </div>
        </>
      )}
    </div>
  );
}
