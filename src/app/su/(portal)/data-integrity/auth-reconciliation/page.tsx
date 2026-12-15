import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getSessionUser } from "@/lib/security/session";
import { buildPrivateNoIndexMetadata } from "@/lib/seo/metadata";
import { getAuthReconciliationSummary } from "@/services/ghost-data/auth-reconciliation.service";

export const metadata: Metadata = buildPrivateNoIndexMetadata(
  "User & Auth Reconciliation"
);

export default async function AuthReconciliationPage() {
  const user = await getSessionUser();
  if (!user || user.role !== "super_admin") {
    redirect("/su");
  }

  const summary = await getAuthReconciliationSummary();

  const stats = [
    { label: "Firebase Auth Accounts", value: summary.totalAuthAccounts },
    { label: "Firestore User Profiles", value: summary.totalFirestoreProfiles },
    { label: "Super Admins", value: summary.superAdmins },
    { label: "Institute Admins", value: summary.instituteAdmins },
    { label: "Staff", value: summary.staff },
    { label: "Students", value: summary.students },
    { label: "Missing Auth Profile", value: summary.missingAuthProfiles },
    { label: "Missing Firestore Profile", value: summary.missingFirestoreProfiles },
    { label: "Invalid Institute Mapping", value: summary.invalidInstituteMappings },
    { label: "Disabled Accounts", value: summary.disabledAccounts },
  ];

  const flagged = summary.items.filter((i) => i.accountStatus !== "valid");

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-slate-900">
          User & Authentication Reconciliation
        </h1>
        <p className="mt-1 text-sm text-slate-600">
          Live reconciliation between Firebase Authentication, Firestore user profiles,
          and institute records.
        </p>
      </div>

      <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-5">
        {stats.map((s) => (
          <div
            key={s.label}
            className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm"
          >
            <p className="text-xs font-medium text-slate-500">{s.label}</p>
            <p className="mt-1 text-2xl font-bold text-slate-900">{s.value}</p>
          </div>
        ))}
      </div>

      <div className="rounded-xl border border-slate-200 bg-white shadow-sm">
        <div className="border-b border-slate-200 px-5 py-4">
          <h2 className="text-base font-semibold text-slate-900">
            Accounts Requiring Review ({flagged.length})
          </h2>
        </div>
        {flagged.length === 0 ? (
          <div className="p-8 text-center text-sm text-slate-500">
            All Firebase Auth accounts and Firestore profiles are reconciled.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="bg-slate-50 text-xs text-slate-500 uppercase">
                <tr>
                  <th className="px-4 py-3">UID</th>
                  <th className="px-4 py-3">Email</th>
                  <th className="px-4 py-3">Role</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3">Recommended Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {flagged.slice(0, 100).map((item) => (
                  <tr key={item.uid} className="hover:bg-slate-50">
                    <td className="px-4 py-3 font-mono text-xs text-slate-700">
                      {item.uid}
                    </td>
                    <td className="px-4 py-3 text-xs text-slate-700">
                      {item.email ?? "—"}
                    </td>
                    <td className="px-4 py-3 text-xs text-slate-700">
                      {item.role ?? "—"}
                    </td>
                    <td className="px-4 py-3">
                      <span className="rounded-full bg-amber-100 px-2.5 py-0.5 text-xs font-medium text-amber-800">
                        {item.accountStatus}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-xs text-slate-600">
                      {item.recommendedAction}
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
