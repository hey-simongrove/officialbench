import { NextRequest, NextResponse } from "next/server";
import type { TaskSource } from "@ob/contracts/public";
import { requireOpAuth } from "@/server/op-guard";
import { listProbes } from "@ob/core/tasks";
import { apiErrorResponse } from "@ob/core/validation";

export async function GET(req: NextRequest) {
  try {
    await requireOpAuth(req, false);
    const sp = req.nextUrl.searchParams;
    const sourceRaw = sp.get("source");
    const source: TaskSource | undefined =
      sourceRaw === "scheduled" || sourceRaw === "manual"
        ? sourceRaw
        : undefined;
    const data = await listProbes({
      stationId: sp.get("stationId") || undefined,
      modelId: sp.get("modelId") || undefined,
      source,
      cursor: sp.get("cursor") || undefined,
    });
    return NextResponse.json(data);
  } catch (err) {
    return apiErrorResponse(err);
  }
}
