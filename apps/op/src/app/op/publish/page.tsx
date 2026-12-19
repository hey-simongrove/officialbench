import { redirect } from "next/navigation";
import { isOpAuthenticatedServer } from "@/server/op-auth";
import { listSnapshots } from "@ob/core/snapshot";
import { OpPublishClient } from "@/components/op/op-publish-client";

export const dynamic = "force-dynamic";

export default async function OpPublishPage() {
  if (!(await isOpAuthenticatedServer())) {
    redirect("/op/login");
  }
  const history = await listSnapshots(20);
  return <OpPublishClient initialHistory={history} />;
}
