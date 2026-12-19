import { NextResponse } from "next/server";
import { getModelDriftHistory } from "@ob/core/degradation";

export const dynamic = "force-dynamic";

export async function GET(
  request: Request,
  context: { params: Promise<{ slug: string }> }
) {
  try {
    const { slug } = await context.params;
    const url = new URL(request.url);
    const limit = Number(url.searchParams.get("limit") ?? "60");
    const data = await getModelDriftHistory(
      decodeURIComponent(slug),
      Number.isFinite(limit) ? limit : 60
    );
    return NextResponse.json(data, {
      headers: { "cache-control": "public, max-age=60, stale-while-revalidate=300" },
    });
  } catch (err) {
    console.error("[api/public/degradation/models/[slug]/history] error:", err);
    return NextResponse.json(
      { error: "Failed to load model drift history" },
      { status: 500 }
    );
  }
}
