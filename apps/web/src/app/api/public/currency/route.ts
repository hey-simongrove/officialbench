import { NextRequest, NextResponse } from "next/server";
import {
  CURRENCY_COOKIE_NAME,
  parseDisplayCurrency,
} from "@/server/currency";

export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  const body = (await req.json().catch(() => null)) as {
    currency?: string;
  } | null;
  const currency = parseDisplayCurrency(body?.currency);
  const res = NextResponse.json({ currency });
  res.cookies.set(CURRENCY_COOKIE_NAME, currency, {
    path: "/",
    maxAge: 60 * 60 * 24 * 365,
    sameSite: "lax",
  });
  return res;
}
