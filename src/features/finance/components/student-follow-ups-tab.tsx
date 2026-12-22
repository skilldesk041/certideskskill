"use client";

import * as React from "react";
import Link from "next/link";
import { CalendarClock, CheckCircle2, IndianRupee, PhoneCall, Plus } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { AddFollowUpModal } from "./add-follow-up-modal";
import { formatPaiseINR, PROMISE_STATUS_LABELS } from "@/lib/finance/fee-followups";
import type {
  FeeFollowUpActivityRecord,
  FeeFollowUpRecord,
  FeePaymentPromiseRecord,
} from "@/types/fee-followups";

interface StudentDetailPayload {
  instituteName: string;
  student: {
    id: string;
    studentCode: string;
    fullName: string;
    phone: string;
    guardianPhone: string;
    courseName: string;
    batchName: string;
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
  staff: Array<{ uid: string; name: string }>;
}

export function StudentFollowUpsTab({ studentId }: { studentId: string }) {
  const [data, setData] = React.useState<StudentDetailPayload | null>(null);
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);
  const [modalOpen, setModalOpen] = React.useState(false);
  const [defaultPromise, setDefaultPromise] = React.useState(false);

  const load = React.useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(
        `/api/institute/finance/follow-ups/${encodeURIComponent(studentId)}`,
        { cache: "no-store" }
      );
      const json = (await res.json()) as {
        ok: boolean;
        data?: StudentDetailPayload;
        error?: { message?: string };
      };
      if (!res.ok || !json.ok || !json.data) {
        setError(json.error?.message ?? "Failed to load follow-ups.");
        return;
      }
      setData(json.data);
    } catch {
      setError("Network error while loading follow-ups.");
    } finally {
      setLoading(false);
    }
  }, [studentId]);

  React.useEffect(() => {
    const t = setTimeout(() => {
      void load();
    }, 0);
    return () => clearTimeout(t);
  }, [load]);

  if (loading) {
    return (
      <div className="border-border bg-card text-muted rounded-2xl border p-6 text-xs">
        Loading student follow-up history…
      </div>
    );
  }
  if (error || !data) {
    return (
      <div className="border-border bg-card rounded-2xl border p-6 text-xs">
        <p className="text-danger mb-2">{error || "Could not load follow-ups."}</p>
        <Button size="sm" variant="outline" onClick={() => void load()}>
          Retry
        </Button>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap gap-2">
          <Button
            size="sm"
            onClick={() => {
              setDefaultPromise(false);
              setModalOpen(true);
            }}
            leftIcon={<PhoneCall className="h-3.5 w-3.5" />}
          >
            Add Follow-up
          </Button>
          <Button
            size="sm"
            variant="outline"
            onClick={() => {
              setDefaultPromise(true);
              setModalOpen(true);
            }}
            leftIcon={<Plus className="h-3.5 w-3.5" />}
          >
            Add Payment Promise
          </Button>
          <Link
            prefetch={false}
            href={`/institute/fees/collect?studentId=${encodeURIComponent(studentId)}`}
            className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-emerald-600 px-3 text-xs font-semibold text-white hover:bg-emerald-700"
          >
            <IndianRupee className="h-3.5 w-3.5" />
            Collect Fee
          </Link>
        </div>
      </div>

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <div className="border-border bg-card rounded-xl border p-3.5">
          <p className="text-muted text-[11px]">Total Promises</p>
          <p className="text-foreground mt-1 text-xl font-bold tabular-nums">
            {data.stats.totalPromises}
          </p>
        </div>
        <div className="border-border bg-card rounded-xl border p-3.5">
          <p className="text-muted text-[11px]">Fulfilled</p>
          <p className="text-success mt-1 text-xl font-bold tabular-nums">
            {data.stats.fulfilledPromises}
          </p>
        </div>
        <div className="border-border bg-card rounded-xl border p-3.5">
          <p className="text-muted text-[11px]">Missed</p>
          <p className="text-danger mt-1 text-xl font-bold tabular-nums">
            {data.stats.missedPromises}
          </p>
        </div>
        <div className="border-border bg-card rounded-xl border p-3.5">
          <p className="text-muted text-[11px]">Recovered (Promises)</p>
          <p className="text-success mt-1 text-xl font-bold tabular-nums">
            {formatPaiseINR(data.stats.recoveredFromPromisesPaise)}
          </p>
        </div>
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-sm">
              <CalendarClock className="text-primary h-4 w-4" />
              Payment Promises ({data.promises.length})
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-2 text-xs">
            {data.promises.length === 0 ? (
              <p className="text-muted">No payment promises recorded.</p>
            ) : (
              data.promises.map((p) => (
                <div
                  key={p.id}
                  className="border-border bg-surface/60 rounded-lg border p-3"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold tabular-nums">
                      {formatPaiseINR(p.promisedAmountPaise)}
                    </span>
                    <Badge
                      variant={
                        p.status === "fulfilled"
                          ? "success"
                          : p.status === "missed"
                            ? "danger"
                            : "warning"
                      }
                    >
                      {PROMISE_STATUS_LABELS[p.status]}
                    </Badge>
                  </div>
                  <p className="text-muted mt-1">
                    Due: {p.promiseDate} · Fulfilled:{" "}
                    {formatPaiseINR(p.fulfilledAmountPaise)}
                  </p>
                  {p.notes && <p className="mt-1 break-words">{p.notes}</p>}
                </div>
              ))
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-sm">
              <CheckCircle2 className="text-primary h-4 w-4" />
              Communication Timeline ({data.activities.length})
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-2 text-xs">
            {data.activities.length === 0 ? (
              <p className="text-muted">No communication history yet.</p>
            ) : (
              <ul className="divide-border divide-y">
                {data.activities.map((a) => (
                  <li key={a.id} className="py-2">
                    <div className="flex items-baseline justify-between gap-2">
                      <span className="font-semibold">{a.title}</span>
                      <span className="text-muted shrink-0 text-[10px]">
                        {new Date(a.createdAt).toLocaleString("en-IN")}
                      </span>
                    </div>
                    <p className="text-muted mt-0.5 break-words">{a.description}</p>
                    <p className="text-muted mt-0.5 text-[10px]">By {a.staffName}</p>
                  </li>
                ))}
              </ul>
            )}
          </CardContent>
        </Card>
      </div>

      <AddFollowUpModal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        onSaved={() => void load()}
        defaultCreatePromise={defaultPromise}
        staffOptions={data.staff}
        presetStudent={{
          studentId: data.student.id,
          studentCode: data.student.studentCode,
          fullName: data.student.fullName,
          courseName: data.student.courseName,
          batchName: data.student.batchName,
          remainingFeePaise: data.fee.pendingPaise,
          overdueFeePaise: data.fee.overduePaise,
        }}
      />
    </div>
  );
}
