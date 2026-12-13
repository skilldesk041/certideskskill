"use client";

import { useState } from "react";
import { ShieldAlert, Database, Search, Trash2, CheckCircle2 } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";

interface GhostFinding {
  id: string;
  collection: string;
  instituteId: string;
  category: string;
  reason: string;
  riskLevel: string;
  recommendedAction: string;
  status: string;
  createdAt: string;
}

const PROTECTED_COLLECTIONS = [
  "institutes",
  "users",
  "students",
  "payment_orders",
  "wallet_transactions",
  "feePayments",
  "feeReceipts",
  "feeRefunds",
  "certificates",
  "marksheets",
  "auditLogs",
  "securityEvents",
  "subscriptions",
];

export function GhostDataControlCenter() {
  const [instituteId, setInstituteId] = useState("");
  const [scanning, setScanning] = useState(false);
  const [findings, setFindings] = useState<GhostFinding[]>([]);
  const [summary, setSummary] = useState<{
    scanId: string;
    scannedAt: string;
    recordsExamined: number;
    orphaned: number;
    duplicate: number;
    incomplete: number;
    quarantined: number;
  } | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  const handleScan = async () => {
    setScanning(true);
    setMessage(null);
    try {
      const res = await fetch("/api/su/emergency/recovery/scan", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...(instituteId.trim() ? { instituteId: instituteId.trim() } : {}),
        }),
      });
      const json = (await res.json()) as {
        ok?: boolean;
        data?: {
          scanId: string;
          scannedAt: string;
          recordsExamined: number;
          findings: GhostFinding[];
          summary: {
            orphaned: number;
            duplicate: number;
            incomplete: number;
            quarantined: number;
          };
        };
      };
      if (res.ok && json.ok && json.data) {
        setFindings(json.data.findings);
        setSummary({
          scanId: json.data.scanId,
          scannedAt: json.data.scannedAt,
          recordsExamined: json.data.recordsExamined,
          ...json.data.summary,
        });
      }
    } finally {
      setScanning(false);
    }
  };

  const handleQuarantine = async (collection: string, recordId: string) => {
    const reason = window.prompt("Enter quarantine reason (min 4 characters):");
    if (!reason || reason.trim().length < 4) return;
    const res = await fetch("/api/su/emergency/recovery/scan", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ collection, recordId, reason: reason.trim() }),
    });
    if (res.ok) {
      setFindings((prev) => prev.filter((f) => f.id !== recordId));
      setMessage(`Record ${recordId} moved to quarantine.`);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
        <div>
          <h1 className="text-foreground text-xl font-bold tracking-tight">
            Ghost Data Control Center
          </h1>
          <p className="text-muted text-xs">
            Relationship-aware Firestore scanner, orphan detection, and safe quarantine.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Input
            placeholder="Optional Institute ID..."
            value={instituteId}
            onChange={(e) => setInstituteId(e.target.value)}
            leftAddon={<Search className="h-3.5 w-3.5" />}
          />
          <Button
            type="button"
            size="sm"
            loading={scanning}
            onClick={() => void handleScan()}
          >
            <Database className="mr-1.5 h-3.5 w-3.5" />
            {scanning ? "Scanning..." : "Run Scan"}
          </Button>
        </div>
      </div>

      {message && (
        <div className="flex items-center gap-2 rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-xs text-emerald-900">
          <CheckCircle2 className="h-4 w-4 text-emerald-600" />
          <span>{message}</span>
        </div>
      )}

      {summary && (
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
          <Card>
            <CardHeader className="pb-1">
              <CardTitle className="text-muted text-xs">Examined</CardTitle>
            </CardHeader>
            <CardContent>
              <p className="text-2xl font-bold">{summary.recordsExamined}</p>
            </CardContent>
          </Card>
          <Card>
            <CardHeader className="pb-1">
              <CardTitle className="text-muted text-xs">Orphaned</CardTitle>
            </CardHeader>
            <CardContent>
              <p className="text-2xl font-bold text-red-600">{summary.orphaned}</p>
            </CardContent>
          </Card>
          <Card>
            <CardHeader className="pb-1">
              <CardTitle className="text-muted text-xs">Duplicates</CardTitle>
            </CardHeader>
            <CardContent>
              <p className="text-2xl font-bold text-amber-600">{summary.duplicate}</p>
            </CardContent>
          </Card>
          <Card>
            <CardHeader className="pb-1">
              <CardTitle className="text-muted text-xs">Incomplete</CardTitle>
            </CardHeader>
            <CardContent>
              <p className="text-2xl font-bold">{summary.incomplete}</p>
            </CardContent>
          </Card>
          <Card>
            <CardHeader className="pb-1">
              <CardTitle className="text-muted text-xs">Quarantined</CardTitle>
            </CardHeader>
            <CardContent>
              <p className="text-2xl font-bold">{summary.quarantined}</p>
            </CardContent>
          </Card>
        </div>
      )}

      <Card>
        <CardHeader>
          <CardTitle className="text-base">
            Detected Ghost &amp; Orphan Candidates
          </CardTitle>
        </CardHeader>
        <CardContent>
          {findings.length === 0 ? (
            <p className="text-muted text-xs">
              {summary
                ? "No ghost data candidates detected in this scan."
                : "Click Run Scan to inspect Firestore collections."}
            </p>
          ) : (
            <div className="border-border overflow-x-auto rounded-lg border">
              <table className="w-full min-w-[680px] border-collapse text-left text-xs">
                <thead>
                  <tr className="border-border bg-surface/60 text-muted border-b uppercase">
                    <th className="px-3 py-2">Document ID</th>
                    <th className="px-3 py-2">Collection</th>
                    <th className="px-3 py-2">Institute</th>
                    <th className="px-3 py-2">Category</th>
                    <th className="px-3 py-2">Reason</th>
                    <th className="px-3 py-2 text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-border/60 divide-y">
                  {findings.map((f) => (
                    <tr key={`${f.collection}_${f.id}`}>
                      <td className="px-3 py-2 font-mono">{f.id}</td>
                      <td className="px-3 py-2">{f.collection}</td>
                      <td className="px-3 py-2 font-mono">{f.instituteId}</td>
                      <td className="px-3 py-2">
                        <Badge variant={f.riskLevel === "high" ? "danger" : "default"}>
                          {f.category}
                        </Badge>
                      </td>
                      <td className="px-3 py-2">{f.reason}</td>
                      <td className="px-3 py-2 text-right">
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          onClick={() => void handleQuarantine(f.collection, f.id)}
                        >
                          <Trash2 className="mr-1 h-3.5 w-3.5 text-red-600" />
                          Quarantine
                        </Button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="flex flex-row items-center gap-2">
          <ShieldAlert className="h-4 w-4 text-amber-600" />
          <CardTitle className="text-sm">
            Protected Collections (Never Auto-Deleted)
          </CardTitle>
        </CardHeader>
        <CardContent className="flex flex-wrap gap-1.5">
          {PROTECTED_COLLECTIONS.map((c) => (
            <Badge key={c} variant="outline">
              {c}
            </Badge>
          ))}
        </CardContent>
      </Card>
    </div>
  );
}
