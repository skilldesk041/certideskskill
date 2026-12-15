"use client";

import React, { useState } from "react";
import {
  Activity,
  AlertTriangle,
  CheckCircle2,
  Database,
  FileWarning,
  HardDrive,
  Play,
  RefreshCw,
  Shield,
  Trash2,
  X,
} from "lucide-react";
import {
  GHOST_DATA_CATEGORIES,
  GHOST_DATA_LABELS,
  SCAN_MODE_CONFIG,
} from "@/config/ghost-data";
import type {
  GhostDataCategory,
  GhostDataFinding,
  ScanJobRecord,
  ScanMode,
} from "@/types/ghost-data";

interface GhostDataOverviewClientProps {
  initialLatestScan: ScanJobRecord | null;
  initialFindings: GhostDataFinding[];
}

export function GhostDataOverviewClient({
  initialLatestScan,
  initialFindings,
}: GhostDataOverviewClientProps) {
  const [latestScan, setLatestScan] = useState<ScanJobRecord | null>(initialLatestScan);
  const [findings, setFindings] = useState<GhostDataFinding[]>(initialFindings);
  const [scanning, setScanning] = useState(false);
  const [selectedMode, setSelectedMode] = useState<ScanMode>("quick");
  const [selectedCategoryModal, setSelectedCategoryModal] =
    useState<GhostDataCategory | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [actionBusyId, setActionBusyId] = useState<string | null>(null);

  async function handleRunScan() {
    setScanning(true);
    setErrorMsg(null);
    try {
      const res = await fetch("/api/su/ghost-data/scans", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ mode: selectedMode }),
      });
      const json = await res.json();
      if (!res.ok) {
        throw new Error(json?.error?.message ?? "Scan failed.");
      }
      const scan: ScanJobRecord | undefined = json?.data?.scan ?? json?.scan;
      if (!scan) {
        throw new Error("Invalid scan response from server.");
      }
      setLatestScan(scan);

      const findingsRes = await fetch(`/api/su/ghost-data/findings?scanId=${scan.id}`);
      const findingsJson = await findingsRes.json();
      if (findingsRes.ok) {
        setFindings(findingsJson?.data?.findings ?? findingsJson?.findings ?? []);
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Failed to run scan.");
    } finally {
      setScanning(false);
    }
  }

  async function handleQuarantine(findingId: string) {
    setActionBusyId(findingId);
    setErrorMsg(null);
    try {
      const res = await fetch("/api/su/ghost-data/quarantine", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "quarantine",
          findingId,
          reason: "Quarantined from Ghost Data Overview",
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data?.error?.message ?? "Quarantine failed.");
      }
      setFindings((prev) =>
        prev.map((f) => (f.id === findingId ? { ...f, status: "quarantined" } : f))
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Quarantine failed.");
    } finally {
      setActionBusyId(null);
    }
  }

  const counts = latestScan?.findingsCountByCategory;

  const kpiCards: Array<{
    title: string;
    value: number;
    category?: GhostDataCategory;
    icon: React.ReactNode;
    tone: string;
  }> = [
    {
      title: "Total Resources Scanned",
      value: latestScan?.totalResourcesScanned ?? 0,
      icon: <Database className="h-5 w-5 text-blue-600" />,
      tone: "border-slate-200 bg-white",
    },
    {
      title: "Confirmed Orphans",
      value: counts?.confirmed_orphan ?? 0,
      category: "confirmed_orphan",
      icon: <AlertTriangle className="h-5 w-5 text-red-600" />,
      tone: "border-red-200 bg-red-50/40",
    },
    {
      title: "Broken References",
      value: counts?.broken_reference ?? 0,
      category: "broken_reference",
      icon: <FileWarning className="h-5 w-5 text-amber-600" />,
      tone: "border-amber-200 bg-amber-50/40",
    },
    {
      title: "Potential Orphans",
      value: counts?.potential_orphan ?? 0,
      category: "potential_orphan",
      icon: <Activity className="h-5 w-5 text-orange-600" />,
      tone: "border-orange-200 bg-orange-50/40",
    },
    {
      title: "Historical Protected",
      value: counts?.historical_record ?? 0,
      category: "historical_record",
      icon: <Shield className="h-5 w-5 text-emerald-600" />,
      tone: "border-emerald-200 bg-emerald-50/40",
    },
    {
      title: "Auth Accounts Checked",
      value: latestScan?.authAccountsChecked ?? 0,
      icon: <CheckCircle2 className="h-5 w-5 text-indigo-600" />,
      tone: "border-slate-200 bg-white",
    },
  ];

  const modalFindings = selectedCategoryModal
    ? findings.filter((f) => f.category === selectedCategoryModal)
    : [];

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">
            {GHOST_DATA_LABELS.centerTitle}
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            {GHOST_DATA_LABELS.centerSubtitle}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            value={selectedMode}
            onChange={(e) => setSelectedMode(e.target.value as ScanMode)}
            className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-800"
            disabled={scanning}
          >
            {Object.entries(SCAN_MODE_CONFIG).map(([mode, cfg]) => (
              <option key={mode} value={mode}>
                {cfg.label}
              </option>
            ))}
          </select>

          <button
            onClick={handleRunScan}
            disabled={scanning}
            className="inline-flex items-center gap-2 rounded-lg bg-blue-600 px-4 py-2 text-sm font-medium text-white hover:bg-blue-700 disabled:opacity-60"
          >
            {scanning ? (
              <RefreshCw className="h-4 w-4 animate-spin" />
            ) : (
              <Play className="h-4 w-4" />
            )}
            {scanning ? "Scanning Firebase..." : "Run Integrity Scan"}
          </button>
        </div>
      </div>

      {errorMsg && (
        <div className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-700">
          {errorMsg}
        </div>
      )}

      {/* Scan Status Banner */}
      <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <HardDrive className="h-5 w-5 text-slate-500" />
            <div>
              <p className="text-sm font-medium text-slate-900">
                {latestScan
                  ? `Last Scan: ${SCAN_MODE_CONFIG[latestScan.mode]?.label ?? latestScan.mode} (${latestScan.status.toUpperCase()})`
                  : "No completed scans recorded yet"}
              </p>
              <p className="text-xs text-slate-500">
                {latestScan
                  ? `Completed ${latestScan.completedAt ?? latestScan.startedAt} • ${latestScan.collectionsInspected.length} collections • ${latestScan.readOperationsCount} reads`
                  : "Run an integrity scan to inspect live Firestore collections and Firebase Auth."}
              </p>
            </div>
          </div>
          {latestScan?.budgetExceeded && (
            <span className="rounded-full bg-amber-100 px-3 py-1 text-xs font-medium text-amber-800">
              Budget Limit Reached ({latestScan.budgetLimitReads} reads)
            </span>
          )}
        </div>
      </div>

      {/* Clickable KPI Grid */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {kpiCards.map((card) => (
          <button
            key={card.title}
            type="button"
            onClick={() => card.category && setSelectedCategoryModal(card.category)}
            className={`flex items-center justify-between rounded-xl border p-4 text-left shadow-sm transition hover:shadow ${card.tone} ${
              card.category ? "cursor-pointer" : "cursor-default"
            }`}
          >
            <div>
              <p className="text-xs font-medium tracking-wider text-slate-500 uppercase">
                {card.title}
              </p>
              <p className="mt-1 text-2xl font-bold text-slate-900">{card.value}</p>
            </div>
            <div className="rounded-lg bg-white p-2.5 shadow-sm">{card.icon}</div>
          </button>
        ))}
      </div>

      {/* Findings Table */}
      <div className="rounded-xl border border-slate-200 bg-white shadow-sm">
        <div className="border-b border-slate-200 px-5 py-4">
          <h2 className="text-base font-semibold text-slate-900">
            Recent Integrity Findings ({findings.length})
          </h2>
        </div>

        {findings.length === 0 ? (
          <div className="p-8 text-center text-sm text-slate-500">
            No non-valid findings recorded for the current view. Run a scan to inspect
            live data.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="bg-slate-50 text-xs text-slate-500 uppercase">
                <tr>
                  <th className="px-4 py-3">Category</th>
                  <th className="px-4 py-3">Resource Path</th>
                  <th className="px-4 py-3">Institute / UID</th>
                  <th className="px-4 py-3">Reason</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {findings.slice(0, 50).map((f) => {
                  const cat = GHOST_DATA_CATEGORIES[f.category];
                  return (
                    <tr key={f.id} className="hover:bg-slate-50">
                      <td className="px-4 py-3 font-medium text-slate-900">
                        {cat.label}
                      </td>
                      <td className="px-4 py-3 font-mono text-xs text-slate-700">
                        {f.resourcePath}
                      </td>
                      <td className="px-4 py-3 text-xs text-slate-600">
                        {f.relatedInstituteId ?? f.relatedUid ?? "—"}
                      </td>
                      <td className="max-w-xs truncate px-4 py-3 text-xs text-slate-600">
                        {f.detectionReason}
                      </td>
                      <td className="px-4 py-3">
                        <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-medium text-slate-700">
                          {f.status}
                        </span>
                      </td>
                      <td className="px-4 py-3 text-right">
                        {f.cleanupEligibility !== "protected" && f.status === "open" ? (
                          <button
                            onClick={() => handleQuarantine(f.id)}
                            disabled={actionBusyId === f.id}
                            className="inline-flex items-center gap-1 rounded-md border border-red-200 bg-red-50 px-2.5 py-1 text-xs font-medium text-red-700 hover:bg-red-100 disabled:opacity-50"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                            Quarantine
                          </button>
                        ) : (
                          <span className="text-xs text-slate-400">
                            {f.cleanupEligibility === "protected"
                              ? "Protected"
                              : f.status}
                          </span>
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

      {/* Metric Breakdown Modal */}
      {selectedCategoryModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
          <div className="max-h-[80vh] w-full max-w-3xl overflow-hidden rounded-xl bg-white shadow-xl">
            <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4">
              <div>
                <h3 className="text-lg font-semibold text-slate-900">
                  {GHOST_DATA_CATEGORIES[selectedCategoryModal].label}
                </h3>
                <p className="text-xs text-slate-500">
                  {GHOST_DATA_CATEGORIES[selectedCategoryModal].description}
                </p>
              </div>
              <button
                onClick={() => setSelectedCategoryModal(null)}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-600"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <div className="max-h-[60vh] overflow-y-auto p-5">
              {modalFindings.length === 0 ? (
                <p className="text-sm text-slate-500">No findings in this category.</p>
              ) : (
                <ul className="space-y-3">
                  {modalFindings.map((item) => (
                    <li
                      key={item.id}
                      className="rounded-lg border border-slate-200 bg-slate-50 p-3 text-sm"
                    >
                      <div className="font-mono text-xs font-semibold text-slate-800">
                        {item.resourcePath}
                      </div>
                      <div className="mt-1 text-xs text-slate-600">
                        {item.detectionReason}
                      </div>
                      {item.evidence.length > 0 && (
                        <div className="mt-1 text-xs text-slate-500">
                          Evidence: {item.evidence.join(" | ")}
                        </div>
                      )}
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
