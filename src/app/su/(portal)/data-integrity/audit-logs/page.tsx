import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getSessionUser } from "@/lib/security/session";
import { buildPrivateNoIndexMetadata } from "@/lib/seo/metadata";
import { getAdminFirestore } from "@/lib/firebase/admin";

export const metadata: Metadata = buildPrivateNoIndexMetadata("Cleanup Audit Logs");

export default async function CleanupAuditLogsPage() {
  const user = await getSessionUser();
  if (!user || user.role !== "super_admin") redirect("/su");

  const snap = await getAdminFirestore()
    .collection("audit_logs")
    .orderBy("createdAt", "desc")
    .limit(50)
    .get()
    .catch(() => null);

  const logs: Array<Record<string, unknown> & { id: string }> = snap
    ? snap.docs
        .map(
          (d) =>
            ({ id: d.id, ...(d.data() as Record<string, unknown>) }) as Record<
              string,
              unknown
            > & {
              id: string;
            }
        )
        .filter((l) => String(l.action ?? "").startsWith("ghost_data."))
    : [];

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-slate-900">
          Cleanup Audit Logs
        </h1>
        <p className="mt-1 text-sm text-slate-600">
          Immutable audit trail of all Ghost Data quarantine, restore, and finding status
          actions.
        </p>
      </div>
      <div className="rounded-xl border border-slate-200 bg-white p-6 shadow-sm">
        {logs.length === 0 ? (
          <p className="text-center text-sm text-slate-500">
            No Ghost Data cleanup audit logs recorded yet.
          </p>
        ) : (
          <ul className="divide-y divide-slate-200">
            {logs.map((log) => (
              <li key={log.id} className="py-3 text-sm">
                <div className="font-mono text-xs font-semibold text-slate-800">
                  {String(log.action)} — {String(log.targetPath ?? "")}
                </div>
                <div className="text-xs text-slate-500">
                  Actor: {String(log.actorEmail ?? log.actorUid ?? "unknown")} •{" "}
                  {String(log.createdAt ?? "")}
                </div>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
