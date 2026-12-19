import { redirect } from "next/navigation";
import { isOpAuthenticatedServer } from "@/server/op-auth";
import { listStations } from "@ob/core/catalog";
import { OpStationsClient } from "@/components/op/op-stations-client";

export const dynamic = "force-dynamic";

export default async function OpStationsPage() {
  if (!(await isOpAuthenticatedServer())) {
    redirect("/op/login");
  }
  const initialStations = await listStations();
  return <OpStationsClient initialStations={initialStations} />;
}
