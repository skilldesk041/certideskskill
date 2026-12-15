import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getSessionUser } from "@/lib/security/session";
import { buildPrivateNoIndexMetadata } from "@/lib/seo/metadata";
import { listFindings } from "@/services/ghost-data/scanner.service";
import { GhostFindingsTableClient } from "@/features/super-admin/components/ghost-findings-table-client";

export const metadata: Metadata = buildPrivateNoIndexMetadata("Broken References");

export default async function BrokenReferencesPage() {
  const user = await getSessionUser();
  if (!user || user.role !== "super_admin") redirect("/su");

  const findings = await listFindings({
    category: "broken_reference",
    limitCount: 100,
  }).catch(() => []);

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-slate-900">
          Broken References
        </h1>
        <p className="mt-1 text-sm text-slate-600">
          Documents referencing missing user UIDs, institutes, or parent records.
        </p>
      </div>
      <GhostFindingsTableClient
        title="Broken References"
        emptyMessage="No broken references detected."
        initialFindings={findings}
      />
    </div>
  );
}
