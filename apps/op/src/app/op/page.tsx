import { redirect } from "next/navigation";
import { isOpAuthenticatedServer } from "@/server/op-auth";

export const dynamic = "force-dynamic";

export default async function OpIndexPage() {
  const authed = await isOpAuthenticatedServer();
  redirect(authed ? "/op/stations" : "/op/login");
}
