import { NextRequest, NextResponse } from "next/server";
import type { Leg } from "@ob/contracts/public";
import { verifyRunnerAuth } from "@/server/op-auth";
import { parseJsonBody } from "@/server/op-guard";
import { skipTaskStepLeg } from "@ob/core/tasks";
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
    const body = await parseJsonBody<{
      leaseEpoch: number;
      step: number;
      leg: Leg;
      reason: string;
    }>(req);
    const result = await skipTaskStepLeg(
      id,
      auth.runnerId,
      Number(body.leaseEpoch),
      Number(body.step),
      body.leg,
      String(body.reason ?? "skipped")
    );
    return NextResponse.json(result);
  } catch (err) {
    return apiErrorResponse(err);
  }
}
