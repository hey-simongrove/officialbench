import { NextResponse } from "next/server";
import { getDegradationModelsOverview } from "@ob/core/degradation";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const data = await getDegradationModelsOverview();
    return NextResponse.json(data, {
      headers: { "cache-control": "public, max-age=60, stale-while-revalidate=300" },
    });
  } catch (err) {
    console.error("[api/public/degradation/models] error:", err);
    return NextResponse.json(
      { error: "Failed to load model degradation overview" },
      { status: 500 }
    );
  }
}
