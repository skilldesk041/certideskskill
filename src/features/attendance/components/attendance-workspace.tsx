"use client";

import * as React from "react";
import { X } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { getCurrentMonthIst, getTodayIst } from "@/lib/attendance/helpers";
import type { DailyAttendanceOverview } from "@/services/attendance.service";
import type {
  AttendanceSettingsRecord,
  BatchRecord,
  CourseRecord,
} from "@/types/academic";
import type { StudentRecord } from "@/types/domain";
import { AnalyticsFollowUpsTab } from "./analytics-followups-tab";
import { AttendanceSettingsTab } from "./attendance-settings-tab";
import { BatchOverviewTab } from "./batch-overview-tab";
import { MarkAttendanceTab } from "./mark-attendance-tab";
import { MonthlyRegisterTab } from "./monthly-register-tab";
import { StudentAttendanceTab } from "./student-attendance-tab";

type TabId = "mark" | "register" | "batches" | "student" | "analytics" | "settings";

const TABS: Array<{ id: TabId; label: string }> = [
  { id: "mark", label: "Mark Attendance" },
  { id: "register", label: "Attendance Register" },
  { id: "batches", label: "Batch Overview" },
  { id: "student", label: "Student Attendance" },
  { id: "analytics", label: "Analytics & Reports" },
  { id: "settings", label: "Settings" },
];

type DrilldownKey = "eligible" | "present" | "absent" | "leave" | "unmarked";

export function AttendanceWorkspace({
  courses,
  batches,
  students,
  initialSettings,
  initialOverview,
  canWrite,
  canEditSettings,
}: {
  courses: CourseRecord[];
  batches: BatchRecord[];
  students: StudentRecord[];
  initialSettings: AttendanceSettingsRecord;
  initialOverview: DailyAttendanceOverview;
  canWrite: boolean;
  canEditSettings: boolean;
}) {
  const [activeTab, setActiveTab] = React.useState<TabId>("mark");
  const [settings, setSettings] = React.useState(initialSettings);
  const [overview, setOverview] = React.useState(initialOverview);
  const [selectedCourseId, setSelectedCourseId] = React.useState("");
  const [selectedBatchId, setSelectedBatchId] = React.useState(
    batches.find((b) => b.status === "active")?.id ?? batches[0]?.id ?? ""
  );
  const [date, setDate] = React.useState(initialOverview.date || getTodayIst());
  const [month, setMonth] = React.useState(getCurrentMonthIst());
  const [loadingOverview, setLoadingOverview] = React.useState(false);
  const [isMarkDirty, setIsMarkDirty] = React.useState(false);
  const [drilldownKey, setDrilldownKey] = React.useState<DrilldownKey | null>(null);

  const lastFetchedRef = React.useRef(`${initialOverview.date}|`);

  const fetchOverview = React.useCallback(
    async (targetDate: string, courseId: string) => {
      setLoadingOverview(true);
      try {
        const params = new URLSearchParams({ date: targetDate });
        if (courseId) params.set("courseId", courseId);
        const res = await fetch(
          `/api/institute/attendance/overview?${params.toString()}`
        );
        const json = (await res.json()) as {
          ok: boolean;
          data?: DailyAttendanceOverview;
        };
        if (res.ok && json.ok && json.data) {
          setOverview(json.data);
          lastFetchedRef.current = `${targetDate}|${courseId}`;
        }
      } finally {
        setLoadingOverview(false);
      }
    },
    []
  );

  // Only fetch overview when date or course actually changes
  React.useEffect(() => {
    const key = `${date}|${selectedCourseId}`;
    if (key === lastFetchedRef.current) return;
    void fetchOverview(date, selectedCourseId);
  }, [date, selectedCourseId, fetchOverview]);

  const handleTabChange = (nextTab: TabId) => {
    if (activeTab === "mark" && isMarkDirty && nextTab !== "mark") {
      if (
        !window.confirm(
          "You have unsaved attendance changes. Switch tabs and discard them?"
        )
      ) {
        return;
      }
    }
    setActiveTab(nextTab);
  };

  const summaryCards: Array<{
    key: DrilldownKey | "monthly";
    label: string;
    value: string | number;
    tone: string;
  }> = [
    {
      key: "eligible",
      label: "Total Eligible",
      value: overview.summary.totalEligible,
      tone: "text-foreground",
    },
    {
      key: "present",
      label: "Present Today",
      value: overview.summary.presentToday,
      tone: "text-success",
    },
    {
      key: "absent",
      label: "Absent Today",
      value: overview.summary.absentToday,
      tone: "text-danger",
    },
    {
      key: "leave",
      label: "On Leave",
      value: overview.summary.onLeaveToday,
      tone: "text-warning",
    },
    {
      key: "unmarked",
      label: "Not Marked",
      value: overview.summary.unmarkedToday,
      tone: "text-muted",
    },
    {
      key: "monthly",
      label: "Monthly Attendance %",
      value:
        overview.summary.monthlyPercentage === null
          ? "—"
          : `${overview.summary.monthlyPercentage}%`,
      tone: "text-primary",
    },
  ];

  const drilldownList = drilldownKey ? overview.drilldown[drilldownKey] : [];

  return (
    <div className="space-y-5">
      {/* Dynamic Summary Cards */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
        {summaryCards.map((card) => {
          const clickable = card.key !== "monthly";
          return (
            <button
              key={card.key}
              type="button"
              disabled={!clickable}
              onClick={() => {
                if (clickable) setDrilldownKey(card.key as DrilldownKey);
              }}
              className={`border-border bg-card rounded-xl border px-3.5 py-3 text-left shadow-xs transition ${
                clickable ? "hover:border-primary/50 cursor-pointer" : "cursor-default"
              }`}
            >
              <p className="text-muted text-[11px] font-medium">{card.label}</p>
              <p className={`mt-1 text-xl font-bold tabular-nums ${card.tone}`}>
                {card.value}
              </p>
            </button>
          );
        })}
      </div>

      {/* Navigation Tabs */}
      <nav
        aria-label="Attendance sections"
        className="border-border flex flex-wrap gap-1 border-b"
      >
        {TABS.map((t) => {
          const active = activeTab === t.id;
          return (
            <button
              key={t.id}
              type="button"
              onClick={() => handleTabChange(t.id)}
              className={`border-b-2 px-3.5 py-2 text-sm font-medium whitespace-nowrap transition ${
                active
                  ? "border-primary text-primary font-semibold"
                  : "text-muted hover:text-foreground border-transparent"
              }`}
            >
              {t.label}
            </button>
          );
        })}
      </nav>

      {/* Active Tab */}
      {activeTab === "mark" && (
        <MarkAttendanceTab
          courses={courses}
          batches={batches}
          students={students}
          settings={settings}
          selectedCourseId={selectedCourseId}
          setSelectedCourseId={setSelectedCourseId}
          selectedBatchId={selectedBatchId}
          setSelectedBatchId={setSelectedBatchId}
          date={date}
          setDate={setDate}
          savedRecords={overview.recordsForDate}
          loadingDate={loadingOverview}
          canWrite={canWrite}
          onSaved={(d) => fetchOverview(d, selectedCourseId)}
          onDirtyChange={setIsMarkDirty}
        />
      )}

      {activeTab === "register" && (
        <MonthlyRegisterTab
          courses={courses}
          batches={batches}
          selectedCourseId={selectedCourseId}
          setSelectedCourseId={setSelectedCourseId}
          selectedBatchId={selectedBatchId}
          setSelectedBatchId={setSelectedBatchId}
          month={month}
          setMonth={setMonth}
          canWrite={canWrite}
        />
      )}

      {activeTab === "batches" && (
        <BatchOverviewTab
          date={date}
          setDate={setDate}
          batches={overview.batches}
          loading={loadingOverview}
          onSelectBatch={(batchId, courseId) => {
            setSelectedCourseId(courseId);
            setSelectedBatchId(batchId);
            setActiveTab("mark");
          }}
        />
      )}

      {activeTab === "student" && <StudentAttendanceTab students={students} />}

      {activeTab === "analytics" && (
        <AnalyticsFollowUpsTab
          courses={courses}
          batches={batches}
          selectedCourseId={selectedCourseId}
          setSelectedCourseId={setSelectedCourseId}
          selectedBatchId={selectedBatchId}
          setSelectedBatchId={setSelectedBatchId}
          canWrite={canWrite}
        />
      )}

      {activeTab === "settings" && (
        <AttendanceSettingsTab
          settings={settings}
          canEdit={canEditSettings}
          onSaved={(next) => setSettings(next)}
        />
      )}

      {/* Drill-down Modal for Summary Cards */}
      {drilldownKey && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="border-border bg-card flex max-h-[80vh] w-full max-w-2xl flex-col rounded-xl border shadow-xl">
            <div className="border-border flex items-center justify-between border-b px-5 py-3.5">
              <div>
                <h4 className="text-foreground text-base font-bold capitalize">
                  {drilldownKey === "unmarked"
                    ? "Attendance Not Marked"
                    : drilldownKey === "eligible"
                      ? "Total Eligible Students"
                      : `${drilldownKey} Students`}{" "}
                  ({drilldownList.length})
                </h4>
                <p className="text-muted text-xs">Date: {overview.date}</p>
              </div>
              <button
                type="button"
                onClick={() => setDrilldownKey(null)}
                className="text-muted hover:bg-surface hover:text-foreground rounded-lg p-1.5"
                aria-label="Close list"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="overflow-y-auto p-4">
              {drilldownList.length === 0 ? (
                <p className="text-muted py-6 text-center text-sm">
                  No students in this category.
                </p>
              ) : (
                <ul className="divide-border divide-y text-xs">
                  {drilldownList.map((s) => (
                    <li
                      key={s.id}
                      className="flex items-center justify-between gap-2 py-2.5"
                    >
                      <div>
                        <p className="text-foreground font-medium">{s.fullName}</p>
                        <p className="text-muted font-mono">
                          {s.studentCode} · {s.courseName} · {s.batchName}
                        </p>
                      </div>
                      <Badge
                        variant={
                          s.status === "present"
                            ? "success"
                            : s.status === "absent"
                              ? "danger"
                              : s.status === "leave"
                                ? "warning"
                                : "default"
                        }
                      >
                        {s.status.replace(/_/g, " ")}
                      </Badge>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
