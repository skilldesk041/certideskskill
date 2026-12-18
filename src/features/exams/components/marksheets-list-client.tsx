"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { FileDown, Trash2 } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button, buttonVariants } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import type { StudentMarksheetRecord } from "@/types/academic";
import { CertificatePrintExport } from "@/features/institutes/components/certificate-print-export";

export function MarksheetsListClient({
  marksheets,
  canPrintExport = false,
}: {
  marksheets: StudentMarksheetRecord[];
  canPrintExport?: boolean;
}) {
  const router = useRouter();
  const [deletingId, setDeletingId] = React.useState<string | null>(null);
  const [selected, setSelected] = React.useState<string[]>([]);
  const [exportIds, setExportIds] = React.useState<string[]>([]);
  const [confirmTarget, setConfirmTarget] = React.useState<StudentMarksheetRecord | null>(
    null
  );

  const handleDelete = async (id: string) => {
    setDeletingId(id);
    try {
      const res = await fetch(`/api/institute/marksheets/${id}`, {
        method: "DELETE",
      });
      if (res.ok) {
        setConfirmTarget(null);
        router.refresh();
      }
    } finally {
      setDeletingId(null);
    }
  };

  return (
    <Card>
      {exportIds.length > 0 && (
        <CertificatePrintExport
          documentType="marksheet"
          ids={exportIds}
          onClose={() => setExportIds([])}
        />
      )}
      {confirmTarget ? (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="border-border bg-background w-full max-w-sm rounded-2xl border p-6 shadow-xl">
            <h3 className="text-foreground text-base font-bold">
              Confirm Marksheet Deletion
            </h3>
            <p className="text-muted mt-2 text-xs leading-relaxed">
              Are you sure you want to permanently delete the marksheet for{" "}
              <span className="text-foreground font-semibold">
                {confirmTarget.studentName}
              </span>{" "}
              ({confirmTarget.examTitle})? This action cannot be undone.
            </p>
            <div className="mt-5 flex justify-end gap-2">
              <Button size="sm" variant="outline" onClick={() => setConfirmTarget(null)}>
                Cancel
              </Button>
              <Button
                size="sm"
                variant="destructive"
                loading={deletingId === confirmTarget.id}
                onClick={() => handleDelete(confirmTarget.id)}
              >
                Yes, Delete
              </Button>
            </div>
          </div>
        </div>
      ) : null}
      <CardHeader>
        <CardTitle className="text-base">
          Generated Marksheets ({marksheets.length})
        </CardTitle>
        {canPrintExport && selected.length > 0 && (
          <div className="flex flex-wrap gap-2">
            <a
              className={buttonVariants({ size: "sm", variant: "outline" })}
              href={`/api/institute/marksheets/${selected[0]}/pdf?bulkIds=${encodeURIComponent(selected.join(","))}`}
            >
              Bulk PDF ({selected.length})
            </a>
            <Button size="sm" onClick={() => setExportIds(selected)}>
              Print Export ({selected.length})
            </Button>
          </div>
        )}
      </CardHeader>
      <CardContent className="p-0">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[680px] border-collapse text-left text-sm">
            <thead>
              <tr className="border-border bg-surface/60 text-muted border-b text-xs font-semibold uppercase">
                <th className="px-4 py-3">Student</th>
                <th className="px-4 py-3">Course / Exam</th>
                <th className="px-4 py-3">Marks</th>
                <th className="px-4 py-3">Result &amp; Grade</th>
                <th className="px-4 py-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-border/70 divide-y">
              {marksheets.map((m) => (
                <tr key={m.id} className="hover:bg-surface/40">
                  <td className="px-4 py-3">
                    {canPrintExport && (
                      <input
                        type="checkbox"
                        className="mr-2"
                        aria-label={`Select ${m.studentName}`}
                        checked={selected.includes(m.id)}
                        disabled={selected.length >= 30 && !selected.includes(m.id)}
                        onChange={(event) =>
                          setSelected((items) =>
                            event.target.checked
                              ? [...items, m.id]
                              : items.filter((id) => id !== m.id)
                          )
                        }
                      />
                    )}
                    <p className="text-foreground font-medium">{m.studentName}</p>
                    <p className="text-muted font-mono text-xs">{m.studentCode}</p>
                  </td>
                  <td className="px-4 py-3">
                    <p className="text-foreground">{m.examTitle}</p>
                    <p className="text-muted text-xs">{m.batchName || "—"}</p>
                  </td>
                  <td className="px-4 py-3 text-xs">
                    <span className="font-semibold">
                      {m.totalObtained} / {m.totalMax}
                    </span>{" "}
                    <span className="text-muted">({m.percentage}%)</span>
                  </td>
                  <td className="px-4 py-3">
                    <Badge variant={m.result === "PASS" ? "success" : "danger"}>
                      {m.result} ({m.grade})
                    </Badge>
                  </td>
                  <td className="px-4 py-3 text-right">
                    <div className="inline-flex items-center gap-2">
                      <a
                        href={`/api/institute/marksheets/${m.id}/pdf`}
                        target="_blank"
                        rel="noopener noreferrer"
                        className={buttonVariants({ variant: "outline", size: "sm" })}
                      >
                        <FileDown className="mr-1.5 h-3.5 w-3.5" />
                        Print PDF
                      </a>
                      {canPrintExport && (
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => setExportIds([m.id])}
                        >
                          Print Export
                        </Button>
                      )}
                      <Button
                        size="sm"
                        variant="ghost"
                        loading={deletingId === m.id}
                        onClick={() => setConfirmTarget(m)}
                      >
                        <Trash2 className="text-danger h-3.5 w-3.5" />
                      </Button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </CardContent>
    </Card>
  );
}
