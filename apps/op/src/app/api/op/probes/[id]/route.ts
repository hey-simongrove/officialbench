import { NextRequest, NextResponse } from "next/server";
import { requireOpAuth } from "@/server/op-guard";
import { getProbeDetail } from "@ob/core/tasks";
import { apiErrorResponse } from "@ob/core/validation";

export async function GET(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    await requireOpAuth(req, false);
    const { id } = await context.params;
    const item = await getProbeDetail(id);
    return NextResponse.json({ item });
  } catch (err) {
    return apiErrorResponse(err);
  }
}
