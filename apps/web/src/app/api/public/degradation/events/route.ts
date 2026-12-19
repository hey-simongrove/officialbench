import { NextResponse } from "next/server";
import {
  getDegradationEvents,
  type DegradationEventType,
} from "@ob/core/degradation";

export const dynamic = "force-dynamic";

const ALLOWED_TYPES = new Set<DegradationEventType>([
  "UPSTREAM_FINDING",
  "SERVING_OUTAGE",
  "SUSPECTED_DEGRADATION",
]);

export async function GET(request: Request) {
  try {
    const url = new URL(request.url);
    const modelId = url.searchParams.get("model") || undefined;
    const rawType = url.searchParams.get("type") as DegradationEventType | null;
    const eventType =
      rawType && ALLOWED_TYPES.has(rawType) ? rawType : undefined;
    const limit = Number(url.searchParams.get("limit") ?? "50");

    const data = await getDegradationEvents({
      modelId,
      eventType,
      limit: Number.isFinite(limit) ? limit : 50,
    });
    return NextResponse.json(data, {
      headers: { "cache-control": "public, max-age=60, stale-while-revalidate=300" },
    });
  } catch (err) {
    console.error("[api/public/degradation/events] error:", err);
    return NextResponse.json(
      { error: "Failed to load degradation events" },
      { status: 500 }
    );
  }
}
