import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getSessionUser } from "@/lib/security/session";
import { buildPrivateNoIndexMetadata } from "@/lib/seo/metadata";
import { listRecentScans } from "@/services/ghost-data/scanner.service";

export const metadata: Metadata = buildPrivateNoIndexMetadata("Scan History");

export default async function ScanHistoryPage() {
  const user = await getSessionUser();
  if (!user || user.role !== "super_admin") redirect("/su");

  const scans = await listRecentScans(30).catch(() => []);

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-slate-900">Scan History</h1>
        <p className="mt-1 text-sm text-slate-600">
          Historical database integrity scans, read budgets, and execution durations.
        </p>
      </div>
      <div className="rounded-xl border border-slate-200 bg-white shadow-sm">
        {scans.length === 0 ? (
          <div className="p-8 text-center text-sm text-slate-500">
            No scans recorded yet.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="bg-slate-50 text-xs text-slate-500 uppercase">
                <tr>
                  <th className="px-4 py-3">Scan ID</th>
                  <th className="px-4 py-3">Mode</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3">Resources</th>
                  <th className="px-4 py-3">Reads</th>
                  <th className="px-4 py-3">Started At</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {scans.map((s) => (
                  <tr key={s.id}>
                    <td className="px-4 py-3 font-mono text-xs">{s.id}</td>
                    <td className="px-4 py-3 text-xs">{s.mode}</td>
                    <td className="px-4 py-3 text-xs">{s.status}</td>
                    <td className="px-4 py-3 text-xs">{s.totalResourcesScanned}</td>
                    <td className="px-4 py-3 text-xs">{s.readOperationsCount}</td>
                    <td className="px-4 py-3 text-xs text-slate-500">{s.startedAt}</td>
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
