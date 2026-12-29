"use client";

import * as React from "react";
import {
  ChevronLeft,
  ChevronRight,
  Download,
  ExternalLink,
  Filter,
  RotateCcw,
  Search,
} from "lucide-react";
import { Badge, type BadgeVariant } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { Spinner } from "@/components/ui/spinner";
import {
  NIELIT_ADMIT_CARD_STATUSES,
  NIELIT_APPLICATION_STATUSES,
  NIELIT_CERTIFICATE_STATUSES,
  NIELIT_EXAM_MONTHS,
  NIELIT_RESULT_STATUSES,
  formatExamMonthYear,
} from "@/lib/nielit/constants";
import type {
  NielitApplicationStatus,
  NielitListResponse,
  NielitResultStatus,
  NielitTab,
} from "@/types/nielit";
import { NielitStudentDrawer } from "./nielit-student-drawer";

interface FilterState {
  tab: NielitTab;
  courseType: string;
  batchId: string;
  examMonth: string;
  examYear: string;
  formStatus: string;
  admitCardStatus: string;
  resultStatus: string;
  certificateStatus: string;
  admissionDateFrom: string;
  admissionDateTo: string;
  submissionDateFrom: string;
  submissionDateTo: string;
  search: string;
}

const DEFAULT_FILTERS: FilterState = {
  tab: "all",
  courseType: "all",
  batchId: "all",
  examMonth: "all",
  examYear: "",
  formStatus: "all",
  admitCardStatus: "all",
  resultStatus: "all",
  certificateStatus: "all",
  admissionDateFrom: "",
  admissionDateTo: "",
  submissionDateFrom: "",
  submissionDateTo: "",
  search: "",
};

const FORM_STATUS_VARIANT: Record<NielitApplicationStatus, BadgeVariant> = {
  "Not Filled": "default",
  "Documents Pending": "warning",
  "Form Ready": "outline",
  Submitted: "submitted",
  Accepted: "success",
  "Correction Required": "warning",
  Rejected: "danger",
};

const RESULT_STATUS_VARIANT: Record<NielitResultStatus, BadgeVariant> = {
  Pending: "pending",
  Passed: "success",
  Failed: "danger",
  Absent: "warning",
  Reappear: "warning",
};

function buildQueryParams(
  filters: FilterState,
  page: number,
  pageSize: number
): URLSearchParams {
  const params = new URLSearchParams();
  params.set("tab", filters.tab);
  params.set("page", String(page));
  params.set("pageSize", String(pageSize));
  if (filters.courseType && filters.courseType !== "all") {
    params.set("courseType", filters.courseType);
  }
  if (filters.batchId && filters.batchId !== "all") {
    params.set("batchId", filters.batchId);
  }
  if (filters.examMonth && filters.examMonth !== "all") {
    params.set("examMonth", filters.examMonth);
  }
  if (filters.examYear.trim()) params.set("examYear", filters.examYear.trim());
  if (filters.formStatus && filters.formStatus !== "all") {
    params.set("formStatus", filters.formStatus);
  }
  if (filters.admitCardStatus && filters.admitCardStatus !== "all") {
    params.set("admitCardStatus", filters.admitCardStatus);
  }
  if (filters.resultStatus && filters.resultStatus !== "all") {
    params.set("resultStatus", filters.resultStatus);
  }
  if (filters.certificateStatus && filters.certificateStatus !== "all") {
    params.set("certificateStatus", filters.certificateStatus);
  }
  if (filters.admissionDateFrom) {
    params.set("admissionDateFrom", filters.admissionDateFrom);
  }
  if (filters.admissionDateTo) {
    params.set("admissionDateTo", filters.admissionDateTo);
  }
  if (filters.submissionDateFrom) {
    params.set("submissionDateFrom", filters.submissionDateFrom);
  }
  if (filters.submissionDateTo) {
    params.set("submissionDateTo", filters.submissionDateTo);
  }
  if (filters.search.trim()) params.set("search", filters.search.trim());
  return params;
}

export function NielitStudentsClient({
  initialData,
  canWrite,
}: {
  initialData: NielitListResponse;
  canWrite: boolean;
}) {
  const [data, setData] = React.useState<NielitListResponse>(initialData);
  const [filters, setFilters] = React.useState<FilterState>(DEFAULT_FILTERS);
  const [searchInput, setSearchInput] = React.useState("");
  const [page, setPage] = React.useState(initialData.page);
  const [loading, setLoading] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [showFilters, setShowFilters] = React.useState(false);
  const [selectedStudentId, setSelectedStudentId] = React.useState<string | null>(null);

  const pageSize = 25;
  const didMountRef = React.useRef(false);

  // Debounce search input to avoid duplicate / noisy API calls.
  React.useEffect(() => {
    const timer = window.setTimeout(() => {
      setFilters((prev) =>
        prev.search === searchInput ? prev : { ...prev, search: searchInput }
      );
      setPage(1);
    }, 300);
    return () => window.clearTimeout(timer);
  }, [searchInput]);

  const fetchList = React.useCallback(
    async (nextFilters: FilterState, nextPage: number) => {
      setLoading(true);
      setError(null);
      try {
        const params = buildQueryParams(nextFilters, nextPage, pageSize);
        const res = await fetch(`/api/institute/nielit-students?${params.toString()}`);
        const json = (await res.json()) as {
          ok?: boolean;
          data?: NielitListResponse;
          error?: { message?: string };
        };
        if (!res.ok || !json.ok || !json.data) {
          throw new Error(json.error?.message ?? "Failed to load NIELIT students.");
        }
        setData(json.data);
      } catch (err: unknown) {
        setError(err instanceof Error ? err.message : "Failed to load NIELIT students.");
      } finally {
        setLoading(false);
      }
    },
    [pageSize]
  );

  // Skip initial mount fetch because SSR already provided initialData.
  React.useEffect(() => {
    if (!didMountRef.current) {
      didMountRef.current = true;
      return;
    }
    void fetchList(filters, page);
  }, [filters, page, fetchList]);

  function updateFilter<K extends keyof FilterState>(key: K, value: FilterState[K]) {
    setFilters((prev) => ({ ...prev, [key]: value }));
    setPage(1);
  }

  function handleResetFilters() {
    setSearchInput("");
    setFilters((prev) => ({ ...DEFAULT_FILTERS, tab: prev.tab }));
    setPage(1);
  }

  const exportUrl = React.useMemo(() => {
    const params = buildQueryParams(filters, 1, pageSize);
    return `/api/institute/nielit-students/export?${params.toString()}`;
  }, [filters, pageSize]);

  const summaryCards = [
    { label: "Total Students", value: data.kpis.totalStudents, tone: "text-foreground" },
    { label: "Form Pending", value: data.kpis.formPending, tone: "text-amber-600" },
    { label: "Form Submitted", value: data.kpis.formSubmitted, tone: "text-blue-600" },
    {
      label: "Admit Card Pending",
      value: data.kpis.admitCardPending,
      tone: "text-orange-600",
    },
    { label: "Result Awaited", value: data.kpis.resultAwaited, tone: "text-purple-600" },
    { label: "Passed", value: data.kpis.passed, tone: "text-emerald-600" },
  ];

  const startIndex = data.total === 0 ? 0 : (data.page - 1) * data.pageSize + 1;
  const endIndex = Math.min(data.page * data.pageSize, data.total);

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-foreground text-xl font-bold tracking-tight sm:text-2xl">
            NIELIT Students
          </h1>
          <p className="text-muted-foreground mt-0.5 text-sm">
            Automatically synced CCC and O Level students with exam application tracking.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => setShowFilters((v) => !v)}
          >
            <Filter className="size-4" />
            {showFilters ? "Hide Filters" : "Filters"}
          </Button>
          <Button type="button" variant="outline" size="sm" onClick={handleResetFilters}>
            <RotateCcw className="size-4" />
            Reset Filters
          </Button>
          <a
            href={exportUrl}
            className="border-border bg-primary text-primary-foreground hover:bg-primary/90 inline-flex h-9 items-center gap-2 rounded-lg px-3 text-xs font-semibold transition"
          >
            <Download className="size-4" />
            Export Excel
          </a>
        </div>
      </div>

      {/* Tabs */}
      <div
        role="tablist"
        aria-label="NIELIT Course Tabs"
        className="border-border flex flex-wrap gap-1 border-b"
      >
        {(
          [
            { id: "all", label: "All Students" },
            { id: "ccc", label: "CCC" },
            { id: "o_level", label: "O Level" },
          ] as const
        ).map((tab) => {
          const active = filters.tab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => {
                setFilters((prev) => ({
                  ...prev,
                  tab: tab.id,
                  courseType: "all",
                }));
                setPage(1);
              }}
              className={`border-b-2 px-4 py-2 text-sm font-medium transition ${
                active
                  ? "border-primary text-primary"
                  : "text-muted-foreground hover:text-foreground border-transparent"
              }`}
            >
              {tab.label}
            </button>
          );
        })}
      </div>

      {/* Summary Cards */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
        {summaryCards.map((card) => (
          <div
            key={card.label}
            className="border-border bg-card rounded-xl border px-3.5 py-3 shadow-sm"
          >
            <p className="text-muted-foreground text-[11px] font-medium">{card.label}</p>
            <p className={`mt-1 text-xl font-bold tabular-nums ${card.tone}`}>
              {card.value}
            </p>
          </div>
        ))}
      </div>

      {/* Search & Filters */}
      <div className="border-border bg-card space-y-3 rounded-xl border p-3.5 shadow-sm">
        <div className="relative">
          <Search className="text-muted-foreground pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2" />
          <Input
            value={searchInput}
            onChange={(e) => setSearchInput(e.target.value)}
            placeholder="Search by student name, student ID, mobile, application no., registration no., or roll no."
            className="pl-9"
          />
        </div>

        {showFilters ? (
          <div className="border-border grid grid-cols-1 gap-3 border-t pt-3 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-5">
            <div>
              <label className="text-muted-foreground mb-1 block text-[11px] font-medium">
                Course
              </label>
              <Select
                value={filters.courseType}
                onChange={(e) => updateFilter("courseType", e.target.value)}
                options={[
                  { value: "all", label: "All Courses" },
                  { value: "CCC", label: "CCC" },
                  { value: "O Level", label: "O Level" },
                ]}
              />
            </div>

            <div>
              <label className="text-muted-foreground mb-1 block text-[11px] font-medium">
                Batch
              </label>
              <Select
                value={filters.batchId}
                onChange={(e) => updateFilter("batchId", e.target.value)}
                options={[
                  { value: "all", label: "All Batches" },
                  ...data.filterOptions.batches.map((b) => ({
                    value: b.id,
                    label: b.name,
                  })),
                ]}
              />
            </div>

            <div>
              <label className="text-muted-foreground mb-1 block text-[11px] font-medium">
                Exam Month
              </label>
              <Select
                value={filters.examMonth}
                onChange={(e) => updateFilter("examMonth", e.target.value)}
                options={[
                  { value: "all", label: "All Months" },
                  ...NIELIT_EXAM_MONTHS.map((m) => ({ value: m, label: m })),
                ]}
              />
            </div>

            <div>
              <label className="text-muted-foreground mb-1 block text-[11px] font-medium">
                Exam Year
              </label>
              <Input
                type="number"
                min={2000}
                max={2100}
                value={filters.examYear}
                onChange={(e) => updateFilter("examYear", e.target.value)}
                placeholder="Any year"
              />
            </div>

            <div>
              <label className="text-muted-foreground mb-1 block text-[11px] font-medium">
                Form Status
              </label>
              <Select
                value={filters.formStatus}
                onChange={(e) => updateFilter("formStatus", e.target.value)}
                options={[
                  { value: "all", label: "All Statuses" },
                  ...NIELIT_APPLICATION_STATUSES.map((s) => ({ value: s, label: s })),
                ]}
              />
            </div>

            <div>
              <label className="text-muted-foreground mb-1 block text-[11px] font-medium">
                Admit Card Status
              </label>
              <Select
                value={filters.admitCardStatus}
                onChange={(e) => updateFilter("admitCardStatus", e.target.value)}
                options={[
                  { value: "all", label: "All Statuses" },
                  ...NIELIT_ADMIT_CARD_STATUSES.map((s) => ({ value: s, label: s })),
                ]}
              />
            </div>

            <div>
              <label className="text-muted-foreground mb-1 block text-[11px] font-medium">
                Result Status
              </label>
              <Select
                value={filters.resultStatus}
                onChange={(e) => updateFilter("resultStatus", e.target.value)}
                options={[
                  { value: "all", label: "All Statuses" },
                  ...NIELIT_RESULT_STATUSES.map((s) => ({ value: s, label: s })),
                ]}
              />
            </div>

            <div>
              <label className="text-muted-foreground mb-1 block text-[11px] font-medium">
                Certificate Status
              </label>
              <Select
                value={filters.certificateStatus}
                onChange={(e) => updateFilter("certificateStatus", e.target.value)}
                options={[
                  { value: "all", label: "All Statuses" },
                  ...NIELIT_CERTIFICATE_STATUSES.map((s) => ({ value: s, label: s })),
                ]}
              />
            </div>

            <div>
              <label className="text-muted-foreground mb-1 block text-[11px] font-medium">
                Admission Date From
              </label>
              <Input
                type="date"
                value={filters.admissionDateFrom}
                onChange={(e) => updateFilter("admissionDateFrom", e.target.value)}
              />
            </div>

            <div>
              <label className="text-muted-foreground mb-1 block text-[11px] font-medium">
                Admission Date To
              </label>
              <Input
                type="date"
                value={filters.admissionDateTo}
                onChange={(e) => updateFilter("admissionDateTo", e.target.value)}
              />
            </div>

            <div>
              <label className="text-muted-foreground mb-1 block text-[11px] font-medium">
                Submission Date From
              </label>
              <Input
                type="date"
                value={filters.submissionDateFrom}
                onChange={(e) => updateFilter("submissionDateFrom", e.target.value)}
              />
            </div>

            <div>
              <label className="text-muted-foreground mb-1 block text-[11px] font-medium">
                Submission Date To
              </label>
              <Input
                type="date"
                value={filters.submissionDateTo}
                onChange={(e) => updateFilter("submissionDateTo", e.target.value)}
              />
            </div>
          </div>
        ) : null}
      </div>

      {error ? (
        <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-2.5 text-xs text-red-700 dark:border-red-900/50 dark:bg-red-950/40 dark:text-red-300">
          {error}
        </div>
      ) : null}

      {/* Table */}
      <div className="border-border bg-card overflow-hidden rounded-xl border shadow-sm">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[1050px] text-left text-xs">
            <thead className="border-border bg-surface text-muted-foreground border-b uppercase">
              <tr>
                <th className="px-3.5 py-3 font-semibold">Student Name</th>
                <th className="px-3 py-3 font-semibold">Student ID</th>
                <th className="px-3 py-3 font-semibold">Course</th>
                <th className="px-3 py-3 font-semibold">Date of Birth</th>
                <th className="px-3 py-3 font-semibold">Mobile Number</th>
                <th className="px-3 py-3 font-semibold">Exam Month & Year</th>
                <th className="px-3 py-3 font-semibold">Registration No.</th>
                <th className="px-3 py-3 font-semibold">Application No.</th>
                <th className="px-3 py-3 font-semibold">Form Status</th>
                <th className="px-3 py-3 font-semibold">Result Status</th>
                <th className="px-3 py-3 text-right font-semibold">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-border divide-y">
              {loading ? (
                <tr>
                  <td colSpan={11} className="py-12 text-center">
                    <div className="inline-flex items-center gap-2 text-sm">
                      <Spinner size="sm" />
                      <span>Loading students…</span>
                    </div>
                  </td>
                </tr>
              ) : data.items.length === 0 ? (
                <tr>
                  <td colSpan={11} className="p-6">
                    <EmptyState
                      title="No NIELIT students found"
                      description="Admitted CCC and O Level students will appear here automatically. Try adjusting your search or filters."
                    />
                  </td>
                </tr>
              ) : (
                data.items.map((row) => (
                  <tr
                    key={row.studentId}
                    onClick={() => setSelectedStudentId(row.studentId)}
                    className="hover:bg-surface/70 cursor-pointer transition"
                  >
                    <td className="px-3.5 py-3 font-medium">
                      <div className="text-foreground">{row.fullName}</div>
                      {row.applicationCount > 1 ? (
                        <div className="text-muted-foreground text-[10px]">
                          {row.applicationCount} applications
                        </div>
                      ) : null}
                    </td>
                    <td className="text-muted-foreground px-3 py-3 font-mono">
                      {row.studentCode}
                    </td>
                    <td className="px-3 py-3">
                      <Badge variant="outline">{row.courseType}</Badge>
                    </td>
                    <td className="text-muted-foreground px-3 py-3">{row.dob || "—"}</td>
                    <td className="text-muted-foreground px-3 py-3">
                      {row.phone || "—"}
                    </td>
                    <td className="px-3 py-3">
                      {formatExamMonthYear(row.examMonth, row.examYear)}
                    </td>
                    <td className="text-muted-foreground px-3 py-3 font-mono">
                      {row.registrationNumber || "—"}
                    </td>
                    <td className="text-muted-foreground px-3 py-3 font-mono">
                      {row.applicationNumber || "—"}
                    </td>
                    <td className="px-3 py-3">
                      <Badge variant={FORM_STATUS_VARIANT[row.formStatus]}>
                        {row.formStatus}
                      </Badge>
                    </td>
                    <td className="px-3 py-3">
                      <Badge variant={RESULT_STATUS_VARIANT[row.resultStatus]}>
                        {row.resultStatus}
                      </Badge>
                    </td>
                    <td
                      className="px-3 py-3 text-right"
                      onClick={(e) => e.stopPropagation()}
                    >
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={() => setSelectedStudentId(row.studentId)}
                      >
                        <ExternalLink className="size-3.5" />
                        Details
                      </Button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        {/* Pagination */}
        <div className="border-border flex flex-wrap items-center justify-between gap-2 border-t px-4 py-3 text-xs">
          <span className="text-muted-foreground">
            Showing {startIndex}–{endIndex} of {data.total} students
          </span>
          <div className="flex items-center gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={data.page <= 1 || loading}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
            >
              <ChevronLeft className="size-4" />
              Previous
            </Button>
            <span className="text-muted-foreground px-1">
              Page {data.page} of {data.totalPages}
            </span>
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={data.page >= data.totalPages || loading}
              onClick={() => setPage((p) => Math.min(data.totalPages, p + 1))}
            >
              Next
              <ChevronRight className="size-4" />
            </Button>
          </div>
        </div>
      </div>

      {/* Right-Side Drawer */}
      <NielitStudentDrawer
        key={selectedStudentId ?? "closed"}
        studentId={selectedStudentId}
        canWrite={canWrite}
        onClose={() => setSelectedStudentId(null)}
        onDataChanged={() => void fetchList(filters, page)}
      />
    </div>
  );
}
