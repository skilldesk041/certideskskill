import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getSessionUser } from "@/lib/security/session";
import { buildPrivateNoIndexMetadata } from "@/lib/seo/metadata";
import { listFindings } from "@/services/ghost-data/scanner.service";

export const metadata: Metadata = buildPrivateNoIndexMetadata("Cleanup Queue");

export default async function CleanupQueuePage() {
  const user = await getSessionUser();
  if (!user || user.role !== "super_admin") redirect("/su");

  const queued = await listFindings({ status: "queued", limitCount: 100 }).catch(
    () => []
  );

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-slate-900">
          Cleanup Queue
        </h1>
        <p className="mt-1 text-sm text-slate-600">
          Findings queued for backup, approval, and quarantine.
        </p>
      </div>
      <div className="rounded-xl border border-slate-200 bg-white p-6 shadow-sm">
        {queued.length === 0 ? (
          <p className="text-center text-sm text-slate-500">Cleanup queue is empty.</p>
        ) : (
          <ul className="divide-y divide-slate-200">
            {queued.map((f) => (
              <li key={f.id} className="py-3 text-sm">
                <div className="font-mono text-xs font-semibold text-slate-800">
                  {f.resourcePath}
                </div>
                <div className="text-xs text-slate-600">{f.detectionReason}</div>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
