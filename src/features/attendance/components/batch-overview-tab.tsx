"use client";

import { CalendarCheck2, Clock, User } from "lucide-react";
import { Badge, type BadgeVariant } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import type { DailyBatchOverviewItem } from "@/services/attendance.service";
import type { AttendanceSessionStatus } from "@/types/academic";

const STATUS_META: Record<
  AttendanceSessionStatus,
  { label: string; variant: BadgeVariant }
> = {
  not_started: { label: "Not Started", variant: "default" },
  partially_marked: { label: "Partially Marked", variant: "warning" },
  completed: { label: "Completed", variant: "success" },
  holiday: { label: "Holiday / Off", variant: "primary" },
  cancelled: { label: "Cancelled", variant: "danger" },
};

export function BatchOverviewTab({
  date,
  setDate,
  batches,
  loading,
  onSelectBatch,
}: {
  date: string;
  setDate: (date: string) => void;
  batches: DailyBatchOverviewItem[];
  loading: boolean;
  onSelectBatch: (batchId: string, courseId: string) => void;
}) {
  const pendingCount = batches.filter(
    (b) =>
      b.attendanceStatus === "not_started" || b.attendanceStatus === "partially_marked"
  ).length;

  return (
    <div className="space-y-4">
      <div className="border-border bg-card flex flex-wrap items-end justify-between gap-3 rounded-xl border p-4 shadow-xs">
        <div>
          <h3 className="text-foreground text-sm font-semibold">
            Daily Batch Attendance Overview
          </h3>
          <p className="text-muted text-xs">
            {pendingCount > 0
              ? `${pendingCount} batch(es) have pending attendance for ${date}.`
              : `All scheduled batches are up to date for ${date}.`}
          </p>
        </div>
        <div className="w-48">
          <Input
            label="Date"
            type="date"
            value={date}
            onChange={(e) => setDate(e.target.value)}
          />
        </div>
      </div>

      <div className="border-border bg-card overflow-x-auto rounded-xl border shadow-xs">
        {loading ? (
          <div className="text-muted p-8 text-center text-sm">
            Loading batch overview…
          </div>
        ) : batches.length === 0 ? (
          <div className="text-muted p-8 text-center text-sm">
            No active batches found for the selected filters.
          </div>
        ) : (
          <table className="divide-border w-full min-w-[900px] divide-y text-left text-sm">
            <thead className="bg-surface text-muted text-xs font-semibold uppercase">
              <tr>
                <th className="px-3.5 py-3">Batch</th>
                <th className="px-3.5 py-3">Course</th>
                <th className="px-3.5 py-3">Teacher</th>
                <th className="px-3.5 py-3 text-center">Eligible</th>
                <th className="px-3.5 py-3 text-center">P</th>
                <th className="px-3.5 py-3 text-center">A</th>
                <th className="px-3.5 py-3 text-center">L</th>
                <th className="px-3.5 py-3 text-center">Unmarked</th>
                <th className="px-3.5 py-3">Completion</th>
                <th className="px-3.5 py-3">Status</th>
                <th className="px-3.5 py-3 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-border divide-y">
              {batches.map((b) => {
                const meta = STATUS_META[b.attendanceStatus];
                return (
                  <tr
                    key={b.batchId}
                    onClick={() => onSelectBatch(b.batchId, b.courseId)}
                    className="hover:bg-surface/60 cursor-pointer transition"
                  >
                    <td className="px-3.5 py-3">
                      <p className="text-foreground font-semibold">{b.batchName}</p>
                      <p className="text-muted inline-flex items-center gap-1 text-xs">
                        <Clock className="h-3 w-3" /> {b.timing}
                      </p>
                    </td>
                    <td className="text-muted px-3.5 py-3 text-xs">{b.courseName}</td>
                    <td className="text-muted px-3.5 py-3 text-xs">
                      <span className="inline-flex items-center gap-1">
                        <User className="h-3 w-3" /> {b.teacherName || "Unassigned"}
                      </span>
                    </td>
                    <td className="px-3.5 py-3 text-center font-medium tabular-nums">
                      {b.eligibleCount}
                    </td>
                    <td className="text-success px-3.5 py-3 text-center font-semibold tabular-nums">
                      {b.presentCount}
                    </td>
                    <td className="text-danger px-3.5 py-3 text-center font-semibold tabular-nums">
                      {b.absentCount}
                    </td>
                    <td className="text-warning px-3.5 py-3 text-center font-semibold tabular-nums">
                      {b.leaveCount}
                    </td>
                    <td className="text-muted px-3.5 py-3 text-center tabular-nums">
                      {b.unmarkedCount}
                    </td>
                    <td className="px-3.5 py-3">
                      <div className="flex items-center gap-2">
                        <div className="bg-surface h-1.5 w-16 overflow-hidden rounded-full">
                          <div
                            className="bg-primary h-full"
                            style={{ width: `${b.completionPercentage}%` }}
                          />
                        </div>
                        <span className="text-muted text-xs tabular-nums">
                          {b.completionPercentage}%
                        </span>
                      </div>
                    </td>
                    <td className="px-3.5 py-3">
                      <Badge variant={meta.variant}>{meta.label}</Badge>
                    </td>
                    <td
                      className="px-3.5 py-3 text-right"
                      onClick={(e) => e.stopPropagation()}
                    >
                      <Button
                        type="button"
                        size="sm"
                        variant={
                          b.attendanceStatus === "completed" ? "outline" : "primary"
                        }
                        leftIcon={<CalendarCheck2 className="h-3.5 w-3.5" />}
                        onClick={() => onSelectBatch(b.batchId, b.courseId)}
                      >
                        {b.attendanceStatus === "completed" ? "View / Edit" : "Mark"}
                      </Button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
}
