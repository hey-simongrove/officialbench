import { isProbeRegion } from "@ob/contracts/probe-region";
import { NextRequest, NextResponse } from "next/server";
import { apiErrorResponse } from "@ob/core/public-read";
import { readPublicSnapshotForCurrency } from "@/server/currency";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  try {
    const snapshotId = req.nextUrl.searchParams.get("snapshotId") ?? undefined;
    const region = req.nextUrl.searchParams.get("region");
    if (region !== null && !isProbeRegion(region)) {
      return NextResponse.json(
        { error: { code: "VALIDATION_ERROR", message: "无效的探针地区" } },
        { status: 400 }
      );
    }
    const explicitCurrency = req.nextUrl.searchParams.get("currency");
    const { snapshot, currency } = await readPublicSnapshotForCurrency(
      snapshotId,
      explicitCurrency,
      region ?? undefined
    );
    if (snapshotId && !snapshot) {
      return NextResponse.json(
        { error: { code: "NOT_FOUND", message: "指定快照版本不存在" } },
        { status: 404 }
      );
    }
    return NextResponse.json({ snapshot, currency });
  } catch (err) {
    return apiErrorResponse(err);
  }
}
