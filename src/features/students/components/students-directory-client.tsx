"use client";

import * as React from "react";
import Link from "next/link";
import {
  Award,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  Download,
  FileSpreadsheet,
  IndianRupee,
  MoreVertical,
  Phone,
  Plus,
  Users,
  X,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button, buttonVariants } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { SearchWithCategory } from "@/components/ui/search-with-category";
import type { StudentRecord } from "@/types/domain";

export interface StudentFeeSummaryItem {
  totalFeePaise: number;
  paidPaise: number;
  pendingPaise: number;
  overduePaise?: number;
}

export interface StudentDirectoryKpis {
  totalStudentsCount: number;
  activeStudentsCount: number;
  inactiveStudentsCount: number;
  pendingFeesStudentsCount: number;
  totalPendingPaise: number;
  totalRevenuePaise: number;
}

type EnrichedStudent = StudentRecord & {
  marksheetId?: string | null;
  certificateId?: string | null;
};

function StudentAvatar({
  student,
  size = "sm",
}: {
  student: StudentRecord;
  size?: "sm" | "md" | "lg";
}) {
  const photo = student.photoDataUrl || student.photoUrl || null;
  const initials = student.fullName
    .split(" ")
    .map((p) => p[0] ?? "")
    .join("")
    .slice(0, 2)
    .toUpperCase();

  const sizeCls =
    size === "lg"
      ? "h-20 w-20 text-lg rounded-xl"
      : size === "md"
        ? "h-12 w-12 text-sm rounded-full"
        : "h-9 w-9 text-xs rounded-full";

  if (photo) {
    return (
      /* eslint-disable-next-line @next/next/no-img-element */
      <img
        src={photo}
        alt={student.fullName}
        className={`${sizeCls} shrink-0 border border-slate-200 object-cover`}
      />
    );
  }
  return (
    <div
      className={`${sizeCls} bg-primary/10 text-primary flex shrink-0 items-center justify-center font-bold`}
    >
      {initials || "ST"}
    </div>
  );
}

export function StudentsDirectoryClient({
  initialItems,
  initialTotal,
  initialTotalPages,
  initialSearch = "",
  kpis,
  feeByStudentId = {},
}: {
  initialItems: EnrichedStudent[];
  initialTotal: number;
  initialTotalPages: number;
  initialSearch?: string;
  kpis?: StudentDirectoryKpis | undefined;
  feeByStudentId?: Record<string, StudentFeeSummaryItem> | undefined;
}) {
  const [items, setItems] = React.useState<EnrichedStudent[]>(initialItems);
  const [total, setTotal] = React.useState(initialTotal);
  const [totalPages, setTotalPages] = React.useState(initialTotalPages);
  const [page, setPage] = React.useState(1);
  const [search, setSearch] = React.useState(initialSearch);
  const [status, setStatus] = React.useState<"all" | "active" | "disabled">("all");
  const [courseFilter, setCourseFilter] = React.useState("all");
  const [sortBy, setSortBy] = React.useState<"latest" | "name" | "pending_fee">("latest");
  const [loading, setLoading] = React.useState(false);

  const [selectedStudent, setSelectedStudent] = React.useState<EnrichedStudent | null>(
    initialItems[0] ?? null
  );
  const [previewTab, setPreviewTab] = React.useState<"details" | "fees" | "docs">(
    "details"
  );
  const [openMenu, setOpenMenu] = React.useState<{
    student: EnrichedStudent;
    top: number;
    left: number;
  } | null>(null);

  React.useEffect(() => {
    if (!openMenu) return;
    const close = () => setOpenMenu(null);
    window.addEventListener("click", close);
    window.addEventListener("scroll", close, true);
    return () => {
      window.removeEventListener("click", close);
      window.removeEventListener("scroll", close, true);
    };
  }, [openMenu]);

  const fetchStudents = React.useCallback(
    async (
      nextPage: number,
      nextSearch: string,
      nextStatus: "all" | "active" | "disabled"
    ) => {
      setLoading(true);
      try {
        const params = new URLSearchParams({
          page: String(nextPage),
          status: nextStatus,
          directory: "academic",
        });
        if (nextSearch.trim()) params.set("search", nextSearch.trim());
        const res = await fetch(`/api/institute/students?${params.toString()}`);
        const json = (await res.json()) as {
          ok: boolean;
          data?: {
            items: EnrichedStudent[];
            total: number;
            page: number;
            totalPages: number;
          };
        };
        if (res.ok && json.ok && json.data) {
          setItems(json.data.items);
          setTotal(json.data.total);
          setPage(json.data.page);
          setTotalPages(json.data.totalPages);
          if (json.data.items.length > 0) {
            setSelectedStudent((prev) =>
              prev && json.data!.items.some((i) => i.id === prev.id)
                ? prev
                : json.data!.items[0]!
            );
          } else {
            setSelectedStudent(null);
          }
        }
      } finally {
        setLoading(false);
      }
    },
    []
  );

  // Realtime debounced search
  const hasMountedRef = React.useRef(false);
  React.useEffect(() => {
    if (!hasMountedRef.current) {
      hasMountedRef.current = true;
      return;
    }
    const timer = setTimeout(() => {
      void fetchStudents(1, search, status);
    }, 250);
    return () => clearTimeout(timer);
  }, [search, status, fetchStudents]);

  const courseCategories = React.useMemo(() => {
    const unique = Array.from(
      new Set(items.map((s) => s.courseName.trim()).filter(Boolean))
    ).sort((a, b) => a.localeCompare(b));
    return [
      { label: "All Courses", value: "all" },
      ...unique.map((c) => ({ label: c, value: c })),
    ];
  }, [items]);

  const sortedItems = React.useMemo(() => {
    const copy =
      courseFilter === "all"
        ? [...items]
        : items.filter((s) => s.courseName.trim() === courseFilter);
    if (sortBy === "name") {
      copy.sort((a, b) => a.fullName.localeCompare(b.fullName));
    } else if (sortBy === "pending_fee") {
      copy.sort((a, b) => {
        const pa = feeByStudentId[a.id]?.pendingPaise ?? 0;
        const pb = feeByStudentId[b.id]?.pendingPaise ?? 0;
        return pb - pa;
      });
    }
    return copy;
  }, [items, courseFilter, sortBy, feeByStudentId]);

  const exportCsv = () => {
    const header = [
      "Student ID",
      "Full Name",
      "Email",
      "Phone",
      "Course",
      "Batch",
      "Status",
      "Fee Pending (INR)",
      "Admission Date",
    ];
    const rows = sortedItems.map((s) => {
      const fee = feeByStudentId[s.id];
      return [
        s.studentCode,
        s.fullName,
        s.email,
        s.phone,
        s.courseName,
        s.batchName,
        s.status,
        fee ? (fee.pendingPaise / 100).toFixed(2) : "0.00",
        s.admissionDate ?? s.createdAt.slice(0, 10),
      ];
    });
    const csv = [header, ...rows]
      .map((r) => r.map((c) => `"${String(c).replace(/"/g, '""')}"`).join(","))
      .join("\n");
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `students-page-${page}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const totalCount = kpis?.totalStudentsCount ?? total;
  const activeCount = kpis?.activeStudentsCount ?? 0;
  const inactiveCount = kpis?.inactiveStudentsCount ?? 0;
  const pendingCount = kpis?.pendingFeesStudentsCount ?? 0;
  const totalRevenueRupees = ((kpis?.totalRevenuePaise ?? 0) / 100).toLocaleString(
    "en-IN"
  );
  const totalPendingRupees = ((kpis?.totalPendingPaise ?? 0) / 100).toLocaleString(
    "en-IN"
  );

  const selectedFee = selectedStudent ? feeByStudentId[selectedStudent.id] : undefined;

  return (
    <div className="space-y-5">
      {/* Page Header */}
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
        <div className="flex items-center gap-3">
          <div className="bg-primary/10 text-primary flex h-11 w-11 items-center justify-center rounded-xl">
            <Users className="h-6 w-6" aria-hidden="true" />
          </div>
          <div>
            <h2 className="text-foreground text-xl font-bold tracking-tight sm:text-2xl">
              Students
            </h2>
            <p className="text-muted text-xs sm:text-sm">
              Manage your institute students, fee status, documents, and details
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <Link
            prefetch={false}
            href="/institute/students/new"
            className={buttonVariants({ variant: "primary", size: "sm" })}
          >
            <Plus className="h-4 w-4" aria-hidden="true" />
            Add Student
          </Link>
          <Button
            variant="outline"
            size="sm"
            leftIcon={<Download className="h-4 w-4" aria-hidden="true" />}
            onClick={exportCsv}
            disabled={items.length === 0}
          >
            Export CSV
          </Button>
        </div>
      </div>

      {/* 4 KPI Cards */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <div className="border-border bg-background flex items-center gap-3.5 rounded-2xl border p-4 shadow-xs">
          <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-blue-100 text-blue-600 dark:bg-blue-950/60 dark:text-blue-400">
            <Users className="h-5 w-5" aria-hidden="true" />
          </div>
          <div className="min-w-0">
            <p className="text-muted text-xs font-medium">Total Students</p>
            <p className="text-foreground text-xl font-bold tabular-nums sm:text-2xl">
              {totalCount.toLocaleString("en-IN")}
            </p>
          </div>
        </div>

        <div className="border-border bg-background flex items-center gap-3.5 rounded-2xl border p-4 shadow-xs">
          <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-emerald-100 text-emerald-600 dark:bg-emerald-950/60 dark:text-emerald-400">
            <CheckCircle2 className="h-5 w-5" aria-hidden="true" />
          </div>
          <div className="min-w-0">
            <p className="text-muted text-xs font-medium">Active Students</p>
            <p className="text-foreground text-xl font-bold tabular-nums sm:text-2xl">
              {activeCount.toLocaleString("en-IN")}
            </p>
          </div>
        </div>

        <div className="border-border bg-background flex items-center gap-3.5 rounded-2xl border p-4 shadow-xs">
          <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-amber-100 text-amber-600 dark:bg-amber-950/60 dark:text-amber-400">
            <Clock className="h-5 w-5" aria-hidden="true" />
          </div>
          <div className="min-w-0">
            <p className="text-muted text-xs font-medium">Pending Fees</p>
            <p className="text-foreground text-xl font-bold tabular-nums sm:text-2xl">
              {pendingCount.toLocaleString("en-IN")}
            </p>
            <p className="text-muted truncate text-[11px]">₹{totalPendingRupees} due</p>
          </div>
        </div>

        <div className="border-border bg-background flex items-center gap-3.5 rounded-2xl border p-4 shadow-xs">
          <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-violet-100 text-violet-600 dark:bg-violet-950/60 dark:text-violet-400">
            <IndianRupee className="h-5 w-5" aria-hidden="true" />
          </div>
          <div className="min-w-0">
            <p className="text-muted text-xs font-medium">Total Revenue</p>
            <p className="text-foreground text-xl font-bold tabular-nums sm:text-2xl">
              ₹{totalRevenueRupees}
            </p>
          </div>
        </div>
      </div>

      {/* Main Split Area: Directory Table + Quick Preview */}
      <div className="flex flex-col gap-5 lg:flex-row lg:items-start">
        {/* Left: Filter Bar + Table */}
        <div className="border-border bg-background min-w-0 flex-1 rounded-2xl border p-4 shadow-xs">
          {/* Tabs + Search + Sort */}
          <div className="flex flex-col gap-3 pb-4 lg:flex-row lg:items-center lg:justify-between">
            <div className="bg-surface inline-flex flex-wrap gap-1 rounded-xl p-1">
              <button
                type="button"
                onClick={() => {
                  setStatus("all");
                  void fetchStudents(1, search, "all");
                }}
                className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                  status === "all"
                    ? "bg-primary text-white shadow-xs"
                    : "text-muted hover:text-foreground"
                }`}
              >
                All Students ({totalCount})
              </button>
              <button
                type="button"
                onClick={() => {
                  setStatus("active");
                  void fetchStudents(1, search, "active");
                }}
                className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                  status === "active"
                    ? "bg-primary text-white shadow-xs"
                    : "text-muted hover:text-foreground"
                }`}
              >
                Active ({activeCount})
              </button>
              <button
                type="button"
                onClick={() => {
                  setStatus("disabled");
                  void fetchStudents(1, search, "disabled");
                }}
                className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                  status === "disabled"
                    ? "bg-primary text-white shadow-xs"
                    : "text-muted hover:text-foreground"
                }`}
              >
                Inactive ({inactiveCount})
              </button>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <div className="min-w-[260px] flex-1 sm:w-72 sm:flex-initial">
                <SearchWithCategory
                  value={search}
                  onChange={setSearch}
                  category={courseFilter}
                  onCategoryChange={setCourseFilter}
                  categories={courseCategories}
                  placeholder="Search by name, mobile, ID..."
                  loading={loading}
                  onSubmit={() => void fetchStudents(1, search, status)}
                />
              </div>
              <select
                aria-label="Sort students"
                value={sortBy}
                onChange={(e) =>
                  setSortBy(e.target.value as "latest" | "name" | "pending_fee")
                }
                className="border-border bg-surface text-foreground h-9 rounded-xl border px-3 text-xs font-medium"
              >
                <option value="latest">Sort by: Latest</option>
                <option value="name">Sort by: Name (A-Z)</option>
                <option value="pending_fee">Sort by: Pending Fee</option>
              </select>
              <Button
                variant="outline"
                size="sm"
                loading={loading}
                onClick={() => fetchStudents(1, search, status)}
              >
                Apply
              </Button>
            </div>
          </div>

          {sortedItems.length === 0 ? (
            <EmptyState
              title="No students found"
              description="Try adjusting your filters or admit a new student."
              action={
                <Link
                  prefetch={false}
                  href="/institute/students/new"
                  className={buttonVariants({ variant: "primary", size: "sm" })}
                >
                  <Plus className="h-4 w-4" aria-hidden="true" />
                  Admit Student
                </Link>
              }
            />
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full border-collapse text-left text-sm">
                <thead>
                  <tr className="border-border bg-surface/60 text-muted border-y text-xs font-semibold">
                    <th className="px-2.5 py-3">#</th>
                    <th className="px-2.5 py-3">Student Details</th>
                    <th className="px-2.5 py-3">Course &amp; Batch</th>
                    <th className="px-2.5 py-3">Status</th>
                    <th className="px-2.5 py-3">Fee Status</th>
                    <th className="px-2.5 py-3 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-border/70 divide-y">
                  {sortedItems.map((stu, idx) => {
                    const rowNum = (page - 1) * 15 + idx + 1;
                    const fee = feeByStudentId[stu.id];
                    const isPaid = fee ? fee.pendingPaise === 0 : null;
                    const isSelected = selectedStudent?.id === stu.id;

                    return (
                      <tr
                        key={stu.id}
                        onClick={() => setSelectedStudent(stu)}
                        className={`cursor-pointer transition-colors ${
                          isSelected
                            ? "bg-blue-50/70 dark:bg-blue-950/20"
                            : "hover:bg-surface/40"
                        }`}
                      >
                        <td className="text-muted px-3 py-3 text-xs font-medium">
                          {rowNum}
                        </td>
                        <td className="px-3 py-3">
                          <div className="flex items-center gap-2.5">
                            <StudentAvatar student={stu} size="sm" />
                            <div className="min-w-0">
                              <p className="text-foreground truncate font-semibold">
                                {stu.fullName}
                              </p>
                              <p className="text-muted flex items-center gap-1 text-xs">
                                <Phone className="h-3 w-3" aria-hidden="true" />
                                {stu.phone} &bull;{" "}
                                <span className="font-mono">{stu.studentCode}</span>
                              </p>
                            </div>
                          </div>
                        </td>
                        <td className="px-3 py-3">
                          <p className="text-foreground font-medium">{stu.courseName}</p>
                          <p className="text-muted text-xs">Batch: {stu.batchName}</p>
                        </td>
                        <td className="px-3 py-3">
                          <Badge variant={stu.status === "active" ? "success" : "danger"}>
                            {stu.status === "active" ? "Active" : "Inactive"}
                          </Badge>
                        </td>
                        <td className="px-2.5 py-3">
                          {isPaid === null ? (
                            <Badge variant="outline">No Plan</Badge>
                          ) : isPaid ? (
                            <Badge variant="success">Paid</Badge>
                          ) : (fee?.overduePaise ?? 0) > 0 ? (
                            <div className="space-y-0.5">
                              <Badge variant="danger">Overdue</Badge>
                              <p className="text-danger text-[10px] font-semibold">
                                ₹{((fee?.overduePaise ?? 0) / 100).toFixed(0)} overdue
                                {fee && fee.pendingPaise > (fee.overduePaise ?? 0)
                                  ? ` / ₹${(fee.pendingPaise / 100).toFixed(0)} total`
                                  : ""}
                              </p>
                            </div>
                          ) : (
                            <div className="space-y-0.5">
                              <Badge variant="warning">Due</Badge>
                              <p className="text-muted text-[10px] font-medium">
                                ₹{((fee?.pendingPaise ?? 0) / 100).toFixed(0)} due
                              </p>
                            </div>
                          )}
                        </td>
                        <td
                          className="px-3 py-3 text-right"
                          onClick={(e) => e.stopPropagation()}
                        >
                          <div className="relative inline-flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => setSelectedStudent(stu)}
                              className="border-border bg-surface text-foreground hover:bg-background inline-flex h-8 items-center rounded-lg border px-2.5 text-xs font-medium"
                            >
                              View
                            </button>

                            {stu.marksheetId ? (
                              <a
                                href={`/api/institute/marksheets/${stu.marksheetId}/pdf`}
                                download
                                className="bg-primary text-primary-foreground inline-flex h-8 items-center justify-center rounded-lg px-2.5 text-xs font-medium transition hover:opacity-90"
                              >
                                Marksheet
                              </a>
                            ) : (
                              <Link
                                prefetch={false}
                                href={`/institute/marksheets?studentId=${encodeURIComponent(stu.id)}`}
                                className="inline-flex h-8 items-center justify-center rounded-lg bg-slate-200 px-2.5 text-xs font-medium text-slate-700 transition hover:bg-slate-300"
                              >
                                Marksheet
                              </Link>
                            )}

                            {stu.certificateId ? (
                              <a
                                href={`/api/institute/certificates/${stu.certificateId}/pdf`}
                                download
                                className="bg-primary text-primary-foreground inline-flex h-8 items-center justify-center rounded-lg px-2.5 text-xs font-medium transition hover:opacity-90"
                              >
                                Certificate
                              </a>
                            ) : (
                              <Link
                                prefetch={false}
                                href={`/institute/certificates?studentId=${encodeURIComponent(stu.id)}`}
                                className="inline-flex h-8 items-center justify-center rounded-lg bg-slate-200 px-2.5 text-xs font-medium text-slate-700 transition hover:bg-slate-300"
                              >
                                Certificate
                              </Link>
                            )}

                            <button
                              type="button"
                              aria-label="More actions"
                              onClick={(e) => {
                                e.stopPropagation();
                                const rect = e.currentTarget.getBoundingClientRect();
                                setOpenMenu((prev) =>
                                  prev?.student.id === stu.id
                                    ? null
                                    : {
                                        student: stu,
                                        top: rect.bottom + 6,
                                        left: Math.max(12, rect.right - 176),
                                      }
                                );
                              }}
                              className="text-muted hover:text-foreground inline-flex h-8 w-7 items-center justify-center rounded-lg"
                            >
                              <MoreVertical className="h-4 w-4" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}

          {/* Pagination */}
          <div className="border-border text-muted mt-4 flex flex-wrap items-center justify-between gap-2 border-t pt-3 text-xs">
            <span>
              Showing {sortedItems.length === 0 ? 0 : (page - 1) * 15 + 1} –{" "}
              {(page - 1) * 15 + sortedItems.length} of {total} students
            </span>
            <div className="flex items-center gap-1.5">
              <Button
                variant="outline"
                size="sm"
                disabled={page <= 1 || loading}
                onClick={() => fetchStudents(page - 1, search, status)}
                leftIcon={<ChevronLeft className="h-3.5 w-3.5" />}
              >
                Prev
              </Button>
              <span className="bg-primary rounded-lg px-2.5 py-1 font-semibold text-white">
                {page}
              </span>
              <span className="px-1">/ {totalPages}</span>
              <Button
                variant="outline"
                size="sm"
                disabled={page >= totalPages || loading}
                onClick={() => fetchStudents(page + 1, search, status)}
                rightIcon={<ChevronRight className="h-3.5 w-3.5" />}
              >
                Next
              </Button>
            </div>
          </div>
        </div>

        {/* Right: Student Quick Preview Card */}
        {selectedStudent && (
          <aside className="border-border bg-background w-full shrink-0 overflow-hidden rounded-2xl border shadow-sm lg:sticky lg:top-4 lg:w-[320px] xl:w-[350px]">
            {/* Blue Header */}
            <div className="bg-blue-600 bg-linear-to-r from-blue-600 to-blue-500 p-4 text-white">
              <div className="flex items-start justify-between gap-2">
                <div className="flex items-center gap-3">
                  <StudentAvatar student={selectedStudent} size="md" />
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <h3 className="truncate text-base font-bold">
                        {selectedStudent.fullName}
                      </h3>
                      <span
                        className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                          selectedStudent.status === "active"
                            ? "bg-emerald-400/20 text-emerald-100"
                            : "bg-red-400/20 text-red-100"
                        }`}
                      >
                        {selectedStudent.status === "active" ? "Active" : "Inactive"}
                      </span>
                    </div>
                    <p className="mt-0.5 text-xs text-blue-100">
                      {selectedStudent.phone} &bull; {selectedStudent.studentCode}
                    </p>
                    <p className="truncate text-xs text-blue-100">
                      {selectedStudent.courseName} - {selectedStudent.batchName}
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setSelectedStudent(null)}
                  className="rounded-lg p-1 text-blue-100 hover:bg-white/15"
                  aria-label="Close student preview"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            </div>

            {/* Tabs */}
            <div className="border-border grid grid-cols-3 border-b text-xs font-semibold">
              <button
                type="button"
                onClick={() => setPreviewTab("details")}
                className={`py-2.5 transition ${
                  previewTab === "details"
                    ? "border-primary text-primary border-b-2"
                    : "text-muted hover:text-foreground"
                }`}
              >
                Student Details
              </button>
              <button
                type="button"
                onClick={() => setPreviewTab("fees")}
                className={`py-2.5 transition ${
                  previewTab === "fees"
                    ? "border-primary text-primary border-b-2"
                    : "text-muted hover:text-foreground"
                }`}
              >
                Fee Details
              </button>
              <button
                type="button"
                onClick={() => setPreviewTab("docs")}
                className={`py-2.5 transition ${
                  previewTab === "docs"
                    ? "border-primary text-primary border-b-2"
                    : "text-muted hover:text-foreground"
                }`}
              >
                Documents
              </button>
            </div>

            <div className="space-y-4 p-4 text-xs">
              {previewTab === "details" && (
                <div className="flex gap-3">
                  <StudentAvatar student={selectedStudent} size="lg" />
                  <div className="min-w-0 flex-1 space-y-1.5">
                    <div className="flex justify-between gap-2">
                      <span className="text-muted">Full Name</span>
                      <span className="truncate font-semibold">
                        {selectedStudent.fullName}
                      </span>
                    </div>
                    <div className="flex justify-between gap-2">
                      <span className="text-muted">Phone</span>
                      <span className="font-mono">{selectedStudent.phone}</span>
                    </div>
                    <div className="flex justify-between gap-2">
                      <span className="text-muted">Email</span>
                      <span className="truncate">{selectedStudent.email}</span>
                    </div>
                    <div className="flex justify-between gap-2">
                      <span className="text-muted">Course</span>
                      <span className="truncate font-medium">
                        {selectedStudent.courseName}
                      </span>
                    </div>
                    <div className="flex justify-between gap-2">
                      <span className="text-muted">Batch</span>
                      <span className="truncate">{selectedStudent.batchName}</span>
                    </div>
                    <div className="flex justify-between gap-2">
                      <span className="text-muted">Admission</span>
                      <span className="font-mono">
                        {selectedStudent.admissionDate ??
                          selectedStudent.createdAt.slice(0, 10)}
                      </span>
                    </div>
                  </div>
                </div>
              )}

              {(previewTab === "details" || previewTab === "fees") && (
                <div className="border-border bg-surface/60 space-y-2 rounded-xl border p-3">
                  <div className="flex items-center justify-between">
                    <span className="text-primary flex items-center gap-1 font-semibold">
                      <IndianRupee className="h-3.5 w-3.5" aria-hidden="true" />
                      Fee Details
                    </span>
                    <Link
                      prefetch={false}
                      href="/institute/fees"
                      className="text-primary text-[11px] font-semibold hover:underline"
                    >
                      Manage Fees
                    </Link>
                  </div>
                  {selectedFee ? (
                    <div className="space-y-1">
                      <div className="flex justify-between">
                        <span className="text-muted">Course Fee</span>
                        <span className="font-semibold">
                          ₹{(selectedFee.totalFeePaise / 100).toFixed(2)}
                        </span>
                      </div>
                      <div className="flex justify-between">
                        <span className="text-muted">Paid Amount</span>
                        <span className="text-success font-semibold">
                          ₹{(selectedFee.paidPaise / 100).toFixed(2)}
                        </span>
                      </div>
                      <div className="flex justify-between">
                        <span className="text-muted">Due Amount</span>
                        <span className="text-warning font-semibold">
                          ₹{(selectedFee.pendingPaise / 100).toFixed(2)}
                        </span>
                      </div>
                      {(selectedFee.overduePaise ?? 0) > 0 && (
                        <div className="flex justify-between">
                          <span className="text-muted">Overdue Amount</span>
                          <span className="text-danger font-semibold">
                            ₹{((selectedFee.overduePaise ?? 0) / 100).toFixed(2)}
                          </span>
                        </div>
                      )}
                      <div className="flex items-center justify-between pt-1">
                        <span className="text-muted">Payment Status</span>
                        <Badge
                          variant={
                            selectedFee.pendingPaise === 0
                              ? "success"
                              : (selectedFee.overduePaise ?? 0) > 0
                                ? "danger"
                                : "warning"
                          }
                        >
                          {selectedFee.pendingPaise === 0
                            ? "Paid"
                            : (selectedFee.overduePaise ?? 0) > 0
                              ? "Overdue"
                              : "Due"}
                        </Badge>
                      </div>
                    </div>
                  ) : (
                    <p className="text-muted">No fee plan assigned yet.</p>
                  )}
                </div>
              )}

              {previewTab === "docs" && (
                <div className="space-y-2">
                  <div className="border-border flex items-center justify-between rounded-xl border p-3">
                    <div className="flex items-center gap-2">
                      <FileSpreadsheet className="text-primary h-4 w-4" />
                      <span className="font-medium">Marksheet</span>
                    </div>
                    {selectedStudent.marksheetId ? (
                      <a
                        href={`/api/institute/marksheets/${selectedStudent.marksheetId}/pdf`}
                        download
                        className="text-primary font-semibold hover:underline"
                      >
                        Download PDF
                      </a>
                    ) : (
                      <Link
                        prefetch={false}
                        href={`/institute/marksheets?studentId=${encodeURIComponent(selectedStudent.id)}`}
                        className="text-muted hover:text-foreground font-medium"
                      >
                        Generate
                      </Link>
                    )}
                  </div>

                  <div className="border-border flex items-center justify-between rounded-xl border p-3">
                    <div className="flex items-center gap-2">
                      <Award className="text-primary h-4 w-4" />
                      <span className="font-medium">Certificate</span>
                    </div>
                    {selectedStudent.certificateId ? (
                      <a
                        href={`/api/institute/certificates/${selectedStudent.certificateId}/pdf`}
                        download
                        className="text-primary font-semibold hover:underline"
                      >
                        Download PDF
                      </a>
                    ) : (
                      <Link
                        prefetch={false}
                        href={`/institute/certificates?studentId=${encodeURIComponent(selectedStudent.id)}`}
                        className="text-muted hover:text-foreground font-medium"
                      >
                        Issue
                      </Link>
                    )}
                  </div>
                </div>
              )}

              {/* Quick Actions */}
              <div className="border-border space-y-2 border-t pt-3">
                <p className="text-muted text-[11px] font-semibold uppercase">
                  Quick Actions
                </p>
                <div className="flex flex-wrap gap-2">
                  <Link
                    prefetch={false}
                    href={`/institute/fees/collect?studentId=${encodeURIComponent(selectedStudent.id)}`}
                    className={buttonVariants({ variant: "outline", size: "sm" })}
                  >
                    <IndianRupee className="h-3.5 w-3.5" aria-hidden="true" />
                    Collect Fee
                  </Link>
                  <Link
                    prefetch={false}
                    href={`/institute/students/${selectedStudent.id}`}
                    className={buttonVariants({ variant: "primary", size: "sm" })}
                  >
                    Full Profile
                  </Link>
                </div>
              </div>
            </div>
          </aside>
        )}
      </div>

      {openMenu && (
        <div
          style={{ top: openMenu.top, left: openMenu.left }}
          onClick={(e) => e.stopPropagation()}
          className="border-border bg-surface fixed z-50 w-44 rounded-xl border p-1.5 text-left text-xs shadow-xl"
        >
          <Link
            prefetch={false}
            href={`/institute/students/${openMenu.student.id}`}
            onClick={() => setOpenMenu(null)}
            className="hover:bg-background block rounded-lg px-2.5 py-2 font-medium"
          >
            Open Full Profile
          </Link>
          <Link
            prefetch={false}
            href={`/institute/fees/collect?studentId=${encodeURIComponent(openMenu.student.id)}`}
            onClick={() => setOpenMenu(null)}
            className="hover:bg-background block rounded-lg px-2.5 py-2 font-medium"
          >
            Collect Fee
          </Link>
          <Link
            prefetch={false}
            href={`/institute/students/${openMenu.student.id}`}
            onClick={() => setOpenMenu(null)}
            className="hover:bg-background block rounded-lg px-2.5 py-2 font-medium"
          >
            Edit / Send Notice
          </Link>
        </div>
      )}
    </div>
  );
}
