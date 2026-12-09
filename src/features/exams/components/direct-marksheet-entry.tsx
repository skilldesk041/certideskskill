"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { AlertCircle, CheckCircle2, Plus, Trash2 } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";

interface StudentOption {
  id: string;
  fullName: string;
  studentCode: string;
  courseName: string;
}

interface SubjectRow {
  subjectName: string;
  theoryMax: number;
  labMax: number;
  theoryObtained: number;
  labObtained: number;
}

const DEFAULT_SUBJECTS: SubjectRow[] = [
  {
    subjectName: "COMPUTER FUNDAMENTALS, IT & WINDOWS",
    theoryMax: 60,
    labMax: 40,
    theoryObtained: 0,
    labObtained: 0,
  },
  {
    subjectName: "MS WORD",
    theoryMax: 60,
    labMax: 40,
    theoryObtained: 0,
    labObtained: 0,
  },
  {
    subjectName: "MS EXCEL",
    theoryMax: 60,
    labMax: 40,
    theoryObtained: 0,
    labObtained: 0,
  },
  {
    subjectName: "MS POWERPOINT",
    theoryMax: 60,
    labMax: 40,
    theoryObtained: 0,
    labObtained: 0,
  },
  {
    subjectName: "MS OUTLOOK & INTERNET",
    theoryMax: 60,
    labMax: 40,
    theoryObtained: 0,
    labObtained: 0,
  },
  {
    subjectName: "TALLY PRIME WITH GST",
    theoryMax: 60,
    labMax: 40,
    theoryObtained: 0,
    labObtained: 0,
  },
];

function getGrade(pct: number) {
  if (pct >= 91) return "AA";
  if (pct >= 81) return "A+";
  if (pct >= 71) return "A";
  if (pct >= 61) return "B+";
  if (pct >= 51) return "B";
  if (pct >= 41) return "D";
  return "X";
}

export function DirectMarksheetEntry({
  students,
  defaultStudentId,
}: {
  students: StudentOption[];
  defaultStudentId?: string;
}) {
  const router = useRouter();
  const [studentId, setStudentId] = React.useState(
    defaultStudentId || students[0]?.id || ""
  );
  const [examTitle, setExamTitle] = React.useState("");
  const [rows, setRows] = React.useState<SubjectRow[]>(DEFAULT_SUBJECTS);
  const [saving, setSaving] = React.useState(false);
  const [feedback, setFeedback] = React.useState<{
    type: "success" | "error";
    text: string;
  } | null>(null);

  const selectedStudent = students.find((s) => s.id === studentId);

  const summary = React.useMemo(() => {
    let totalMax = 0;
    let totalObtained = 0;
    for (const r of rows) {
      totalMax += r.theoryMax + r.labMax;
      totalObtained += r.theoryObtained + r.labObtained;
    }
    const pct = totalMax > 0 ? Math.round((totalObtained / totalMax) * 10000) / 100 : 0;
    return { totalMax, totalObtained, pct, grade: getGrade(pct) };
  }, [rows]);

  const updateRow = (idx: number, patch: Partial<SubjectRow>) => {
    setRows((prev) => prev.map((r, i) => (i === idx ? { ...r, ...patch } : r)));
  };

  const handleEnterMoveNext = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key !== "Enter") return;
    e.preventDefault();
    const form = e.currentTarget.form;
    if (!form) return;
    const inputs = Array.from(
      form.querySelectorAll<HTMLInputElement>("input[type='number'], input[type='text']")
    ).filter((el) => !el.disabled);
    const idx = inputs.indexOf(e.currentTarget);
    if (idx >= 0 && idx + 1 < inputs.length) {
      inputs[idx + 1]?.focus();
      inputs[idx + 1]?.select();
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!studentId) return;
    setFeedback(null);
    setSaving(true);
    try {
      const res = await fetch("/api/institute/marksheets/direct", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          studentId,
          examTitle: examTitle.trim() || selectedStudent?.courseName || "Final Exam",
          subjects: rows,
        }),
      });
      const json = (await res.json()) as {
        ok: boolean;
        error?: { message?: string };
      };
      if (!res.ok || !json.ok) {
        setFeedback({
          type: "error",
          text: json.error?.message ?? "Failed to create marksheet.",
        });
        return;
      }
      setFeedback({ type: "success", text: "Marksheet generated successfully!" });
      router.refresh();
    } catch {
      setFeedback({ type: "error", text: "Network error while saving marksheet." });
    } finally {
      setSaving(false);
    }
  };

  return (
    <Card>
      <CardHeader>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <CardTitle className="text-base">
            Marksheet Information — Enter Student Marks
          </CardTitle>
          <div className="flex items-center gap-2 text-xs">
            <Badge variant="outline">
              Total: {summary.totalObtained} / {summary.totalMax}
            </Badge>
            <Badge variant="primary">{summary.pct}%</Badge>
            <Badge variant={summary.pct >= 40 ? "success" : "danger"}>
              Grade: {summary.grade}
            </Badge>
          </div>
        </div>
      </CardHeader>
      <CardContent>
        {feedback ? (
          <div
            className={`mb-4 flex items-center gap-2 rounded-lg border p-3 text-sm ${
              feedback.type === "success"
                ? "border-emerald-200 bg-emerald-50 text-emerald-800 dark:border-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-300"
                : "border-red-200 bg-red-50 text-red-700 dark:border-red-900 dark:bg-red-950/40 dark:text-red-300"
            }`}
          >
            {feedback.type === "success" ? (
              <CheckCircle2 className="h-4 w-4 shrink-0" />
            ) : (
              <AlertCircle className="h-4 w-4 shrink-0" />
            )}
            <span>{feedback.text}</span>
          </div>
        ) : null}

        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            <Select
              label="Select Student"
              value={studentId}
              onChange={(e) => setStudentId(e.target.value)}
              options={students.map((s) => ({
                value: s.id,
                label: `${s.fullName} (${s.studentCode}) — ${s.courseName}`,
              }))}
            />
            <Input
              label="Course / Exam Title"
              placeholder={selectedStudent?.courseName || "e.g. ADCA Final Exam"}
              value={examTitle}
              onChange={(e) => setExamTitle(e.target.value)}
            />
          </div>

          <div className="border-border overflow-x-auto rounded-xl border">
            <table className="w-full min-w-[720px] border-collapse text-left text-xs">
              <thead>
                <tr className="border-border bg-surface text-muted border-b font-semibold uppercase">
                  <th className="px-3 py-2.5">Subject Name</th>
                  <th className="px-2 py-2.5 text-center">Theory Full</th>
                  <th className="px-2 py-2.5 text-center">Lab Full</th>
                  <th className="px-2 py-2.5 text-center">Total Full</th>
                  <th className="px-2 py-2.5 text-center">Theory Obtained</th>
                  <th className="px-2 py-2.5 text-center">Lab Obtained</th>
                  <th className="px-2 py-2.5 text-center">Total Obtained</th>
                  <th className="px-2 py-2.5" />
                </tr>
              </thead>
              <tbody className="divide-border divide-y">
                {rows.map((row, idx) => (
                  <tr key={idx}>
                    <td className="px-2 py-1.5">
                      <input
                        type="text"
                        value={row.subjectName}
                        onChange={(e) => updateRow(idx, { subjectName: e.target.value })}
                        className="border-border bg-background w-full rounded border px-2 py-1 text-xs"
                        required
                      />
                    </td>
                    <td className="px-2 py-1.5">
                      <input
                        type="number"
                        min={0}
                        value={row.theoryMax}
                        onChange={(e) =>
                          updateRow(idx, { theoryMax: Number(e.target.value) || 0 })
                        }
                        className="border-border bg-surface w-16 rounded border px-2 py-1 text-center text-xs"
                      />
                    </td>
                    <td className="px-2 py-1.5">
                      <input
                        type="number"
                        min={0}
                        value={row.labMax}
                        onChange={(e) =>
                          updateRow(idx, { labMax: Number(e.target.value) || 0 })
                        }
                        className="border-border bg-surface w-16 rounded border px-2 py-1 text-center text-xs"
                      />
                    </td>
                    <td className="px-2 py-1.5 text-center font-semibold">
                      {row.theoryMax + row.labMax}
                    </td>
                    <td className="px-2 py-1.5">
                      <input
                        type="number"
                        min={0}
                        max={row.theoryMax}
                        value={row.theoryObtained}
                        onKeyDown={handleEnterMoveNext}
                        onChange={(e) =>
                          updateRow(idx, {
                            theoryObtained: Number(e.target.value) || 0,
                          })
                        }
                        className="border-border bg-background w-16 rounded border px-2 py-1 text-center text-xs"
                      />
                    </td>
                    <td className="px-2 py-1.5">
                      <input
                        type="number"
                        min={0}
                        max={row.labMax}
                        value={row.labObtained}
                        onKeyDown={handleEnterMoveNext}
                        onChange={(e) =>
                          updateRow(idx, {
                            labObtained: Number(e.target.value) || 0,
                          })
                        }
                        className="border-border bg-background w-16 rounded border px-2 py-1 text-center text-xs"
                      />
                    </td>
                    <td className="px-2 py-1.5 text-center font-bold text-emerald-600">
                      {row.theoryObtained + row.labObtained}
                    </td>
                    <td className="px-2 py-1.5 text-center">
                      {rows.length > 1 ? (
                        <button
                          type="button"
                          onClick={() =>
                            setRows((prev) => prev.filter((_, i) => i !== idx))
                          }
                          className="text-muted hover:text-danger"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      ) : null}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2">
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() =>
                setRows((prev) => [
                  ...prev,
                  {
                    subjectName: "NEW SUBJECT",
                    theoryMax: 60,
                    labMax: 40,
                    theoryObtained: 0,
                    labObtained: 0,
                  },
                ])
              }
            >
              <Plus className="mr-1 h-3.5 w-3.5" />
              Add Subject
            </Button>
            <Button type="submit" loading={saving}>
              Add Marksheet
            </Button>
          </div>
        </form>
      </CardContent>
    </Card>
  );
}
