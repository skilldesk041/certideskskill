import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getSessionUser } from "@/lib/security/session";
import { buildPrivateNoIndexMetadata } from "@/lib/seo/metadata";
import { listFindings } from "@/services/ghost-data/scanner.service";
import { GhostFindingsTableClient } from "@/features/super-admin/components/ghost-findings-table-client";

export const metadata: Metadata = buildPrivateNoIndexMetadata("Orphaned Records");

export default async function OrphansPage() {
  const user = await getSessionUser();
  if (!user || user.role !== "super_admin") redirect("/su");

  const [confirmed, potential] = await Promise.all([
    listFindings({ category: "confirmed_orphan", limitCount: 100 }).catch(() => []),
    listFindings({ category: "potential_orphan", limitCount: 100 }).catch(() => []),
  ]);
  const findings = [...confirmed, ...potential];

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-slate-900">
          Orphaned Records
        </h1>
        <p className="mt-1 text-sm text-slate-600">
          Confirmed and potential orphan records whose parent institute or owner is
          missing.
        </p>
      </div>
      <GhostFindingsTableClient
        title="Orphaned Findings"
        emptyMessage="No orphaned records found. Run a scan from Ghost Data Overview."
        initialFindings={findings}
      />
    </div>
  );
}
