import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getSessionUser } from "@/lib/security/session";
import { buildPrivateNoIndexMetadata } from "@/lib/seo/metadata";
import { listFindings } from "@/services/ghost-data/scanner.service";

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
      <div className="rounded-xl border border-slate-200 bg-white shadow-sm">
        <div className="border-b border-slate-200 px-5 py-4">
          <h2 className="text-base font-semibold text-slate-900">
            Orphaned Findings ({findings.length})
          </h2>
        </div>
        {findings.length === 0 ? (
          <div className="p-8 text-center text-sm text-slate-500">
            No orphaned records found. Run a scan from Ghost Data Overview.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="bg-slate-50 text-xs text-slate-500 uppercase">
                <tr>
                  <th className="px-4 py-3">Category</th>
                  <th className="px-4 py-3">Resource Path</th>
                  <th className="px-4 py-3">Reason</th>
                  <th className="px-4 py-3">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {findings.map((f) => (
                  <tr key={f.id}>
                    <td className="px-4 py-3 text-xs font-medium text-slate-900">
                      {f.category}
                    </td>
                    <td className="px-4 py-3 font-mono text-xs text-slate-700">
                      {f.resourcePath}
                    </td>
                    <td className="px-4 py-3 text-xs text-slate-600">
                      {f.detectionReason}
                    </td>
                    <td className="px-4 py-3 text-xs text-slate-600">{f.status}</td>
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
