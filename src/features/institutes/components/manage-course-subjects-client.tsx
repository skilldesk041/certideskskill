"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import {
  ArrowDown,
  ArrowUp,
  CheckCircle2,
  Plus,
  Save,
  Trash2,
  AlertCircle,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import type { CourseRecord, CourseSubject } from "@/types/academic";

export function ManageCourseSubjectsClient({
  course,
  canWrite,
}: {
  course: CourseRecord;
  canWrite: boolean;
}) {
  const router = useRouter();
  const [subjects, setSubjects] = React.useState<CourseSubject[]>(() =>
    [...course.subjects].sort((a, b) => a.order - b.order)
  );
  const [saving, setSaving] = React.useState(false);
  const [feedback, setFeedback] = React.useState<{
    type: "success" | "error";
    text: string;
  } | null>(null);

  const handleAddSubject = () => {
    const nextOrder = subjects.length + 1;
    setSubjects((prev) => [
      ...prev,
      {
        id: `sub_${Date.now()}_${nextOrder}`,
        name: "",
        code: `SUB-${String(nextOrder).padStart(2, "0")}`,
        order: nextOrder,
        maxMarks: 100,
        theoryMaxMarks: 70,
        practicalMaxMarks: 30,
        passingMarks: 35,
        type: "both",
        active: true,
      },
    ]);
  };

  const updateSubject = (index: number, patch: Partial<CourseSubject>) => {
    setSubjects((prev) =>
      prev.map((sub, i) => {
        if (i !== index) return sub;
        const next = { ...sub, ...patch };
        if (patch.theoryMaxMarks !== undefined || patch.practicalMaxMarks !== undefined) {
          const t = next.theoryMaxMarks ?? 0;
          const p = next.practicalMaxMarks ?? 0;
          if (t + p > 0) {
            next.maxMarks = t + p;
          }
        }
        return next;
      })
    );
  };

  const moveSubject = (index: number, direction: -1 | 1) => {
    const target = index + direction;
    if (target < 0 || target >= subjects.length) return;
    setSubjects((prev) => {
      const copy = [...prev];
      const current = copy[index];
      const swapped = copy[target];
      if (!current || !swapped) return prev;
      copy[index] = swapped;
      copy[target] = current;
      return copy.map((s, idx) => ({ ...s, order: idx + 1 }));
    });
  };

  const removeSubject = (index: number) => {
    setSubjects((prev) =>
      prev.filter((_, i) => i !== index).map((s, idx) => ({ ...s, order: idx + 1 }))
    );
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canWrite) return;
    setFeedback(null);

    const cleaned = subjects
      .map((s, idx) => ({
        ...s,
        name: s.name.trim(),
        code: s.code.trim().toUpperCase() || `SUB-${String(idx + 1).padStart(2, "0")}`,
        order: idx + 1,
      }))
      .filter((s) => s.name.length > 0);

    if (cleaned.length === 0) {
      setFeedback({
        type: "error",
        text: "Please keep at least one subject with a valid name.",
      });
      return;
    }

    setSaving(true);
    try {
      const res = await fetch(`/api/institute/courses/${course.id}/subjects`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ subjects: cleaned }),
      });
      const json = (await res.json()) as {
        ok: boolean;
        data?: { course: CourseRecord };
        error?: { message?: string };
      };
      if (!res.ok || !json.ok || !json.data) {
        setFeedback({
          type: "error",
          text: json.error?.message ?? "Failed to update course subjects.",
        });
        return;
      }
      setSubjects(json.data.course.subjects);
      setFeedback({
        type: "success",
        text: `Saved ${json.data.course.subjects.length} subject(s) for ${course.name}. Examinations and Marksheets will now use this updated structure.`,
      });
      router.refresh();
    } catch {
      setFeedback({
        type: "error",
        text: "Network error while saving course subjects.",
      });
    } finally {
      setSaving(false);
    }
  };

  return (
    <Card>
      <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-3">
        <div>
          <CardTitle>Manage Subjects ({subjects.length})</CardTitle>
          <p className="text-muted mt-1 text-xs">
            Centralized subject structure for {course.name}. Existing student records and
            already generated marksheets are never altered retroactively.
          </p>
        </div>
        {canWrite && (
          <Button type="button" variant="outline" size="sm" onClick={handleAddSubject}>
            <Plus className="mr-1.5 h-3.5 w-3.5" aria-hidden="true" />
            Add Subject
          </Button>
        )}
      </CardHeader>
      <CardContent>
        <form onSubmit={handleSave} className="space-y-4">
          {feedback && (
            <div
              className={`flex items-center gap-2 rounded-lg border px-3 py-2 text-xs font-medium ${
                feedback.type === "success"
                  ? "border-emerald-200 bg-emerald-50 text-emerald-700"
                  : "border-rose-200 bg-rose-50 text-rose-700"
              }`}
            >
              {feedback.type === "success" ? (
                <CheckCircle2 className="h-4 w-4 shrink-0" />
              ) : (
                <AlertCircle className="h-4 w-4 shrink-0" />
              )}
              <span>{feedback.text}</span>
            </div>
          )}

          {subjects.length === 0 ? (
            <div className="text-muted rounded-lg border border-dashed p-6 text-center text-xs">
              No subjects configured for this course yet. Click &ldquo;Add Subject&rdquo;
              to add subjects.
            </div>
          ) : (
            <div className="space-y-3">
              {subjects.map((sub, idx) => (
                <div
                  key={sub.id}
                  className="border-border grid grid-cols-1 items-end gap-2.5 rounded-lg border p-3 sm:grid-cols-12"
                >
                  <div className="sm:col-span-4">
                    <label className="text-muted mb-1 block text-[11px] font-medium">
                      Subject Name #{idx + 1}
                    </label>
                    <Input
                      value={sub.name}
                      disabled={!canWrite}
                      onChange={(e) => updateSubject(idx, { name: e.target.value })}
                      placeholder="e.g. MS EXCEL / TALLY PRIME"
                      required
                    />
                  </div>
                  <div className="sm:col-span-2">
                    <label className="text-muted mb-1 block text-[11px] font-medium">
                      Code
                    </label>
                    <Input
                      value={sub.code}
                      disabled={!canWrite}
                      onChange={(e) => updateSubject(idx, { code: e.target.value })}
                      placeholder="SUB-01"
                    />
                  </div>
                  <div className="sm:col-span-2">
                    <label className="text-muted mb-1 block text-[11px] font-medium">
                      Theory Max
                    </label>
                    <Input
                      type="number"
                      min={0}
                      max={1000}
                      disabled={!canWrite}
                      value={sub.theoryMaxMarks ?? 70}
                      onChange={(e) =>
                        updateSubject(idx, {
                          theoryMaxMarks: Number(e.target.value || 0),
                        })
                      }
                    />
                  </div>
                  <div className="sm:col-span-2">
                    <label className="text-muted mb-1 block text-[11px] font-medium">
                      Practical Max
                    </label>
                    <Input
                      type="number"
                      min={0}
                      max={1000}
                      disabled={!canWrite}
                      value={sub.practicalMaxMarks ?? 30}
                      onChange={(e) =>
                        updateSubject(idx, {
                          practicalMaxMarks: Number(e.target.value || 0),
                        })
                      }
                    />
                  </div>
                  <div className="flex items-center justify-end gap-1 sm:col-span-2">
                    {canWrite && (
                      <>
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          disabled={idx === 0}
                          onClick={() => moveSubject(idx, -1)}
                          title="Move up"
                        >
                          <ArrowUp className="h-3.5 w-3.5" />
                        </Button>
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          disabled={idx === subjects.length - 1}
                          onClick={() => moveSubject(idx, 1)}
                          title="Move down"
                        >
                          <ArrowDown className="h-3.5 w-3.5" />
                        </Button>
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          onClick={() => removeSubject(idx)}
                          className="text-rose-600 hover:text-rose-700"
                          title="Remove subject"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </Button>
                      </>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}

          {canWrite && (
            <div className="flex justify-end pt-2">
              <Button type="submit" disabled={saving}>
                <Save className="mr-1.5 h-4 w-4" aria-hidden="true" />
                {saving ? "Saving Subjects..." : "Save Course Subjects"}
              </Button>
            </div>
          )}
        </form>
      </CardContent>
    </Card>
  );
}
