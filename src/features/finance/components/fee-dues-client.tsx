"use client";

import * as React from "react";
import Link from "next/link";
import {
  Calendar,
  ExternalLink,
  IndianRupee,
  Mail,
  MapPin,
  MessageCircle,
  Phone,
  RotateCcw,
  Search,
  User,
  X,
} from "lucide-react";
import { Badge, StatusChip } from "@/components/ui/badge";
import { Button, buttonVariants } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { SendDuesReminderButton } from "@/features/finance/components/send-dues-reminder-button";
import { buildWhatsAppLink } from "@/lib/finance/fee-followups";
import type { InstallmentStatus } from "@/lib/finance/monthly-dues";

export interface FeeDueRowItem {
  id: string;
  studentId: string;
  studentCode: string;
  studentName: string;
  courseName: string;
  batchName: string;
  phone: string;
  email: string;
  guardianName: string;
  guardianPhone: string;
  address: string;
  admissionDate: string;
  studentStatus: string;
  totalFeePaise: number;
  paidPaise: number;
  discountPaise: number;
  pendingPaise: number;
  overduePaise: number;
  dueThisMonthPaise: number;
  upcomingPaise: number;
  overallStatus: InstallmentStatus;
}

type SortKey = "overdue_desc" | "pending_desc" | "name_asc" | "code_asc";

function formatINR(paise: number): string {
  return `₹${(paise / 100).toFixed(2)}`;
}

export function FeeDuesClient({ rows }: { rows: FeeDueRowItem[] }) {
  const [search, setSearch] = React.useState("");
  const [stateFilter, setStateFilter] = React.useState<string>("all");
  const [courseFilter, setCourseFilter] = React.useState<string>("all");
  const [sortBy, setSortBy] = React.useState<SortKey>("overdue_desc");
  const [selected, setSelected] = React.useState<FeeDueRowItem | null>(null);

  const courseOptions = React.useMemo(() => {
    return Array.from(new Set(rows.map((r) => r.courseName.trim()).filter(Boolean))).sort(
      (a, b) => a.localeCompare(b)
    );
  }, [rows]);

  const filteredRows = React.useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = rows.filter((r) => {
      if (stateFilter !== "all" && r.overallStatus !== stateFilter) return false;
      if (courseFilter !== "all" && r.courseName.trim() !== courseFilter) return false;
      if (!q) return true;
      return (
        r.studentName.toLowerCase().includes(q) ||
        r.studentCode.toLowerCase().includes(q) ||
        r.courseName.toLowerCase().includes(q) ||
        r.phone.toLowerCase().includes(q) ||
        r.email.toLowerCase().includes(q)
      );
    });

    const sorted = [...list];
    if (sortBy === "overdue_desc") {
      sorted.sort(
        (a, b) => b.overduePaise - a.overduePaise || b.pendingPaise - a.pendingPaise
      );
    } else if (sortBy === "pending_desc") {
      sorted.sort((a, b) => b.pendingPaise - a.pendingPaise);
    } else if (sortBy === "name_asc") {
      sorted.sort((a, b) => a.studentName.localeCompare(b.studentName));
    } else if (sortBy === "code_asc") {
      sorted.sort((a, b) => a.studentCode.localeCompare(b.studentCode));
    }
    return sorted;
  }, [rows, search, stateFilter, courseFilter, sortBy]);

  const hasFilters =
    search.trim() !== "" || stateFilter !== "all" || courseFilter !== "all";

  const resetFilters = () => {
    setSearch("");
    setStateFilter("all");
    setCourseFilter("all");
    setSortBy("overdue_desc");
  };

  const uniqueCourses = new Set(
    filteredRows.map((r) => r.courseName.trim()).filter(Boolean)
  );
  const totalPaidPaise = filteredRows.reduce((s, r) => s + r.paidPaise, 0);
  const totalOverduePaise = filteredRows.reduce((s, r) => s + r.overduePaise, 0);
  const totalCurrentDuePaise = filteredRows.reduce((s, r) => s + r.dueThisMonthPaise, 0);
  const totalUpcomingPaise = filteredRows.reduce((s, r) => s + r.upcomingPaise, 0);
  const totalPendingPaise = filteredRows.reduce((s, r) => s + r.pendingPaise, 0);
  const overdueCount = filteredRows.filter((r) => r.overallStatus === "OVERDUE").length;
  const dueCount = filteredRows.filter((r) => r.overallStatus === "DUE").length;

  React.useEffect(() => {
    if (!selected) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setSelected(null);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [selected]);

  return (
    <>
      <Card>
        <CardHeader className="flex flex-wrap items-center justify-between gap-3">
          <CardTitle>
            Pending Fee Dues ({filteredRows.length}
            {hasFilters ? ` of ${rows.length}` : ""})
          </CardTitle>
          <div className="flex flex-wrap items-center gap-2">
            <SendDuesReminderButton dueCount={rows.length} />
            <Link
              prefetch={false}
              href="/institute/fees/collect"
              className={buttonVariants({ variant: "primary", size: "sm" })}
            >
              Collect Payment
            </Link>
          </div>
        </CardHeader>
        <CardContent className="space-y-4">
          {/* Filters Bar */}
          <div className="flex flex-wrap items-center gap-2.5">
            <div className="relative min-w-[220px] flex-1">
              <Search
                className="text-muted pointer-events-none absolute top-1/2 left-3 h-3.5 w-3.5 -translate-y-1/2"
                aria-hidden="true"
              />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search name, ID, phone, email, course..."
                className="border-border bg-surface text-foreground placeholder:text-muted focus:border-primary h-9 w-full rounded-lg border pr-3 pl-8 text-xs focus:outline-none"
              />
            </div>

            <select
              aria-label="Filter by due state"
              value={stateFilter}
              onChange={(e) => setStateFilter(e.target.value)}
              className="border-border bg-surface text-foreground h-9 rounded-lg border px-3 text-xs font-medium focus:outline-none"
            >
              <option value="all">All States ({rows.length})</option>
              <option value="OVERDUE">
                Overdue ({rows.filter((r) => r.overallStatus === "OVERDUE").length})
              </option>
              <option value="DUE">
                Due ({rows.filter((r) => r.overallStatus === "DUE").length})
              </option>
              <option value="UPCOMING">
                Upcoming ({rows.filter((r) => r.overallStatus === "UPCOMING").length})
              </option>
            </select>

            <select
              aria-label="Filter by course"
              value={courseFilter}
              onChange={(e) => setCourseFilter(e.target.value)}
              className="border-border bg-surface text-foreground h-9 max-w-[220px] rounded-lg border px-3 text-xs font-medium focus:outline-none"
            >
              <option value="all">All Courses ({courseOptions.length})</option>
              {courseOptions.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>

            <select
              aria-label="Sort fee dues"
              value={sortBy}
              onChange={(e) => setSortBy(e.target.value as SortKey)}
              className="border-border bg-surface text-foreground h-9 rounded-lg border px-3 text-xs font-medium focus:outline-none"
            >
              <option value="overdue_desc">Sort: Highest Overdue</option>
              <option value="pending_desc">Sort: Highest Pending</option>
              <option value="name_asc">Sort: Name (A-Z)</option>
              <option value="code_asc">Sort: Student ID</option>
            </select>

            {hasFilters ? (
              <Button variant="outline" size="sm" onClick={resetFilters}>
                <RotateCcw className="mr-1 h-3.5 w-3.5" aria-hidden="true" />
                Reset
              </Button>
            ) : null}
          </div>

          <p className="text-muted text-[11px]">
            Tip: Click any student row to view full contact &amp; fee details.
          </p>

          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-border bg-surface text-muted border-b">
                <tr>
                  <th className="px-3 py-2.5 font-semibold">Student ID</th>
                  <th className="px-3 py-2.5 font-semibold">Student</th>
                  <th className="px-3 py-2.5 font-semibold">Course</th>
                  <th className="px-3 py-2.5 font-semibold">Paid</th>
                  <th className="px-3 py-2.5 font-semibold">Overdue</th>
                  <th className="px-3 py-2.5 font-semibold">Current Due</th>
                  <th className="px-3 py-2.5 font-semibold">Upcoming</th>
                  <th className="px-3 py-2.5 font-semibold">Total Pending</th>
                  <th className="px-3 py-2.5 font-semibold">State</th>
                </tr>
              </thead>
              <tbody className="divide-border divide-y">
                {filteredRows.length === 0 ? (
                  <tr>
                    <td colSpan={9} className="text-muted px-3 py-6 text-center">
                      {rows.length === 0
                        ? "All student fee plans are fully paid."
                        : "No matching fee dues found for the selected filters."}
                    </td>
                  </tr>
                ) : (
                  filteredRows.map((r) => (
                    <tr
                      key={r.id}
                      onClick={() => setSelected(r)}
                      className="hover:bg-primary/5 cursor-pointer transition-colors"
                    >
                      <td className="px-3 py-2.5 font-mono">{r.studentCode}</td>
                      <td className="text-foreground px-3 py-2.5 font-medium">
                        {r.studentName}
                      </td>
                      <td className="px-3 py-2.5">{r.courseName}</td>
                      <td className="text-success px-3 py-2.5 tabular-nums">
                        {formatINR(r.paidPaise)}
                      </td>
                      <td className="text-danger px-3 py-2.5 font-semibold tabular-nums">
                        {formatINR(r.overduePaise)}
                      </td>
                      <td className="text-warning px-3 py-2.5 font-semibold tabular-nums">
                        {formatINR(r.dueThisMonthPaise)}
                      </td>
                      <td className="text-muted px-3 py-2.5 tabular-nums">
                        {formatINR(r.upcomingPaise)}
                      </td>
                      <td className="text-foreground px-3 py-2.5 font-bold tabular-nums">
                        {formatINR(r.pendingPaise)}
                      </td>
                      <td className="px-3 py-2.5">
                        <StatusChip status={r.overallStatus} />
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
              {filteredRows.length > 0 ? (
                <tfoot className="border-border bg-surface/80 border-t-2 font-semibold">
                  <tr>
                    <td className="text-foreground px-3 py-3">Total</td>
                    <td className="text-foreground px-3 py-3 tabular-nums">
                      {filteredRows.length} Student{filteredRows.length === 1 ? "" : "s"}
                    </td>
                    <td className="text-muted px-3 py-3 tabular-nums">
                      {uniqueCourses.size} Course{uniqueCourses.size === 1 ? "" : "s"}
                    </td>
                    <td className="text-success px-3 py-3 tabular-nums">
                      {formatINR(totalPaidPaise)}
                    </td>
                    <td className="text-danger px-3 py-3 tabular-nums">
                      {formatINR(totalOverduePaise)}
                    </td>
                    <td className="text-warning px-3 py-3 tabular-nums">
                      {formatINR(totalCurrentDuePaise)}
                    </td>
                    <td className="text-muted px-3 py-3 tabular-nums">
                      {formatINR(totalUpcomingPaise)}
                    </td>
                    <td className="text-foreground px-3 py-3 font-bold tabular-nums">
                      {formatINR(totalPendingPaise)}
                    </td>
                    <td className="text-muted px-3 py-3 text-[11px] tabular-nums">
                      {overdueCount} Overdue · {dueCount} Due
                    </td>
                  </tr>
                </tfoot>
              ) : null}
            </table>
          </div>
        </CardContent>
      </Card>

      {/* Student Detail Modal */}
      {selected ? (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={`Fee due details for ${selected.studentName}`}
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-xs"
          onClick={() => setSelected(null)}
        >
          <div
            className="border-border bg-background w-full max-w-lg rounded-2xl border p-5 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="mb-4 flex items-start justify-between gap-3">
              <div className="flex items-center gap-3">
                <div className="bg-primary/10 text-primary flex h-11 w-11 shrink-0 items-center justify-center rounded-xl font-bold">
                  <User className="h-5 w-5" aria-hidden="true" />
                </div>
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <h3 className="text-foreground text-base font-bold">
                      {selected.studentName}
                    </h3>
                    <StatusChip status={selected.overallStatus} />
                  </div>
                  <p className="text-muted mt-0.5 text-xs">
                    <span className="font-mono">{selected.studentCode}</span> &bull;{" "}
                    {selected.courseName}
                    {selected.batchName ? ` (${selected.batchName})` : ""}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setSelected(null)}
                aria-label="Close modal"
                className="text-muted hover:bg-surface rounded-lg p-1.5"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {/* Contact Details */}
            <div className="border-border bg-surface/60 mb-4 space-y-2 rounded-xl border p-3.5 text-xs">
              <div className="flex items-center justify-between">
                <p className="text-foreground font-semibold">Contact Details</p>
                <Badge
                  variant={selected.studentStatus === "active" ? "success" : "outline"}
                >
                  {selected.studentStatus || "active"}
                </Badge>
              </div>
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                <div className="flex items-center gap-2">
                  <Phone className="text-muted h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  {selected.phone ? (
                    <a
                      href={`tel:${selected.phone}`}
                      className="text-primary font-mono font-medium hover:underline"
                    >
                      {selected.phone}
                    </a>
                  ) : (
                    <span className="text-muted">Not provided</span>
                  )}
                </div>
                <div className="flex items-center gap-2">
                  <Mail className="text-muted h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  {selected.email ? (
                    <a
                      href={`mailto:${selected.email}`}
                      className="text-primary truncate font-medium hover:underline"
                    >
                      {selected.email}
                    </a>
                  ) : (
                    <span className="text-muted">Not provided</span>
                  )}
                </div>
                {selected.guardianName || selected.guardianPhone ? (
                  <div className="flex items-center gap-2 sm:col-span-2">
                    <User
                      className="text-muted h-3.5 w-3.5 shrink-0"
                      aria-hidden="true"
                    />
                    <span className="text-foreground">
                      Guardian: {selected.guardianName || "—"}
                      {selected.guardianPhone ? (
                        <>
                          {" "}
                          (
                          <a
                            href={`tel:${selected.guardianPhone}`}
                            className="text-primary font-mono hover:underline"
                          >
                            {selected.guardianPhone}
                          </a>
                          )
                        </>
                      ) : null}
                    </span>
                  </div>
                ) : null}
                {selected.admissionDate ? (
                  <div className="flex items-center gap-2 sm:col-span-2">
                    <Calendar
                      className="text-muted h-3.5 w-3.5 shrink-0"
                      aria-hidden="true"
                    />
                    <span className="text-muted">
                      Admission Date:{" "}
                      <span className="text-foreground font-mono">
                        {selected.admissionDate}
                      </span>
                    </span>
                  </div>
                ) : null}
                {selected.address ? (
                  <div className="flex items-start gap-2 sm:col-span-2">
                    <MapPin
                      className="text-muted mt-0.5 h-3.5 w-3.5 shrink-0"
                      aria-hidden="true"
                    />
                    <span className="text-foreground">{selected.address}</span>
                  </div>
                ) : null}
              </div>
            </div>

            {/* Fee Breakdown */}
            <div className="border-border bg-surface/60 mb-5 space-y-2 rounded-xl border p-3.5 text-xs">
              <p className="text-foreground flex items-center gap-1.5 font-semibold">
                <IndianRupee className="h-3.5 w-3.5" aria-hidden="true" />
                Fee Breakdown
              </p>
              <div className="grid grid-cols-2 gap-x-4 gap-y-1.5">
                <div className="flex justify-between">
                  <span className="text-muted">Total Fee</span>
                  <span className="text-foreground font-semibold tabular-nums">
                    {formatINR(selected.totalFeePaise)}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-muted">Paid</span>
                  <span className="text-success font-semibold tabular-nums">
                    {formatINR(selected.paidPaise)}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-muted">Overdue</span>
                  <span className="text-danger font-semibold tabular-nums">
                    {formatINR(selected.overduePaise)}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-muted">Current Due</span>
                  <span className="text-warning font-semibold tabular-nums">
                    {formatINR(selected.dueThisMonthPaise)}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-muted">Upcoming</span>
                  <span className="text-muted font-medium tabular-nums">
                    {formatINR(selected.upcomingPaise)}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-muted font-semibold">Total Pending</span>
                  <span className="text-foreground font-bold tabular-nums">
                    {formatINR(selected.pendingPaise)}
                  </span>
                </div>
              </div>
            </div>

            {/* Actions */}
            <div className="flex flex-wrap items-center justify-end gap-2">
              {selected.phone ? (
                <a
                  href={`tel:${selected.phone}`}
                  className={buttonVariants({ variant: "outline", size: "sm" })}
                >
                  <Phone className="h-3.5 w-3.5" aria-hidden="true" />
                  Call
                </a>
              ) : null}
              {selected.phone ? (
                <a
                  href={
                    buildWhatsAppLink(
                      selected.phone,
                      `Hello ${selected.studentName}, this is a fee reminder regarding your pending fee of ${formatINR(selected.pendingPaise)} for ${selected.courseName}. Kindly submit at the earliest.`
                    ) ?? undefined
                  }
                  target="_blank"
                  rel="noopener noreferrer"
                  className={buttonVariants({ variant: "outline", size: "sm" })}
                >
                  <MessageCircle
                    className="h-3.5 w-3.5 text-emerald-600"
                    aria-hidden="true"
                  />
                  WhatsApp
                </a>
              ) : null}
              <Link
                prefetch={false}
                href={`/institute/students/${encodeURIComponent(selected.studentId)}`}
                className={buttonVariants({ variant: "outline", size: "sm" })}
              >
                <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                Full Profile
              </Link>
              <Link
                prefetch={false}
                href={`/institute/fees/collect?studentId=${encodeURIComponent(selected.studentId)}`}
                className={buttonVariants({ variant: "primary", size: "sm" })}
              >
                <IndianRupee className="h-3.5 w-3.5" aria-hidden="true" />
                Collect Fee
              </Link>
            </div>
          </div>
        </div>
      ) : null}
    </>
  );
}
