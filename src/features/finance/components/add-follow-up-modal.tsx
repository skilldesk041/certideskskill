"use client";

import * as React from "react";
import { AlertCircle, CheckCircle2, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import {
  CALL_OUTCOME_LABELS,
  CONTACTED_PERSON_LABELS,
  CONTACT_METHOD_LABELS,
  DELAY_REASON_LABELS,
  formatPaiseINR,
} from "@/lib/finance/fee-followups";
import type {
  FollowUpCallOutcome,
  FollowUpContactMethod,
  FollowUpContactedPerson,
  FollowUpDelayReason,
  FollowUpPriority,
} from "@/types/fee-followups";

export interface AddFollowUpStudentPreset {
  studentId: string;
  studentCode: string;
  fullName: string;
  courseName: string;
  batchName?: string;
  remainingFeePaise?: number;
  overdueFeePaise?: number;
}

export function AddFollowUpModal({
  open,
  onClose,
  onSaved,
  presetStudent,
  staffOptions = [],
  defaultCreatePromise = false,
}: {
  open: boolean;
  onClose: () => void;
  onSaved: () => void;
  presetStudent?: AddFollowUpStudentPreset | null;
  staffOptions?: Array<{ uid: string; name: string }>;
  defaultCreatePromise?: boolean;
}) {
  const [search, setSearch] = React.useState("");
  const [searchResults, setSearchResults] = React.useState<AddFollowUpStudentPreset[]>(
    []
  );
  const [selectedStudent, setSelectedStudent] =
    React.useState<AddFollowUpStudentPreset | null>(presetStudent ?? null);

  const [contactMethod, setContactMethod] =
    React.useState<FollowUpContactMethod>("phone_call");
  const [contactedPerson, setContactedPerson] =
    React.useState<FollowUpContactedPerson>("student");
  const [callOutcome, setCallOutcome] =
    React.useState<FollowUpCallOutcome>("promised_to_pay");
  const [delayReason, setDelayReason] =
    React.useState<FollowUpDelayReason>("financial_difficulty");
  const [customDelayReason, setCustomDelayReason] = React.useState("");
  const [notes, setNotes] = React.useState("");
  const [nextAction, setNextAction] = React.useState("");
  const [assignedTo, setAssignedTo] = React.useState("");

  const [createPromise, setCreatePromise] = React.useState(defaultCreatePromise);
  const [promisedAmountRupees, setPromisedAmountRupees] = React.useState("");
  const [promiseDate, setPromiseDate] = React.useState(() =>
    new Date().toISOString().slice(0, 10)
  );
  const [preferredMethod, setPreferredMethod] = React.useState("upi");
  const [promiseNotes, setPromiseNotes] = React.useState("");

  const [nextFollowUpDate, setNextFollowUpDate] = React.useState("");
  const [reminderTime, setReminderTime] = React.useState("10:00");
  const [reminderEnabled, setReminderEnabled] = React.useState(true);
  const [reminderPriority, setReminderPriority] =
    React.useState<FollowUpPriority>("normal");
  const [remindBeforePromiseDays, setRemindBeforePromiseDays] = React.useState("1");

  const [loading, setLoading] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [success, setSuccess] = React.useState<string | null>(null);
  const [prevOpen, setPrevOpen] = React.useState(open);
  const [prevPresetStudent, setPrevPresetStudent] = React.useState(presetStudent);
  const [prevDefaultCreatePromise, setPrevDefaultCreatePromise] =
    React.useState(defaultCreatePromise);

  if (
    open !== prevOpen ||
    presetStudent !== prevPresetStudent ||
    defaultCreatePromise !== prevDefaultCreatePromise
  ) {
    setPrevOpen(open);
    setPrevPresetStudent(presetStudent);
    setPrevDefaultCreatePromise(defaultCreatePromise);
    if (open) {
      setSelectedStudent(presetStudent ?? null);
      setCreatePromise(defaultCreatePromise);
      setError(null);
      setSuccess(null);
      setNotes("");
      setNextAction("");
      setPromisedAmountRupees("");
      setPromiseNotes("");
      setCustomDelayReason("");
      setNextFollowUpDate("");
    }
  }

  // Debounced student search when no preset student is selected
  React.useEffect(() => {
    if (!open || presetStudent) return;
    const q = search.trim();
    const timer = setTimeout(async () => {
      if (q.length < 2) {
        setSearchResults([]);
        return;
      }
      try {
        const res = await fetch(
          `/api/institute/finance/follow-ups?search=${encodeURIComponent(q)}&pageSize=8`
        );
        const json = (await res.json()) as {
          ok: boolean;
          data?: {
            rows?: Array<{
              studentId: string;
              studentCode: string;
              fullName: string;
              courseName: string;
              batchName: string;
              remainingFeePaise: number;
              overdueFeePaise: number;
            }>;
          };
        };
        if (res.ok && json.ok && json.data?.rows) {
          setSearchResults(json.data.rows);
        }
      } catch {
        // ignore transient search errors
      }
    }, 300);
    return () => clearTimeout(timer);
  }, [open, search, presetStudent]);

  if (!open) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedStudent) {
      setError("Please select a student first.");
      return;
    }
    if (notes.trim().length < 2) {
      setError("Please enter brief discussion notes.");
      return;
    }
    if (createPromise) {
      const amt = Number(promisedAmountRupees);
      if (!Number.isFinite(amt) || amt <= 0) {
        setError("Enter a valid promised payment amount.");
        return;
      }
      if (
        selectedStudent.remainingFeePaise &&
        selectedStudent.remainingFeePaise > 0 &&
        Math.round(amt * 100) > selectedStudent.remainingFeePaise
      ) {
        setError(
          `Promised amount exceeds remaining fee balance (${formatPaiseINR(selectedStudent.remainingFeePaise)}).`
        );
        return;
      }
      if (!promiseDate) {
        setError("Select a promised payment date.");
        return;
      }
    }

    setLoading(true);
    setError(null);
    setSuccess(null);
    try {
      const res = await fetch("/api/institute/finance/follow-ups", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          studentId: selectedStudent.studentId,
          contactMethod,
          contactedPerson,
          callOutcome,
          delayReason,
          customDelayReason:
            delayReason === "other" ? customDelayReason.trim() || undefined : undefined,
          notes: notes.trim(),
          nextAction: nextAction.trim() || undefined,
          assignedTo: assignedTo || undefined,
          createPromise,
          ...(createPromise
            ? {
                promisedAmountRupees: Number(promisedAmountRupees),
                promiseDate,
                preferredMethod,
                promiseNotes: promiseNotes.trim() || undefined,
                remindBeforePromiseDays: Number(remindBeforePromiseDays) || 0,
              }
            : {}),
          nextFollowUpDate: nextFollowUpDate || undefined,
          reminderTime,
          reminderEnabled,
          reminderPriority,
          idempotencyKey: crypto.randomUUID(),
        }),
      });
      const json = (await res.json()) as {
        ok: boolean;
        error?: { message?: string };
      };
      if (!res.ok || !json.ok) {
        setError(json.error?.message ?? "Failed to save follow-up.");
        return;
      }
      setSuccess("Follow-up saved successfully.");
      onSaved();
      onClose();
    } catch {
      setError("Network error while saving follow-up.");
    } finally {
      setLoading(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Add Fee Follow-up"
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-3 backdrop-blur-xs sm:p-4"
      onClick={onClose}
    >
      <div
        className="border-border bg-background max-h-[92vh] w-full max-w-2xl overflow-y-auto rounded-2xl border p-5 shadow-2xl sm:p-6"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="mb-4 flex items-center justify-between gap-2">
          <div>
            <h2 className="text-foreground text-lg font-bold">Record Fee Follow-up</h2>
            <p className="text-muted text-xs">
              Log communication, optional payment promise, and next reminder.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close modal"
            className="text-muted hover:bg-surface hover:text-foreground rounded-lg p-1.5"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {error && (
          <div
            role="alert"
            className="bg-danger-soft text-danger mb-3 flex items-start gap-2 rounded-lg border border-red-200 p-3 text-xs dark:border-red-800/60"
          >
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
            <span>{error}</span>
          </div>
        )}
        {success && (
          <div className="bg-success-soft text-success mb-3 flex items-start gap-2 rounded-lg border border-emerald-200 p-3 text-xs dark:border-emerald-800/60">
            <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
            <span>{success}</span>
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-4">
          {/* Student Selection */}
          {!presetStudent ? (
            <div className="space-y-1.5">
              <Input
                label="Search Student (name, ID, or mobile)"
                placeholder="Type at least 2 characters..."
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
              {searchResults.length > 0 && !selectedStudent && (
                <div className="border-border bg-surface max-h-40 overflow-y-auto rounded-lg border p-1">
                  {searchResults.map((st) => (
                    <button
                      key={st.studentId}
                      type="button"
                      onClick={() => {
                        setSelectedStudent(st);
                        setSearch(`${st.fullName} (${st.studentCode})`);
                        setSearchResults([]);
                      }}
                      className="hover:bg-background flex w-full items-center justify-between rounded-md px-2.5 py-1.5 text-left text-xs"
                    >
                      <span>
                        <strong>{st.fullName}</strong> ({st.studentCode}) ·{" "}
                        {st.courseName}
                      </span>
                      <span className="text-danger font-semibold tabular-nums">
                        {st.remainingFeePaise !== undefined
                          ? formatPaiseINR(st.remainingFeePaise)
                          : ""}
                      </span>
                    </button>
                  ))}
                </div>
              )}
            </div>
          ) : null}

          {selectedStudent && (
            <div className="border-border bg-surface flex flex-wrap items-center justify-between gap-2 rounded-xl border p-3 text-xs">
              <div>
                <p className="text-foreground font-semibold">
                  {selectedStudent.fullName}{" "}
                  <span className="text-muted font-mono">
                    ({selectedStudent.studentCode})
                  </span>
                </p>
                <p className="text-muted">
                  {selectedStudent.courseName}
                  {selectedStudent.batchName ? ` · ${selectedStudent.batchName}` : ""}
                </p>
              </div>
              <div className="text-right">
                {selectedStudent.remainingFeePaise !== undefined && (
                  <p className="text-danger font-bold tabular-nums">
                    Remaining: {formatPaiseINR(selectedStudent.remainingFeePaise)}
                  </p>
                )}
                {selectedStudent.overdueFeePaise !== undefined &&
                  selectedStudent.overdueFeePaise > 0 && (
                    <p className="text-warning text-[11px] font-medium tabular-nums">
                      Overdue: {formatPaiseINR(selectedStudent.overdueFeePaise)}
                    </p>
                  )}
              </div>
            </div>
          )}

          {/* Communication Details */}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <Select
              label="Contact Method"
              value={contactMethod}
              onChange={(e) => setContactMethod(e.target.value as FollowUpContactMethod)}
              options={Object.entries(CONTACT_METHOD_LABELS).map(([value, label]) => ({
                value,
                label,
              }))}
            />
            <Select
              label="Contacted Person"
              value={contactedPerson}
              onChange={(e) =>
                setContactedPerson(e.target.value as FollowUpContactedPerson)
              }
              options={Object.entries(CONTACTED_PERSON_LABELS).map(([value, label]) => ({
                value,
                label,
              }))}
            />
            <Select
              label="Call Outcome"
              value={callOutcome}
              onChange={(e) => {
                const next = e.target.value as FollowUpCallOutcome;
                setCallOutcome(next);
                if (next === "promised_to_pay" || next === "partial_payment_promised") {
                  setCreatePromise(true);
                }
              }}
              options={Object.entries(CALL_OUTCOME_LABELS).map(([value, label]) => ({
                value,
                label,
              }))}
            />
            <Select
              label="Payment Delay Reason"
              value={delayReason}
              onChange={(e) => setDelayReason(e.target.value as FollowUpDelayReason)}
              options={Object.entries(DELAY_REASON_LABELS).map(([value, label]) => ({
                value,
                label,
              }))}
            />
          </div>

          {delayReason === "other" && (
            <Input
              label="Custom Reason"
              value={customDelayReason}
              onChange={(e) => setCustomDelayReason(e.target.value)}
              placeholder="Specify reason briefly"
            />
          )}

          <Textarea
            label="Discussion Notes"
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            rows={3}
            required
            placeholder="Neutral, factual summary of the conversation..."
          />

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <Input
              label="Next Action (optional)"
              value={nextAction}
              onChange={(e) => setNextAction(e.target.value)}
              placeholder="e.g. Call guardian if unpaid by evening"
            />
            {staffOptions.length > 0 && (
              <Select
                label="Assign To Staff"
                value={assignedTo}
                onChange={(e) => setAssignedTo(e.target.value)}
                options={[
                  { value: "", label: "Myself (default)" },
                  ...staffOptions.map((s) => ({ value: s.uid, label: s.name })),
                ]}
              />
            )}
          </div>

          {/* Payment Promise Section */}
          <div className="border-border bg-surface/60 space-y-3 rounded-xl border p-3.5">
            <label className="flex cursor-pointer items-center gap-2 text-xs font-semibold">
              <input
                type="checkbox"
                checked={createPromise}
                onChange={(e) => setCreatePromise(e.target.checked)}
                className="h-4 w-4 rounded"
              />
              Add Payment Promise (Commitment)
            </label>
            {createPromise && (
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <Input
                  label="Promised Amount (₹)"
                  type="number"
                  min={1}
                  step="1"
                  required={createPromise}
                  value={promisedAmountRupees}
                  onChange={(e) => setPromisedAmountRupees(e.target.value)}
                />
                <Input
                  label="Promised Payment Date"
                  type="date"
                  required={createPromise}
                  value={promiseDate}
                  onChange={(e) => setPromiseDate(e.target.value)}
                />
                <Select
                  label="Expected Payment Method"
                  value={preferredMethod}
                  onChange={(e) => setPreferredMethod(e.target.value)}
                  options={[
                    { value: "upi", label: "UPI" },
                    { value: "cash", label: "Cash" },
                    { value: "bank_transfer", label: "Bank Transfer" },
                    { value: "card", label: "Card" },
                  ]}
                />
                <Input
                  label="Remind Before (days)"
                  type="number"
                  min={0}
                  max={14}
                  value={remindBeforePromiseDays}
                  onChange={(e) => setRemindBeforePromiseDays(e.target.value)}
                />
                <div className="sm:col-span-2">
                  <Input
                    label="Promise Notes (optional)"
                    value={promiseNotes}
                    onChange={(e) => setPromiseNotes(e.target.value)}
                    placeholder="e.g. Father will pay via UPI after 5 PM"
                  />
                </div>
              </div>
            )}
          </div>

          {/* Reminder Section */}
          <div className="border-border space-y-3 rounded-xl border p-3.5">
            <div className="flex items-center justify-between">
              <span className="text-foreground text-xs font-semibold">
                Next Follow-up &amp; Reminder
              </span>
              <label className="flex cursor-pointer items-center gap-1.5 text-xs">
                <input
                  type="checkbox"
                  checked={reminderEnabled}
                  onChange={(e) => setReminderEnabled(e.target.checked)}
                />
                Reminder Enabled
              </label>
            </div>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <Input
                label="Next Follow-up Date"
                type="date"
                value={nextFollowUpDate}
                onChange={(e) => setNextFollowUpDate(e.target.value)}
              />
              <Input
                label="Reminder Time"
                type="time"
                value={reminderTime}
                onChange={(e) => setReminderTime(e.target.value)}
              />
              <Select
                label="Priority"
                value={reminderPriority}
                onChange={(e) => setReminderPriority(e.target.value as FollowUpPriority)}
                options={[
                  { value: "low", label: "Low" },
                  { value: "normal", label: "Normal" },
                  { value: "high", label: "High" },
                  { value: "urgent", label: "Urgent" },
                ]}
              />
            </div>
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="outline" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" loading={loading}>
              Save Follow-up
            </Button>
          </div>
        </form>
      </div>
    </div>
  );
}
