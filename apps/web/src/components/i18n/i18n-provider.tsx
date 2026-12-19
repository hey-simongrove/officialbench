"use client";

import React, { createContext, useContext, useMemo } from "react";
import Link, { type LinkProps } from "next/link";
import {
  DEFAULT_LOCALE,
  getDictionary,
  localizeHref,
  type Dictionary,
  type Locale,
} from "@/i18n";

interface I18nContextValue {
  locale: Locale;
  dict: Dictionary;
  lp: (href: string) => string;
}

const I18nContext = createContext<I18nContextValue>({
  locale: DEFAULT_LOCALE,
  dict: getDictionary(DEFAULT_LOCALE),
  lp: (href) => localizeHref(href, DEFAULT_LOCALE),
});

export function I18nProvider({
  locale,
  children,
}: {
  locale: Locale;
  children: React.ReactNode;
}) {
  const value = useMemo<I18nContextValue>(
    () => ({
      locale,
      dict: getDictionary(locale),
      lp: (href: string) => localizeHref(href, locale),
    }),
    [locale]
  );

  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
}

export function useI18n(): I18nContextValue {
  return useContext(I18nContext);
}

type LocaleLinkProps = Omit<
  React.AnchorHTMLAttributes<HTMLAnchorElement>,
  keyof LinkProps
> &
  LinkProps & {
    href: string;
    children?: React.ReactNode;
  };

export function LocaleLink({ href, ...rest }: LocaleLinkProps) {
  const { lp } = useI18n();
  return <Link href={lp(href)} {...rest} />;
}
