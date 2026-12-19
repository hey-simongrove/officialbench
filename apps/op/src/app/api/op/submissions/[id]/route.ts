import { NextRequest, NextResponse } from "next/server";
import { statuses } from "@ob/contracts/submissions";
import { execSql } from "@ob/core/db";
import { ApiError, apiErrorResponse } from "@ob/core/validation";
import { parseJsonBody, requireOpAuth } from "@/server/op-guard";

export async function PATCH(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    await requireOpAuth(req, true);
    const { id } = await params;
    const { status, adminNote = "" } = await parseJsonBody(req);
    if (
      !/^[1-9]\d*$/.test(id) ||
      typeof status !== "string" ||
      !Object.hasOwn(statuses, status)
    ) {
      throw new ApiError(422, "INVALID_STATUS", "申请或状态无效");
    }
    if (typeof adminNote !== "string" || adminNote.length > 1000) {
      throw new ApiError(422, "INVALID_NOTE", "进度说明最多 1000 字");
    }
    const result = await execSql(
      "UPDATE station_submissions SET status = ?, admin_note = ?, updated_at = UTC_TIMESTAMP(6) WHERE id = ?",
      [status, adminNote.trim() || null, id],
    );
    if (!result.affectedRows)
      throw new ApiError(404, "NOT_FOUND", "找不到该申请");
    return NextResponse.json({ ok: true });
  } catch (err) {
    return apiErrorResponse(err);
  }
}
