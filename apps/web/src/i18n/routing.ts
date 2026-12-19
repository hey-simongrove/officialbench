import type { Metadata } from "next";
import {
  DEFAULT_LOCALE,
  LOCALES,
  LOCALE_META,
  isLocale,
  type Locale,
} from "./config";

export function stripLocalePrefix(pathname: string): {
  locale: Locale;
  pathname: string;
  hasExplicitPrefix: boolean;
} {
  const normalized = pathname.startsWith("/") ? pathname : `/${pathname}`;
  const segments = normalized.split("/");
  const first = segments[1]?.toLowerCase();

  if (first && isLocale(first)) {
    const rest = `/${segments.slice(2).join("/")}`;
    return {
      locale: first,
      pathname: rest === "" ? "/" : rest,
      hasExplicitPrefix: true,
    };
  }

  return {
    locale: DEFAULT_LOCALE,
    pathname: normalized,
    hasExplicitPrefix: false,
  };
}

/**
 * Prefix an internal path with the target locale when it is not `DEFAULT_LOCALE`.
 * Preserves query strings, hashes, and leaves external / hash-only URLs untouched.
 */
export function localizeHref(href: string, locale: Locale): string {
  if (
    !href ||
    href.startsWith("#") ||
    href.startsWith("http://") ||
    href.startsWith("https://") ||
    href.startsWith("mailto:")
  ) {
    return href;
  }

  const match = href.match(/^([^?#]*)(\?[^#]*)?(#.*)?$/);
  const rawPath = match?.[1] ?? href;
  const search = match?.[2] ?? "";
  const hash = match?.[3] ?? "";

  const { pathname: cleanPath } = stripLocalePrefix(rawPath || "/");

  if (locale === DEFAULT_LOCALE) {
    return `${cleanPath}${search}${hash}`;
  }

  const prefixed = cleanPath === "/" ? `/${locale}` : `/${locale}${cleanPath}`;
  return `${prefixed}${search}${hash}`;
}

export function switchLocaleHref(
  currentPathname: string,
  currentSearch: string,
  targetLocale: Locale
): string {
  const { pathname } = stripLocalePrefix(currentPathname || "/");
  const normalizedSearch =
    currentSearch && !currentSearch.startsWith("?")
      ? `?${currentSearch}`
      : currentSearch;
  return localizeHref(`${pathname}${normalizedSearch}`, targetLocale);
}

/**
 * Builds SEO `alternates` (`canonical` + `hreflang` map) for any unprefixed route path.
 */
export function buildLocaleAlternates(
  pathname: string,
  locale: Locale
): Metadata["alternates"] {
  const { pathname: cleanPath } = stripLocalePrefix(pathname);
  const languages: Record<string, string> = {};

  for (const loc of LOCALES) {
    languages[LOCALE_META[loc].htmlLang] = localizeHref(cleanPath, loc);
  }
  languages["x-default"] = localizeHref(cleanPath, DEFAULT_LOCALE);

  return {
    canonical: localizeHref(cleanPath, locale),
    languages,
  };
}
