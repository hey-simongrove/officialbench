import { ApiError } from "@ob/core/validation";

const site = process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY?.trim();
const secret = process.env.TURNSTILE_SECRET_KEY?.trim();
const testing = [site, secret].some(value => /^[123]x0{10}/.test(value ?? ""));
export const turnstileSiteKey =
  secret && (!testing || process.env.NODE_ENV === "development") ? site : undefined;

export async function verifyTurnstile(token: string) {
  const unavailable = new ApiError(503, "TURNSTILE_UNAVAILABLE", "人机验证暂不可用，请稍后重试");
  if (!turnstileSiteKey || !secret) throw unavailable;
  let result: { success: boolean; action?: string };
  try {
    const response = await fetch("https://challenges.cloudflare.com/turnstile/v0/siteverify", {
      method: "POST",
      body: new URLSearchParams({ secret, response: token }),
      signal: AbortSignal.timeout(10000),
      cache: "no-store",
    });
    if (!response.ok) throw unavailable;
    result = await response.json();
  } catch {
    throw unavailable;
  }
  if (!result.success || (!testing && result.action !== "station_submission")) {
    throw new ApiError(422, "TURNSTILE_FAILED", "人机验证失败或已过期，请重新验证");
  }
}
