"use client";

import * as React from "react";
import type { GhostDataFinding } from "@/types/ghost-data";

export function GhostFindingsTableClient({
  title,
  emptyMessage,
  initialFindings,
}: {
  title: string;
  emptyMessage: string;
  initialFindings: GhostDataFinding[];
}) {
  const [findings, setFindings] = React.useState<GhostDataFinding[]>(initialFindings);
  const [search, setSearch] = React.useState("");
  const [statusFilter, setStatusFilter] = React.useState<string>("open");
  const [selectedIds, setSelectedIds] = React.useState<string[]>([]);
  const [busyId, setBusyId] = React.useState<string | null>(null);
  const [feedback, setFeedback] = React.useState<{
    type: "success" | "error";
    text: string;
  } | null>(null);

  const [deleteModal, setDeleteModal] = React.useState<{
    mode: "single" | "bulk";
    finding?: GhostDataFinding;
    ids: string[];
  } | null>(null);
  const [deleteReason, setDeleteReason] = React.useState("");
  const [confirmText, setConfirmText] = React.useState("");

  const filtered = React.useMemo(() => {
    const q = search.trim().toLowerCase();
    return findings.filter((f) => {
      if (statusFilter !== "all" && f.status !== statusFilter) return false;
      if (!q) return true;
      return (
        f.resourcePath.toLowerCase().includes(q) ||
        f.detectionReason.toLowerCase().includes(q) ||
        f.collectionName.toLowerCase().includes(q)
      );
    });
  }, [findings, search, statusFilter]);

  const eligibleFilteredIds = React.useMemo(
    () =>
      filtered
        .filter(
          (f) =>
            f.status === "open" &&
            f.cleanupEligibility !== "protected" &&
            f.cleanupEligibility !== "manual_review"
        )
        .map((f) => f.id),
    [filtered]
  );

  const toggleSelect = (id: string) => {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  };

  const toggleSelectAllEligible = () => {
    if (
      eligibleFilteredIds.length > 0 &&
      eligibleFilteredIds.every((id) => selectedIds.includes(id))
    ) {
      setSelectedIds([]);
    } else {
      setSelectedIds(eligibleFilteredIds.slice(0, 25));
    }
  };

  async function handleQuarantine(finding: GhostDataFinding) {
    setBusyId(finding.id);
    setFeedback(null);
    try {
      const res = await fetch("/api/su/ghost-data/quarantine", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "quarantine",
          findingId: finding.id,
          reason: `Quarantined from ${title}`,
        }),
      });
      const json = (await res.json()) as {
        ok?: boolean;
        error?: { message?: string };
      };
      if (!res.ok || !json.ok) {
        throw new Error(json.error?.message ?? "Failed to quarantine record.");
      }
      setFindings((prev) =>
        prev.map((f) => (f.id === finding.id ? { ...f, status: "quarantined" } : f))
      );
      setSelectedIds((prev) => prev.filter((id) => id !== finding.id));
      setFeedback({
        type: "success",
        text: `Moved ${finding.resourcePath} to Quarantine.`,
      });
    } catch (err) {
      setFeedback({
        type: "error",
        text: err instanceof Error ? err.message : "Quarantine failed.",
      });
    } finally {
      setBusyId(null);
    }
  }

  async function handleBulkAction(
    action: "quarantine" | "permanent_delete",
    ids: string[],
    reason: string
  ) {
    setBusyId("BULK");
    setFeedback(null);
    try {
      const res = await fetch("/api/su/ghost-data/bulk", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          findingIds: ids.slice(0, 25),
          action,
          reason,
          idempotencyKey: `bulk_${action}_${Date.now()}`,
        }),
      });
      const json = (await res.json()) as {
        ok?: boolean;
        error?: { message?: string };
        data?: {
          result?: {
            succeededIds: string[];
            skippedProtectedCount: number;
            failedItems: { id: string; error: string }[];
          };
        };
      };
      if (!res.ok || !json.ok || !json.data?.result) {
        throw new Error(json.error?.message ?? "Bulk cleanup failed.");
      }
      const { succeededIds, skippedProtectedCount, failedItems } = json.data.result;
      const nextStatus = action === "quarantine" ? "quarantined" : "deleted";
      setFindings((prev) =>
        prev.map((f) => (succeededIds.includes(f.id) ? { ...f, status: nextStatus } : f))
      );
      setSelectedIds([]);
      setFeedback({
        type: failedItems.length > 0 ? "error" : "success",
        text: `${action === "quarantine" ? "Quarantined" : "Permanently deleted"} ${succeededIds.length} record(s). Skipped protected: ${skippedProtectedCount}. Failed: ${failedItems.length}.`,
      });
    } catch (err) {
      setFeedback({
        type: "error",
        text: err instanceof Error ? err.message : "Bulk operation failed.",
      });
    } finally {
      setBusyId(null);
    }
  }

  async function handleConfirmDelete(e: React.FormEvent) {
    e.preventDefault();
    if (!deleteModal) return;

    if (deleteModal.mode === "bulk") {
      await handleBulkAction("permanent_delete", deleteModal.ids, deleteReason);
      setDeleteModal(null);
      setDeleteReason("");
      setConfirmText("");
      return;
    }

    const finding = deleteModal.finding;
    if (!finding) return;
    setBusyId(finding.id);
    setFeedback(null);
    try {
      const res = await fetch("/api/su/ghost-data/permanent-delete", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          findingId: finding.id,
          reason: deleteReason,
          confirmationText: confirmText,
        }),
      });
      const json = (await res.json()) as {
        ok?: boolean;
        error?: { message?: string };
      };
      if (!res.ok || !json.ok) {
        throw new Error(json.error?.message ?? "Permanent deletion failed.");
      }
      setFindings((prev) =>
        prev.map((f) => (f.id === finding.id ? { ...f, status: "deleted" } : f))
      );
      setSelectedIds((prev) => prev.filter((id) => id !== finding.id));
      setFeedback({
        type: "success",
        text: `Permanently deleted ${finding.resourcePath} from database.`,
      });
      setDeleteModal(null);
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

      <div className="flex flex-wrap items-center justify-between gap-3">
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
            <option value="open">Open Findings</option>
            <option value="quarantined">Quarantined</option>
            <option value="deleted">Deleted</option>
            <option value="all">All Statuses</option>
          </select>
        </div>

        {selectedIds.length > 0 && (
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs font-medium text-slate-600">
              {selectedIds.length} selected
            </span>
            <button
              type="button"
              disabled={busyId === "BULK"}
              onClick={() =>
                void handleBulkAction(
                  "quarantine",
                  selectedIds,
                  `Bulk quarantine from ${title}`
                )
              }
              className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
            >
              Bulk Quarantine
            </button>
            <button
              type="button"
              disabled={busyId === "BULK"}
              onClick={() => setDeleteModal({ mode: "bulk", ids: [...selectedIds] })}
              className="rounded-lg bg-rose-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-rose-700"
            >
              Bulk Delete Permanently
            </button>
          </div>
        )}
      </div>

      <div className="rounded-xl border border-slate-200 bg-white shadow-sm">
        <div className="border-b border-slate-200 px-5 py-4">
          <h2 className="text-base font-semibold text-slate-900">
            {title} ({filtered.length})
          </h2>
        </div>
        {filtered.length === 0 ? (
          <div className="p-8 text-center text-sm text-slate-500">{emptyMessage}</div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="bg-slate-50 text-xs text-slate-500 uppercase">
                <tr>
                  <th className="px-4 py-3">
                    <input
                      type="checkbox"
                      aria-label="Select all eligible"
                      checked={
                        eligibleFilteredIds.length > 0 &&
                        eligibleFilteredIds.every((id) => selectedIds.includes(id))
                      }
                      onChange={toggleSelectAllEligible}
                    />
                  </th>
                  <th className="px-4 py-3">Category</th>
                  <th className="px-4 py-3">Resource Path</th>
                  <th className="px-4 py-3">Reason</th>
                  <th className="px-4 py-3">Eligibility</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {filtered.map((f) => {
                  const isEligible =
                    f.status === "open" &&
                    f.cleanupEligibility !== "protected" &&
                    f.cleanupEligibility !== "manual_review";
                  return (
                    <tr key={f.id} className="hover:bg-slate-50">
                      <td className="px-4 py-3">
                        <input
                          type="checkbox"
                          disabled={!isEligible}
                          checked={selectedIds.includes(f.id)}
                          onChange={() => toggleSelect(f.id)}
                        />
                      </td>
                      <td className="px-4 py-3 text-xs font-medium text-slate-900">
                        {f.category}
                      </td>
                      <td className="px-4 py-3 font-mono text-xs text-slate-700">
                        {f.resourcePath}
                      </td>
                      <td className="px-4 py-3 text-xs text-slate-600">
                        {f.detectionReason}
                      </td>
                      <td className="px-4 py-3 text-xs text-slate-600">
                        {f.cleanupEligibility}
                      </td>
                      <td className="px-4 py-3">
                        <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-medium text-slate-700">
                          {f.status}
                        </span>
                      </td>
                      <td className="px-4 py-3 text-right">
                        {f.status === "open" && f.cleanupEligibility !== "protected" && (
                          <div className="inline-flex items-center gap-2">
                            <button
                              type="button"
                              disabled={busyId === f.id}
                              onClick={() => void handleQuarantine(f)}
                              className="rounded-md border border-slate-300 px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-100 disabled:opacity-50"
                            >
                              Quarantine
                            </button>
                            <button
                              type="button"
                              disabled={busyId === f.id}
                              onClick={() =>
                                setDeleteModal({
                                  mode: "single",
                                  finding: f,
                                  ids: [f.id],
                                })
                              }
                              className="rounded-md border border-rose-300 bg-rose-50 px-2.5 py-1 text-xs font-medium text-rose-700 hover:bg-rose-100 disabled:opacity-50"
                            >
                              Delete Now
                            </button>
                          </div>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {deleteModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <form
            onSubmit={handleConfirmDelete}
            className="w-full max-w-md space-y-4 rounded-xl bg-white p-6 shadow-xl"
          >
            <h3 className="text-lg font-bold text-rose-700">
              Confirm Permanent Database Deletion
            </h3>
            <p className="text-sm text-slate-600">
              {deleteModal.mode === "bulk" ? (
                <>
                  You are about to permanently delete{" "}
                  <strong>{deleteModal.ids.length}</strong> selected record(s) from
                  Firestore to free database space. Protected records are automatically
                  excluded.
                </>
              ) : (
                <>
                  You are about to permanently delete{" "}
                  <span className="font-mono font-semibold text-slate-900">
                    {deleteModal.finding?.resourcePath}
                  </span>{" "}
                  from Firestore. This action cannot be undone.
                </>
              )}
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
                placeholder="e.g. Confirmed ghost data cleanup"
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
                  setDeleteModal(null);
                  setDeleteReason("");
                  setConfirmText("");
                }}
                className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-medium text-slate-700"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={busyId !== null || confirmText.trim() !== "PERMANENTLY DELETE"}
                className="rounded-lg bg-rose-600 px-4 py-2 text-sm font-semibold text-white hover:bg-rose-700 disabled:opacity-50"
              >
                {busyId ? "Deleting..." : "Permanently Delete"}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
