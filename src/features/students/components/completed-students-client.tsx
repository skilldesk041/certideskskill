"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Select } from "@/components/ui/select";
import { STUDENT_STATUS_META } from "@/lib/students/lifecycle";
import type { listCompletedStudents } from "@/services/completed-students.service";

const currency = new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR" });

export function CompletedStudentsClient({
  students,
  canWrite,
}: {
  students: Awaited<ReturnType<typeof listCompletedStudents>>;
  canWrite: boolean;
}) {
  const router = useRouter();
  const [course, setCourse] = React.useState("");
  const [batch, setBatch] = React.useState("");
  const [saving, setSaving] = React.useState<string | null>(null);
  const [error, setError] = React.useState("");
  const courses = [
    ...new Set(students.map(({ courseName }) => courseName).filter(Boolean)),
  ].sort();
  const batches = [
    ...new Set(students.map(({ batchName }) => batchName).filter(Boolean)),
  ].sort();
  const filtered = students.filter(
    (student) =>
      (!course || student.courseName === course) &&
      (!batch || student.batchName === batch)
  );

  async function markCompleted(id: string, name: string) {
    if (!window.confirm(`Mark ${name} as academically completed?`)) return;
    setSaving(id);
    setError("");
    try {
      const response = await fetch(`/api/institute/students/${id}/status`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status: "completed" }),
      });
      const result = await response.json();
      if (!response.ok || !result.ok)
        throw new Error(result.error?.message || "Unable to mark the student completed.");
      router.refresh();
    } catch (cause) {
      setError(
        cause instanceof Error ? cause.message : "Unable to mark the student completed."
      );
    } finally {
      setSaving(null);
    }
  }

  async function exportExcel() {
    setError("");
    try {
      const { utils, writeFile } = await import("xlsx");
      const workbook = utils.book_new();
      const sheet = utils.json_to_sheet(
        filtered.map((student) => ({
          Student: student.fullName,
          "Student ID": student.studentCode,
          Course: student.courseName,
          Batch: student.batchName || "",
          Status: STUDENT_STATUS_META[student.status].label,
          "Session End": student.sessionToDate || "",
          "Completion Date": student.completionDate || "",
          "Pending Fee (INR)":
            student.pendingPaise === null ? "" : student.pendingPaise / 100,
          Certificate:
            student.certificateIssued === null
              ? ""
              : student.certificateIssued
                ? "Issued"
                : "Not issued",
        }))
      );
      utils.book_append_sheet(workbook, sheet, "Students");
      writeFile(workbook, "completed-students.xlsx");
    } catch {
      setError("Unable to export the student list.");
    }
  }

  return (
    <div className="space-y-4">
      <div className="grid items-end gap-3 sm:grid-cols-[1fr_1fr_auto]">
        <Select
          label="Course"
          value={course}
          onChange={(event) => setCourse(event.target.value)}
          options={[
            { label: "All courses", value: "" },
            ...courses.map((value) => ({ label: value, value })),
          ]}
        />
        <Select
          label="Batch"
          value={batch}
          onChange={(event) => setBatch(event.target.value)}
          options={[
            { label: "All batches", value: "" },
            ...batches.map((value) => ({ label: value, value })),
          ]}
        />
        <Button
          type="button"
          variant="outline"
          disabled={!filtered.length}
          onClick={() => void exportExcel()}
        >
          Export Excel
        </Button>
      </div>
      {error && (
        <p role="alert" className="text-danger text-sm">
          {error}
        </p>
      )}
      <div className="border-border overflow-x-auto rounded-lg border">
        <table className="divide-border w-full min-w-[800px] divide-y text-left text-sm">
          <thead className="bg-surface">
            <tr>
              {[
                "Student",
                "Course / Batch",
                "Status",
                "Session End",
                "Completion Date",
                "Pending Fee",
                "Certificate",
                "Actions",
              ].map((heading) => (
                <th key={heading} scope="col" className="px-3 py-2">
                  {heading}
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-border divide-y">
            {!filtered.length && (
              <tr>
                <td className="text-muted p-4" colSpan={8}>
                  No matching students.
                </td>
              </tr>
            )}
            {filtered.map((student) => (
              <tr key={student.id}>
                <td className="px-3 py-3 font-medium">
                  {student.fullName}
                  <p className="text-muted text-xs">{student.studentCode}</p>
                </td>
                <td className="px-3 py-3">
                  {student.courseName}
                  <p className="text-muted text-xs">{student.batchName || "—"}</p>
                </td>
                <td className="px-3 py-3">{STUDENT_STATUS_META[student.status].label}</td>
                <td className="px-3 py-3">{student.sessionToDate || "—"}</td>
                <td className="px-3 py-3">{student.completionDate || "—"}</td>
                <td className="px-3 py-3">
                  {student.pendingPaise === null
                    ? "—"
                    : currency.format(student.pendingPaise / 100)}
                </td>
                <td className="px-3 py-3">
                  {student.certificateIssued === null
                    ? "—"
                    : student.certificateIssued
                      ? "Issued"
                      : "Not issued"}
                </td>
                <td className="space-y-2 px-3 py-3">
                  <Link
                    className="text-primary block font-medium hover:underline"
                    href={`/institute/students/${student.id}`}
                    prefetch={false}
                  >
                    View Profile
                  </Link>
                  {canWrite && student.status !== "completed" && (
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      loading={saving === student.id}
                      disabled={saving !== null}
                      onClick={() => void markCompleted(student.id, student.fullName)}
                    >
                      Mark Completed
                    </Button>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
