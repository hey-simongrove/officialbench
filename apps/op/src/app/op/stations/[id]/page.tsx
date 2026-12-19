import { redirect } from "next/navigation";
import { isOpAuthenticatedServer } from "@/server/op-auth";
import { getStation } from "@ob/core/catalog";
import { OpStationDetailClient } from "@/components/op/op-station-detail-client";

export const dynamic = "force-dynamic";

export default async function OpStationDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  if (!(await isOpAuthenticatedServer())) {
    redirect("/op/login");
  }
  const { id } = await params;
  const station = await getStation(id);

  return <OpStationDetailClient initialStation={station} />;
}
