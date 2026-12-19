import { NextRequest, NextResponse } from "next/server";
import { updateModel } from "@ob/core/catalog";
import { parseJsonBody, requireOpAuth } from "@/server/op-guard";
import { apiErrorResponse } from "@ob/core/validation";

export async function PATCH(
  req: NextRequest,
  context: { params: Promise<{ modelId: string }> }
) {
  try {
    await requireOpAuth(req, true);
    const { modelId } = await context.params;
    const body = await parseJsonBody(req);
    const item = await updateModel(modelId, body);
    return NextResponse.json({ item });
  } catch (err) {
    return apiErrorResponse(err);
  }
}
