import { redirect } from "next/navigation";
import { isOpAuthenticatedServer } from "@/server/op-auth";
import { listModels } from "@ob/core/catalog";
import { OpModelsClient } from "@/components/op/op-models-client";

export const dynamic = "force-dynamic";

export default async function OpModelsPage() {
  if (!(await isOpAuthenticatedServer())) {
    redirect("/op/login");
  }
  const models = await listModels();
  return <OpModelsClient initialModels={models} />;
}
