"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { IndianRupee, MessageCircle, PhoneCall, Search, User } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { AddFollowUpModal, type AddFollowUpStudentPreset } from "./add-follow-up-modal";
import { CALL_OUTCOME_LABELS, PROMISE_STATUS_LABELS } from "@/lib/finance/fee-followups";
import type { StudentFeePlanRecord } from "@/types/academic";
import type { FeeRefundRecord } from "@/types/finance";
import type { FeeFollowUpStudentRow } from "@/types/fee-followups";

interface DefaulterStudentSummary {
  id: string;
  phone?: string;
  status?: string;
  lifecycleStatus?: string;
}

function formatWhatsAppUrl(phone: string | undefined, text: string): string | null {
  if (!phone) return null;
  const digits = phone.replace(/\D/g, "");
  if (digits.length < 10) return null;
  const normalized = digits.length === 10 ? `91${digits}` : digits;
  return `https://wa.me/${normalized}?text=${encodeURIComponent(text)}`;
}

export function FeeDefaultersClient({
  plans,
  refunds,
  students,
  followUpRows = [],
  todayIso = "",
  staffOptions = [],
}: {
  plans: StudentFeePlanRecord[];
  refunds: FeeRefundRecord[];
  students: DefaulterStudentSummary[];
  followUpRows?: FeeFollowUpStudentRow[];
  todayIso?: string;
  staffOptions?: Array<{ uid: string; name: string }>;
}) {
  const router = useRouter();
  const [search, setSearch] = React.useState("");
  const [statusFilter, setStatusFilter] = React.useState("all");
  const [courseFilter, setCourseFilter] = React.useState("all");
  const [quickFilter, setQuickFilter] = React.useState("all");
  const [followUpTarget, setFollowUpTarget] =
    React.useState<AddFollowUpStudentPreset | null>(null);

  const followUpByStudent = React.useMemo(() => {
    const map = new Map<string, FeeFollowUpStudentRow>();
    for (const r of followUpRows) map.set(r.studentId, r);
    return map;
  }, [followUpRows]);

  const studentMap = React.useMemo(() => {
    const map = new Map<string, DefaulterStudentSummary>();
    for (const s of students) map.set(s.id, s);
    return map;
  }, [students]);

  const refundByStudent = React.useMemo(() => {
    const map = new Map<string, number>();
    for (const r of refunds) {
      const st = (r.status ?? "processed").toLowerCase();
      if (st === "cancelled" || st === "failed") continue;
      map.set(r.studentId, (map.get(r.studentId) ?? 0) + r.amountPaise);
    }
    return map;
  }, [refunds]);

  const defaulters = React.useMemo(() => {
    const q = search.trim().toLowerCase();
    return plans
      .filter((p) => p.pendingPaise > 0)
      .map((p) => {
        const student = studentMap.get(p.studentId);
        const lifecycleStatus = student?.lifecycleStatus ?? student?.status ?? "active";
        return {
          plan: p,
          student,
          lifecycleStatus,
          refundedPaise: refundByStudent.get(p.studentId) ?? 0,
        };
      })
      .filter((row) => {
        if (statusFilter !== "all" && row.lifecycleStatus !== statusFilter) return false;
        if (courseFilter !== "all" && row.plan.courseName !== courseFilter) return false;
        const fu = followUpByStudent.get(row.plan.studentId);
        if (quickFilter === "never_contacted" && fu && fu.totalFollowUps > 0)
          return false;
        if (quickFilter === "followup_due_today" && fu?.nextFollowUpDate !== todayIso)
          return false;
        if (quickFilter === "payment_promised" && !(fu && fu.activePromisedPaise > 0))
          return false;
        if (quickFilter === "promise_due_today" && fu?.promiseStatus !== "due_today")
          return false;
        if (quickFilter === "missed_promise" && fu?.promiseStatus !== "missed")
          return false;
        if (
          quickFilter === "no_response" &&
          fu?.latestOutcome !== "call_not_answered" &&
          fu?.latestOutcome !== "phone_switched_off" &&
          fu?.latestOutcome !== "unable_to_reach"
        )
          return false;
        if (
          quickFilter === "followup_required" &&
          fu?.followUpStatus !== "overdue" &&
          fu?.followUpStatus !== "due_today" &&
          fu?.followUpStatus !== "never_contacted"
        )
          return false;
        if (!q) return true;
        return (
          row.plan.studentName.toLowerCase().includes(q) ||
          row.plan.studentCode.toLowerCase().includes(q) ||
          row.plan.courseName.toLowerCase().includes(q) ||
          (row.student?.phone ?? "").toLowerCase().includes(q)
        );
      })
      .sort((a, b) => b.plan.pendingPaise - a.plan.pendingPaise);
  }, [
    plans,
    studentMap,
    refundByStudent,
    followUpByStudent,
    todayIso,
    search,
    statusFilter,
    courseFilter,
    quickFilter,
  ]);

  const courses = React.useMemo(
    () => Array.from(new Set(plans.map((p) => p.courseName).filter(Boolean))),
    [plans]
  );

  const totalPendingPaise = defaulters.reduce((sum, d) => sum + d.plan.pendingPaise, 0);

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <Card>
          <CardContent className="pt-5">
            <p className="text-muted text-xs">Total Defaulters</p>
            <p className="text-foreground mt-1 text-2xl font-bold">{defaulters.length}</p>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="pt-5">
            <p className="text-muted text-xs">Total Outstanding Dues</p>
            <p className="text-danger mt-1 text-2xl font-bold">
              ₹{(totalPendingPaise / 100).toFixed(2)}
            </p>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="pt-5">
            <p className="text-muted text-xs">Dropped with Pending Dues</p>
            <p className="text-warning mt-1 text-2xl font-bold">
              {defaulters.filter((d) => d.lifecycleStatus === "dropped").length}
            </p>
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Fee Defaulters ({defaulters.length})</CardTitle>
        </CardHeader>
        <CardContent>
          <div className="mb-4 grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div className="relative">
              <Search
                className="text-muted pointer-events-none absolute top-1/2 left-3 h-3.5 w-3.5 -translate-y-1/2"
                aria-hidden="true"
              />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search name, code, course, or phone..."
                className="border-border bg-surface text-foreground placeholder:text-muted focus:border-primary w-full rounded-lg border py-2 pr-3 pl-8 text-xs focus:outline-none"
              />
            </div>
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              aria-label="Filter by student status"
              className="border-border bg-surface text-foreground rounded-lg border px-3 py-2 text-xs focus:outline-none"
            >
              <option value="all">All Statuses</option>
              <option value="active">Active</option>
              <option value="dropped">Dropped</option>
              <option value="leave">Leave</option>
              <option value="completed">Completed</option>
            </select>
            <select
              value={courseFilter}
              onChange={(e) => setCourseFilter(e.target.value)}
              aria-label="Filter by course"
              className="border-border bg-surface text-foreground rounded-lg border px-3 py-2 text-xs focus:outline-none"
            >
              <option value="all">All Courses</option>
              {courses.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
          </div>
          <div className="mb-4 flex flex-wrap gap-1.5">
            {[
              ["all", "All"],
              ["never_contacted", "Never Contacted"],
              ["followup_due_today", "Follow-up Due Today"],
              ["payment_promised", "Payment Promised"],
              ["promise_due_today", "Promise Due Today"],
              ["missed_promise", "Missed Promise"],
              ["no_response", "No Response"],
              ["followup_required", "Follow-up Required"],
            ].map(([val, lbl]) => (
              <button
                key={val}
                type="button"
                onClick={() => setQuickFilter(val!)}
                className={`cursor-pointer rounded-full px-2.5 py-1 text-[11px] font-semibold transition-colors ${
                  quickFilter === val
                    ? "bg-primary text-primary-foreground"
                    : "border-border bg-surface text-muted hover:text-foreground border"
                }`}
              >
                {lbl}
              </button>
            ))}
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-border bg-surface text-muted border-b">
                <tr>
                  <th className="px-3 py-2.5 font-semibold">Student</th>
                  <th className="px-3 py-2.5 font-semibold">Course</th>
                  <th className="px-3 py-2.5 font-semibold">Status</th>
                  <th className="px-3 py-2.5 font-semibold">Total Fee</th>
                  <th className="px-3 py-2.5 font-semibold">Paid</th>
                  <th className="px-3 py-2.5 font-semibold">Refunded</th>
                  <th className="px-3 py-2.5 font-semibold">Pending</th>
                  <th className="px-3 py-2.5 font-semibold">Follow-up / Promise</th>
                  <th className="px-3 py-2.5 font-semibold">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-border divide-y">
                {defaulters.length === 0 ? (
                  <tr>
                    <td colSpan={9} className="text-muted px-3 py-6 text-center">
                      No fee defaulters found.
                    </td>
                  </tr>
                ) : (
                  defaulters.map(({ plan, student, lifecycleStatus, refundedPaise }) => {
                    const fu = followUpByStudent.get(plan.studentId);
                    const waUrl = formatWhatsAppUrl(
                      student?.phone,
                      `Hello ${plan.studentName} (${plan.studentCode}), your pending fee for ${plan.courseName} is ₹${(plan.pendingPaise / 100).toFixed(2)}. Please clear your dues at the earliest.`
                    );
                    return (
                      <tr key={plan.id}>
                        <td className="px-3 py-2.5">
                          <p className="text-foreground font-semibold">
                            {plan.studentName}
                          </p>
                          <p className="text-muted text-[11px]">
                            {plan.studentCode}
                            {student?.phone ? ` · ${student.phone}` : ""}
                          </p>
                        </td>
                        <td className="px-3 py-2.5">{plan.courseName}</td>
                        <td className="px-3 py-2.5">
                          <Badge
                            variant={
                              lifecycleStatus === "dropped"
                                ? "danger"
                                : lifecycleStatus === "leave"
                                  ? "warning"
                                  : lifecycleStatus === "completed"
                                    ? "success"
                                    : "primary"
                            }
                          >
                            {lifecycleStatus}
                          </Badge>
                        </td>
                        <td className="px-3 py-2.5 tabular-nums">
                          ₹{(plan.totalFeePaise / 100).toFixed(2)}
                        </td>
                        <td className="text-success px-3 py-2.5 tabular-nums">
                          ₹{(plan.paidPaise / 100).toFixed(2)}
                        </td>
                        <td className="text-muted px-3 py-2.5 tabular-nums">
                          ₹{(refundedPaise / 100).toFixed(2)}
                        </td>
                        <td className="text-danger px-3 py-2.5 font-bold tabular-nums">
                          ₹{(plan.pendingPaise / 100).toFixed(2)}
                        </td>
                        <td className="px-3 py-2.5 text-[11px]">
                          {fu && fu.totalFollowUps > 0 ? (
                            <div className="space-y-0.5">
                              <p className="text-foreground font-medium">
                                {fu.latestOutcome
                                  ? CALL_OUTCOME_LABELS[fu.latestOutcome]
                                  : "Contacted"}
                              </p>
                              <p className="text-muted">
                                {fu.latestContactAt
                                  ? `Last: ${fu.latestContactAt.slice(0, 10)}`
                                  : ""}
                                {fu.nextFollowUpDate
                                  ? ` · Next: ${fu.nextFollowUpDate}`
                                  : ""}
                              </p>
                              {fu.activePromisedPaise > 0 && fu.promiseStatus && (
                                <p className="text-primary font-semibold">
                                  ₹{(fu.activePromisedPaise / 100).toFixed(0)} (
                                  {PROMISE_STATUS_LABELS[fu.promiseStatus]}
                                  {fu.nextPromiseDate ? ` · ${fu.nextPromiseDate}` : ""})
                                </p>
                              )}
                            </div>
                          ) : (
                            <span className="text-muted">Never contacted</span>
                          )}
                        </td>
                        <td className="px-3 py-2.5">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() =>
                                setFollowUpTarget({
                                  studentId: plan.studentId,
                                  studentCode: plan.studentCode,
                                  fullName: plan.studentName,
                                  courseName: plan.courseName,
                                  remainingFeePaise: plan.pendingPaise,
                                  overdueFeePaise: fu?.overdueFeePaise ?? 0,
                                })
                              }
                              className="border-primary/40 bg-primary/10 text-primary hover:bg-primary/20 inline-flex cursor-pointer items-center gap-1 rounded border px-2 py-1 text-[11px] font-semibold"
                            >
                              <PhoneCall className="h-3 w-3" />
                              Follow-up
                            </button>
                            <Link
                              prefetch={false}
                              href={`/institute/students/${plan.studentId}`}
                              className="border-border hover:bg-surface inline-flex items-center gap-1 rounded border px-2 py-1 text-[11px] font-medium"
                            >
                              <User className="h-3 w-3" />
                              Profile
                            </Link>
                            <Link
                              prefetch={false}
                              href={`/institute/fees/collect?studentId=${encodeURIComponent(plan.studentId)}`}
                              className="bg-primary text-primary-foreground inline-flex items-center gap-1 rounded px-2 py-1 text-[11px] font-medium hover:opacity-90"
                            >
                              <IndianRupee className="h-3 w-3" />
                              Collect
                            </Link>
                            {waUrl ? (
                              <a
                                href={waUrl}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="inline-flex items-center gap-1 rounded border border-emerald-500/40 bg-emerald-500/10 px-2 py-1 text-[11px] font-medium text-emerald-600 hover:bg-emerald-500/20"
                                title="Opens WhatsApp with prefilled reminder (press Send in WhatsApp)"
                              >
                                <MessageCircle className="h-3 w-3" />
                                WhatsApp
                              </a>
                            ) : null}
                          </div>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </CardContent>
      </Card>

      <AddFollowUpModal
        open={Boolean(followUpTarget)}
        onClose={() => setFollowUpTarget(null)}
        onSaved={() => router.refresh()}
        presetStudent={followUpTarget}
        staffOptions={staffOptions}
      />
    </div>
  );
}
