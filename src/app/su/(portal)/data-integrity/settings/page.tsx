import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getSessionUser } from "@/lib/security/session";
import { buildPrivateNoIndexMetadata } from "@/lib/seo/metadata";
import { DEFAULT_GHOST_DATA_SETTINGS } from "@/config/ghost-data";

export const metadata: Metadata = buildPrivateNoIndexMetadata("Data Integrity Settings");

export default async function DataIntegritySettingsPage() {
  const user = await getSessionUser();
  if (!user || user.role !== "super_admin") redirect("/su");

  const s = DEFAULT_GHOST_DATA_SETTINGS;

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-slate-900">
          Data Integrity Settings
        </h1>
        <p className="mt-1 text-sm text-slate-600">
          Active scan budgets, retention policies, and protected compliance collections.
        </p>
      </div>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
          <p className="text-xs text-slate-500">Max Reads Per Scan</p>
          <p className="mt-1 text-xl font-bold text-slate-900">{s.scanBudgetMaxReads}</p>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
          <p className="text-xs text-slate-500">Quarantine Retention</p>
          <p className="mt-1 text-xl font-bold text-slate-900">
            {s.quarantineRetentionDays} days
          </p>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
          <p className="text-xs text-slate-500">Temporary Record Retention</p>
          <p className="mt-1 text-xl font-bold text-slate-900">
            {s.temporaryRecordRetentionDays} days
          </p>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
          <p className="text-xs text-slate-500">Second Super Admin Approval</p>
          <p className="mt-1 text-xl font-bold text-slate-900">
            {s.requireSecondSuperAdminForDelete ? "Required" : "Optional"}
          </p>
        </div>
      </div>

      <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
        <h2 className="text-base font-semibold text-slate-900">Protected Collections</h2>
        <div className="mt-3 flex flex-wrap gap-2">
          {s.protectedCollections.map((col) => (
            <span
              key={col}
              className="rounded-full bg-emerald-50 px-3 py-1 font-mono text-xs font-medium text-emerald-700"
            >
              {col}
            </span>
          ))}
        </div>
      </div>
    </div>
  );
}
