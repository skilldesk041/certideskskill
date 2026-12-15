import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getSessionUser } from "@/lib/security/session";
import { buildPrivateNoIndexMetadata } from "@/lib/seo/metadata";
import { listFindings } from "@/services/ghost-data/scanner.service";
import { GhostFindingsTableClient } from "@/features/super-admin/components/ghost-findings-table-client";

export const metadata: Metadata = buildPrivateNoIndexMetadata("Duplicate Records");

export default async function DuplicatesPage() {
  const user = await getSessionUser();
  if (!user || user.role !== "super_admin") redirect("/su");

  const findings = await listFindings({
    category: "duplicate_candidate",
    limitCount: 100,
  }).catch(() => []);

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-slate-900">
          Duplicate Records
        </h1>
        <p className="mt-1 text-sm text-slate-600">
          Potential duplicate entities detected across Firestore collections.
        </p>
      </div>
      <GhostFindingsTableClient
        title="Duplicate Candidates"
        emptyMessage="No duplicate candidates detected."
        initialFindings={findings}
      />
    </div>
  );
}
