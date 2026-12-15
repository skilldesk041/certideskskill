import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getSessionUser } from "@/lib/security/session";
import { buildPrivateNoIndexMetadata } from "@/lib/seo/metadata";
import { listFindings } from "@/services/ghost-data/scanner.service";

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
      <div className="rounded-xl border border-slate-200 bg-white p-6 shadow-sm">
        {findings.length === 0 ? (
          <p className="text-center text-sm text-slate-500">
            No unused storage objects reported.
          </p>
        ) : (
          <ul className="divide-y divide-slate-200">
            {findings.map((f) => (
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
