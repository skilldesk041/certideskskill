"use client";

import * as React from "react";
import { Download, Printer, Search } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { csvEscape, statusShortCode } from "@/lib/attendance/helpers";
import type {
  AttendanceSettingsRecord,
  AttendanceStatus,
  BatchRecord,
  CourseRecord,
} from "@/types/academic";

interface RegisterDay {
  date: string;
  dayNumber: number;
  holidayName: string | null;
  isWeeklyOff: boolean;
  isToday: boolean;
}

interface RegisterRow {
  studentId: string;
  studentCode: string;
  fullName: string;
  courseName: string;
  batchId: string;
  batchName: string;
  cells: Record<
    string,
    {
      status: AttendanceStatus;
      remarks: string | null;
      batchId: string;
      batchName: string;
    }
  >;
  totals: {
    present: number;
    absent: number;
    leave: number;
    late: number;
    totalMarked: number;
    percentage: number | null;
  };
}

interface RegisterResponse {
  month: string;
  days: RegisterDay[];
  rows: RegisterRow[];
  settings: AttendanceSettingsRecord;
}

export function MonthlyRegisterTab({
  courses,
  batches,
  selectedCourseId,
  setSelectedCourseId,
  selectedBatchId,
  setSelectedBatchId,
  month,
  setMonth,
  canWrite,
}: {
  courses: CourseRecord[];
  batches: BatchRecord[];
  selectedCourseId: string;
  setSelectedCourseId: (value: string) => void;
  selectedBatchId: string;
  setSelectedBatchId: (value: string) => void;
  month: string;
  setMonth: (value: string) => void;
  canWrite: boolean;
}) {
  const [search, setSearch] = React.useState("");
  const [data, setData] = React.useState<RegisterResponse | null>(null);
  const [loading, setLoading] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [editingCell, setEditingCell] = React.useState<{
    row: RegisterRow;
    day: RegisterDay;
  } | null>(null);
  const [editStatus, setEditStatus] = React.useState<AttendanceStatus>("present");
  const [editRemarks, setEditRemarks] = React.useState("");
  const [editSaving, setEditSaving] = React.useState(false);

  const filteredBatches = React.useMemo(
    () => batches.filter((b) => !selectedCourseId || b.courseId === selectedCourseId),
    [batches, selectedCourseId]
  );

  const fetchRegister = React.useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams({ month });
      if (selectedCourseId) params.set("courseId", selectedCourseId);
      if (selectedBatchId) params.set("batchId", selectedBatchId);
      const res = await fetch(`/api/institute/attendance/register?${params.toString()}`);
      const json = (await res.json()) as {
        ok: boolean;
        data?: RegisterResponse;
        error?: { message?: string };
      };
      if (!res.ok || !json.ok || !json.data) {
        throw new Error(json.error?.message || "Failed to load attendance register.");
      }
      setData(json.data);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Failed to load attendance register."
      );
    } finally {
      setLoading(false);
    }
  }, [month, selectedCourseId, selectedBatchId]);

  React.useEffect(() => {
    let active = true;
    const params = new URLSearchParams({ month });
    if (selectedCourseId) params.set("courseId", selectedCourseId);
    if (selectedBatchId) params.set("batchId", selectedBatchId);
    void fetch(`/api/institute/attendance/register?${params.toString()}`)
      .then(async (res) => {
        const json = (await res.json()) as {
          ok: boolean;
          data?: RegisterResponse;
          error?: { message?: string };
        };
        if (!active) return;
        if (!res.ok || !json.ok || !json.data) {
          throw new Error(json.error?.message || "Failed to load attendance register.");
        }
        setData(json.data);
        setError(null);
      })
      .catch((err) => {
        if (active) {
          setError(
            err instanceof Error ? err.message : "Failed to load attendance register."
          );
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [month, selectedCourseId, selectedBatchId]);

  const query = search.trim().toLowerCase();
  const visibleRows = React.useMemo(() => {
    if (!data) return [];
    if (!query) return data.rows;
    return data.rows.filter(
      (r) =>
        r.fullName.toLowerCase().includes(query) ||
        r.studentCode.toLowerCase().includes(query)
    );
  }, [data, query]);

  const saveCellEdit = async () => {
    if (!editingCell) return;
    setEditSaving(true);
    setError(null);
    try {
      const res = await fetch("/api/institute/attendance", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          batchId: editingCell.row.batchId || "general",
          batchName: editingCell.row.batchName || "General",
          date: editingCell.day.date,
          entries: [
            {
              studentId: editingCell.row.studentId,
              status: editStatus,
              remarks: editRemarks.trim() || null,
            },
          ],
        }),
      });
      const json = (await res.json()) as { ok: boolean; error?: { message?: string } };
      if (!res.ok || !json.ok) {
        throw new Error(json.error?.message || "Failed to update attendance cell.");
      }
      setEditingCell(null);
      await fetchRegister();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to update attendance.");
    } finally {
      setEditSaving(false);
    }
  };

  const exportCsv = () => {
    if (!data) return;
    const header = [
      "Student Name",
      "Enrollment ID",
      ...data.days.map((d) => String(d.dayNumber).padStart(2, "0")),
      "P",
      "A",
      "L",
      "LT",
      "%",
    ];
    const rows = visibleRows.map((row) => [
      row.fullName,
      row.studentCode,
      ...data.days.map((d) => {
        if (row.cells[d.date]) return statusShortCode(row.cells[d.date]!.status);
        if (d.holidayName) return "H";
        if (d.isWeeklyOff) return "S";
        return "-";
      }),
      row.totals.present,
      row.totals.absent,
      row.totals.leave,
      row.totals.late,
      row.totals.percentage === null ? "" : `${row.totals.percentage}%`,
    ]);
    const csv = [header, ...rows].map((r) => r.map(csvEscape).join(",")).join("\n");
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `attendance-register-${month}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const exportExcel = async () => {
    if (!data) return;
    const { utils, writeFile } = await import("xlsx");
    const wb = utils.book_new();
    const sheetData = visibleRows.map((row) => {
      const obj: Record<string, string | number> = {
        Student: row.fullName,
        "Student ID": row.studentCode,
      };
      for (const d of data.days) {
        const key = String(d.dayNumber).padStart(2, "0");
        obj[key] = row.cells[d.date]
          ? statusShortCode(row.cells[d.date]!.status)
          : d.holidayName
            ? "H"
            : d.isWeeklyOff
              ? "S"
              : "—";
      }
      obj.P = row.totals.present;
      obj.A = row.totals.absent;
      obj.L = row.totals.leave;
      obj.LT = row.totals.late;
      obj["%"] = row.totals.percentage === null ? "—" : `${row.totals.percentage}%`;
      return obj;
    });
    const sheet = utils.json_to_sheet(sheetData);
    utils.book_append_sheet(wb, sheet, `Register-${month}`);
    writeFile(wb, `attendance-register-${month}.xlsx`);
  };

  return (
    <div className="space-y-4">
      <div className="border-border bg-card grid grid-cols-1 items-end gap-3 rounded-xl border p-4 shadow-xs sm:grid-cols-2 lg:grid-cols-5">
        <Input
          label="Month"
          type="month"
          value={month}
          onChange={(e) => setMonth(e.target.value)}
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
            ...filteredBatches.map((b) => ({ label: b.name, value: b.id })),
          ]}
        />
        <div className="relative">
          <label className="text-foreground mb-1.5 block text-sm font-medium">
            Search
          </label>
          <Search className="text-muted pointer-events-none absolute bottom-2.5 left-3 h-4 w-4" />
          <Input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Name or ID..."
            className="pl-9"
          />
        </div>
        <div className="flex flex-wrap gap-1.5">
          <Button
            type="button"
            size="sm"
            variant="outline"
            disabled={!visibleRows.length}
            leftIcon={<Download className="h-3.5 w-3.5" />}
            onClick={exportCsv}
          >
            CSV
          </Button>
          <Button
            type="button"
            size="sm"
            variant="outline"
            disabled={!visibleRows.length}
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
            Print / PDF
          </Button>
        </div>
      </div>

      {error && (
        <p
          role="alert"
          className="bg-danger-soft text-danger rounded-lg border border-red-200 px-4 py-2.5 text-sm"
        >
          {error}
        </p>
      )}

      <div className="text-muted flex flex-wrap gap-3 text-xs">
        <span>
          <strong className="text-success">P</strong> Present
        </span>
        <span>
          <strong className="text-danger">A</strong> Absent
        </span>
        <span>
          <strong className="text-warning">L</strong> Leave
        </span>
        <span>
          <strong className="text-primary">LT</strong> Late
        </span>
        <span>
          <strong>H</strong> Holiday
        </span>
        <span>
          <strong>S</strong> Weekly Off
        </span>
        <span>
          <strong>—</strong> Not Marked
        </span>
      </div>

      <div className="border-border bg-card overflow-x-auto rounded-xl border shadow-xs">
        {loading ? (
          <div className="text-muted p-8 text-center text-sm">
            Loading monthly register…
          </div>
        ) : !data || visibleRows.length === 0 ? (
          <div className="text-muted p-8 text-center text-sm">
            No students found for {month}.
          </div>
        ) : (
          <table className="border-collapse text-left text-xs">
            <thead className="bg-surface text-muted sticky top-0 z-10">
              <tr>
                <th className="bg-surface border-border sticky left-0 z-20 min-w-[180px] border-r border-b px-3 py-2.5 font-semibold">
                  Student
                </th>
                {data.days.map((d) => (
                  <th
                    key={d.date}
                    title={d.holidayName || (d.isWeeklyOff ? "Weekly Off" : d.date)}
                    className={`border-border min-w-[30px] border-b px-1 py-2 text-center font-semibold ${
                      d.isToday
                        ? "bg-primary-soft text-primary"
                        : d.holidayName || d.isWeeklyOff
                          ? "bg-amber-50/70 dark:bg-amber-950/30"
                          : ""
                    }`}
                  >
                    {String(d.dayNumber).padStart(2, "0")}
                  </th>
                ))}
                <th className="border-border text-success border-b border-l px-2 py-2 text-center font-semibold">
                  P
                </th>
                <th className="border-border text-danger border-b px-2 py-2 text-center font-semibold">
                  A
                </th>
                <th className="border-border text-warning border-b px-2 py-2 text-center font-semibold">
                  L
                </th>
                <th className="border-border border-b px-2.5 py-2 text-center font-semibold">
                  %
                </th>
              </tr>
            </thead>
            <tbody className="divide-border divide-y">
              {visibleRows.map((row) => (
                <tr key={row.studentId} className="hover:bg-surface/40">
                  <td className="bg-card border-border sticky left-0 z-10 border-r px-3 py-2">
                    <div className="text-foreground font-medium">{row.fullName}</div>
                    <div className="text-muted font-mono text-[10px]">
                      {row.studentCode}
                    </div>
                  </td>
                  {data.days.map((d) => {
                    const cell = row.cells[d.date];
                    const code = cell
                      ? statusShortCode(cell.status)
                      : d.holidayName
                        ? "H"
                        : d.isWeeklyOff
                          ? "S"
                          : "—";
                    const colorClass = cell
                      ? cell.status === "present"
                        ? "text-success font-bold"
                        : cell.status === "absent"
                          ? "text-danger font-bold"
                          : cell.status === "leave"
                            ? "text-warning font-bold"
                            : "text-primary font-bold"
                      : "text-muted";
                    return (
                      <td
                        key={d.date}
                        title={
                          cell
                            ? `${d.date}: ${cell.status}${cell.remarks ? ` — ${cell.remarks}` : ""}`
                            : d.holidayName || (d.isWeeklyOff ? "Weekly Off" : d.date)
                        }
                        onClick={() => {
                          if (!canWrite) return;
                          setEditingCell({ row, day: d });
                          setEditStatus(cell?.status ?? "present");
                          setEditRemarks(cell?.remarks ?? "");
                        }}
                        className={`px-1 py-2 text-center ${colorClass} ${
                          d.isToday ? "bg-primary-soft/40" : ""
                        } ${canWrite ? "hover:bg-surface cursor-pointer" : ""}`}
                      >
                        {code}
                      </td>
                    );
                  })}
                  <td className="border-border text-success border-l px-2 py-2 text-center font-semibold tabular-nums">
                    {row.totals.present}
                  </td>
                  <td className="text-danger px-2 py-2 text-center font-semibold tabular-nums">
                    {row.totals.absent}
                  </td>
                  <td className="text-warning px-2 py-2 text-center font-semibold tabular-nums">
                    {row.totals.leave}
                  </td>
                  <td className="px-2.5 py-2 text-center font-semibold tabular-nums">
                    {row.totals.percentage === null ? "—" : `${row.totals.percentage}%`}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      {/* Inline Cell Edit Modal */}
      {editingCell && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="border-border bg-card w-full max-w-sm space-y-4 rounded-xl border p-5 shadow-xl">
            <div>
              <h4 className="text-foreground text-base font-bold">
                {editingCell.row.fullName}
              </h4>
              <p className="text-muted text-xs">
                {editingCell.day.date} · {editingCell.row.batchName}
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              {(data?.settings.enableLateStatus
                ? (["present", "absent", "leave", "late"] as const)
                : (["present", "absent", "leave"] as const)
              ).map((st) => (
                <button
                  key={st}
                  type="button"
                  onClick={() => setEditStatus(st)}
                  className={`rounded-md border px-3 py-1.5 text-xs font-medium capitalize ${
                    editStatus === st
                      ? st === "present"
                        ? "border-emerald-600 bg-emerald-600 text-white"
                        : st === "absent"
                          ? "border-red-600 bg-red-600 text-white"
                          : st === "leave"
                            ? "border-amber-500 bg-amber-500 text-white"
                            : "border-blue-600 bg-blue-600 text-white"
                      : "border-border bg-background text-muted"
                  }`}
                >
                  {st}
                </button>
              ))}
            </div>
            <Input
              label="Remarks"
              value={editRemarks}
              onChange={(e) => setEditRemarks(e.target.value)}
              placeholder="Optional note..."
            />
            <div className="flex justify-end gap-2">
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={editSaving}
                onClick={() => setEditingCell(null)}
              >
                Cancel
              </Button>
              <Button
                type="button"
                size="sm"
                loading={editSaving}
                onClick={() => void saveCellEdit()}
              >
                Save
              </Button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
