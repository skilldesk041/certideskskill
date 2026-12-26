"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { CheckCircle2, Download, Search } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { STUDENT_STATUS_META } from "@/lib/students/lifecycle";
import type {
  CompletedStudentsTab,
  listCompletedStudents,
} from "@/services/completed-students.service";

const currency = new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR" });

type CompletedStudentRow = Awaited<ReturnType<typeof listCompletedStudents>>[number];

const STATUS_BADGE_VARIANT: Record<
  CompletedStudentRow["status"],
  "default" | "success" | "warning" | "danger" | "outline"
> = {
  active: "success",
  completed: "success",
  on_leave: "warning",
  suspended: "warning",
  dropped: "danger",
  cancelled: "danger",
  disabled: "danger",
  inactive: "default",
  deleted: "danger",
};

export function CompletedStudentsClient({
  tab = "completed",
  students,
  canWrite,
}: {
  tab?: CompletedStudentsTab;
  students: CompletedStudentRow[];
  canWrite: boolean;
}) {
  const router = useRouter();
  const [search, setSearch] = React.useState("");
  const [course, setCourse] = React.useState("");
  const [batch, setBatch] = React.useState("");
  const [saving, setSaving] = React.useState<string | null>(null);
  const [error, setError] = React.useState("");
  const [success, setSuccess] = React.useState("");

  const courses = React.useMemo(
    () =>
      [...new Set(students.map(({ courseName }) => courseName).filter(Boolean))].sort(),
    [students]
  );

  const batches = React.useMemo(
    () =>
      [
        ...new Set(
          students
            .filter((student) => !course || student.courseName === course)
            .map(({ batchName }) => batchName)
            .filter(Boolean)
        ),
      ].sort(),
    [students, course]
  );

  const query = search.trim().toLowerCase();
  const filtered = students.filter((student) => {
    if (course && student.courseName !== course) return false;
    if (batch && student.batchName !== batch) return false;
    if (!query) return true;
    return [student.fullName, student.studentCode, student.courseName, student.batchName]
      .filter(Boolean)
      .some((value) => value.toLowerCase().includes(query));
  });

  const hasFeePermission = students.some((s) => s.pendingPaise !== null);
  const hasCertPermission = students.some((s) => s.certificateIssued !== null);
  const totalPendingPaise = filtered.reduce(
    (sum, s) => sum + (s.pendingPaise ?? 0),
    0
  );
  const certificatesIssuedCount = filtered.filter(
    (s) => s.certificateIssued === true
  ).length;

  async function markCompleted(student: CompletedStudentRow) {
    const batchNote = student.batchName
      ? ` Their seat in "${student.batchName}" will be released.`
      : "";
    if (!window.confirm(`Mark ${student.fullName} as academically completed?${batchNote}`))
      return;
    setSaving(student.id);
    setError("");
    setSuccess("");
    try {
      const response = await fetch(`/api/institute/students/${student.id}/status`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status: "completed" }),
      });
      const result = await response.json();
      if (!response.ok || !result.ok) {
        throw new Error(result.error?.message || "Unable to mark the student completed.");
      }
      setSuccess(
        student.batchName
          ? `${student.fullName} marked as completed and seat released from "${student.batchName}".`
          : `${student.fullName} marked as completed.`
      );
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
          "Batch Seat":
            student.studentType === "certificate_only"
              ? "No batch"
              : student.status === "completed" || student.seatRetained === false
                ? "Released"
                : "Occupied",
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
      const fileName =
        tab === "duration-ended"
          ? "duration-ended-students.xlsx"
          : tab === "certificate-only"
            ? "certificate-only-students.xlsx"
            : "completed-students.xlsx";
      writeFile(workbook, fileName);
    } catch {
      setError("Unable to export the student list.");
    }
  }

  const emptyMessage =
    course || batch || query
      ? "No matching students."
      : tab === "duration-ended"
        ? "No students with an ended session duration are pending completion."
        : tab === "certificate-only"
          ? "No Certificate Only students found."
          : "No completed students yet.";

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <div className="border-border bg-card rounded-xl border px-4 py-3 shadow-sm">
          <p className="text-muted text-xs font-medium">Students Shown</p>
          <p className="text-foreground mt-1 text-xl font-bold tabular-nums">
            {filtered.length}
          </p>
        </div>
        <div className="border-border bg-card rounded-xl border px-4 py-3 shadow-sm">
          <p className="text-muted text-xs font-medium">Total Pending Fee</p>
          <p className="text-foreground mt-1 text-xl font-bold tabular-nums">
            {hasFeePermission ? currency.format(totalPendingPaise / 100) : "—"}
          </p>
        </div>
        <div className="border-border bg-card rounded-xl border px-4 py-3 shadow-sm">
          <p className="text-muted text-xs font-medium">Certificates Issued</p>
          <p className="text-success mt-1 text-xl font-bold tabular-nums">
            {hasCertPermission ? certificatesIssuedCount : "—"}
          </p>
        </div>
      </div>

      <div className="grid items-end gap-3 md:grid-cols-[1.4fr_1fr_1fr_auto]">
        <div className="relative">
          <label className="text-foreground mb-1.5 block text-sm font-medium">
            Search
          </label>
          <Search
            className="text-muted pointer-events-none absolute bottom-2.5 left-3 h-4 w-4"
            aria-hidden="true"
          />
          <Input
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder="Name, student ID, course, or batch..."
            className="pl-9"
          />
        </div>
        <Select
          label="Course"
          value={course}
          onChange={(event) => {
            const nextCourse = event.target.value;
            setCourse(nextCourse);
            if (
              batch &&
              !students.some(
                (s) => (!nextCourse || s.courseName === nextCourse) && s.batchName === batch
              )
            ) {
              setBatch("");
            }
          }}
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
          leftIcon={<Download className="h-4 w-4" aria-hidden="true" />}
          onClick={() => void exportExcel()}
        >
          Export Excel
        </Button>
      </div>

      {error && (
        <p
          role="alert"
          className="bg-danger-soft text-danger rounded-lg border border-red-200 px-3.5 py-2.5 text-sm dark:border-red-800/60"
        >
          {error}
        </p>
      )}
      {success && (
        <p
          role="status"
          className="bg-success-soft text-success flex items-center gap-2 rounded-lg border border-emerald-200 px-3.5 py-2.5 text-sm dark:border-emerald-800/60"
        >
          <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span>{success}</span>
        </p>
      )}

      <div className="border-border bg-card overflow-x-auto rounded-xl border shadow-sm">
        <table className="divide-border w-full min-w-[820px] divide-y text-left text-sm">
          <thead className="bg-surface text-muted text-xs font-semibold uppercase">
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
                <th key={heading} scope="col" className="px-3.5 py-3">
                  {heading}
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-border divide-y">
            {!filtered.length && (
              <tr>
                <td className="text-muted p-6 text-center" colSpan={8}>
                  {emptyMessage}
                </td>
              </tr>
            )}
            {filtered.map((student) => {
              const seatReleased =
                student.status === "completed" || student.seatRetained === false;
              return (
                <tr key={student.id} className="hover:bg-surface/60 transition">
                  <td className="px-3.5 py-3 font-medium">
                    <div className="text-foreground">{student.fullName}</div>
                    <p className="text-muted font-mono text-xs">{student.studentCode}</p>
                  </td>
                  <td className="px-3.5 py-3">
                    <div className="text-foreground">{student.courseName}</div>
                    <p className="text-muted text-xs">
                      {student.batchName || "—"}
                      {student.batchName && seatReleased ? (
                        <span className="text-success ml-1.5 font-medium">
                          · Seat Released
                        </span>
                      ) : null}
                    </p>
                  </td>
                  <td className="px-3.5 py-3">
                    <Badge variant={STATUS_BADGE_VARIANT[student.status]}>
                      {STUDENT_STATUS_META[student.status].label}
                    </Badge>
                  </td>
                  <td className="text-muted px-3.5 py-3">
                    {student.sessionToDate || "—"}
                  </td>
                  <td className="text-muted px-3.5 py-3">
                    {student.completionDate || "—"}
                  </td>
                  <td className="px-3.5 py-3 font-medium tabular-nums">
                    {student.pendingPaise === null ? (
                      "—"
                    ) : student.pendingPaise > 0 ? (
                      <span className="text-warning">
                        {currency.format(student.pendingPaise / 100)}
                      </span>
                    ) : (
                      <span className="text-success">
                        {currency.format(0)}
                      </span>
                    )}
                  </td>
                  <td className="px-3.5 py-3">
                    {student.certificateIssued === null ? (
                      "—"
                    ) : student.certificateIssued ? (
                      <Badge variant="success">Issued</Badge>
                    ) : (
                      <Badge variant="outline">Not issued</Badge>
                    )}
                  </td>
                  <td className="space-y-2 px-3.5 py-3">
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
                        onClick={() => void markCompleted(student)}
                      >
                        Mark Completed
                      </Button>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}
