import { redirect } from "next/navigation";
import { isOpAuthenticatedServer } from "@/server/op-auth";
import { listModels, listStations } from "@ob/core/catalog";
import { listProbes } from "@ob/core/tasks";
import { OpProbesClient } from "@/components/op/op-probes-client";

export const dynamic = "force-dynamic";

export default async function OpProbesPage() {
  if (!(await isOpAuthenticatedServer())) {
    redirect("/op/login");
  }
  const [probeData, stations, models] = await Promise.all([
    listProbes({ limit: 50 }),
    listStations(),
    listModels(),
  ]);
  return (
    <OpProbesClient
      initialItems={probeData.items}
      initialNextCursor={probeData.nextCursor ?? null}
      stations={stations.map((s) => ({ id: s.id, slug: s.slug, name: s.name }))}
      models={models.map((m) => ({ id: m.id, displayName: m.displayName }))}
    />
  );
}
