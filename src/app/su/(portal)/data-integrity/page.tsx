import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getSessionUser } from "@/lib/security/session";
import { buildPrivateNoIndexMetadata } from "@/lib/seo/metadata";
import {
  getLatestCompletedScan,
  listFindings,
} from "@/services/ghost-data/scanner.service";
import { GhostDataOverviewClient } from "@/features/super-admin/components/ghost-data/ghost-data-overview-client";

export const metadata: Metadata = buildPrivateNoIndexMetadata("Ghost Data Overview");

export default async function GhostDataOverviewPage() {
  const user = await getSessionUser();
  if (!user || user.role !== "super_admin") {
    redirect("/su");
  }

  const latestScan = await getLatestCompletedScan().catch(() => null);
  const findings = latestScan
    ? await listFindings({ scanId: latestScan.id, limitCount: 100 }).catch(() => [])
    : [];

  return (
    <GhostDataOverviewClient
      initialLatestScan={latestScan}
      initialFindings={findings}
    />
  );
}
