"use client";

import * as React from "react";
import Link from "next/link";
import {
  AlertCircle,
  AlertTriangle,
  Calendar,
  CalendarClock,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  Download,
  IndianRupee,
  MessageCircle,
  Phone,
  PhoneCall,
  Plus,
  Printer,
  RefreshCw,
  Search,
  TrendingUp,
  User,
  X,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { AddFollowUpModal } from "./add-follow-up-modal";
import { WhatsAppPreviewModal } from "./whatsapp-preview-modal";
import {
  CALL_OUTCOME_LABELS,
  CONTACT_METHOD_LABELS,
  DEFAULT_FEE_REMINDER_TEMPLATE,
  DEFAULT_PROMISE_REMINDER_TEMPLATE,
  FOLLOWUP_STATUS_LABELS,
  formatPaiseINR,
  PROMISE_STATUS_LABELS,
  renderFollowUpTemplate,
} from "@/lib/finance/fee-followups";
import type {
  FeeFollowUpActivityRecord,
  FeeFollowUpCalendarDaySummary,
  FeeFollowUpDashboardMetrics,
  FeeFollowUpRecord,
  FeeFollowUpReminderRecord,
  FeeFollowUpReportSummary,
  FeeFollowUpStudentRow,
  FeePaymentPromiseRecord,
} from "@/types/fee-followups";

const TABS = [
  { key: "overview", label: "Overview" },
  { key: "all_followups", label: "All Follow-ups" },
  { key: "today_followups", label: "Today's Follow-ups" },
  { key: "today_promises", label: "Today's Promises" },
  { key: "upcoming", label: "Upcoming" },
  { key: "missed_promises", label: "Missed Promises" },
  { key: "this_week", label: "This Week" },
  { key: "this_month", label: "This Month" },
  { key: "calendar", label: "Calendar" },
  { key: "resolved", label: "Resolved" },
  { key: "reports", label: "Reports" },
] as const;

interface OverviewPayload {
  instituteName: string;
  todayIso: string;
  activeMonth: string;
  metrics: FeeFollowUpDashboardMetrics;
  rows: FeeFollowUpStudentRow[];
  pagination: { page: number; pageSize: number; total: number; totalPages: number };
  filters: {
    courses: string[];
    batches: string[];
    staff: Array<{ uid: string; name: string }>;
  };
  calendarDays?: FeeFollowUpCalendarDaySummary[];
  calendarSummary?: {
    monthKey: string;
    expectedPaise: number;
    recoveredPaise: number;
    remainingPromisedPaise: number;
    missedPromisedPaise: number;
    fulfillmentRatePercent: number;
  };
  report?: FeeFollowUpReportSummary;
}

interface StudentDetailPayload {
  instituteName: string;
  todayIso: string;
  student: {
    id: string;
    studentCode: string;
    fullName: string;
    phone: string;
    guardianName: string;
    guardianPhone: string;
    courseName: string;
    batchName: string;
    status: string;
  };
  fee: {
    totalFeePaise: number;
    paidPaise: number;
    pendingPaise: number;
    overduePaise: number;
  };
  stats: {
    totalPromises: number;
    fulfilledPromises: number;
    missedPromises: number;
    recoveredFromPromisesPaise: number;
    totalFollowUps: number;
  };
  followUps: FeeFollowUpRecord[];
  promises: FeePaymentPromiseRecord[];
  activities: FeeFollowUpActivityRecord[];
  reminders: FeeFollowUpReminderRecord[];
}

function getInitials(name: string): string {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase() ?? "")
    .join("");
}

function promiseBadgeVariant(status?: string | null) {
  if (status === "fulfilled") return "success" as const;
  if (status === "missed") return "danger" as const;
  if (status === "due_today" || status === "partially_fulfilled")
    return "warning" as const;
  if (status === "cancelled" || status === "rescheduled") return "outline" as const;
  return "primary" as const;
}

export function FeeFollowUpsClient({
  initialStudentId,
}: {
  initialStudentId?: string | undefined;
}) {
  const [tab, setTab] = React.useState<string>("overview");
  const [searchInput, setSearchInput] = React.useState("");
  const [search, setSearch] = React.useState("");
  const [course, setCourse] = React.useState("all");
  const [batch, setBatch] = React.useState("all");
  const [studentStatus, setStudentStatus] = React.useState("all");
  const [followUpStatus, setFollowUpStatus] = React.useState("all");
  const [promiseStatus, setPromiseStatus] = React.useState("all");
  const [contactMethod, setContactMethod] = React.useState("all");
  const [assignedTo, setAssignedTo] = React.useState("all");
  const [month, setMonth] = React.useState(() => new Date().toISOString().slice(0, 7));
  const [dateFrom, setDateFrom] = React.useState("");
  const [dateTo, setDateTo] = React.useState("");
  const [minPending, setMinPending] = React.useState("");
  const [maxPending, setMaxPending] = React.useState("");
  const [sortBy, setSortBy] = React.useState("priority");
  const [page, setPage] = React.useState(1);

  const [overview, setOverview] = React.useState<OverviewPayload | null>(null);
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);

  const [selectedStudentId, setSelectedStudentId] = React.useState<string>(
    initialStudentId ?? ""
  );
  const [detail, setDetail] = React.useState<StudentDetailPayload | null>(null);
  const [detailLoading, setDetailLoading] = React.useState(false);

  const [addModalOpen, setAddModalOpen] = React.useState(false);
  const [addModalPreset, setAddModalPreset] = React.useState<boolean>(false);
  const [addModalDefaultPromise, setAddModalDefaultPromise] = React.useState(false);

  const [waState, setWaState] = React.useState<{
    open: boolean;
    label: string;
    phone: string | null | undefined;
    message: string;
  }>({ open: false, label: "", phone: "", message: "" });

  const [promiseAction, setPromiseAction] = React.useState<{
    mode: "reschedule" | "cancel";
    promise: FeePaymentPromiseRecord;
  } | null>(null);
  const [promiseDateInput, setPromiseDateInput] = React.useState("");
  const [promiseReasonInput, setPromiseReasonInput] = React.useState("");
  const [promiseAmountInput, setPromiseAmountInput] = React.useState("");
  const [actionBusy, setActionBusy] = React.useState(false);
  const [toast, setToast] = React.useState<string | null>(null);

  const [calendarSelectedDate, setCalendarSelectedDate] = React.useState<string>("");
  const [runningReminders, setRunningReminders] = React.useState(false);

  // Debounce search input
  React.useEffect(() => {
    const t = setTimeout(() => {
      setSearch(searchInput.trim());
      setPage(1);
    }, 300);
    return () => clearTimeout(t);
  }, [searchInput]);

  const loadOverview = React.useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const qs = new URLSearchParams({
        tab,
        month,
        sortBy,
        page: String(page),
        pageSize: "20",
      });
      if (search) qs.set("search", search);
      if (course !== "all") qs.set("course", course);
      if (batch !== "all") qs.set("batch", batch);
      if (studentStatus !== "all") qs.set("studentStatus", studentStatus);
      if (followUpStatus !== "all") qs.set("followUpStatus", followUpStatus);
      if (promiseStatus !== "all") qs.set("promiseStatus", promiseStatus);
      if (contactMethod !== "all") qs.set("contactMethod", contactMethod);
      if (assignedTo !== "all") qs.set("assignedTo", assignedTo);
      if (dateFrom) qs.set("dateFrom", dateFrom);
      if (dateTo) qs.set("dateTo", dateTo);
      if (minPending) qs.set("minPending", minPending);
      if (maxPending) qs.set("maxPending", maxPending);
      if (tab === "calendar") qs.set("includeCalendar", "1");
      if (tab === "reports") qs.set("includeReports", "1");

      const res = await fetch(`/api/institute/finance/follow-ups?${qs}`, {
        cache: "no-store",
      });
      const json = (await res.json()) as {
        ok: boolean;
        data?: OverviewPayload;
        error?: { message?: string };
      };
      if (!res.ok || !json.ok || !json.data) {
        setError(json.error?.message ?? "Failed to load fee follow-ups.");
        return;
      }
      setOverview(json.data);
      if (!selectedStudentId && json.data.rows[0]) {
        setSelectedStudentId(json.data.rows[0].studentId);
      }
    } catch {
      setError("Network error while loading fee follow-ups.");
    } finally {
      setLoading(false);
    }
  }, [
    tab,
    month,
    sortBy,
    page,
    search,
    course,
    batch,
    studentStatus,
    followUpStatus,
    promiseStatus,
    contactMethod,
    assignedTo,
    dateFrom,
    dateTo,
    minPending,
    maxPending,
    selectedStudentId,
  ]);

  React.useEffect(() => {
    const t = setTimeout(() => {
      void loadOverview();
    }, 0);
    return () => clearTimeout(t);
  }, [loadOverview]);

  const loadDetail = React.useCallback(async (studentId: string) => {
    if (!studentId) {
      setDetail(null);
      return;
    }
    setDetailLoading(true);
    try {
      const res = await fetch(
        `/api/institute/finance/follow-ups/${encodeURIComponent(studentId)}`,
        { cache: "no-store" }
      );
      const json = (await res.json()) as {
        ok: boolean;
        data?: StudentDetailPayload;
      };
      if (res.ok && json.ok && json.data) {
        setDetail(json.data);
      }
    } finally {
      setDetailLoading(false);
    }
  }, []);

  React.useEffect(() => {
    if (selectedStudentId && tab !== "calendar" && tab !== "reports") {
      const t = setTimeout(() => {
        void loadDetail(selectedStudentId);
      }, 0);
      return () => clearTimeout(t);
    }
  }, [selectedStudentId, tab, loadDetail]);

  const refreshAll = React.useCallback(() => {
    void loadOverview();
    if (selectedStudentId) void loadDetail(selectedStudentId);
  }, [loadOverview, loadDetail, selectedStudentId]);

  const clearFilters = () => {
    setSearchInput("");
    setSearch("");
    setCourse("all");
    setBatch("all");
    setStudentStatus("all");
    setFollowUpStatus("all");
    setPromiseStatus("all");
    setContactMethod("all");
    setAssignedTo("all");
    setDateFrom("");
    setDateTo("");
    setMinPending("");
    setMaxPending("");
    setSortBy("priority");
    setPage(1);
  };

  const handleTaskAction = async (
    followUpId: string,
    action: "complete" | "resolve" | "cancel"
  ) => {
    setActionBusy(true);
    try {
      const res = await fetch(
        `/api/institute/finance/follow-ups/items/${encodeURIComponent(followUpId)}`,
        {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ action }),
        }
      );
      if (res.ok) {
        setToast(`Follow-up marked ${action}.`);
        refreshAll();
      }
    } finally {
      setActionBusy(false);
    }
  };

  const handlePromiseMutation = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!promiseAction) return;
    setActionBusy(true);
    setError(null);
    try {
      const payload =
        promiseAction.mode === "cancel"
          ? { action: "cancel", reason: promiseReasonInput.trim() }
          : {
              action: "reschedule",
              newPromiseDate: promiseDateInput,
              reason: promiseReasonInput.trim(),
              ...(promiseAmountInput
                ? { newAmountRupees: Number(promiseAmountInput) }
                : {}),
            };
      const res = await fetch(
        `/api/institute/finance/follow-ups/promises/${encodeURIComponent(promiseAction.promise.id)}`,
        {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payload),
        }
      );
      const json = (await res.json()) as {
        ok: boolean;
        error?: { message?: string };
      };
      if (!res.ok || !json.ok) {
        setError(json.error?.message ?? "Could not update promise.");
        return;
      }
      setToast(
        promiseAction.mode === "cancel"
          ? "Payment promise cancelled."
          : "Payment promise rescheduled (original preserved in history)."
      );
      setPromiseAction(null);
      setPromiseReasonInput("");
      refreshAll();
    } finally {
      setActionBusy(false);
    }
  };

  const handleRunReminders = async () => {
    setRunningReminders(true);
    try {
      const res = await fetch("/api/institute/finance/follow-ups/reminders/run", {
        method: "POST",
      });
      const json = (await res.json()) as {
        ok: boolean;
        data?: { triggeredCount: number; skippedDuplicates: number };
      };
      if (res.ok && json.ok && json.data) {
        setToast(
          `Reminders checked: ${json.data.triggeredCount} new sent, ${json.data.skippedDuplicates} duplicates skipped.`
        );
      }
    } finally {
      setRunningReminders(false);
    }
  };

  const shiftMonth = (delta: number) => {
    const [yStr, mStr] = month.split("-");
    const d = new Date(Date.UTC(Number(yStr), Number(mStr) - 1 + delta, 1));
    setMonth(d.toISOString().slice(0, 7));
    setCalendarSelectedDate("");
  };

  const openWhatsApp = (
    kind: "student" | "guardian" | "promise",
    row: {
      fullName: string;
      phone: string;
      guardianPhone?: string | null;
      remainingFeePaise: number;
      activePromisedPaise?: number;
      nextPromiseDate?: string | null;
    }
  ) => {
    const inst = overview?.instituteName || "Your Institute";
    const isPromise =
      kind === "promise" && row.activePromisedPaise && row.nextPromiseDate;
    const msg = isPromise
      ? renderFollowUpTemplate(DEFAULT_PROMISE_REMINDER_TEMPLATE, {
          studentName: row.fullName,
          instituteName: inst,
          promisedAmount: (row.activePromisedPaise! / 100).toFixed(0),
          promiseDate: row.nextPromiseDate!,
        })
      : renderFollowUpTemplate(DEFAULT_FEE_REMINDER_TEMPLATE, {
          studentName: row.fullName,
          instituteName: inst,
          remainingAmount: (row.remainingFeePaise / 100).toFixed(0),
        });
    setWaState({
      open: true,
      label: kind === "guardian" ? "Guardian" : row.fullName,
      phone: kind === "guardian" ? row.guardianPhone : row.phone,
      message: msg,
    });
  };

  const m = overview?.metrics;
  const kpiCards = [
    {
      label: "Today's Promises",
      value: m ? `${m.todayPromisesCount} students` : "—",
      sub: m ? formatPaiseINR(m.todayPromisesAmountPaise) : "—",
      tone: "border-blue-200 bg-blue-50/70 dark:border-blue-900/60 dark:bg-blue-950/30",
      Icon: CalendarClock,
    },
    {
      label: "Today's Follow-ups",
      value: m ? `${m.todayFollowUpsPending} pending` : "—",
      sub: m ? `${m.todayFollowUpsCompleted} completed` : "—",
      tone: "border-violet-200 bg-violet-50/70 dark:border-violet-900/60 dark:bg-violet-950/30",
      Icon: PhoneCall,
    },
    {
      label: "Upcoming (7 Days)",
      value: m ? `${m.upcomingPromisesCount} promises` : "—",
      sub: m ? formatPaiseINR(m.upcomingPromisesAmountPaise) : "—",
      tone: "border-sky-200 bg-sky-50/70 dark:border-sky-900/60 dark:bg-sky-950/30",
      Icon: Clock,
    },
    {
      label: "Missed Promises",
      value: m ? `${m.missedPromisesCount} students` : "—",
      sub: m ? formatPaiseINR(m.missedPromisesAmountPaise) : "—",
      tone: "border-rose-200 bg-rose-50/70 dark:border-rose-900/60 dark:bg-rose-950/30",
      Icon: AlertTriangle,
    },
    {
      label: "Month Expected",
      value: m ? formatPaiseINR(m.monthExpectedAmountPaise) : "—",
      sub: "Active promised amount",
      tone: "border-amber-200 bg-amber-50/70 dark:border-amber-900/60 dark:bg-amber-950/30",
      Icon: IndianRupee,
    },
    {
      label: "Month Recovered",
      value: m ? formatPaiseINR(m.monthRecoveredAmountPaise) : "—",
      sub: "Allocated vs promises",
      tone: "border-emerald-200 bg-emerald-50/70 dark:border-emerald-900/60 dark:bg-emerald-950/30",
      Icon: CheckCircle2,
    },
    {
      label: "Fulfillment Rate",
      value: m ? `${m.fulfillmentRatePercent}%` : "—",
      sub: m ? `${m.fulfilledPromisesCount}/${m.maturedPromisesCount} matured` : "—",
      tone: "border-teal-200 bg-teal-50/70 dark:border-teal-900/60 dark:bg-teal-950/30",
      Icon: TrendingUp,
    },
  ];

  // Calendar grid helpers
  const monthStart = new Date(`${month}-01T00:00:00Z`);
  const monthDaysCount = Number.isNaN(monthStart.getTime())
    ? 0
    : new Date(
        Date.UTC(monthStart.getUTCFullYear(), monthStart.getUTCMonth() + 1, 0)
      ).getUTCDate();
  const calendarDayMap = React.useMemo(() => {
    const map = new Map<string, FeeFollowUpCalendarDaySummary>();
    for (const d of overview?.calendarDays ?? []) map.set(d.date, d);
    return map;
  }, [overview?.calendarDays]);
  const selectedDayInfo = calendarSelectedDate
    ? (calendarDayMap.get(calendarSelectedDate) ?? null)
    : null;

  return (
    <div className="mx-auto max-w-[1720px] space-y-4">
      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-foreground text-xl font-bold sm:text-2xl">
            Fee Follow-ups &amp; Payment Promises
          </h1>
          <p className="text-muted text-xs">
            Manage pending fees, student/guardian communications, commitments, and
            recovery history.
            {m && (
              <>
                {" "}
                · Total Remaining:{" "}
                <strong className="text-foreground tabular-nums">
                  {formatPaiseINR(m.totalRemainingCourseFeePaise)}
                </strong>{" "}
                · Overdue:{" "}
                <strong className="text-danger tabular-nums">
                  {formatPaiseINR(m.totalOverdueFeePaise)}
                </strong>
              </>
            )}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button
            size="sm"
            variant="outline"
            loading={runningReminders}
            onClick={() => void handleRunReminders()}
            leftIcon={<RefreshCw className="h-3.5 w-3.5" />}
          >
            Check Reminders
          </Button>
          <a
            href={`/api/institute/finance/follow-ups/export?tab=${encodeURIComponent(tab)}&month=${encodeURIComponent(month)}&course=${encodeURIComponent(course)}&batch=${encodeURIComponent(batch)}`}
            className="border-border bg-background hover:bg-surface inline-flex h-8 items-center gap-1.5 rounded-lg border px-3 text-xs font-semibold"
          >
            <Download className="h-3.5 w-3.5" />
            Export CSV
          </a>
          <Button
            size="sm"
            onClick={() => {
              setAddModalPreset(false);
              setAddModalDefaultPromise(false);
              setAddModalOpen(true);
            }}
            leftIcon={<Plus className="h-3.5 w-3.5" />}
          >
            Add Follow-up
          </Button>
        </div>
      </div>

      {toast && (
        <div className="bg-success-soft text-success flex items-center justify-between rounded-lg border border-emerald-200 px-3 py-2 text-xs dark:border-emerald-800/60">
          <span>{toast}</span>
          <button type="button" onClick={() => setToast(null)} aria-label="Dismiss">
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {error && (
        <div
          role="alert"
          className="bg-danger-soft text-danger flex items-center justify-between gap-2 rounded-lg border border-red-200 p-3 text-xs dark:border-red-800/60"
        >
          <span className="flex items-center gap-2">
            <AlertCircle className="h-4 w-4 shrink-0" />
            {error}
          </span>
          <Button size="sm" variant="outline" onClick={() => void loadOverview()}>
            Retry
          </Button>
        </div>
      )}

      {/* 7 Real-Time Summary KPI Cards */}
      <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4 xl:grid-cols-7">
        {kpiCards.map(({ label, value, sub, tone, Icon }) => (
          <div key={label} className={`rounded-xl border p-3 ${tone}`}>
            <div className="flex items-center justify-between gap-1">
              <p className="text-muted text-[11px] font-semibold">{label}</p>
              <Icon className="text-muted h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            </div>
            <p className="text-foreground mt-1.5 text-sm font-bold tabular-nums sm:text-base">
              {value}
            </p>
            <p className="text-muted mt-0.5 text-[11px] tabular-nums">{sub}</p>
          </div>
        ))}
      </div>

      {/* Tabs */}
      <nav
        aria-label="Fee follow-up views"
        className="border-border bg-card flex gap-1 overflow-x-auto rounded-xl border p-1"
      >
        {TABS.map((t) => (
          <button
            key={t.key}
            type="button"
            onClick={() => {
              setTab(t.key);
              setPage(1);
            }}
            className={`shrink-0 cursor-pointer rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors ${
              tab === t.key
                ? "bg-primary text-primary-foreground"
                : "text-muted hover:bg-surface hover:text-foreground"
            }`}
          >
            {t.label}
          </button>
        ))}
      </nav>

      {/* Filters */}
      {tab !== "calendar" && (
        <div className="border-border bg-card space-y-2.5 rounded-xl border p-3">
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-6">
            <div className="relative lg:col-span-2">
              <Search className="text-muted pointer-events-none absolute top-1/2 left-2.5 h-3.5 w-3.5 -translate-y-1/2" />
              <input
                type="search"
                value={searchInput}
                onChange={(e) => setSearchInput(e.target.value)}
                placeholder="Search student name, ID, or mobile..."
                className="border-border bg-surface text-foreground placeholder:text-muted focus:border-primary h-9 w-full rounded-lg border pr-3 pl-8 text-xs focus:outline-none"
              />
            </div>
            <select
              value={course}
              onChange={(e) => {
                setCourse(e.target.value);
                setPage(1);
              }}
              aria-label="Course filter"
              className="border-border bg-surface h-9 rounded-lg border px-2 text-xs"
            >
              <option value="all">All Courses</option>
              {(overview?.filters.courses ?? []).map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
            <select
              value={batch}
              onChange={(e) => {
                setBatch(e.target.value);
                setPage(1);
              }}
              aria-label="Batch filter"
              className="border-border bg-surface h-9 rounded-lg border px-2 text-xs"
            >
              <option value="all">All Batches</option>
              {(overview?.filters.batches ?? []).map((b) => (
                <option key={b} value={b}>
                  {b}
                </option>
              ))}
            </select>
            <select
              value={followUpStatus}
              onChange={(e) => {
                setFollowUpStatus(e.target.value);
                setPage(1);
              }}
              aria-label="Follow-up status filter"
              className="border-border bg-surface h-9 rounded-lg border px-2 text-xs"
            >
              <option value="all">All Follow-up Status</option>
              {Object.entries(FOLLOWUP_STATUS_LABELS).map(([k, v]) => (
                <option key={k} value={k}>
                  {v}
                </option>
              ))}
            </select>
            <select
              value={promiseStatus}
              onChange={(e) => {
                setPromiseStatus(e.target.value);
                setPage(1);
              }}
              aria-label="Promise status filter"
              className="border-border bg-surface h-9 rounded-lg border px-2 text-xs"
            >
              <option value="all">All Promise Status</option>
              {Object.entries(PROMISE_STATUS_LABELS).map(([k, v]) => (
                <option key={k} value={k}>
                  {v}
                </option>
              ))}
            </select>
          </div>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-7">
            <select
              value={studentStatus}
              onChange={(e) => {
                setStudentStatus(e.target.value);
                setPage(1);
              }}
              aria-label="Student status filter"
              className="border-border bg-surface h-8 rounded-lg border px-2 text-xs"
            >
              <option value="all">All Student Status</option>
              <option value="active">Active</option>
              <option value="on_leave">On Leave</option>
              <option value="dropped">Dropped</option>
              <option value="completed">Completed</option>
              <option value="inactive">Inactive</option>
            </select>
            <select
              value={contactMethod}
              onChange={(e) => {
                setContactMethod(e.target.value);
                setPage(1);
              }}
              aria-label="Contact method filter"
              className="border-border bg-surface h-8 rounded-lg border px-2 text-xs"
            >
              <option value="all">All Methods</option>
              {Object.entries(CONTACT_METHOD_LABELS).map(([k, v]) => (
                <option key={k} value={k}>
                  {v}
                </option>
              ))}
            </select>
            <select
              value={assignedTo}
              onChange={(e) => {
                setAssignedTo(e.target.value);
                setPage(1);
              }}
              aria-label="Assigned staff filter"
              className="border-border bg-surface h-8 rounded-lg border px-2 text-xs"
            >
              <option value="all">All Staff</option>
              {(overview?.filters.staff ?? []).map((s) => (
                <option key={s.uid} value={s.uid}>
                  {s.name}
                </option>
              ))}
            </select>
            <input
              type="month"
              value={month}
              onChange={(e) => {
                setMonth(e.target.value);
                setPage(1);
              }}
              aria-label="Month filter"
              className="border-border bg-surface h-8 rounded-lg border px-2 text-xs"
            />
            <input
              type="number"
              min={0}
              placeholder="Min due ₹"
              value={minPending}
              onChange={(e) => {
                setMinPending(e.target.value);
                setPage(1);
              }}
              className="border-border bg-surface h-8 rounded-lg border px-2 text-xs"
            />
            <input
              type="number"
              min={0}
              placeholder="Max due ₹"
              value={maxPending}
              onChange={(e) => {
                setMaxPending(e.target.value);
                setPage(1);
              }}
              className="border-border bg-surface h-8 rounded-lg border px-2 text-xs"
            />
            <div className="flex gap-1">
              <select
                value={sortBy}
                onChange={(e) => setSortBy(e.target.value)}
                aria-label="Sort by"
                className="border-border bg-surface h-8 min-w-0 flex-1 rounded-lg border px-1.5 text-xs"
              >
                <option value="priority">Sort: Priority</option>
                <option value="remaining">Sort: Remaining</option>
                <option value="overdue">Sort: Overdue</option>
                <option value="promised">Sort: Promised</option>
                <option value="promise_date">Sort: Promise Date</option>
                <option value="name">Sort: Name</option>
              </select>
              <Button size="sm" variant="outline" onClick={clearFilters}>
                Clear
              </Button>
            </div>
          </div>
        </div>
      )}

      {/* CALENDAR VIEW */}
      {tab === "calendar" && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Button size="sm" variant="outline" onClick={() => shiftMonth(-1)}>
                <ChevronLeft className="h-4 w-4" />
              </Button>
              <input
                type="month"
                value={month}
                onChange={(e) => {
                  setMonth(e.target.value);
                  setCalendarSelectedDate("");
                }}
                className="border-border bg-card h-8 rounded-lg border px-2.5 text-xs font-semibold"
              />
              <Button size="sm" variant="outline" onClick={() => shiftMonth(1)}>
                <ChevronRight className="h-4 w-4" />
              </Button>
              <Button
                size="sm"
                variant="outline"
                onClick={() => {
                  setMonth(new Date().toISOString().slice(0, 7));
                  setCalendarSelectedDate(overview?.todayIso || "");
                }}
              >
                Today
              </Button>
            </div>
            {overview?.calendarSummary && (
              <div className="flex flex-wrap gap-2 text-xs">
                <Badge variant="primary">
                  Expected: {formatPaiseINR(overview.calendarSummary.expectedPaise)}
                </Badge>
                <Badge variant="success">
                  Recovered: {formatPaiseINR(overview.calendarSummary.recoveredPaise)}
                </Badge>
                <Badge variant="warning">
                  Remaining:{" "}
                  {formatPaiseINR(overview.calendarSummary.remainingPromisedPaise)}
                </Badge>
                <Badge variant="danger">
                  Missed: {formatPaiseINR(overview.calendarSummary.missedPromisedPaise)}
                </Badge>
                <Badge variant="outline">
                  Fulfillment: {overview.calendarSummary.fulfillmentRatePercent}%
                </Badge>
              </div>
            )}
          </div>

          <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_340px]">
            <Card>
              <CardContent className="p-3">
                <div className="text-muted grid grid-cols-7 gap-1 text-center text-[11px] font-semibold">
                  {["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].map((d) => (
                    <div key={d} className="py-1.5">
                      {d}
                    </div>
                  ))}
                </div>
                <div className="grid grid-cols-7 gap-1">
                  {Array.from({ length: monthStart.getUTCDay() }, (_, i) => (
                    <div key={`b-${i}`} className="min-h-20" />
                  ))}
                  {Array.from({ length: monthDaysCount }, (_, i) => {
                    const dayStr = `${month}-${String(i + 1).padStart(2, "0")}`;
                    const info = calendarDayMap.get(dayStr);
                    const isToday = dayStr === overview?.todayIso;
                    const isSelected = dayStr === calendarSelectedDate;
                    return (
                      <button
                        key={dayStr}
                        type="button"
                        onClick={() => setCalendarSelectedDate(dayStr)}
                        className={`min-h-20 rounded-lg border p-1.5 text-left text-[11px] transition-colors ${
                          isSelected
                            ? "border-primary bg-primary/10"
                            : isToday
                              ? "border-primary/50 bg-surface"
                              : "border-border hover:bg-surface"
                        }`}
                      >
                        <div className="flex items-center justify-between">
                          <span
                            className={isToday ? "text-primary font-bold" : "font-medium"}
                          >
                            {i + 1}
                          </span>
                          {info && info.missedCount > 0 && (
                            <span
                              className="h-2 w-2 rounded-full bg-rose-500"
                              title="Missed"
                            />
                          )}
                        </div>
                        {info && (
                          <div className="mt-1 space-y-0.5">
                            {info.promiseCount > 0 && (
                              <p className="truncate rounded bg-blue-500/15 px-1 text-[10px] font-semibold text-blue-700 dark:text-blue-300">
                                {info.promiseCount}P ·{" "}
                                {formatPaiseINR(info.expectedAmountPaise)}
                              </p>
                            )}
                            {info.followUpCount > 0 && (
                              <p className="truncate rounded bg-violet-500/15 px-1 text-[10px] font-medium text-violet-700 dark:text-violet-300">
                                {info.followUpCount} follow-up
                              </p>
                            )}
                          </div>
                        )}
                      </button>
                    );
                  })}
                </div>
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle className="flex items-center gap-2 text-sm">
                  <Calendar className="text-primary h-4 w-4" />
                  {calendarSelectedDate || "Select a date"}
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-2 text-xs">
                {!selectedDayInfo ? (
                  <p className="text-muted">
                    {calendarSelectedDate
                      ? "No commitments or follow-ups scheduled for this date."
                      : "Click a calendar date to inspect scheduled students and commitments."}
                  </p>
                ) : (
                  selectedDayInfo.items.map((it) => (
                    <button
                      key={`${it.kind}-${it.id}`}
                      type="button"
                      onClick={() => {
                        setSelectedStudentId(it.studentId);
                        setTab("overview");
                      }}
                      className="border-border bg-surface hover:border-primary/50 w-full rounded-lg border p-2.5 text-left"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <strong className="truncate">{it.studentName}</strong>
                        <Badge variant={promiseBadgeVariant(it.status)}>
                          {it.kind === "promise" ? "Promise" : "Follow-up"}
                        </Badge>
                      </div>
                      <p className="text-muted mt-0.5">
                        {it.studentCode} · {it.courseName}
                      </p>
                      {it.amountPaise !== undefined && (
                        <p className="text-primary mt-1 font-bold tabular-nums">
                          {formatPaiseINR(it.amountPaise)}
                        </p>
                      )}
                      {it.notes && (
                        <p className="text-muted mt-0.5 line-clamp-2">{it.notes}</p>
                      )}
                    </button>
                  ))
                )}
              </CardContent>
            </Card>
          </div>
        </div>
      )}

      {/* REPORTS VIEW */}
      {tab === "reports" && overview?.report && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-foreground text-base font-bold">
              Recovery &amp; Follow-up Report ({overview.report.monthKey})
            </h2>
            <div className="flex gap-2">
              <Button
                size="sm"
                variant="outline"
                onClick={() => window.print()}
                leftIcon={<Printer className="h-3.5 w-3.5" />}
              >
                Print Report
              </Button>
            </div>
          </div>
          <div className="grid gap-4 lg:grid-cols-2">
            <Card>
              <CardHeader>
                <CardTitle className="text-sm">Course-wise Recovery</CardTitle>
              </CardHeader>
              <CardContent className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="border-border text-muted border-b">
                    <tr>
                      <th className="py-2">Course</th>
                      <th className="py-2">Promises</th>
                      <th className="py-2">Promised</th>
                      <th className="py-2">Recovered</th>
                      <th className="py-2">Missed</th>
                    </tr>
                  </thead>
                  <tbody className="divide-border divide-y">
                    {overview.report.byCourse.length === 0 ? (
                      <tr>
                        <td colSpan={5} className="text-muted py-4 text-center">
                          No data for this month.
                        </td>
                      </tr>
                    ) : (
                      overview.report.byCourse.map((c) => (
                        <tr key={c.courseName}>
                          <td className="py-2 font-medium">{c.courseName}</td>
                          <td className="py-2">{c.promises}</td>
                          <td className="py-2 tabular-nums">
                            {formatPaiseINR(c.promisedPaise)}
                          </td>
                          <td className="text-success py-2 tabular-nums">
                            {formatPaiseINR(c.recoveredPaise)}
                          </td>
                          <td className="text-danger py-2 tabular-nums">
                            {formatPaiseINR(c.missedPaise)}
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle className="text-sm">Staff-wise Follow-up Activity</CardTitle>
              </CardHeader>
              <CardContent className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="border-border text-muted border-b">
                    <tr>
                      <th className="py-2">Staff</th>
                      <th className="py-2">Follow-ups</th>
                      <th className="py-2">Promises</th>
                      <th className="py-2">Recovered</th>
                    </tr>
                  </thead>
                  <tbody className="divide-border divide-y">
                    {overview.report.byStaff.length === 0 ? (
                      <tr>
                        <td colSpan={4} className="text-muted py-4 text-center">
                          No staff activity for this month.
                        </td>
                      </tr>
                    ) : (
                      overview.report.byStaff.map((s) => (
                        <tr key={s.staffUid}>
                          <td className="py-2 font-medium">{s.staffName}</td>
                          <td className="py-2">{s.followUps}</td>
                          <td className="py-2">{s.promisesCreated}</td>
                          <td className="text-success py-2 tabular-nums">
                            {formatPaiseINR(s.recoveredPaise)}
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle className="text-sm">Batch-wise Recovery</CardTitle>
              </CardHeader>
              <CardContent className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="border-border text-muted border-b">
                    <tr>
                      <th className="py-2">Batch</th>
                      <th className="py-2">Promised</th>
                      <th className="py-2">Recovered</th>
                      <th className="py-2">Missed</th>
                    </tr>
                  </thead>
                  <tbody className="divide-border divide-y">
                    {overview.report.byBatch.length === 0 ? (
                      <tr>
                        <td colSpan={4} className="text-muted py-4 text-center">
                          No batch data for this month.
                        </td>
                      </tr>
                    ) : (
                      overview.report.byBatch.map((b) => (
                        <tr key={b.batchName}>
                          <td className="py-2 font-medium">{b.batchName}</td>
                          <td className="py-2 tabular-nums">
                            {formatPaiseINR(b.promisedPaise)}
                          </td>
                          <td className="text-success py-2 tabular-nums">
                            {formatPaiseINR(b.recoveredPaise)}
                          </td>
                          <td className="text-danger py-2 tabular-nums">
                            {formatPaiseINR(b.missedPaise)}
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle className="text-sm">Payment Delay Reason Analysis</CardTitle>
              </CardHeader>
              <CardContent className="space-y-2 text-xs">
                {overview.report.byDelayReason.length === 0 ? (
                  <p className="text-muted">No follow-ups recorded in this month.</p>
                ) : (
                  overview.report.byDelayReason.map((r) => (
                    <div key={r.reason} className="flex items-center justify-between">
                      <span>{r.reason}</span>
                      <Badge variant="outline">{r.count}</Badge>
                    </div>
                  ))
                )}
              </CardContent>
            </Card>
          </div>
        </div>
      )}

      {/* MASTER-DETAIL CRM LAYOUT */}
      {tab !== "calendar" && tab !== "reports" && (
        <div className="grid items-start gap-4 xl:grid-cols-[minmax(320px,380px)_minmax(0,1fr)_minmax(260px,310px)]">
          {/* Left Panel: Student Follow-up List */}
          <Card className="overflow-hidden">
            <CardHeader className="pb-2">
              <CardTitle className="flex items-center justify-between text-sm">
                <span>Students ({overview?.pagination.total ?? 0})</span>
                {overview && (
                  <span className="text-muted text-[11px] font-normal">
                    Page {overview.pagination.page}/{overview.pagination.totalPages}
                  </span>
                )}
              </CardTitle>
            </CardHeader>
            <CardContent className="p-0">
              {loading && !overview ? (
                <div className="space-y-2 p-4">
                  {[1, 2, 3, 4].map((i) => (
                    <div key={i} className="bg-surface h-20 animate-pulse rounded-lg" />
                  ))}
                </div>
              ) : (overview?.rows ?? []).length === 0 ? (
                <div className="p-6 text-center text-xs">
                  <p className="text-muted mb-3">
                    No student follow-up records match your current view.
                  </p>
                  <Button
                    size="sm"
                    onClick={() => {
                      setAddModalPreset(false);
                      setAddModalOpen(true);
                    }}
                  >
                    Add Follow-up
                  </Button>
                </div>
              ) : (
                <ul className="divide-border max-h-[68vh] divide-y overflow-y-auto">
                  {overview!.rows.map((row) => {
                    const active = row.studentId === selectedStudentId;
                    return (
                      <li key={row.studentId}>
                        <button
                          type="button"
                          onClick={() => setSelectedStudentId(row.studentId)}
                          className={`w-full cursor-pointer p-3 text-left transition-colors ${
                            active
                              ? "bg-primary/10 border-l-primary border-l-4"
                              : "hover:bg-surface"
                          }`}
                        >
                          <div className="flex items-start gap-2.5">
                            <span className="bg-primary/15 text-primary flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-xs font-bold">
                              {getInitials(row.fullName)}
                            </span>
                            <div className="min-w-0 flex-1">
                              <div className="flex items-center justify-between gap-1">
                                <p className="text-foreground truncate text-xs font-bold">
                                  {row.fullName}
                                </p>
                                {row.promiseStatus && (
                                  <Badge variant={promiseBadgeVariant(row.promiseStatus)}>
                                    {PROMISE_STATUS_LABELS[row.promiseStatus]}
                                  </Badge>
                                )}
                              </div>
                              <p className="text-muted truncate text-[11px]">
                                {row.studentCode} · {row.courseName} · {row.batchName}
                              </p>
                              <div className="mt-1.5 flex flex-wrap items-center justify-between gap-1 text-[11px]">
                                <span className="text-danger font-bold tabular-nums">
                                  Rem: {formatPaiseINR(row.remainingFeePaise)}
                                </span>
                                {row.activePromisedPaise > 0 && (
                                  <span className="text-primary font-semibold tabular-nums">
                                    Prom: {formatPaiseINR(row.activePromisedPaise)}
                                  </span>
                                )}
                              </div>
                              <div className="text-muted mt-1 flex flex-wrap justify-between gap-1 text-[10px]">
                                <span>{FOLLOWUP_STATUS_LABELS[row.followUpStatus]}</span>
                                <span>
                                  {row.nextFollowUpDate
                                    ? `Next: ${row.nextFollowUpDate}`
                                    : row.latestContactAt
                                      ? `Last: ${row.latestContactAt.slice(0, 10)}`
                                      : "Not contacted"}
                                </span>
                              </div>
                            </div>
                          </div>
                        </button>
                      </li>
                    );
                  })}
                </ul>
              )}
              {overview && overview.pagination.totalPages > 1 && (
                <div className="border-border flex items-center justify-between border-t p-2.5">
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={overview.pagination.page <= 1}
                    onClick={() => setPage((p) => Math.max(1, p - 1))}
                  >
                    Prev
                  </Button>
                  <span className="text-muted text-xs">
                    {overview.pagination.page} / {overview.pagination.totalPages}
                  </span>
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={overview.pagination.page >= overview.pagination.totalPages}
                    onClick={() =>
                      setPage((p) => Math.min(overview.pagination.totalPages, p + 1))
                    }
                  >
                    Next
                  </Button>
                </div>
              )}
            </CardContent>
          </Card>

          {/* Main Panel: Selected Student Details & Immutable Timeline */}
          <Card>
            <CardContent className="p-4 sm:p-5">
              {detailLoading ? (
                <div className="space-y-3">
                  <div className="bg-surface h-16 animate-pulse rounded-xl" />
                  <div className="bg-surface h-40 animate-pulse rounded-xl" />
                </div>
              ) : !detail ? (
                <div className="text-muted py-12 text-center text-xs">
                  Select a student from the list to view their fee balance, payment
                  promises, and complete communication timeline.
                </div>
              ) : (
                <div className="space-y-5">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div>
                      <h2 className="text-foreground text-lg font-bold">
                        {detail.student.fullName}
                      </h2>
                      <p className="text-muted text-xs">
                        {detail.student.studentCode} · {detail.student.courseName} ·{" "}
                        {detail.student.batchName} · Phone: {detail.student.phone}
                        {detail.student.guardianPhone
                          ? ` · Guardian: ${detail.student.guardianPhone}`
                          : ""}
                      </p>
                    </div>
                    <Badge variant="outline" className="capitalize">
                      {detail.student.status}
                    </Badge>
                  </div>

                  {/* Fee Breakdown */}
                  <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
                    <div className="border-border bg-surface rounded-xl border p-3">
                      <p className="text-muted text-[10px]">Total Course Fee</p>
                      <p className="mt-0.5 text-sm font-bold tabular-nums">
                        {formatPaiseINR(detail.fee.totalFeePaise)}
                      </p>
                    </div>
                    <div className="border-border bg-surface rounded-xl border p-3">
                      <p className="text-muted text-[10px]">Total Paid</p>
                      <p className="text-success mt-0.5 text-sm font-bold tabular-nums">
                        {formatPaiseINR(detail.fee.paidPaise)}
                      </p>
                    </div>
                    <div className="border-border bg-surface rounded-xl border p-3">
                      <p className="text-muted text-[10px]">Remaining Fee</p>
                      <p className="text-danger mt-0.5 text-sm font-bold tabular-nums">
                        {formatPaiseINR(detail.fee.pendingPaise)}
                      </p>
                    </div>
                    <div className="border-border bg-surface rounded-xl border p-3">
                      <p className="text-muted text-[10px]">Overdue Fee</p>
                      <p className="text-warning mt-0.5 text-sm font-bold tabular-nums">
                        {formatPaiseINR(detail.fee.overduePaise)}
                      </p>
                    </div>
                  </div>

                  {/* Immutable Timeline */}
                  <div>
                    <h3 className="text-foreground mb-2 text-sm font-bold">
                      Communication &amp; Activity Timeline ({detail.activities.length})
                    </h3>
                    {detail.activities.length === 0 ? (
                      <p className="text-muted text-xs">
                        No communication history yet. Click &ldquo;Add Call Note&rdquo; to
                        record the first follow-up.
                      </p>
                    ) : (
                      <ul className="divide-border border-border divide-y rounded-xl border px-3">
                        {detail.activities.map((a) => (
                          <li key={a.id} className="py-2.5 text-xs">
                            <div className="flex flex-wrap items-baseline justify-between gap-2">
                              <span className="text-foreground font-semibold">
                                {a.title}
                              </span>
                              <span className="text-muted text-[10px]">
                                {new Date(a.createdAt).toLocaleString("en-IN")}
                              </span>
                            </div>
                            <p className="text-muted mt-0.5 break-words">
                              {a.description}
                            </p>
                            <p className="text-muted mt-0.5 text-[10px]">
                              By {a.staffName}
                              {a.relatedPaymentId ? ` · TXN: ${a.relatedPaymentId}` : ""}
                            </p>
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>

                  {/* Follow-up Tasks */}
                  {detail.followUps.length > 0 && (
                    <div>
                      <h3 className="text-foreground mb-2 text-sm font-bold">
                        Follow-up Entries ({detail.followUps.length})
                      </h3>
                      <div className="space-y-2">
                        {detail.followUps.slice(0, 8).map((f) => (
                          <div
                            key={f.id}
                            className="border-border bg-surface/60 rounded-xl border p-3 text-xs"
                          >
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <span className="font-semibold">
                                {CONTACT_METHOD_LABELS[f.contactMethod]} ·{" "}
                                {CALL_OUTCOME_LABELS[f.callOutcome]}
                              </span>
                              <Badge
                                variant={
                                  f.status === "completed"
                                    ? "success"
                                    : f.status === "overdue"
                                      ? "danger"
                                      : "warning"
                                }
                              >
                                {FOLLOWUP_STATUS_LABELS[f.status]}
                              </Badge>
                            </div>
                            <p className="text-muted mt-1 break-words">{f.notes}</p>
                            <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-[11px]">
                              <span className="text-muted">
                                {f.assignedToName} ·{" "}
                                {f.nextFollowUpDate
                                  ? `Next: ${f.nextFollowUpDate}`
                                  : "No reminder"}
                              </span>
                              {f.status !== "completed" && f.status !== "cancelled" && (
                                <div className="flex gap-1.5">
                                  <Button
                                    size="sm"
                                    variant="outline"
                                    disabled={actionBusy}
                                    onClick={() =>
                                      void handleTaskAction(f.id, "complete")
                                    }
                                  >
                                    Complete
                                  </Button>
                                  <Button
                                    size="sm"
                                    variant="outline"
                                    disabled={actionBusy}
                                    onClick={() => void handleTaskAction(f.id, "resolve")}
                                  >
                                    Resolve
                                  </Button>
                                </div>
                              )}
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              )}
            </CardContent>
          </Card>

          {/* Right Panel: Promises, Reminders & Quick Actions */}
          <div className="space-y-4">
            <Card>
              <CardHeader className="pb-2">
                <CardTitle className="text-sm">Quick Actions</CardTitle>
              </CardHeader>
              <CardContent className="space-y-2 text-xs">
                {detail ? (
                  <>
                    <Button
                      fullWidth
                      size="sm"
                      onClick={() => {
                        setAddModalPreset(true);
                        setAddModalDefaultPromise(false);
                        setAddModalOpen(true);
                      }}
                      leftIcon={<PhoneCall className="h-3.5 w-3.5" />}
                    >
                      Add Call Note
                    </Button>
                    <Button
                      fullWidth
                      size="sm"
                      variant="outline"
                      onClick={() => {
                        setAddModalPreset(true);
                        setAddModalDefaultPromise(true);
                        setAddModalOpen(true);
                      }}
                      leftIcon={<CalendarClock className="h-3.5 w-3.5" />}
                    >
                      Add Payment Promise
                    </Button>
                    <div className="grid grid-cols-2 gap-1.5">
                      <a
                        href={`tel:${detail.student.phone}`}
                        className="border-border hover:bg-surface inline-flex h-8 items-center justify-center gap-1 rounded-lg border font-medium"
                      >
                        <Phone className="h-3 w-3" /> Call Student
                      </a>
                      {detail.student.guardianPhone ? (
                        <a
                          href={`tel:${detail.student.guardianPhone}`}
                          className="border-border hover:bg-surface inline-flex h-8 items-center justify-center gap-1 rounded-lg border font-medium"
                        >
                          <Phone className="h-3 w-3" /> Guardian
                        </a>
                      ) : (
                        <span className="border-border text-muted inline-flex h-8 items-center justify-center rounded-lg border">
                          No Guardian #
                        </span>
                      )}
                      <button
                        type="button"
                        onClick={() =>
                          openWhatsApp("student", {
                            fullName: detail.student.fullName,
                            phone: detail.student.phone,
                            remainingFeePaise: detail.fee.pendingPaise,
                          })
                        }
                        className="inline-flex h-8 cursor-pointer items-center justify-center gap-1 rounded-lg border border-emerald-500/40 bg-emerald-500/10 font-medium text-emerald-700 hover:bg-emerald-500/20 dark:text-emerald-300"
                      >
                        <MessageCircle className="h-3 w-3" /> WA Student
                      </button>
                      <button
                        type="button"
                        disabled={!detail.student.guardianPhone}
                        onClick={() =>
                          openWhatsApp("guardian", {
                            fullName: detail.student.fullName,
                            phone: detail.student.phone,
                            guardianPhone: detail.student.guardianPhone,
                            remainingFeePaise: detail.fee.pendingPaise,
                          })
                        }
                        className="inline-flex h-8 cursor-pointer items-center justify-center gap-1 rounded-lg border border-emerald-500/40 bg-emerald-500/10 font-medium text-emerald-700 hover:bg-emerald-500/20 disabled:opacity-40 dark:text-emerald-300"
                      >
                        <MessageCircle className="h-3 w-3" /> WA Guardian
                      </button>
                    </div>
                    <Link
                      prefetch={false}
                      href={`/institute/fees/collect?studentId=${encodeURIComponent(detail.student.id)}`}
                      className="inline-flex h-8 w-full items-center justify-center gap-1.5 rounded-lg bg-emerald-600 font-semibold text-white hover:bg-emerald-700"
                    >
                      <IndianRupee className="h-3.5 w-3.5" />
                      Collect Fee
                    </Link>
                    <Link
                      prefetch={false}
                      href={`/institute/students/${encodeURIComponent(detail.student.id)}`}
                      className="border-border hover:bg-surface inline-flex h-8 w-full items-center justify-center gap-1.5 rounded-lg border font-medium"
                    >
                      <User className="h-3.5 w-3.5" />
                      Open Student Profile
                    </Link>
                  </>
                ) : (
                  <p className="text-muted">Select a student to enable quick actions.</p>
                )}
              </CardContent>
            </Card>

            <Card>
              <CardHeader className="pb-2">
                <CardTitle className="text-sm">
                  Payment Promises ({detail?.promises.length ?? 0})
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-2 text-xs">
                {!detail || detail.promises.length === 0 ? (
                  <p className="text-muted">No payment promises recorded.</p>
                ) : (
                  detail.promises.map((p) => (
                    <div
                      key={p.id}
                      className="border-border bg-surface/60 rounded-xl border p-2.5"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-bold tabular-nums">
                          {formatPaiseINR(p.promisedAmountPaise)}
                        </span>
                        <Badge variant={promiseBadgeVariant(p.status)}>
                          {PROMISE_STATUS_LABELS[p.status]}
                        </Badge>
                      </div>
                      <p className="text-muted mt-1">
                        Date: {p.promiseDate} · Paid:{" "}
                        {formatPaiseINR(p.fulfilledAmountPaise)}
                      </p>
                      {p.notes && <p className="mt-0.5 break-words">{p.notes}</p>}
                      {p.status !== "fulfilled" &&
                        p.status !== "cancelled" &&
                        p.status !== "rescheduled" && (
                          <div className="mt-2 flex flex-wrap gap-1">
                            <button
                              type="button"
                              onClick={() =>
                                openWhatsApp("promise", {
                                  fullName: detail.student.fullName,
                                  phone: detail.student.phone,
                                  remainingFeePaise: detail.fee.pendingPaise,
                                  activePromisedPaise: Math.max(
                                    0,
                                    p.promisedAmountPaise - p.fulfilledAmountPaise
                                  ),
                                  nextPromiseDate: p.promiseDate,
                                })
                              }
                              className="cursor-pointer rounded border border-emerald-500/40 bg-emerald-500/10 px-2 py-0.5 text-[10px] font-semibold text-emerald-700 dark:text-emerald-300"
                            >
                              Remind
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setPromiseAction({ mode: "reschedule", promise: p });
                                setPromiseDateInput(p.promiseDate);
                                setPromiseAmountInput(
                                  String(
                                    Math.round(
                                      (p.promisedAmountPaise - p.fulfilledAmountPaise) /
                                        100
                                    )
                                  )
                                );
                                setPromiseReasonInput("");
                              }}
                              className="border-border hover:bg-background cursor-pointer rounded border px-2 py-0.5 text-[10px] font-medium"
                            >
                              Reschedule
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setPromiseAction({ mode: "cancel", promise: p });
                                setPromiseReasonInput("");
                              }}
                              className="text-danger cursor-pointer rounded border border-red-300 px-2 py-0.5 text-[10px] font-medium dark:border-red-800"
                            >
                              Cancel
                            </button>
                          </div>
                        )}
                    </div>
                  ))
                )}
              </CardContent>
            </Card>
          </div>
        </div>
      )}

      {/* Add Follow-up Modal */}
      <AddFollowUpModal
        open={addModalOpen}
        onClose={() => setAddModalOpen(false)}
        onSaved={refreshAll}
        defaultCreatePromise={addModalDefaultPromise}
        staffOptions={overview?.filters.staff ?? []}
        presetStudent={
          addModalPreset && detail
            ? {
                studentId: detail.student.id,
                studentCode: detail.student.studentCode,
                fullName: detail.student.fullName,
                courseName: detail.student.courseName,
                batchName: detail.student.batchName,
                remainingFeePaise: detail.fee.pendingPaise,
                overdueFeePaise: detail.fee.overduePaise,
              }
            : null
        }
      />

      {/* WhatsApp Preview Modal */}
      <WhatsAppPreviewModal
        open={waState.open}
        onClose={() => setWaState((prev) => ({ ...prev, open: false }))}
        recipientLabel={waState.label}
        phone={waState.phone}
        initialMessage={waState.message}
      />

      {/* Reschedule / Cancel Promise Modal */}
      {promiseAction && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-xs"
          onClick={() => setPromiseAction(null)}
        >
          <form
            onSubmit={handlePromiseMutation}
            onClick={(e) => e.stopPropagation()}
            className="border-border bg-background w-full max-w-md space-y-3 rounded-2xl border p-5 shadow-2xl"
          >
            <h3 className="text-foreground text-base font-bold">
              {promiseAction.mode === "reschedule"
                ? "Reschedule Payment Promise"
                : "Cancel Payment Promise"}
            </h3>
            <p className="text-muted text-xs">
              Original commitment ({promiseAction.promise.promiseDate} ·{" "}
              {formatPaiseINR(promiseAction.promise.promisedAmountPaise)}) will be
              preserved in history.
            </p>
            {promiseAction.mode === "reschedule" && (
              <>
                <Input
                  label="New Promise Date"
                  type="date"
                  required
                  value={promiseDateInput}
                  onChange={(e) => setPromiseDateInput(e.target.value)}
                />
                <Input
                  label="Amount (₹)"
                  type="number"
                  min={1}
                  value={promiseAmountInput}
                  onChange={(e) => setPromiseAmountInput(e.target.value)}
                />
              </>
            )}
            <Input
              label="Reason (required)"
              required
              minLength={3}
              value={promiseReasonInput}
              onChange={(e) => setPromiseReasonInput(e.target.value)}
              placeholder="Enter brief reason..."
            />
            <div className="flex justify-end gap-2 pt-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setPromiseAction(null)}
              >
                Close
              </Button>
              <Button type="submit" size="sm" loading={actionBusy}>
                Confirm
              </Button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
