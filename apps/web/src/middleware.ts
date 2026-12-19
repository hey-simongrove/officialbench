import { NextRequest, NextResponse } from "next/server";
import { DEFAULT_LOCALE, isLocale } from "./i18n/config";

export function middleware(request: NextRequest) {
  const { pathname } = request.nextUrl;
  const prefix = pathname.split("/")[1];
  const locale = prefix.toLowerCase();
  if (isLocale(locale) && prefix !== locale) {
    const url = request.nextUrl.clone();
    url.pathname = pathname.replace(prefix, locale);
    return NextResponse.redirect(url, 308);
  }

  const headers = new Headers(request.headers);
  headers.set("x-ob-locale", isLocale(locale) ? locale : DEFAULT_LOCALE);
  return NextResponse.next({ request: { headers } });
}

export const config = {
  matcher: [
    "/((?!api|stats|_next/static|_next/image|brand|favicon\\.ico|icon\\.svg|robots\\.txt|sitemap\\.xml|.*\\.(?:svg|png|jpg|jpeg|gif|webp|ico|css|js|map|woff2?|ttf|eot|txt|xml)$).*)",
  ],
};
