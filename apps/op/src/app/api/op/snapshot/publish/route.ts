import { NextRequest, NextResponse } from "next/server";
import { parseJsonBody, requireOpAuth } from "@/server/op-guard";
import { publishSnapshot } from "@ob/core/snapshot";
import { ApiError, apiErrorResponse } from "@ob/core/validation";

export async function POST(req: NextRequest) {
  try {
    await requireOpAuth(req, true);
    const body = await parseJsonBody<{ previewId?: string }>(req);
    if (typeof body.previewId !== "string" || !body.previewId.trim()) {
      throw new ApiError(422, "VALIDATION_ERROR", "previewId 必填");
    }
    const result = await publishSnapshot(body.previewId.trim());
    return NextResponse.json(result);
  } catch (err) {
    return apiErrorResponse(err);
  }
}
