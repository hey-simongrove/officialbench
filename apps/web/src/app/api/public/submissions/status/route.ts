import { lookupSubmission } from "@ob/core/submission-db";
import { apiErrorResponse } from "@ob/core/validation";

export async function POST(request: Request) {
  try {
    const body = await request.json().catch(() => null);
    const data = await lookupSubmission(body?.credential);
    return Response.json(data, {
      headers: { "Cache-Control": "private, no-store" },
    });
  } catch (err) {
    return apiErrorResponse(err);
  }
}
