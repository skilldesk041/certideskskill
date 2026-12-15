"use client";

import * as React from "react";
import type { QuarantineRecord } from "@/types/ghost-data";

export function QuarantineTableClient({
  initialRecords,
}: {
  initialRecords: QuarantineRecord[];
}) {
  const [records, setRecords] = React.useState<QuarantineRecord[]>(initialRecords);
  const [search, setSearch] = React.useState("");
  const [statusFilter, setStatusFilter] = React.useState<string>("all");
  const [busyId, setBusyId] = React.useState<string | null>(null);
  const [feedback, setFeedback] = React.useState<{
    type: "success" | "error";
    text: string;
  } | null>(null);

  const [deleteTarget, setDeleteTarget] = React.useState<QuarantineRecord | null>(null);
  const [deleteReason, setDeleteReason] = React.useState("");
  const [confirmText, setConfirmText] = React.useState("");

  const filtered = React.useMemo(() => {
    const q = search.trim().toLowerCase();
    return records.filter((r) => {
      if (statusFilter !== "all" && r.recoveryStatus !== statusFilter) return false;
      if (!q) return true;
      return (
        r.originalPath.toLowerCase().includes(q) ||
        r.cleanupReason.toLowerCase().includes(q) ||
        r.collectionName.toLowerCase().includes(q)
      );
    });
  }, [records, search, statusFilter]);

  async function handleRestore(quarantineId: string) {
    setBusyId(quarantineId);
    setFeedback(null);
    try {
      const res = await fetch("/api/su/ghost-data/quarantine", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "restore", quarantineId }),
      });
      const json = (await res.json()) as {
        ok?: boolean;
        error?: { message?: string };
        data?: { record?: QuarantineRecord };
      };
      if (!res.ok || !json.ok) {
        throw new Error(json.error?.message ?? "Restore failed.");
      }
      setRecords((prev) =>
        prev.map((r) =>
          r.id === quarantineId ? { ...r, recoveryStatus: "restored" } : r
        )
      );
      setFeedback({ type: "success", text: "Record restored to original path." });
    } catch (err) {
      setFeedback({
        type: "error",
        text: err instanceof Error ? err.message : "Restore failed.",
      });
    } finally {
      setBusyId(null);
    }
  }

  async function handlePermanentDelete(e: React.FormEvent) {
    e.preventDefault();
    if (!deleteTarget) return;
    setBusyId(deleteTarget.id);
    setFeedback(null);
    try {
      const res = await fetch("/api/su/ghost-data/permanent-delete", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          quarantineId: deleteTarget.id,
          reason: deleteReason,
          confirmationText: confirmText,
          bypassRetentionForApproved: true,
        }),
      });
      const json = (await res.json()) as {
        ok?: boolean;
        error?: { message?: string };
      };
      if (!res.ok || !json.ok) {
        throw new Error(json.error?.message ?? "Permanent deletion failed.");
      }
      setRecords((prev) =>
        prev.map((r) =>
          r.id === deleteTarget.id ? { ...r, recoveryStatus: "permanently_deleted" } : r
        )
      );
      setFeedback({
        type: "success",
        text: `Permanently deleted ${deleteTarget.originalPath}.`,
      });
      setDeleteTarget(null);
      setDeleteReason("");
      setConfirmText("");
    } catch (err) {
      setFeedback({
        type: "error",
        text: err instanceof Error ? err.message : "Permanent deletion failed.",
      });
    } finally {
      setBusyId(null);
    }
  }

  return (
    <div className="space-y-4">
      {feedback && (
        <div
          className={`rounded-lg border px-4 py-3 text-sm ${
            feedback.type === "success"
              ? "border-emerald-200 bg-emerald-50 text-emerald-800"
              : "border-rose-200 bg-rose-50 text-rose-800"
          }`}
        >
          {feedback.text}
        </div>
      )}

      <div className="flex flex-wrap items-center gap-3">
        <input
          type="search"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Search path, collection, or reason..."
          className="w-full max-w-xs rounded-lg border border-slate-300 px-3 py-2 text-sm"
        />
        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
          className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
        >
          <option value="all">All Statuses</option>
          <option value="quarantined">Quarantined</option>
          <option value="restored">Restored</option>
          <option value="permanently_deleted">Permanently Deleted</option>
          <option value="restore_failed">Restore Failed</option>
        </select>
      </div>

      <div className="rounded-xl border border-slate-200 bg-white shadow-sm">
        <div className="border-b border-slate-200 px-5 py-4">
          <h2 className="text-base font-semibold text-slate-900">
            Quarantined Records ({filtered.length})
          </h2>
        </div>
        {filtered.length === 0 ? (
          <div className="p-8 text-center text-sm text-slate-500">
            No matching quarantine records found.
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
                  <th className="px-4 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {filtered.map((r) => (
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
                    <td className="px-4 py-3 text-right">
                      <div className="inline-flex items-center gap-2">
                        {r.recoveryStatus === "quarantined" && (
                          <>
                            <button
                              type="button"
                              disabled={busyId === r.id}
                              onClick={() => handleRestore(r.id)}
                              className="rounded-md border border-slate-300 px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-100 disabled:opacity-50"
                            >
                              Restore
                            </button>
                            <button
                              type="button"
                              disabled={busyId === r.id}
                              onClick={() => setDeleteTarget(r)}
                              className="rounded-md border border-rose-300 bg-rose-50 px-2.5 py-1 text-xs font-medium text-rose-700 hover:bg-rose-100 disabled:opacity-50"
                            >
                              Permanent Delete
                            </button>
                          </>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {deleteTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <form
            onSubmit={handlePermanentDelete}
            className="w-full max-w-md space-y-4 rounded-xl bg-white p-6 shadow-xl"
          >
            <h3 className="text-lg font-bold text-rose-700">
              Confirm Permanent Deletion
            </h3>
            <p className="text-sm text-slate-600">
              You are about to permanently delete{" "}
              <span className="font-mono font-semibold text-slate-900">
                {deleteTarget.originalPath}
              </span>
              . This action is irreversible and cannot be recovered.
            </p>
            <div>
              <label className="block text-xs font-medium text-slate-700">
                Reason for permanent deletion
              </label>
              <input
                type="text"
                required
                minLength={5}
                value={deleteReason}
                onChange={(e) => setDeleteReason(e.target.value)}
                placeholder="e.g. Verified orphan past retention period"
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700">
                Type <span className="font-mono font-bold">PERMANENTLY DELETE</span> to
                confirm
              </label>
              <input
                type="text"
                required
                value={confirmText}
                onChange={(e) => setConfirmText(e.target.value)}
                placeholder="PERMANENTLY DELETE"
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm"
              />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => {
                  setDeleteTarget(null);
                  setDeleteReason("");
                  setConfirmText("");
                }}
                className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-medium text-slate-700"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={
                  busyId === deleteTarget.id || confirmText !== "PERMANENTLY DELETE"
                }
                className="rounded-lg bg-rose-600 px-4 py-2 text-sm font-semibold text-white hover:bg-rose-700 disabled:opacity-50"
              >
                {busyId === deleteTarget.id ? "Deleting..." : "Permanently Delete"}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
