import { NextRequest, NextResponse } from "next/server";
import { parseJsonBody, requireOpAuth } from "@/server/op-guard";
import { createManualRetest } from "@ob/core/tasks";
import { apiErrorResponse } from "@ob/core/validation";

export async function POST(req: NextRequest) {
  try {
    await requireOpAuth(req, true);
    const body = await parseJsonBody<{
      parentTaskId: string;
      reason: string;
      clientRequestId: string;
    }>(req);
    const result = await createManualRetest(body);
    return NextResponse.json(result, { status: 202 });
  } catch (err) {
    return apiErrorResponse(err);
  }
}
