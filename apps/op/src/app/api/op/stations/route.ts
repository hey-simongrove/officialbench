import { NextRequest, NextResponse } from "next/server";
import { createStation, listStations } from "@ob/core/catalog";
import { parseJsonBody, requireOpAuth } from "@/server/op-guard";
import { apiErrorResponse } from "@ob/core/validation";

export async function GET(req: NextRequest) {
  try {
    await requireOpAuth(req, false);
    const items = await listStations();
    return NextResponse.json({ items });
  } catch (err) {
    return apiErrorResponse(err);
  }
}

export async function POST(req: NextRequest) {
  try {
    await requireOpAuth(req, true);
    const body = await parseJsonBody(req);
    const item = await createStation(body);
    return NextResponse.json({ item }, { status: 201 });
  } catch (err) {
    return apiErrorResponse(err);
  }
}
