import { NextRequest, NextResponse } from "next/server";
import { parseJsonBody, requireOpAuth } from "@/server/op-guard";
import { updateReview } from "@ob/core/tasks";
import { apiErrorResponse } from "@ob/core/validation";

export async function PATCH(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    await requireOpAuth(req, true);
    const { id } = await context.params;
    const body = await parseJsonBody(req);
    const item = await updateReview(id, body);
    return NextResponse.json({ item });
  } catch (err) {
    return apiErrorResponse(err);
  }
}
