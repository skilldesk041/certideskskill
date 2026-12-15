import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getSessionUser } from "@/lib/security/session";
import { buildPrivateNoIndexMetadata } from "@/lib/seo/metadata";
import { listQuarantineRecords } from "@/services/ghost-data/cleanup.service";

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

      <div className="rounded-xl border border-slate-200 bg-white shadow-sm">
        <div className="border-b border-slate-200 px-5 py-4">
          <h2 className="text-base font-semibold text-slate-900">
            Quarantined Records ({records.length})
          </h2>
        </div>
        {records.length === 0 ? (
          <div className="p-8 text-center text-sm text-slate-500">
            No records are currently in quarantine.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="bg-slate-50 text-xs text-slate-500 uppercase">
                <tr>
                  <th className="px-4 py-3">Original Path</th>
                  <th className="px-4 py-3">Category</th>
                  <th className="px-4 py-3">Reason</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3">Quarantined At</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {records.map((r) => (
                  <tr key={r.id} className="hover:bg-slate-50">
                    <td className="px-4 py-3 font-mono text-xs text-slate-800">
                      {r.originalPath}
                    </td>
                    <td className="px-4 py-3 text-xs text-slate-600">
                      {r.relationshipMetadata.category}
                    </td>
                    <td className="px-4 py-3 text-xs text-slate-600">
                      {r.cleanupReason}
                    </td>
                    <td className="px-4 py-3">
                      <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-medium text-slate-700">
                        {r.recoveryStatus}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-xs text-slate-500">
                      {r.quarantinedAt}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
