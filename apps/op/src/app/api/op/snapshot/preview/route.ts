import { GUANGZHOU, isProbeRegion } from "@ob/contracts/probe-region";
import { NextRequest, NextResponse } from "next/server";
import { requireOpAuth } from "@/server/op-guard";
import { createSnapshotPreview, listSnapshots } from "@ob/core/snapshot";
import { ApiError, apiErrorResponse } from "@ob/core/validation";

function snapshotRegion(req: NextRequest) {
  const region = req.nextUrl.searchParams.get("region") ?? GUANGZHOU;
  if (!isProbeRegion(region)) {
    throw new ApiError(400, "VALIDATION_ERROR", "无效的探针地区");
  }
  return region;
}

export async function GET(req: NextRequest) {
  try {
    await requireOpAuth(req, false);
    const items = await listSnapshots(20, snapshotRegion(req));
    return NextResponse.json({ items });
  } catch (err) {
    return apiErrorResponse(err);
  }
}

export async function POST(req: NextRequest) {
  try {
    await requireOpAuth(req, true);
    const preview = await createSnapshotPreview(undefined, snapshotRegion(req));
    return NextResponse.json(preview);
  } catch (err) {
    return apiErrorResponse(err);
  }
}
