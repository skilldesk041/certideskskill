"use client";

import * as React from "react";
import { Download, MessageSquarePlus, Printer } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { csvEscape, getTodayIst } from "@/lib/attendance/helpers";
import type {
  AttendanceFollowUpContactStatus,
  AttendanceFollowUpRecord,
  AttendanceSettingsRecord,
  BatchRecord,
  CourseRecord,
} from "@/types/academic";

interface StudentReportRow {
  studentId: string;
  studentCode: string;
  fullName: string;
  batchName: string;
  courseName: string;
  phone: string;
  present: number;
  absent: number;
  leave: number;
  late: number;
  totalMarked: number;
  percentage: number | null;
  consecutiveAbsences: number;
}

interface AnalyticsData {
  startDate: string;
  endDate: string;
  overall: {
    present: number;
    absent: number;
    leave: number;
    late: number;
    totalMarked: number;
    percentage: number | null;
  };
  dailyTrend: Array<{
    date: string;
    present: number;
    absent: number;
    leave: number;
    percentage: number | null;
  }>;
  batchComparison: Array<{
    batchId: string;
    batchName: string;
    courseName: string;
    totalMarked: number;
    percentage: number | null;
  }>;
  courseComparison: Array<{
    courseName: string;
    totalMarked: number;
    percentage: number | null;
  }>;
  studentReports: StudentReportRow[];
  belowThreshold: StudentReportRow[];
  consecutiveAbsentStudents: StudentReportRow[];
  frequentlyAbsent: StudentReportRow[];
  settings: AttendanceSettingsRecord;
}

export function AnalyticsFollowUpsTab({
  courses,
  batches,
  selectedCourseId,
  setSelectedCourseId,
  selectedBatchId,
  setSelectedBatchId,
  canWrite,
}: {
  courses: CourseRecord[];
  batches: BatchRecord[];
  selectedCourseId: string;
  setSelectedCourseId: (value: string) => void;
  selectedBatchId: string;
  setSelectedBatchId: (value: string) => void;
  canWrite: boolean;
}) {
  const today = getTodayIst();
  const [startDate, setStartDate] = React.useState(`${today.slice(0, 7)}-01`);
  const [endDate, setEndDate] = React.useState(today);
  const [data, setData] = React.useState<AnalyticsData | null>(null);
  const [followUps, setFollowUps] = React.useState<AttendanceFollowUpRecord[]>([]);
  const [loading, setLoading] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);

  // Follow-up modal state
  const [followUpStudent, setFollowUpStudent] = React.useState<StudentReportRow | null>(
    null
  );
  const [note, setNote] = React.useState("");
  const [followUpDate, setFollowUpDate] = React.useState(today);
  const [contactStatus, setContactStatus] =
    React.useState<AttendanceFollowUpContactStatus>("called");
  const [savingFollowUp, setSavingFollowUp] = React.useState(false);

  React.useEffect(() => {
    const controller = new AbortController();
    const params = new URLSearchParams({ startDate, endDate });
    if (selectedCourseId) params.set("courseId", selectedCourseId);
    if (selectedBatchId) params.set("batchId", selectedBatchId);
    void Promise.all([
      fetch(`/api/institute/attendance/analytics?${params.toString()}`, {
        signal: controller.signal,
      }),
      fetch("/api/institute/attendance/follow-ups", { signal: controller.signal }),
    ])
      .then(async ([aRes, fRes]) => {
        const aJson = (await aRes.json()) as {
          ok: boolean;
          data?: AnalyticsData;
          error?: { message?: string };
        };
        const fJson = (await fRes.json()) as {
          ok: boolean;
          data?: { followUps: AttendanceFollowUpRecord[] };
        };
        if (controller.signal.aborted) return;
        if (!aRes.ok || !aJson.ok || !aJson.data) {
          throw new Error(aJson.error?.message || "Failed to load analytics.");
        }
        setData(aJson.data);
        setError(null);
        if (fRes.ok && fJson.ok && fJson.data) {
          setFollowUps(fJson.data.followUps);
        }
      })
      .catch((err) => {
        if (!controller.signal.aborted) {
          setError(err instanceof Error ? err.message : "Failed to load analytics.");
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [startDate, endDate, selectedCourseId, selectedBatchId]);

  const handleAddFollowUp = async () => {
    if (!followUpStudent || !note.trim()) return;
    setSavingFollowUp(true);
    setError(null);
    try {
      const res = await fetch("/api/institute/attendance/follow-ups", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          studentId: followUpStudent.studentId,
          note: note.trim(),
          followUpDate,
          contactStatus,
          status: "pending",
        }),
      });
      const json = (await res.json()) as {
        ok: boolean;
        data?: { followUp: AttendanceFollowUpRecord };
        error?: { message?: string };
      };
      if (!res.ok || !json.ok || !json.data) {
        throw new Error(json.error?.message || "Failed to save follow-up.");
      }
      setFollowUps((prev) => [json.data!.followUp, ...prev]);
      setFollowUpStudent(null);
      setNote("");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to save follow-up.");
    } finally {
      setSavingFollowUp(false);
    }
  };

  const toggleFollowUpStatus = async (item: AttendanceFollowUpRecord) => {
    const nextStatus = item.status === "pending" ? "resolved" : "pending";
    const res = await fetch("/api/institute/attendance/follow-ups", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id: item.id, status: nextStatus }),
    });
    const json = (await res.json()) as {
      ok: boolean;
      data?: { followUp: AttendanceFollowUpRecord };
    };
    if (res.ok && json.ok && json.data) {
      setFollowUps((prev) =>
        prev.map((f) => (f.id === item.id ? json.data!.followUp : f))
      );
    }
  };

  const exportCsv = () => {
    if (!data) return;
    const header = [
      "Student ID",
      "Name",
      "Course",
      "Batch",
      "Present",
      "Absent",
      "Leave",
      "Late",
      "Total Marked",
      "Percentage",
      "Consecutive Absences",
    ];
    const rows = data.studentReports.map((r) => [
      r.studentCode,
      r.fullName,
      r.courseName,
      r.batchName,
      r.present,
      r.absent,
      r.leave,
      r.late,
      r.totalMarked,
      r.percentage === null ? "" : `${r.percentage}%`,
      r.consecutiveAbsences,
    ]);
    const csv = [header, ...rows].map((r) => r.map(csvEscape).join(",")).join("\n");
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `attendance-report-${startDate}-to-${endDate}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const exportExcel = async () => {
    if (!data) return;
    const { utils, writeFile } = await import("xlsx");
    const wb = utils.book_new();
    const sheet = utils.json_to_sheet(
      data.studentReports.map((r) => ({
        "Student ID": r.studentCode,
        Name: r.fullName,
        Course: r.courseName,
        Batch: r.batchName,
        Present: r.present,
        Absent: r.absent,
        Leave: r.leave,
        Late: r.late,
        "Total Marked": r.totalMarked,
        "Percentage %": r.percentage ?? "",
        "Consecutive Absences": r.consecutiveAbsences,
      }))
    );
    utils.book_append_sheet(wb, sheet, "Attendance Report");
    writeFile(wb, `attendance-report-${startDate}-to-${endDate}.xlsx`);
  };

  return (
    <div className="space-y-4">
      <div className="border-border bg-card grid grid-cols-1 items-end gap-3 rounded-xl border p-4 shadow-xs sm:grid-cols-2 lg:grid-cols-5">
        <Input
          label="From Date"
          type="date"
          value={startDate}
          onChange={(e) => setStartDate(e.target.value)}
        />
        <Input
          label="To Date"
          type="date"
          value={endDate}
          onChange={(e) => setEndDate(e.target.value)}
        />
        <Select
          label="Course"
          value={selectedCourseId}
          onChange={(e) => {
            setSelectedCourseId(e.target.value);
            setSelectedBatchId("");
          }}
          options={[
            { label: "All courses", value: "" },
            ...courses.map((c) => ({ label: c.name, value: c.id })),
          ]}
        />
        <Select
          label="Batch"
          value={selectedBatchId}
          onChange={(e) => setSelectedBatchId(e.target.value)}
          options={[
            { label: "All batches", value: "" },
            ...batches
              .filter((b) => !selectedCourseId || b.courseId === selectedCourseId)
              .map((b) => ({ label: b.name, value: b.id })),
          ]}
        />
        <div className="flex flex-wrap gap-1.5">
          <Button
            type="button"
            size="sm"
            variant="outline"
            disabled={!data?.studentReports.length}
            leftIcon={<Download className="h-3.5 w-3.5" />}
            onClick={exportCsv}
          >
            CSV
          </Button>
          <Button
            type="button"
            size="sm"
            variant="outline"
            disabled={!data?.studentReports.length}
            onClick={() => void exportExcel()}
          >
            Excel
          </Button>
          <Button
            type="button"
            size="sm"
            variant="outline"
            leftIcon={<Printer className="h-3.5 w-3.5" />}
            onClick={() => window.print()}
          >
            Print
          </Button>
        </div>
      </div>

      {error && (
        <p role="alert" className="bg-danger-soft text-danger rounded-lg p-3 text-sm">
          {error}
        </p>
      )}

      {loading ? (
        <div className="border-border bg-card text-muted rounded-xl border p-8 text-center text-sm">
          Loading attendance analytics…
        </div>
      ) : !data || data.overall.totalMarked === 0 ? (
        <div className="border-border bg-card text-muted rounded-xl border p-8 text-center text-sm">
          No attendance records found for {startDate} to {endDate}.
        </div>
      ) : (
        <div className="space-y-4">
          {/* Batch & Course comparison */}
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            <div className="border-border bg-card rounded-xl border p-4 shadow-xs">
              <h4 className="text-foreground mb-3 text-sm font-semibold">
                Batch-wise Comparison
              </h4>
              <div className="space-y-2.5">
                {data.batchComparison.map((b) => (
                  <div key={b.batchId} className="space-y-1 text-xs">
                    <div className="flex justify-between">
                      <span className="font-medium">
                        {b.batchName}{" "}
                        <span className="text-muted">({b.totalMarked} marks)</span>
                      </span>
                      <span className="font-semibold tabular-nums">
                        {b.percentage === null ? "—" : `${b.percentage}%`}
                      </span>
                    </div>
                    <div className="bg-surface h-2 w-full overflow-hidden rounded-full">
                      <div
                        className="bg-primary h-full"
                        style={{ width: `${b.percentage ?? 0}%` }}
                      />
                    </div>
                  </div>
                ))}
              </div>
            </div>

            <div className="border-border bg-card rounded-xl border p-4 shadow-xs">
              <h4 className="text-foreground mb-3 text-sm font-semibold">
                Course-wise Comparison
              </h4>
              <div className="space-y-2.5">
                {data.courseComparison.map((c) => (
                  <div key={c.courseName} className="space-y-1 text-xs">
                    <div className="flex justify-between">
                      <span className="font-medium">
                        {c.courseName}{" "}
                        <span className="text-muted">({c.totalMarked} marks)</span>
                      </span>
                      <span className="font-semibold tabular-nums">
                        {c.percentage === null ? "—" : `${c.percentage}%`}
                      </span>
                    </div>
                    <div className="bg-surface h-2 w-full overflow-hidden rounded-full">
                      <div
                        className="h-full bg-emerald-600"
                        style={{ width: `${c.percentage ?? 0}%` }}
                      />
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>

          {/* Daily Trend */}
          <div className="border-border bg-card rounded-xl border p-4 shadow-xs">
            <h4 className="text-foreground mb-3 text-sm font-semibold">
              Daily Attendance Trend
            </h4>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4">
              {data.dailyTrend.map((d) => (
                <div
                  key={d.date}
                  className="border-border flex items-center justify-between rounded-lg border px-3 py-2 text-xs"
                >
                  <div>
                    <div className="font-mono font-medium">{d.date}</div>
                    <div className="text-muted text-[10px]">
                      P:{d.present} A:{d.absent} L:{d.leave}
                    </div>
                  </div>
                  <Badge
                    variant={
                      (d.percentage ?? 0) >= data.settings.minRequiredPercentage
                        ? "success"
                        : "warning"
                    }
                  >
                    {d.percentage === null ? "—" : `${d.percentage}%`}
                  </Badge>
                </div>
              ))}
            </div>
          </div>

          {/* Below threshold & Consecutive absence tables */}
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            <div className="border-border bg-card overflow-x-auto rounded-xl border shadow-xs">
              <div className="border-border border-b px-4 py-3 text-sm font-semibold">
                Below {data.settings.lowAttendanceThreshold}% Requirement (
                {data.belowThreshold.length})
              </div>
              {data.belowThreshold.length === 0 ? (
                <p className="text-muted p-4 text-xs">
                  No students are below the configured attendance threshold.
                </p>
              ) : (
                <table className="divide-border w-full divide-y text-left text-xs">
                  <thead className="bg-surface text-muted uppercase">
                    <tr>
                      <th className="px-3 py-2">Student</th>
                      <th className="px-3 py-2">Batch</th>
                      <th className="px-3 py-2 text-center">%</th>
                      {canWrite && <th className="px-3 py-2 text-right">Follow-up</th>}
                    </tr>
                  </thead>
                  <tbody className="divide-border divide-y">
                    {data.belowThreshold.map((s) => (
                      <tr key={s.studentId}>
                        <td className="px-3 py-2 font-medium">
                          {s.fullName}
                          <div className="text-muted font-mono text-[10px]">
                            {s.studentCode}
                          </div>
                        </td>
                        <td className="text-muted px-3 py-2">{s.batchName}</td>
                        <td className="text-danger px-3 py-2 text-center font-bold tabular-nums">
                          {s.percentage}%
                        </td>
                        {canWrite && (
                          <td className="px-3 py-2 text-right">
                            <Button
                              type="button"
                              size="sm"
                              variant="outline"
                              onClick={() => {
                                setFollowUpStudent(s);
                                setNote(
                                  `Attendance dropped to ${s.percentage}% (${s.absent} absences).`
                                );
                              }}
                            >
                              <MessageSquarePlus className="h-3.5 w-3.5" />
                            </Button>
                          </td>
                        )}
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>

            <div className="border-border bg-card overflow-x-auto rounded-xl border shadow-xs">
              <div className="border-border border-b px-4 py-3 text-sm font-semibold">
                Consecutive Absences ({data.settings.consecutiveAbsenceThreshold}+) (
                {data.consecutiveAbsentStudents.length})
              </div>
              {data.consecutiveAbsentStudents.length === 0 ? (
                <p className="text-muted p-4 text-xs">
                  No students hit the consecutive absence alert threshold.
                </p>
              ) : (
                <table className="divide-border w-full divide-y text-left text-xs">
                  <thead className="bg-surface text-muted uppercase">
                    <tr>
                      <th className="px-3 py-2">Student</th>
                      <th className="px-3 py-2">Batch</th>
                      <th className="px-3 py-2 text-center">Streak</th>
                      {canWrite && <th className="px-3 py-2 text-right">Follow-up</th>}
                    </tr>
                  </thead>
                  <tbody className="divide-border divide-y">
                    {data.consecutiveAbsentStudents.map((s) => (
                      <tr key={s.studentId}>
                        <td className="px-3 py-2 font-medium">
                          {s.fullName}
                          <div className="text-muted font-mono text-[10px]">
                            {s.studentCode}
                          </div>
                        </td>
                        <td className="text-muted px-3 py-2">{s.batchName}</td>
                        <td className="text-danger px-3 py-2 text-center font-bold tabular-nums">
                          {s.consecutiveAbsences} days
                        </td>
                        {canWrite && (
                          <td className="px-3 py-2 text-right">
                            <Button
                              type="button"
                              size="sm"
                              variant="outline"
                              onClick={() => {
                                setFollowUpStudent(s);
                                setNote(
                                  `Absent for ${s.consecutiveAbsences} consecutive scheduled classes.`
                                );
                              }}
                            >
                              <MessageSquarePlus className="h-3.5 w-3.5" />
                            </Button>
                          </td>
                        )}
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
          </div>

          {/* Follow-up history */}
          <div className="border-border bg-card overflow-x-auto rounded-xl border shadow-xs">
            <div className="border-border border-b px-4 py-3 text-sm font-semibold">
              Attendance Follow-up Log ({followUps.length})
            </div>
            {followUps.length === 0 ? (
              <p className="text-muted p-4 text-xs">
                No attendance follow-ups recorded yet. Click the follow-up icon next to
                any low-attendance or absent student to add a note.
              </p>
            ) : (
              <table className="divide-border w-full min-w-[680px] divide-y text-left text-xs">
                <thead className="bg-surface text-muted uppercase">
                  <tr>
                    <th className="px-3.5 py-2.5">Student</th>
                    <th className="px-3.5 py-2.5">Note</th>
                    <th className="px-3.5 py-2.5">Contact</th>
                    <th className="px-3.5 py-2.5">Date</th>
                    <th className="px-3.5 py-2.5">Status</th>
                    {canWrite && <th className="px-3.5 py-2.5 text-right">Action</th>}
                  </tr>
                </thead>
                <tbody className="divide-border divide-y">
                  {followUps.map((f) => (
                    <tr key={f.id}>
                      <td className="px-3.5 py-2.5 font-medium">
                        {f.studentName}
                        <div className="text-muted font-mono text-[10px]">
                          {f.studentCode}
                        </div>
                      </td>
                      <td className="px-3.5 py-2.5">{f.note}</td>
                      <td className="text-muted px-3.5 py-2.5 capitalize">
                        {f.contactStatus.replace(/_/g, " ")}
                      </td>
                      <td className="text-muted px-3.5 py-2.5 font-mono">
                        {f.followUpDate}
                      </td>
                      <td className="px-3.5 py-2.5">
                        <Badge variant={f.status === "resolved" ? "success" : "warning"}>
                          {f.status}
                        </Badge>
                      </td>
                      {canWrite && (
                        <td className="px-3.5 py-2.5 text-right">
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            onClick={() => void toggleFollowUpStatus(f)}
                          >
                            {f.status === "pending" ? "Mark Resolved" : "Reopen"}
                          </Button>
                        </td>
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        </div>
      )}

      {/* Add Follow-up Modal */}
      {followUpStudent && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="border-border bg-card w-full max-w-md space-y-4 rounded-xl border p-5 shadow-xl">
            <div>
              <h4 className="text-foreground text-base font-bold">
                Add Follow-up — {followUpStudent.fullName}
              </h4>
              <p className="text-muted text-xs">
                {followUpStudent.studentCode} · {followUpStudent.batchName}
              </p>
            </div>
            <Input
              label="Follow-up Note"
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="Reason for absence or parent response..."
            />
            <div className="grid grid-cols-2 gap-3">
              <Input
                label="Follow-up Date"
                type="date"
                value={followUpDate}
                onChange={(e) => setFollowUpDate(e.target.value)}
              />
              <Select
                label="Contact Status"
                value={contactStatus}
                onChange={(e) =>
                  setContactStatus(e.target.value as AttendanceFollowUpContactStatus)
                }
                options={[
                  { label: "Called", value: "called" },
                  { label: "Messaged", value: "messaged" },
                  { label: "Parent Notified", value: "parent_notified" },
                  { label: "No Response", value: "no_response" },
                  { label: "Not Contacted", value: "not_contacted" },
                ]}
              />
            </div>
            <div className="flex justify-end gap-2">
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={savingFollowUp}
                onClick={() => setFollowUpStudent(null)}
              >
                Cancel
              </Button>
              <Button
                type="button"
                size="sm"
                loading={savingFollowUp}
                onClick={() => void handleAddFollowUp()}
              >
                Save Follow-up
              </Button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
