"use client";

import * as React from "react";
import Link from "next/link";
import { AlertTriangle, ExternalLink, Search } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { getCurrentMonthIst, statusShortCode } from "@/lib/attendance/helpers";
import type { AttendanceRecord } from "@/types/academic";
import type { StudentRecord } from "@/types/domain";

interface StudentAttendanceResponse {
  student: {
    id: string;
    fullName: string;
    studentCode: string;
    courseName: string;
    batchName: string;
    admissionDate: string;
    status: string;
  };
  month: string;
  overall: {
    present: number;
    absent: number;
    leave: number;
    late: number;
    totalMarked: number;
    percentage: number | null;
    consecutiveAbsences: number;
    scheduledDaysInMonth: number;
    unmarkedInMonth: number;
  };
  calendar: Array<{
    date: string;
    dayNumber: number;
    status: AttendanceRecord["status"] | null;
    remarks: string | null;
    holidayName: string | null;
    isWeeklyOff: boolean;
    isToday: boolean;
  }>;
  monthlyTrend: Array<{
    month: string;
    present: number;
    absent: number;
    leave: number;
    totalMarked: number;
    percentage: number | null;
  }>;
  history: AttendanceRecord[];
}

export function StudentAttendanceTab({
  students,
  initialStudentId = "",
}: {
  students: StudentRecord[];
  initialStudentId?: string;
}) {
  const [search, setSearch] = React.useState("");
  const [selectedId, setSelectedId] = React.useState(initialStudentId);
  const [month, setMonth] = React.useState(getCurrentMonthIst());
  const [data, setData] = React.useState<StudentAttendanceResponse | null>(null);
  const [loading, setLoading] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);

  const matchingStudents = React.useMemo(() => {
    const q = search.trim().toLowerCase();
    return students
      .filter((s) => s.studentType !== "certificate_only" && s.status !== "deleted")
      .filter(
        (s) =>
          !q ||
          s.fullName.toLowerCase().includes(q) ||
          s.studentCode.toLowerCase().includes(q)
      )
      .slice(0, 20);
  }, [students, search]);

  React.useEffect(() => {
    if (!selectedId) {
      setData(null);
      return;
    }
    const controller = new AbortController();
    async function load() {
      setLoading(true);
      setError(null);
      try {
        const res = await fetch(
          `/api/institute/attendance/student/${encodeURIComponent(selectedId)}?month=${month}`,
          { signal: controller.signal }
        );
        const json = (await res.json()) as {
          ok: boolean;
          data?: StudentAttendanceResponse;
          error?: { message?: string };
        };
        if (!res.ok || !json.ok || !json.data) {
          throw new Error(json.error?.message || "Failed to load student attendance.");
        }
        setData(json.data);
      } catch (err) {
        if (!controller.signal.aborted) {
          setError(
            err instanceof Error ? err.message : "Failed to load student attendance."
          );
        }
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    }
    void load();
    return () => controller.abort();
  }, [selectedId, month]);

  return (
    <div className="space-y-4">
      <div className="border-border bg-card grid grid-cols-1 gap-3 rounded-xl border p-4 shadow-xs sm:grid-cols-[1.5fr_1fr]">
        <div className="relative">
          <label className="text-foreground mb-1.5 block text-sm font-medium">
            Search &amp; Select Student
          </label>
          <Search className="text-muted pointer-events-none absolute top-9 left-3 h-4 w-4" />
          <Input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Type student name or ID..."
            className="pl-9"
          />
          {matchingStudents.length > 0 && (
            <div className="border-border bg-background mt-2 max-h-48 overflow-y-auto rounded-lg border">
              {matchingStudents.map((s) => (
                <button
                  key={s.id}
                  type="button"
                  onClick={() => setSelectedId(s.id)}
                  className={`border-border flex w-full items-center justify-between border-b px-3 py-2 text-left text-xs last:border-b-0 ${
                    selectedId === s.id
                      ? "bg-primary-soft text-primary font-semibold"
                      : "hover:bg-surface"
                  }`}
                >
                  <span>{s.fullName}</span>
                  <span className="text-muted font-mono">
                    {s.studentCode} · {s.batchName || "—"}
                  </span>
                </button>
              ))}
            </div>
          )}
        </div>
        <div>
          <Input
            label="Calendar Month"
            type="month"
            value={month}
            onChange={(e) => setMonth(e.target.value)}
          />
        </div>
      </div>

      {error && (
        <p role="alert" className="bg-danger-soft text-danger rounded-lg p-3 text-sm">
          {error}
        </p>
      )}

      {!selectedId ? (
        <div className="border-border bg-card text-muted rounded-xl border p-8 text-center text-sm">
          Select a student above to view attendance statistics, monthly calendar, and
          history.
        </div>
      ) : loading ? (
        <div className="border-border bg-card text-muted rounded-xl border p-8 text-center text-sm">
          Loading student attendance…
        </div>
      ) : data ? (
        <div className="space-y-4">
          <div className="border-border bg-card flex flex-wrap items-center justify-between gap-3 rounded-xl border p-4 shadow-xs">
            <div>
              <h3 className="text-foreground text-base font-bold">
                {data.student.fullName}
              </h3>
              <p className="text-muted text-xs">
                {data.student.studentCode} · {data.student.courseName} ·{" "}
                {data.student.batchName} · Admitted {data.student.admissionDate || "—"}
              </p>
            </div>
            <Link
              href={`/institute/students/${data.student.id}`}
              prefetch={false}
              className="text-primary inline-flex items-center gap-1 text-xs font-semibold hover:underline"
            >
              Open Full Profile <ExternalLink className="h-3.5 w-3.5" />
            </Link>
          </div>

          {data.overall.consecutiveAbsences >= 2 && (
            <div className="bg-danger-soft text-danger flex items-center gap-2 rounded-xl border border-red-200 px-4 py-2.5 text-sm">
              <AlertTriangle className="h-4 w-4 shrink-0" />
              <span>
                Consecutive Absence Alert:{" "}
                <strong>{data.overall.consecutiveAbsences}</strong> consecutive absent
                day(s).
              </span>
            </div>
          )}

          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
            {[
              { label: "Marked Classes", value: data.overall.totalMarked },
              {
                label: "Present",
                value: data.overall.present,
                className: "text-success",
              },
              {
                label: "Absent",
                value: data.overall.absent,
                className: "text-danger",
              },
              {
                label: "Leave",
                value: data.overall.leave,
                className: "text-warning",
              },
              { label: "Unmarked (Month)", value: data.overall.unmarkedInMonth },
              {
                label: "Attendance %",
                value:
                  data.overall.percentage === null
                    ? "—"
                    : `${data.overall.percentage}%`,
                className: "text-primary",
              },
            ].map((item) => (
              <div
                key={item.label}
                className="border-border bg-card rounded-xl border p-3 shadow-xs"
              >
                <p className="text-muted text-[11px] font-medium">{item.label}</p>
                <p className={`mt-1 text-xl font-bold tabular-nums ${item.className ?? ""}`}>
                  {item.value}
                </p>
              </div>
            ))}
          </div>

          {/* Monthly Calendar Grid */}
          <div className="border-border bg-card rounded-xl border p-4 shadow-xs">
            <h4 className="text-foreground mb-3 text-sm font-semibold">
              Monthly Calendar ({data.month})
            </h4>
            <div className="grid grid-cols-7 gap-1.5 sm:grid-cols-10 md:grid-cols-11">
              {data.calendar.map((day) => {
                const style = day.status
                  ? day.status === "present"
                    ? "bg-emerald-50 border-emerald-300 text-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-200"
                    : day.status === "absent"
                      ? "bg-red-50 border-red-300 text-red-800 dark:bg-red-950/50 dark:text-red-200"
                      : day.status === "leave"
                        ? "bg-amber-50 border-amber-300 text-amber-800 dark:bg-amber-950/50 dark:text-amber-200"
                        : "bg-blue-50 border-blue-300 text-blue-800 dark:bg-blue-950/50 dark:text-blue-200"
                  : day.holidayName || day.isWeeklyOff
                    ? "bg-surface border-border text-muted opacity-70"
                    : "bg-background border-border text-muted";
                return (
                  <div
                    key={day.date}
                    title={
                      day.status
                        ? `${day.date}: ${day.status}${day.remarks ? ` — ${day.remarks}` : ""}`
                        : day.holidayName || (day.isWeeklyOff ? "Weekly Off" : day.date)
                    }
                    className={`rounded-lg border p-2 text-center text-xs ${style} ${
                      day.isToday ? "ring-primary ring-2" : ""
                    }`}
                  >
                    <div className="font-semibold">{day.dayNumber}</div>
                    <div className="text-[10px]">
                      {day.status
                        ? statusShortCode(day.status)
                        : day.holidayName
                          ? "H"
                          : day.isWeeklyOff
                            ? "S"
                            : "—"}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Monthly Trend */}
          {data.monthlyTrend.length > 0 && (
            <div className="border-border bg-card rounded-xl border p-4 shadow-xs">
              <h4 className="text-foreground mb-3 text-sm font-semibold">
                Monthly Attendance Trend
              </h4>
              <div className="space-y-2">
                {data.monthlyTrend.map((m) => (
                  <div key={m.month} className="flex items-center gap-3 text-xs">
                    <span className="text-muted w-16 font-mono">{m.month}</span>
                    <div className="bg-surface h-2.5 flex-1 overflow-hidden rounded-full">
                      <div
                        className="bg-primary h-full"
                        style={{ width: `${m.percentage ?? 0}%` }}
                      />
                    </div>
                    <span className="w-12 text-right font-semibold tabular-nums">
                      {m.percentage === null ? "—" : `${m.percentage}%`}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* History Table */}
          <div className="border-border bg-card overflow-x-auto rounded-xl border shadow-xs">
            <div className="border-border border-b px-4 py-3 text-sm font-semibold">
              Attendance History ({data.history.length})
            </div>
            {data.history.length === 0 ? (
              <p className="text-muted p-6 text-center text-sm">
                No attendance records found for this student.
              </p>
            ) : (
              <table className="divide-border w-full min-w-[540px] divide-y text-left text-xs">
                <thead className="bg-surface text-muted uppercase">
                  <tr>
                    <th className="px-4 py-2.5">Date</th>
                    <th className="px-4 py-2.5">Batch</th>
                    <th className="px-4 py-2.5">Status</th>
                    <th className="px-4 py-2.5">Remarks</th>
                  </tr>
                </thead>
                <tbody className="divide-border divide-y">
                  {data.history.map((r) => (
                    <tr key={r.id}>
                      <td className="px-4 py-2 font-mono">{r.date}</td>
                      <td className="text-muted px-4 py-2">{r.batchName}</td>
                      <td className="px-4 py-2">
                        <Badge
                          variant={
                            r.status === "present"
                              ? "success"
                              : r.status === "absent"
                                ? "danger"
                                : r.status === "leave"
                                  ? "warning"
                                  : "primary"
                          }
                        >
                          {r.status}
                        </Badge>
                      </td>
                      <td className="text-muted px-4 py-2">{r.remarks || "—"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        </div>
      ) : null}
    </div>
  );
}
