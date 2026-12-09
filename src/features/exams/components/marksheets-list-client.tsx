"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { FileDown, Trash2 } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button, buttonVariants } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import type { StudentMarksheetRecord } from "@/types/academic";

export function MarksheetsListClient({
  marksheets,
}: {
  marksheets: StudentMarksheetRecord[];
}) {
  const router = useRouter();
  const [deletingId, setDeletingId] = React.useState<string | null>(null);

  const handleDelete = async (id: string) => {
    setDeletingId(id);
    try {
      const res = await fetch(`/api/institute/marksheets/${id}`, {
        method: "DELETE",
      });
      if (res.ok) {
        router.refresh();
      }
    } finally {
      setDeletingId(null);
    }
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">
          Generated Marksheets ({marksheets.length})
        </CardTitle>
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
                      <Button
                        size="sm"
                        variant="ghost"
                        loading={deletingId === m.id}
                        onClick={() => handleDelete(m.id)}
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
