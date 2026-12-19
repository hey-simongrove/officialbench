import type { Locale } from "./config";
import { zhCn, type Dictionary } from "./dictionaries/zh-cn";
import { en } from "./dictionaries/en";
import { zhTw } from "./dictionaries/zh-tw";
import { es } from "./dictionaries/es";
import { ja } from "./dictionaries/ja";

export {
  DEFAULT_LOCALE,
  LOCALES,
  LOCALE_META,
  defaultCurrencyForLocale,
  isLocale,
  normalizeLocale,
  type Locale,
  type LocaleMeta,
} from "./config";

export {
  buildLocaleAlternates,
  localizeHref,
  stripLocalePrefix,
  switchLocaleHref,
} from "./routing";

export type { Dictionary } from "./dictionaries/zh-cn";

const DICTIONARIES: Record<Locale, Dictionary> = {
  "zh-cn": zhCn,
  en,
  "zh-tw": zhTw,
  es,
  ja,
};

export function getDictionary(locale: Locale): Dictionary {
  return DICTIONARIES[locale] ?? zhCn;
}

/** Simple `{key}` interpolation helper for dictionary templates. */
export function fmt(
  template: string,
  vars: Record<string, string | number>
): string {
  return template.replace(/\{(\w+)\}/g, (_, key: string) =>
    key in vars ? String(vars[key]) : `{${key}}`
  );
}
