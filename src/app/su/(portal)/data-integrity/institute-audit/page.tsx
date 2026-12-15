import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getSessionUser } from "@/lib/security/session";
import { buildPrivateNoIndexMetadata } from "@/lib/seo/metadata";
import { institutesCollection } from "@/lib/firebase/firestore";
import { getInstituteReconciliationReport } from "@/services/ghost-data/institute-reconciliation.service";

export const metadata: Metadata = buildPrivateNoIndexMetadata("Institute Data Audit");

export default async function InstituteAuditPage({
  searchParams,
}: {
  searchParams: Promise<{ instituteId?: string }>;
}) {
  const user = await getSessionUser();
  if (!user || user.role !== "super_admin") {
    redirect("/su");
  }

  const sp = await searchParams;
  const instSnap = await institutesCollection().limit(25).get();
  const institutes = instSnap.docs.map((d) => ({
    id: d.id,
    name: (d.data().name as string | undefined) ?? d.id,
  }));

  const selectedId = sp.instituteId ?? institutes[0]?.id ?? null;
  const report = selectedId ? await getInstituteReconciliationReport(selectedId) : null;

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-slate-900">
          Institute Data Audit & Deletion Reconciliation
        </h1>
        <p className="mt-1 text-sm text-slate-600">
          Inspects institute ownership, dependent collections, and protected historical
          records.
        </p>
      </div>

      {report ? (
        <div className="space-y-4 rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-lg font-semibold text-slate-900">
                {report.instituteName ?? report.instituteId}
              </h2>
              <p className="text-xs text-slate-500">{report.statusMessage}</p>
            </div>
            <span className="rounded-full bg-blue-50 px-3 py-1 text-xs font-semibold text-blue-700">
              Stage: {report.lifecycleStage}
            </span>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <div className="rounded-lg border border-slate-200 p-3">
              <p className="text-xs text-slate-500">Institute Document</p>
              <p className="mt-1 text-sm font-semibold text-slate-900">
                {report.instituteExists ? "Exists" : "Missing"}
              </p>
            </div>
            <div className="rounded-lg border border-slate-200 p-3">
              <p className="text-xs text-slate-500">Total Dependent Records</p>
              <p className="mt-1 text-sm font-semibold text-slate-900">
                {report.totalDependentRecords}
              </p>
            </div>
            <div className="rounded-lg border border-slate-200 p-3">
              <p className="text-xs text-slate-500">Protected Historical Records</p>
              <p className="mt-1 text-sm font-semibold text-emerald-700">
                {report.protectedRecordsCount}
              </p>
            </div>
          </div>

          {report.dependencies.length > 0 && (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="bg-slate-50 text-xs text-slate-500 uppercase">
                  <tr>
                    <th className="px-4 py-2">Collection</th>
                    <th className="px-4 py-2">Count</th>
                    <th className="px-4 py-2">Protected</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {report.dependencies.map((dep) => (
                    <tr key={dep.collection}>
                      <td className="px-4 py-2 font-mono text-xs">{dep.collection}</td>
                      <td className="px-4 py-2 text-xs">{dep.count}</td>
                      <td className="px-4 py-2 text-xs">{dep.protectedCount}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      ) : (
        <div className="rounded-xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-500">
          No institutes found to audit.
        </div>
      )}
    </div>
  );
}
