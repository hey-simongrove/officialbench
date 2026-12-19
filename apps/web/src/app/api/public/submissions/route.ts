import {
  hashSubmissionIp,
  insertSubmission,
  parseSubmission,
} from "@ob/core/submission-db";
import { apiErrorResponse } from "@ob/core/validation";
import { verifyTurnstile } from "@/server/turnstile";
import { isIP } from "node:net";

function requestIp(request: Request) {
  const candidates = [
    request.headers.get("cf-connecting-ip"),
    request.headers.get("x-real-ip"),
    request.headers.get("x-forwarded-for")?.split(",").at(-1),
  ];
  for (const candidate of candidates) {
    const ip = candidate?.trim();
    if (ip && isIP(ip)) return ip;
  }
  return "unknown";
}

function secondsUntilShanghaiMidnight() {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: "Asia/Shanghai",
    year: "numeric",
    month: "numeric",
    day: "numeric",
  }).formatToParts(new Date());
  const part = (type: string) => Number(parts.find((p) => p.type === type)?.value);
  return Math.ceil(
    (Date.UTC(part("year"), part("month") - 1, part("day") + 1) - Date.now()) /
      1000,
  );
}

export async function POST(request: Request) {
  try {
    const input = parseSubmission(await request.json().catch(() => null));
    await verifyTurnstile(input.turnstileToken);
    const result = await insertSubmission(
      input,
      hashSubmissionIp(requestIp(request)),
    );
    if (result.limited) {
      const retryAfter = secondsUntilShanghaiMidnight();
      return Response.json(
        {
          error: {
            code: "DAILY_SUBMISSION_LIMIT",
            message: "当前 IP 今日提交次数已达上限，请明天再试",
          },
        },
        {
          status: 429,
          headers: {
            "Cache-Control": "no-store",
            "Retry-After": String(retryAfter),
          },
        },
      );
    }
    return Response.json(result, {
      status: 201,
      headers: { "Cache-Control": "no-store" },
    });
  } catch (err) {
    return apiErrorResponse(err);
  }
}
