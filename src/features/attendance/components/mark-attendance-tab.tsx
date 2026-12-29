"use client";

import * as React from "react";
import {
  AlertCircle,
  CheckCircle2,
  RotateCcw,
  Save,
  Search,
  Sparkles,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import {
  getHolidayForDate,
  isStudentEligibleForAttendance,
  isWeeklyOff,
} from "@/lib/attendance/helpers";
import type {
  AttendanceRecord,
  AttendanceSettingsRecord,
  AttendanceStatus,
  BatchRecord,
  CourseRecord,
} from "@/types/academic";
import type { StudentRecord } from "@/types/domain";

interface DraftEntry {
  status: AttendanceStatus;
  remarks: string;
}

export function MarkAttendanceTab({
  courses,
  batches,
  students,
  settings,
  selectedCourseId,
  setSelectedCourseId,
  selectedBatchId,
  setSelectedBatchId,
  date,
  setDate,
  savedRecords,
  loadingDate,
  canWrite,
  onSaved,
  onDirtyChange,
}: {
  courses: CourseRecord[];
  batches: BatchRecord[];
  students: StudentRecord[];
  settings: AttendanceSettingsRecord;
  selectedCourseId: string;
  setSelectedCourseId: (value: string) => void;
  selectedBatchId: string;
  setSelectedBatchId: (value: string) => void;
  date: string;
  setDate: (value: string) => void;
  savedRecords: AttendanceRecord[];
  loadingDate: boolean;
  canWrite: boolean;
  onSaved: (date: string) => Promise<void>;
  onDirtyChange: (dirty: boolean) => void;
}) {
  const [search, setSearch] = React.useState("");
  const [statusFilter, setStatusFilter] = React.useState<string>("all");
  const [drafts, setDrafts] = React.useState<Record<string, DraftEntry>>({});
  const [selectedIds, setSelectedIds] = React.useState<Set<string>>(new Set());
  const [correctionReason, setCorrectionReason] = React.useState("");
  const [focusedIndex, setFocusedIndex] = React.useState<number>(0);
  const [saving, setSaving] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [message, setMessage] = React.useState<string | null>(null);

  const filteredBatches = React.useMemo(
    () =>
      batches.filter(
        (b) =>
          b.status === "active" && (!selectedCourseId || b.courseId === selectedCourseId)
      ),
    [batches, selectedCourseId]
  );

  const selectedBatch = React.useMemo(
    () => batches.find((b) => b.id === selectedBatchId) ?? null,
    [batches, selectedBatchId]
  );

  const savedByStudent = React.useMemo(() => {
    const map = new Map<string, AttendanceRecord>();
    for (const r of savedRecords) {
      if (r.date !== date) continue;
      if (selectedBatchId && r.batchId !== selectedBatchId) continue;
      map.set(r.studentId, r);
    }
    return map;
  }, [savedRecords, date, selectedBatchId]);

  const eligibleStudents = React.useMemo(() => {
    if (!selectedBatch) return [];
    return students
      .filter((s) => isStudentEligibleForAttendance(s, date, selectedBatch))
      .sort((a, b) => a.fullName.localeCompare(b.fullName));
  }, [students, date, selectedBatch]);

  // Reset unsaved drafts when batch or date changes via parent key; notify parent if clean
  const contextKey = `${selectedBatchId}|${date}`;
  const prevContextRef = React.useRef(contextKey);
  React.useEffect(() => {
    if (prevContextRef.current !== contextKey) {
      prevContextRef.current = contextKey;
      queueMicrotask(() => {
        setDrafts({});
        setSelectedIds(new Set());
        setCorrectionReason("");
        setError(null);
        setMessage(null);
      });
    }
  }, [contextKey]);

  const dirtyEntries = React.useMemo(() => {
    const list: Array<{ studentId: string; status: AttendanceStatus; remarks: string }> =
      [];
    for (const stu of eligibleStudents) {
      const draft = drafts[stu.id];
      if (!draft) continue;
      const saved = savedByStudent.get(stu.id);
      if (
        !saved ||
        saved.status !== draft.status ||
        (saved.remarks ?? "") !== draft.remarks
      ) {
        list.push({ studentId: stu.id, status: draft.status, remarks: draft.remarks });
      }
    }
    return list;
  }, [eligibleStudents, drafts, savedByStudent]);

  const hasExistingEdits = React.useMemo(
    () =>
      dirtyEntries.some((entry) => {
        const saved = savedByStudent.get(entry.studentId);
        return saved && saved.status !== entry.status;
      }),
    [dirtyEntries, savedByStudent]
  );

  const isDirty = dirtyEntries.length > 0;

  React.useEffect(() => {
    onDirtyChange(isDirty);
  }, [isDirty, onDirtyChange]);

  React.useEffect(() => {
    const handler = (e: BeforeUnloadEvent) => {
      if (!isDirty) return;
      e.preventDefault();
      e.returnValue = "";
    };
    window.addEventListener("beforeunload", handler);
    return () => window.removeEventListener("beforeunload", handler);
  }, [isDirty]);

  const getEffectiveStatus = React.useCallback(
    (studentId: string): AttendanceStatus | null => {
      if (drafts[studentId]) return drafts[studentId]!.status;
      return savedByStudent.get(studentId)?.status ?? null;
    },
    [drafts, savedByStudent]
  );

  const getEffectiveRemarks = React.useCallback(
    (studentId: string): string => {
      if (drafts[studentId]) return drafts[studentId]!.remarks;
      return savedByStudent.get(studentId)?.remarks ?? "";
    },
    [drafts, savedByStudent]
  );

  const setStudentStatus = React.useCallback(
    (studentId: string, status: AttendanceStatus) => {
      if (!canWrite) return;
      setDrafts((prev) => ({
        ...prev,
        [studentId]: {
          status,
          remarks:
            prev[studentId]?.remarks ?? savedByStudent.get(studentId)?.remarks ?? "",
        },
      }));
      setMessage(null);
    },
    [canWrite, savedByStudent]
  );

  const setStudentRemarks = (studentId: string, remarks: string) => {
    if (!canWrite) return;
    const currentStatus = getEffectiveStatus(studentId);
    if (!currentStatus) return;
    setDrafts((prev) => ({
      ...prev,
      [studentId]: { status: currentStatus, remarks },
    }));
  };

  const applyBulkStatus = (status: AttendanceStatus, onlySelected = false) => {
    if (!canWrite) return;
    const targets = onlySelected
      ? eligibleStudents.filter((s) => selectedIds.has(s.id))
      : eligibleStudents;
    if (targets.length === 0) return;
    setDrafts((prev) => {
      const next = { ...prev };
      for (const stu of targets) {
        next[stu.id] = {
          status,
          remarks: prev[stu.id]?.remarks ?? savedByStudent.get(stu.id)?.remarks ?? "",
        };
      }
      return next;
    });
    setMessage(
      `Applied "${status}" to ${targets.length} student(s). Click Save Attendance to commit.`
    );
  };

  const handleSave = React.useCallback(async () => {
    if (!selectedBatch || dirtyEntries.length === 0 || saving) return;
    if (
      hasExistingEdits &&
      settings.requireCorrectionReason &&
      !correctionReason.trim()
    ) {
      setError("Correction reason is required when modifying existing attendance.");
      return;
    }
    setSaving(true);
    setError(null);
    setMessage(null);
    try {
      const res = await fetch("/api/institute/attendance", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          batchId: selectedBatch.id,
          batchName: selectedBatch.name,
          date,
          correctionReason: correctionReason.trim() || undefined,
          entries: dirtyEntries.map((e) => ({
            studentId: e.studentId,
            status: e.status,
            remarks: e.remarks.trim() || null,
          })),
        }),
      });
      const json = (await res.json()) as {
        ok: boolean;
        data?: { savedCount: number; updatedCount: number; unchangedCount: number };
        error?: { message?: string };
      };
      if (!res.ok || !json.ok || !json.data) {
        throw new Error(json.error?.message || "Failed to save attendance.");
      }
      setDrafts({});
      setCorrectionReason("");
      setMessage(
        `Saved successfully: ${json.data.savedCount} new, ${json.data.updatedCount} updated${
          json.data.unchangedCount ? `, ${json.data.unchangedCount} unchanged` : ""
        }.`
      );
      await onSaved(date);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Network error while saving attendance. Unsaved changes are preserved."
      );
    } finally {
      setSaving(false);
    }
  }, [
    selectedBatch,
    dirtyEntries,
    saving,
    hasExistingEdits,
    settings.requireCorrectionReason,
    correctionReason,
    date,
    onSaved,
  ]);

  const query = search.trim().toLowerCase();
  const visibleStudents = React.useMemo(() => {
    return eligibleStudents.filter((s) => {
      if (
        query &&
        !s.fullName.toLowerCase().includes(query) &&
        !s.studentCode.toLowerCase().includes(query)
      ) {
        return false;
      }
      const st = getEffectiveStatus(s.id);
      if (statusFilter === "unmarked") return st === null;
      if (statusFilter !== "all") return st === statusFilter;
      return true;
    });
  }, [eligibleStudents, query, statusFilter, getEffectiveStatus]);

  // Keyboard shortcuts (ignored when typing inside inputs/selects/textareas)
  React.useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const tag = target?.tagName.toLowerCase();
      if (
        tag === "input" ||
        tag === "textarea" ||
        tag === "select" ||
        target?.isContentEditable
      ) {
        if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "s") {
          e.preventDefault();
          void handleSave();
        }
        return;
      }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "s") {
        e.preventDefault();
        void handleSave();
        return;
      }
      if (visibleStudents.length === 0 || !canWrite) return;
      const key = e.key.toLowerCase();
      if (key === "arrowdown") {
        e.preventDefault();
        setFocusedIndex((prev) => Math.min(visibleStudents.length - 1, prev + 1));
      } else if (key === "arrowup") {
        e.preventDefault();
        setFocusedIndex((prev) => Math.max(0, prev - 1));
      } else if (key === "p") {
        const stu = visibleStudents[focusedIndex];
        if (stu) setStudentStatus(stu.id, "present");
      } else if (key === "a") {
        const stu = visibleStudents[focusedIndex];
        if (stu) setStudentStatus(stu.id, "absent");
      } else if (key === "l") {
        const stu = visibleStudents[focusedIndex];
        if (stu) setStudentStatus(stu.id, "leave");
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [visibleStudents, focusedIndex, canWrite, setStudentStatus, handleSave]);

  const markedCount = eligibleStudents.filter(
    (s) => getEffectiveStatus(s.id) !== null
  ).length;
  const progressPct =
    eligibleStudents.length > 0
      ? Math.round((markedCount / eligibleStudents.length) * 100)
      : 0;

  const holiday = getHolidayForDate(date, settings);
  const weeklyOff = isWeeklyOff(date, settings, selectedBatch);
  const allowedStatuses: AttendanceStatus[] = settings.enableLateStatus
    ? ["present", "absent", "leave", "late"]
    : ["present", "absent", "leave"];

  const allVisibleSelected =
    visibleStudents.length > 0 && visibleStudents.every((s) => selectedIds.has(s.id));

  return (
    <div className="space-y-4">
      {/* Filters Bar */}
      <div className="border-border bg-card grid grid-cols-1 gap-3 rounded-xl border p-4 shadow-xs sm:grid-cols-2 lg:grid-cols-5">
        <Select
          label="Course"
          value={selectedCourseId}
          onChange={(e) => {
            const nextCourse = e.target.value;
            setSelectedCourseId(nextCourse);
            const matching = batches.filter(
              (b) => b.status === "active" && (!nextCourse || b.courseId === nextCourse)
            );
            setSelectedBatchId(matching[0]?.id ?? "");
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
          options={
            filteredBatches.length > 0
              ? filteredBatches.map((b) => ({
                  label: `${b.name} (${b.timing})`,
                  value: b.id,
                }))
              : [{ label: "No active batches", value: "" }]
          }
        />
        <Input
          label="Attendance Date"
          type="date"
          value={date}
          onChange={(e) => setDate(e.target.value)}
        />
        <div className="relative">
          <label className="text-foreground mb-1.5 block text-sm font-medium">
            Search Student
          </label>
          <Search className="text-muted pointer-events-none absolute bottom-2.5 left-3 h-4 w-4" />
          <Input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Name or ID..."
            className="pl-9"
          />
        </div>
        <Select
          label="Status Filter"
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
          options={[
            { label: "All Students", value: "all" },
            { label: "Not Marked", value: "unmarked" },
            { label: "Present", value: "present" },
            { label: "Absent", value: "absent" },
            { label: "Leave", value: "leave" },
            ...(settings.enableLateStatus ? [{ label: "Late", value: "late" }] : []),
          ]}
        />
      </div>

      {/* Holiday / Weekly Off notice */}
      {(holiday || weeklyOff) && (
        <div className="bg-warning-soft text-warning flex items-center gap-2 rounded-xl border border-amber-200 px-4 py-2.5 text-sm dark:border-amber-800/60">
          <Sparkles className="h-4 w-4 shrink-0" />
          <span>
            {holiday
              ? `Holiday: ${holiday.name}. Regular attendance is normally excluded on holidays.`
              : "Scheduled Weekly Off for this batch/institute."}
          </span>
        </div>
      )}

      {/* Progress & Bulk Actions */}
      <div className="border-border bg-card flex flex-wrap items-center justify-between gap-3 rounded-xl border px-4 py-3 shadow-xs">
        <div className="min-w-[220px] flex-1 space-y-1">
          <div className="flex items-center justify-between text-xs">
            <span className="text-foreground font-semibold">
              {selectedBatch ? selectedBatch.name : "No batch selected"} ·{" "}
              {eligibleStudents.length} eligible
            </span>
            <span className="text-muted tabular-nums">
              {markedCount}/{eligibleStudents.length} marked ({progressPct}%)
            </span>
          </div>
          <div className="bg-surface h-2 w-full overflow-hidden rounded-full">
            <div
              className="bg-primary h-full transition-all duration-200"
              style={{ width: `${progressPct}%` }}
            />
          </div>
        </div>

        {canWrite && eligibleStudents.length > 0 && (
          <div className="flex flex-wrap items-center gap-1.5">
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => applyBulkStatus("present")}
            >
              Mark All Present
            </Button>
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => applyBulkStatus("absent")}
            >
              Mark All Absent
            </Button>
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => applyBulkStatus("leave")}
            >
              Mark All Leave
            </Button>
            {selectedIds.size > 0 && (
              <Select
                aria-label="Apply status to selected students"
                value=""
                onChange={(e) => {
                  const val = e.target.value as AttendanceStatus;
                  if (val) applyBulkStatus(val, true);
                }}
                options={[
                  { label: `Selected (${selectedIds.size})...`, value: "" },
                  { label: "Mark Selected Present", value: "present" },
                  { label: "Mark Selected Absent", value: "absent" },
                  { label: "Mark Selected Leave", value: "leave" },
                  ...(settings.enableLateStatus
                    ? [{ label: "Mark Selected Late", value: "late" }]
                    : []),
                ]}
              />
            )}
          </div>
        )}
      </div>

      {/* Feedback messages */}
      {error && (
        <div
          role="alert"
          className="bg-danger-soft text-danger flex items-start gap-2 rounded-xl border border-red-200 px-4 py-2.5 text-sm dark:border-red-800/60"
        >
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}
      {message && (
        <div
          role="status"
          className="bg-success-soft text-success flex items-start gap-2 rounded-xl border border-emerald-200 px-4 py-2.5 text-sm dark:border-emerald-800/60"
        >
          <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
          <span>{message}</span>
        </div>
      )}

      {/* Unsaved Changes Sticky Action Bar */}
      {canWrite && isDirty && (
        <div className="border-primary/40 bg-primary-soft sticky top-2 z-20 flex flex-wrap items-center justify-between gap-3 rounded-xl border px-4 py-2.5 shadow-sm">
          <div className="flex flex-wrap items-center gap-3">
            <span className="text-primary text-sm font-semibold">
              {dirtyEntries.length} unsaved change{dirtyEntries.length === 1 ? "" : "s"}
            </span>
            {hasExistingEdits && settings.requireCorrectionReason && (
              <Input
                value={correctionReason}
                onChange={(e) => setCorrectionReason(e.target.value)}
                placeholder="Correction reason (required)..."
                className="bg-background h-8 w-64 text-xs"
              />
            )}
          </div>
          <div className="flex items-center gap-2">
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={saving}
              leftIcon={<RotateCcw className="h-3.5 w-3.5" />}
              onClick={() => {
                setDrafts({});
                setCorrectionReason("");
                setError(null);
              }}
            >
              Reset Unsaved
            </Button>
            <Button
              type="button"
              size="sm"
              loading={saving}
              leftIcon={<Save className="h-3.5 w-3.5" />}
              onClick={() => void handleSave()}
            >
              Save Attendance
            </Button>
          </div>
        </div>
      )}

      {/* Table */}
      <div className="border-border bg-card overflow-x-auto rounded-xl border shadow-xs">
        {loadingDate ? (
          <div className="text-muted p-8 text-center text-sm">
            Loading attendance for {date}…
          </div>
        ) : !selectedBatch ? (
          <div className="text-muted p-8 text-center text-sm">
            No active batch selected. Create or select a batch to mark attendance.
          </div>
        ) : visibleStudents.length === 0 ? (
          <div className="text-muted p-8 text-center text-sm">
            {eligibleStudents.length === 0
              ? "No eligible students found for this batch and date."
              : "No students match your search or status filter."}
          </div>
        ) : (
          <table className="divide-border w-full min-w-[740px] divide-y text-left text-sm">
            <thead className="bg-surface text-muted text-xs font-semibold uppercase">
              <tr>
                <th className="w-10 px-3.5 py-3">
                  <input
                    type="checkbox"
                    aria-label="Select all visible students"
                    checked={allVisibleSelected}
                    onChange={(e) => {
                      if (e.target.checked) {
                        setSelectedIds(new Set(visibleStudents.map((s) => s.id)));
                      } else {
                        setSelectedIds(new Set());
                      }
                    }}
                  />
                </th>
                <th className="px-3.5 py-3">Student</th>
                <th className="px-3.5 py-3">Enrollment ID</th>
                <th className="px-3.5 py-3">Status</th>
                <th className="px-3.5 py-3">Remarks</th>
              </tr>
            </thead>
            <tbody className="divide-border divide-y">
              {visibleStudents.map((stu, idx) => {
                const effStatus = getEffectiveStatus(stu.id);
                const effRemarks = getEffectiveRemarks(stu.id);
                const saved = savedByStudent.get(stu.id);
                const rowDirty = Boolean(
                  drafts[stu.id] &&
                  (!saved ||
                    saved.status !== drafts[stu.id]!.status ||
                    (saved.remarks ?? "") !== drafts[stu.id]!.remarks)
                );
                const isFocused = idx === focusedIndex;
                return (
                  <tr
                    key={stu.id}
                    onClick={() => setFocusedIndex(idx)}
                    className={`transition ${
                      isFocused ? "bg-primary-soft/40" : "hover:bg-surface/60"
                    }`}
                  >
                    <td className="px-3.5 py-2.5">
                      <input
                        type="checkbox"
                        aria-label={`Select ${stu.fullName}`}
                        checked={selectedIds.has(stu.id)}
                        onChange={(e) => {
                          setSelectedIds((prev) => {
                            const next = new Set(prev);
                            if (e.target.checked) next.add(stu.id);
                            else next.delete(stu.id);
                            return next;
                          });
                        }}
                      />
                    </td>
                    <td className="px-3.5 py-2.5">
                      <div className="flex items-center gap-2">
                        <span className="text-foreground font-medium">
                          {stu.fullName}
                        </span>
                        {rowDirty && (
                          <Badge variant="primary" className="px-1.5 py-0 text-[10px]">
                            Unsaved
                          </Badge>
                        )}
                      </div>
                    </td>
                    <td className="text-muted px-3.5 py-2.5 font-mono text-xs">
                      {stu.studentCode}
                    </td>
                    <td className="px-3.5 py-2.5">
                      <div className="inline-flex flex-wrap gap-1.5">
                        {allowedStatuses.map((st) => {
                          const active = effStatus === st;
                          const activeClass =
                            st === "present"
                              ? "border-emerald-600 bg-emerald-600 text-white"
                              : st === "absent"
                                ? "border-red-600 bg-red-600 text-white"
                                : st === "leave"
                                  ? "border-amber-500 bg-amber-500 text-white"
                                  : "border-blue-600 bg-blue-600 text-white";
                          return (
                            <button
                              key={st}
                              type="button"
                              disabled={!canWrite}
                              onClick={(e) => {
                                e.stopPropagation();
                                setStudentStatus(stu.id, st);
                              }}
                              className={`rounded-md border px-2.5 py-1 text-xs font-medium capitalize transition ${
                                active
                                  ? activeClass
                                  : "border-border bg-background text-muted hover:text-foreground"
                              }`}
                            >
                              {st}
                            </button>
                          );
                        })}
                        {effStatus === null && (
                          <Badge variant="default" className="text-[11px]">
                            Not Marked
                          </Badge>
                        )}
                      </div>
                    </td>
                    <td className="px-3.5 py-2.5">
                      <input
                        type="text"
                        disabled={!canWrite || effStatus === null}
                        value={effRemarks}
                        onChange={(e) => setStudentRemarks(stu.id, e.target.value)}
                        placeholder={
                          effStatus === null ? "Select status first" : "Optional remark…"
                        }
                        className="border-border bg-background text-foreground focus:border-primary w-full max-w-xs rounded-md border px-2.5 py-1 text-xs focus:outline-none disabled:opacity-50"
                      />
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </div>

      {/* Footer Save + Shortcut Legend */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-muted text-xs">
          Shortcuts: <kbd className="border-border rounded border px-1.5 py-0.5">P</kbd>{" "}
          Present · <kbd className="border-border rounded border px-1.5 py-0.5">A</kbd>{" "}
          Absent · <kbd className="border-border rounded border px-1.5 py-0.5">L</kbd>{" "}
          Leave · <kbd className="border-border rounded border px-1.5 py-0.5">↑/↓</kbd>{" "}
          Navigate ·{" "}
          <kbd className="border-border rounded border px-1.5 py-0.5">Ctrl+S</kbd> Save
        </p>
        {canWrite && (
          <Button
            type="button"
            loading={saving}
            disabled={!isDirty || !selectedBatch}
            leftIcon={<Save className="h-4 w-4" />}
            onClick={() => void handleSave()}
          >
            Save Attendance ({dirtyEntries.length})
          </Button>
        )}
      </div>
    </div>
  );
}
