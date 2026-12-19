import { NextRequest, NextResponse } from "next/server";
import { upsertStationModel } from "@ob/core/catalog";
import { parseJsonBody, requireOpAuth } from "@/server/op-guard";
import { apiErrorResponse } from "@ob/core/validation";

export async function PUT(
  req: NextRequest,
  context: { params: Promise<{ id: string; modelId: string }> }
) {
  try {
    await requireOpAuth(req, true);
    const { id, modelId } = await context.params;
    const body = await parseJsonBody(req);
    const item = await upsertStationModel(id, modelId, body);
    return NextResponse.json({ item });
  } catch (err) {
    return apiErrorResponse(err);
  }
}
