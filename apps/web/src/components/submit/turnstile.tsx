"use client";

import Script from "next/script";
import { useEffect, useRef, useState } from "react";
import { useTheme } from "next-themes";
import { Button } from "@ob/ui/button";
import { useI18n } from "@/components/i18n/i18n-provider";

declare global {
  interface Window {
    turnstile?: {
      render(container: HTMLElement, options: Record<string, unknown>): string;
      remove(id: string): void;
    };
  }
}

export function Turnstile({
  siteKey,
  onToken,
}: {
  siteKey?: string;
  onToken: (token: string) => void;
}) {
  const { resolvedTheme } = useTheme();
  const {
    dict: { submit: t },
  } = useI18n();
  const ref = useRef<HTMLDivElement>(null);
  const [ready, setReady] = useState(false);
  const [failed, setFailed] = useState(false);
  const [retry, setRetry] = useState(0);

  useEffect(() => {
    const api = window.turnstile;
    if (!ready || !ref.current || !api || !siteKey || !resolvedTheme) return;
    const fail = () => {
      onToken("");
      setFailed(true);
    };
    const id = api.render(ref.current, {
      sitekey: siteKey,
      action: "station_submission",
      theme: resolvedTheme,
      size: ref.current.clientWidth < 300 ? "compact" : "flexible",
      callback: (value: string) => {
        setFailed(false);
        onToken(value);
      },
      "expired-callback": () => onToken(""),
      "error-callback": fail,
      "timeout-callback": fail,
    });
    return () => {
      api.remove(id);
      onToken("");
    };
  }, [ready, siteKey, resolvedTheme, retry, onToken]);

  if (!siteKey)
    return (
      <p role="alert" className="text-destructive">
        {t.unavailable}
      </p>
    );
  return (
    <>
      <Script
        key={retry}
        src={
          "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit" +
          (retry && !ready ? "&retry=" + retry : "")
        }
        onReady={() => setReady(true)}
        onError={() => setFailed(true)}
      />
      <div className="max-w-[340px]" ref={ref} />
      {failed && (
        <div role="alert" className="flex items-center gap-2 text-destructive">
          {t.unavailable}
          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={() => {
              setFailed(false);
              setRetry((n) => n + 1);
            }}
          >
            {t.retry}
          </Button>
        </div>
      )}
    </>
  );
}
