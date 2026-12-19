import { GUANGZHOU } from "@ob/contracts/probe-region";
import { queryRows } from "@ob/core/db";

export const dynamic = "force-dynamic";

// Loopback only (blocked by nginx). Unlike public reads, never hide a database error.
export async function GET() {
  const [head] = await queryRows(
    `SELECT h.snapshot_id, s.state
     FROM snapshot_head h LEFT JOIN snapshots s
       ON s.id = h.snapshot_id AND s.region = h.region
     WHERE h.region = ?`,
    [GUANGZHOU],
  );
  if (!head || (head.snapshot_id && head.state !== "published")) {
    return new Response(null, { status: 503 });
  }
  return Response.json({ empty: head.snapshot_id === null });
}
