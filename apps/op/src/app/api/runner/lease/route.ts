import { NextRequest, NextResponse } from "next/server";
import { verifyRunnerAuth } from "@/server/op-auth";
import { leaseNextTask } from "@ob/core/tasks";
import { ApiError, apiErrorResponse } from "@ob/core/validation";

export async function POST(req: NextRequest) {
  try {
    const auth = verifyRunnerAuth(req);
    if (!auth.ok) {
      throw new ApiError(401, "UNAUTHORIZED", "Runner 身份校验失败");
    }
    const lease = await leaseNextTask(auth.runnerId, new Date(), auth.region);
    if (!lease) {
      return new NextResponse(null, { status: 204 });
    }
    return NextResponse.json(lease);
  } catch (err) {
    return apiErrorResponse(err);
  }
}
