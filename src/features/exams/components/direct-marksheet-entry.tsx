"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { AlertCircle, BookOpen, CheckCircle2 } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { normalizeMarksInput, validateSubjectMarksEntry } from "@/lib/utils/marks";
import { computeGradeAndResult } from "@/lib/utils/academic-grading";
import type { CourseRecord } from "@/types/academic";

interface StudentOption {
  id: string;
  fullName: string;
  studentCode: string;
  courseId?: string | null;
  courseName: string;
  certificateIssued?: boolean;
}

interface SubjectRow {
  subjectId: string;
  subjectName: string;
  theoryMax: number;
  labMax: number;
  maxMarks: number;
  passingMarks: number;
  theoryObtained: string;
  labObtained: string;
}

function mapCourseSubjectsToRows(course: CourseRecord | undefined): SubjectRow[] {
  if (!course || course.subjects.length === 0) return [];
  return course.subjects
    .filter((subject) => subject.active !== false)
    .sort((a, b) => a.order - b.order)
    .map((sub) => {
      const hasSplit =
        sub.theoryMaxMarks !== undefined || sub.practicalMaxMarks !== undefined;
      const theoryMax = hasSplit
        ? (sub.theoryMaxMarks ?? Math.max(0, sub.maxMarks - (sub.practicalMaxMarks ?? 0)))
        : sub.maxMarks;
      const labMax = hasSplit ? (sub.practicalMaxMarks ?? 0) : 0;
      return {
        subjectId: sub.id,
        subjectName: sub.name,
        theoryMax,
        labMax,
        maxMarks: sub.maxMarks,
        passingMarks: sub.passingMarks ?? Math.ceil(sub.maxMarks * 0.35),
        theoryObtained: "",
        labObtained: "",
      };
    });
}

export function DirectMarksheetEntry({
  students,
  courses = [],
  defaultStudentId,
}: {
  students: StudentOption[];
  courses?: CourseRecord[];
  defaultStudentId?: string | undefined;
}) {
  const router = useRouter();
  const [studentId, setStudentId] = React.useState(
    defaultStudentId || students[0]?.id || ""
  );
  const [examTitle, setExamTitle] = React.useState("");
  const [examDate, setExamDate] = React.useState("");
  const findCourseForStudent = (student: StudentOption | undefined) => {
    if (!student) return undefined;
    if (student.courseId) {
      const byId = courses.find((c) => c.id === student.courseId);
      if (byId) return byId;
    }
    const targetName = student.courseName.trim().toLowerCase();
    return courses.find((c) => c.name.trim().toLowerCase() === targetName);
  };

  const selectedStudent = students.find((s) => s.id === studentId);
  const matchedCourse = findCourseForStudent(selectedStudent);

  const [rows, setRows] = React.useState<SubjectRow[]>(() => {
    return mapCourseSubjectsToRows(matchedCourse);
  });

  const handleStudentChange = (nextStudentId: string) => {
    setStudentId(nextStudentId);
    const nextStudent = students.find((s) => s.id === nextStudentId);
    const nextCourse = findCourseForStudent(nextStudent);
    setRows(mapCourseSubjectsToRows(nextCourse));
  };
  const [saving, setSaving] = React.useState(false);
  const [feedback, setFeedback] = React.useState<{
    type: "success" | "error";
    text: string;
  } | null>(null);

  const summary = React.useMemo(() => {
    let totalMax = 0;
    let totalObtained = 0;
    let allPassed = rows.length > 0;
    for (const r of rows) {
      totalMax += r.maxMarks;
      const obtained =
        (r.theoryObtained === "" ? 0 : Number(r.theoryObtained)) +
        (r.labObtained === "" ? 0 : Number(r.labObtained));
      totalObtained += obtained;
      allPassed &&= obtained >= r.passingMarks;
    }
    const pct = totalMax > 0 ? Math.round((totalObtained / totalMax) * 10000) / 100 : 0;
    return { totalMax, totalObtained, pct, ...computeGradeAndResult(pct, allPassed) };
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
    if (!studentId) {
      setFeedback({ type: "error", text: "Please select a student." });
      return;
    }
    const validatedSubjects: {
      subjectId: string;
      theoryObtained: number;
      labObtained: number;
    }[] = [];

    for (const row of rows) {
      const check = validateSubjectMarksEntry({
        subjectName: row.subjectName,
        theoryMax: row.theoryMax,
        labMax: row.labMax,
        theoryObtainedRaw: row.theoryObtained,
        labObtainedRaw: row.labObtained,
      });
      if (!check.ok) {
        setFeedback({ type: "error", text: check.error });
        return;
      }
      validatedSubjects.push({
        subjectId: row.subjectId,
        theoryObtained: check.theoryObtained,
        labObtained: check.labObtained,
      });
    }

    setFeedback(null);
    setSaving(true);
    try {
      const res = await fetch("/api/institute/marksheets/direct", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          studentId,
          examTitle: examTitle.trim() || selectedStudent?.courseName || "Final Exam",
          examDate: examDate || undefined,
          subjects: validatedSubjects,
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
            <Badge variant={summary.result === "PASS" ? "success" : "danger"}>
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
              onChange={(e) => handleStudentChange(e.target.value)}
              options={students.map((s) => ({
                value: s.id,
                label: `${s.fullName} (${s.studentCode}) — ${s.courseName}${s.certificateIssued ? " [Cert Issued]" : ""}`,
              }))}
            />
            <Input
              label="Course / Exam Title"
              placeholder={selectedStudent?.courseName || "e.g. ADCA Final Exam"}
              value={examTitle}
              onChange={(e) => setExamTitle(e.target.value)}
            />
            <Input
              label="Examination date"
              type="date"
              value={examDate}
              onChange={(event) => setExamDate(event.target.value)}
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
                </tr>
              </thead>
              <tbody className="divide-border divide-y">
                {rows.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="text-muted px-4 py-6 text-center text-xs">
                      No subjects configured for this course yet.{" "}
                      <Link
                        prefetch={false}
                        href={
                          matchedCourse
                            ? `/institute/courses/${matchedCourse.id}`
                            : "/institute/courses"
                        }
                        className="text-primary font-semibold underline"
                      >
                        Go to Courses &rarr; Manage Subjects
                      </Link>{" "}
                      to add subjects first.
                    </td>
                  </tr>
                ) : (
                  rows.map((row, idx) => (
                    <tr key={`${row.subjectName}-${idx}`}>
                      <td className="px-3 py-2 text-xs font-medium">{row.subjectName}</td>
                      <td className="px-2 py-2 text-center text-xs tabular-nums">
                        {row.theoryMax}
                      </td>
                      <td className="px-2 py-2 text-center text-xs tabular-nums">
                        {row.labMax}
                      </td>
                      <td className="px-2 py-1.5 text-center font-semibold">
                        {row.theoryMax + row.labMax}
                      </td>
                      <td className="px-2 py-1.5">
                        <input
                          type="text"
                          inputMode="numeric"
                          placeholder="—"
                          value={row.theoryObtained}
                          onKeyDown={handleEnterMoveNext}
                          onChange={(e) =>
                            updateRow(idx, {
                              theoryObtained: normalizeMarksInput(e.target.value),
                            })
                          }
                          className="border-border bg-background w-16 rounded border px-2 py-1 text-center text-xs tabular-nums"
                        />
                      </td>
                      <td className="px-2 py-1.5">
                        <input
                          type="text"
                          inputMode="numeric"
                          placeholder="—"
                          value={row.labObtained}
                          onKeyDown={handleEnterMoveNext}
                          onChange={(e) =>
                            updateRow(idx, {
                              labObtained: normalizeMarksInput(e.target.value),
                            })
                          }
                          className="border-border bg-background w-16 rounded border px-2 py-1 text-center text-xs tabular-nums"
                        />
                      </td>
                      <td className="px-2 py-1.5 text-center font-bold text-emerald-600">
                        {(row.theoryObtained === "" ? 0 : Number(row.theoryObtained)) +
                          (row.labObtained === "" ? 0 : Number(row.labObtained))}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2">
            <Link
              prefetch={false}
              href={
                matchedCourse
                  ? `/institute/courses/${matchedCourse.id}`
                  : "/institute/courses"
              }
              className="text-muted hover:text-foreground inline-flex items-center gap-1.5 text-xs font-medium"
            >
              <BookOpen className="h-3.5 w-3.5" />
              Manage subjects in Courses
            </Link>
            <Button type="submit" loading={saving} disabled={rows.length === 0}>
              Add Marksheet
            </Button>
          </div>
        </form>
      </CardContent>
    </Card>
  );
}
