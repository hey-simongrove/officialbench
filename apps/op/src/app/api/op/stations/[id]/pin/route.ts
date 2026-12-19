import { NextRequest, NextResponse } from "next/server";
import { setStationPinned } from "@ob/core/catalog";
import { parseJsonBody, requireOpAuth } from "@/server/op-guard";
import { apiErrorResponse } from "@ob/core/validation";

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    await requireOpAuth(req, true);
    const { id } = await context.params;
    const body = await parseJsonBody(req);
    const items = await setStationPinned(id, body);
    return NextResponse.json({ items });
  } catch (err) {
    return apiErrorResponse(err);
  }
}
