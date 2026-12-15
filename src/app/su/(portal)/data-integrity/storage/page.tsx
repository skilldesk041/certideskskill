import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getSessionUser } from "@/lib/security/session";
import { buildPrivateNoIndexMetadata } from "@/lib/seo/metadata";
import { listFindings } from "@/services/ghost-data/scanner.service";
import { GhostFindingsTableClient } from "@/features/super-admin/components/ghost-findings-table-client";

export const metadata: Metadata = buildPrivateNoIndexMetadata("Storage Cleanup");

export default async function StorageCleanupPage() {
  const user = await getSessionUser();
  if (!user || user.role !== "super_admin") redirect("/su");

  const findings = await listFindings({
    category: "unused_storage",
    limitCount: 100,
  }).catch(() => []);

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-slate-900">
          Storage Cleanup
        </h1>
        <p className="mt-1 text-sm text-slate-600">
          Inspects Firebase Storage objects without active database references (when
          Storage is configured).
        </p>
      </div>
      <GhostFindingsTableClient
        title="Unused Storage Objects"
        emptyMessage="No unused storage objects reported."
        initialFindings={findings}
      />
    </div>
  );
}
