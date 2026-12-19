import { redirect } from "next/navigation";
import { isOpAuthenticatedServer } from "@/server/op-auth";
import { OpSubmissionsClient } from "@/components/op/op-submissions-client";

export const dynamic = "force-dynamic";
export default async function OpSubmissionsPage() {
  if (!(await isOpAuthenticatedServer())) redirect("/op/login");
  return <OpSubmissionsClient />;
}
