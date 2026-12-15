import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getSessionUser } from "@/lib/security/session";
import { buildPrivateNoIndexMetadata } from "@/lib/seo/metadata";
import { listQuarantineRecords } from "@/services/ghost-data/cleanup.service";
import { QuarantineTableClient } from "@/features/super-admin/components/quarantine-table-client";

export const metadata: Metadata = buildPrivateNoIndexMetadata("Quarantine & Recovery");

export default async function QuarantinePage() {
  const user = await getSessionUser();
  if (!user || user.role !== "super_admin") {
    redirect("/su");
  }

  const records = await listQuarantineRecords(100).catch(() => []);

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-slate-900">
          Quarantine & Recovery
        </h1>
        <p className="mt-1 text-sm text-slate-600">
          Verified backups of quarantined Firestore documents and subcollections, ready
          for ordered restoration.
        </p>
      </div>

      <QuarantineTableClient initialRecords={records} />
    </div>
  );
}
