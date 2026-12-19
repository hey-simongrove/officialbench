import { NextRequest, NextResponse } from "next/server";
import type { RenewTaskRequest } from "@ob/contracts/runner";
import { verifyRunnerAuth } from "@/server/op-auth";
import { parseJsonBody } from "@/server/op-guard";
import { renewTaskLease } from "@ob/core/tasks";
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
    const body = await parseJsonBody<RenewTaskRequest>(req);
    const result = await renewTaskLease(id, auth.runnerId, Number(body.leaseEpoch));
    return NextResponse.json(result);
  } catch (err) {
    return apiErrorResponse(err);
  }
}
