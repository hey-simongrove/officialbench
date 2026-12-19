import type { Metadata } from "next";
import Script from "next/script";
import { notFound } from "next/navigation";
import { GeistSans } from "geist/font/sans";
import { GeistMono } from "geist/font/mono";
import "../globals.css";
import { ThemeProvider } from "@ob/ui/theme-provider";
import { TooltipProvider } from "@ob/ui/tooltip";
import { readPageSnapshot } from "@/server/currency";
import { loadNavModels } from "@/server/model-profiles";
import { SnapshotProvider } from "@/components/snapshot-provider";
import { I18nProvider } from "@/components/i18n/i18n-provider";
import { Navbar } from "@/components/layout/navbar";
import { Footer } from "@/components/layout/footer";
import { LOCALE_META, isLocale } from "@/i18n";
import { site } from "@/server/seo";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  metadataBase: site,
  applicationName: "OfficialBench",
  robots: { "max-image-preview": "large" },
};

const DEFAULT_UMAMI_WEBSITE_ID = "416bfdcd-18b1-4a4e-8ec5-cb0e0c12b887";

export default async function LocaleRootLayout({
  children,
  params,
}: Readonly<{
  children: React.ReactNode;
  params: Promise<{ locale: string }>;
}>) {
  const { locale: rawLocale } = await params;
  if (!isLocale(rawLocale)) {
    notFound();
  }
  const locale = rawLocale.toLowerCase() as typeof rawLocale;
  const [{ snapshot, currency }, navModels] = await Promise.all([
    readPageSnapshot(),
    loadNavModels(),
  ]);

  const umamiWebsiteId = (
    process.env.NEXT_PUBLIC_UMAMI_WEBSITE_ID ?? DEFAULT_UMAMI_WEBSITE_ID
  ).trim();

  return (
    <html
      lang={LOCALE_META[locale].htmlLang}
      suppressHydrationWarning
      className={`${GeistSans.variable} ${GeistMono.variable}`}
    >
      <body className="min-h-screen bg-background font-sans text-foreground flex flex-col">
        {umamiWebsiteId && (
          <Script
            src="/stats/script.js"
            data-website-id={umamiWebsiteId}
            data-host-url="/stats"
            strategy="afterInteractive"
          />
        )}
        <ThemeProvider
          attribute="class"
          defaultTheme="light"
          enableSystem={false}
          disableTransitionOnChange
        >
          <I18nProvider locale={locale}>
            <TooltipProvider delayDuration={120}>
              <SnapshotProvider snapshot={snapshot} currency={currency}>
                <Navbar models={navModels} />
                <main className="flex-1 min-w-0">{children}</main>
                <Footer />
              </SnapshotProvider>
            </TooltipProvider>
          </I18nProvider>
        </ThemeProvider>
      </body>
    </html>
  );
}
