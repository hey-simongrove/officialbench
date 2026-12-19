import { NextRequest, NextResponse } from "next/server";
import { statuses } from "@ob/contracts/submissions";
import { queryRows } from "@ob/core/db";
import { ApiError, apiErrorResponse } from "@ob/core/validation";
import { requireOpAuth } from "@/server/op-guard";

export async function GET(req: NextRequest) {
  try {
    await requireOpAuth(req);
    const params = req.nextUrl.searchParams;
    const status = params.get("status");
    const search = params.get("q")?.trim().slice(0, 160);
    const page = Number(params.get("page") || 1);
    if (
      !Number.isSafeInteger(page) ||
      page < 1 ||
      (status && !Object.hasOwn(statuses, status))
    ) {
      throw new ApiError(422, "INVALID_FILTER", "筛选条件无效");
    }
    const filters: string[] = [];
    const args: string[] = [];
    if (status) {
      filters.push("status = ?");
      args.push(status);
    }
    if (search) {
      filters.push(
        "(INSTR(site_name, ?) OR INSTR(website_url, ?) OR INSTR(email, ?) OR INSTR(qq, ?))",
      );
      args.push(search, search, search, search);
    }
    const where = filters.length ? "WHERE " + filters.join(" AND ") : "";
    const rows = await queryRows(
      `SELECT id, site_name, website_url, api_types, groups_json, description, payment_methods,
              refund_policy, invoice_policy, payment_note, email, qq, extra_info, status,
              admin_note, created_at, updated_at, expires_at
         FROM station_submissions ${where}
        ORDER BY created_at DESC, id DESC LIMIT 21 OFFSET ?`,
      [...args, (page - 1) * 20],
    );
    return NextResponse.json(
      { rows: rows.slice(0, 20), hasMore: rows.length > 20 },
      {
        headers: { "Cache-Control": "private, no-store" },
      },
    );
  } catch (err) {
    if ((err as { code?: string })?.code === "ER_NO_SUCH_TABLE") {
      return apiErrorResponse(
        new ApiError(
          503,
          "MIGRATION_REQUIRED",
          "请先在 OP 数据库执行站长入驻迁移 004",
        ),
      );
    }
    return apiErrorResponse(err);
  }
}
