import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getSessionUser } from "@/lib/security/session";
import { GhostDataControlCenter } from "@/features/super-admin/components/ghost-data-control-center";

export const metadata: Metadata = {
  title: "Ghost Data Control Center",
  robots: { index: false, follow: false },
};

export default async function SuGhostDataControlCenterPage() {
  const user = await getSessionUser();
  if (!user || user.role !== "super_admin") redirect("/su");

  return <GhostDataControlCenter />;
}
