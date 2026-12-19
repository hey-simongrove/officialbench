import { NextRequest, NextResponse } from "next/server";
import { getStation, updateStation } from "@ob/core/catalog";
import { parseJsonBody, requireOpAuth } from "@/server/op-guard";
import { apiErrorResponse } from "@ob/core/validation";

export async function GET(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    await requireOpAuth(req, false);
    const { id } = await context.params;
    const item = await getStation(id);
    return NextResponse.json({ item });
  } catch (err) {
    return apiErrorResponse(err);
  }
}

export async function PATCH(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    await requireOpAuth(req, true);
    const { id } = await context.params;
    const body = await parseJsonBody(req);
    const item = await updateStation(id, body);
    return NextResponse.json({ item });
  } catch (err) {
    return apiErrorResponse(err);
  }
}
