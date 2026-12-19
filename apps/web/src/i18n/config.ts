export const LOCALES = ["en", "zh-cn", "zh-tw", "es", "ja"] as const;

export type Locale = (typeof LOCALES)[number];

/**
 * Fallback default language served at the root domain (`/`).
 * To change the root default language, either edit this constant or set
 * `NEXT_PUBLIC_DEFAULT_LOCALE` (e.g. `en`, `zh-cn`, `zh-tw`, `es`, `ja`).
 */
const FALLBACK_DEFAULT_LOCALE: Locale = "zh-cn";

export function isLocale(value: string | null | undefined): value is Locale {
  return Boolean(value && (LOCALES as readonly string[]).includes(value.toLowerCase()));
}

export function normalizeLocale(value: string | null | undefined): Locale {
  const lowered = value?.trim().toLowerCase();
  if (lowered && isLocale(lowered)) return lowered;
  return FALLBACK_DEFAULT_LOCALE;
}

export const DEFAULT_LOCALE: Locale = normalizeLocale(
  process.env.NEXT_PUBLIC_DEFAULT_LOCALE
);

export function defaultCurrencyForLocale(locale: Locale): "CNY" | "USD" {
  return locale === "zh-cn" || locale === "zh-tw" ? "CNY" : "USD";
}

export interface LocaleMeta {
  code: Locale;
  htmlLang: string;
  label: string;
  shortLabel: string;
}

export const LOCALE_META: Record<Locale, LocaleMeta> = {
  en: {
    code: "en",
    htmlLang: "en",
    label: "English",
    shortLabel: "EN",
  },
  "zh-cn": {
    code: "zh-cn",
    htmlLang: "zh-CN",
    label: "简体中文",
    shortLabel: "简",
  },
  "zh-tw": {
    code: "zh-tw",
    htmlLang: "zh-TW",
    label: "繁體中文",
    shortLabel: "繁",
  },
  es: {
    code: "es",
    htmlLang: "es",
    label: "Español",
    shortLabel: "ES",
  },
  ja: {
    code: "ja",
    htmlLang: "ja",
    label: "日本語",
    shortLabel: "日本語",
  },
};
