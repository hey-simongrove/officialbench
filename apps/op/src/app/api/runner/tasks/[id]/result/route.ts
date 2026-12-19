import { NextRequest, NextResponse } from "next/server";
import type { ReportResultRequest } from "@ob/contracts/runner";
import { verifyRunnerAuth } from "@/server/op-auth";
import { parseJsonBody } from "@/server/op-guard";
import { reportTaskResult } from "@ob/core/tasks";
import { ApiError, apiErrorResponse } from "@ob/core/validation";

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const auth = verifyRunnerAuth(req);
    if (!auth.ok) {
      throw new ApiError(401, "UNAUTHORIZED", "Runner 身份校验失败");
    }
    const { id } = await context.params;
    const body = await parseJsonBody<ReportResultRequest>(req);
    const result = await reportTaskResult(id, auth.runnerId, body);
    return NextResponse.json(result);
  } catch (err) {
    return apiErrorResponse(err);
  }
}
