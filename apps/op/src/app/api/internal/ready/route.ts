import { queryRows } from "@ob/core/db";
import { getSecretStore } from "@ob/core/secrets";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const [admin] = await queryRows("SELECT 1 FROM op_admins WHERE disabled = 0 LIMIT 1");
    const [key] = await queryRows("SELECT id, station_id, model_id FROM encrypted_credentials ORDER BY id LIMIT 1");
    if (!admin || !key) throw new Error();
    await getSecretStore().getSecret("mysql:" + key.id, {
      stationId: key.station_id,
      modelId: key.model_id,
    });
    return Response.json({ ready: true });
  } catch {
    return Response.json({ ready: false }, { status: 503 });
  }
}
