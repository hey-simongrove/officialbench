import { NextRequest, NextResponse } from "next/server";
import { applyStationModel } from "@ob/core/catalog";
import { parseJsonBody, requireOpAuth } from "@/server/op-guard";
import { apiErrorResponse } from "@ob/core/validation";

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ id: string; modelId: string }> }
) {
  try {
    await requireOpAuth(req, true);
    const { id, modelId } = await context.params;
    const body = await parseJsonBody(req);
    const result = await applyStationModel(id, modelId, body);
    return NextResponse.json(result);
  } catch (err) {
    return apiErrorResponse(err);
  }
}
