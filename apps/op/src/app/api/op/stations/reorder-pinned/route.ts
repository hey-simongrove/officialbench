import { NextRequest, NextResponse } from "next/server";
import { reorderPinnedStations } from "@ob/core/catalog";
import { parseJsonBody, requireOpAuth } from "@/server/op-guard";
import { apiErrorResponse } from "@ob/core/validation";

export async function POST(req: NextRequest) {
  try {
    await requireOpAuth(req, true);
    const body = await parseJsonBody(req);
    const items = await reorderPinnedStations(body.stationIds);
    return NextResponse.json({ items });
  } catch (err) {
    return apiErrorResponse(err);
  }
}
