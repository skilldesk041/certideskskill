"use client";

import * as React from "react";
import { CheckCircle2, Plus, Save, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { DAY_LABELS } from "@/lib/attendance/helpers";
import type { AttendanceSettingsRecord } from "@/types/academic";

export function AttendanceSettingsTab({
  settings,
  canEdit,
  onSaved,
}: {
  settings: AttendanceSettingsRecord;
  canEdit: boolean;
  onSaved: (next: AttendanceSettingsRecord) => void;
}) {
  const [form, setForm] = React.useState(settings);
  const [holidayDate, setHolidayDate] = React.useState("");
  const [holidayName, setHolidayName] = React.useState("");
  const [saving, setSaving] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [message, setMessage] = React.useState<string | null>(null);

  const toggleDay = (idx: number) => {
    setForm((prev) => {
      const isWorking = prev.workingDays.includes(idx);
      const nextWorking = isWorking
        ? prev.workingDays.filter((d) => d !== idx)
        : [...prev.workingDays, idx].sort();
      if (nextWorking.length === 0) return prev;
      const nextHolidays = DAY_LABELS.map((d) => d.index).filter(
        (d) => !nextWorking.includes(d)
      );
      return { ...prev, workingDays: nextWorking, weeklyHolidays: nextHolidays };
    });
  };

  const addHoliday = () => {
    if (!holidayDate || !holidayName.trim()) return;
    setForm((prev) => ({
      ...prev,
      customHolidays: [
        ...prev.customHolidays.filter((h) => h.date !== holidayDate),
        { date: holidayDate, name: holidayName.trim() },
      ].sort((a, b) => a.date.localeCompare(b.date)),
    }));
    setHolidayDate("");
    setHolidayName("");
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError(null);
    setMessage(null);
    try {
      const res = await fetch("/api/institute/attendance/settings", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          minRequiredPercentage: form.minRequiredPercentage,
          workingDays: form.workingDays,
          weeklyHolidays: form.weeklyHolidays,
          customHolidays: form.customHolidays,
          enableLateStatus: form.enableLateStatus,
          lateCountsAsPresent: form.lateCountsAsPresent,
          leaveCountsInDenominator: form.leaveCountsInDenominator,
          allowPastDateEditing: form.allowPastDateEditing,
          pastDateEditWindowDays: form.pastDateEditWindowDays,
          requireCorrectionReason: form.requireCorrectionReason,
          consecutiveAbsenceThreshold: form.consecutiveAbsenceThreshold,
          lowAttendanceThreshold: form.lowAttendanceThreshold,
        }),
      });
      const json = (await res.json()) as {
        ok: boolean;
        data?: { settings: AttendanceSettingsRecord };
        error?: { message?: string };
      };
      if (!res.ok || !json.ok || !json.data) {
        throw new Error(json.error?.message || "Failed to save attendance settings.");
      }
      setForm(json.data.settings);
      onSaved(json.data.settings);
      setMessage("Attendance settings saved successfully.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to save settings.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <form onSubmit={handleSave} className="space-y-4">
      {error && (
        <p role="alert" className="bg-danger-soft text-danger rounded-lg p-3 text-sm">
          {error}
        </p>
      )}
      {message && (
        <p
          role="status"
          className="bg-success-soft text-success flex items-center gap-2 rounded-lg p-3 text-sm"
        >
          <CheckCircle2 className="h-4 w-4" />
          <span>{message}</span>
        </p>
      )}

      <div className="border-border bg-card space-y-5 rounded-xl border p-5 shadow-xs">
        <h3 className="text-foreground text-sm font-bold">
          Calculation &amp; Threshold Rules
        </h3>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
          <Input
            label="Minimum Required Attendance (%)"
            type="number"
            min={1}
            max={100}
            disabled={!canEdit}
            value={form.minRequiredPercentage}
            onChange={(e) =>
              setForm((p) => ({
                ...p,
                minRequiredPercentage: Number(e.target.value) || 75,
              }))
            }
          />
          <Input
            label="Low Attendance Alert (%)"
            type="number"
            min={1}
            max={100}
            disabled={!canEdit}
            value={form.lowAttendanceThreshold}
            onChange={(e) =>
              setForm((p) => ({
                ...p,
                lowAttendanceThreshold: Number(e.target.value) || 75,
              }))
            }
          />
          <Input
            label="Consecutive Absence Threshold (days)"
            type="number"
            min={1}
            max={30}
            disabled={!canEdit}
            value={form.consecutiveAbsenceThreshold}
            onChange={(e) =>
              setForm((p) => ({
                ...p,
                consecutiveAbsenceThreshold: Number(e.target.value) || 3,
              }))
            }
          />
        </div>

        <div className="space-y-2.5 text-sm">
          {[
            {
              key: "enableLateStatus" as const,
              label: "Enable Late (LT) attendance status",
            },
            {
              key: "lateCountsAsPresent" as const,
              label: "Count Late as Present in attendance percentage",
            },
            {
              key: "leaveCountsInDenominator" as const,
              label: "Include Leave days in percentage denominator",
            },
            {
              key: "allowPastDateEditing" as const,
              label: "Allow editing past-date attendance",
            },
            {
              key: "requireCorrectionReason" as const,
              label: "Require a correction reason when changing saved attendance",
            },
          ].map((item) => (
            <label
              key={item.key}
              className="flex cursor-pointer items-center gap-2.5 text-xs"
            >
              <input
                type="checkbox"
                disabled={!canEdit}
                checked={form[item.key]}
                onChange={(e) =>
                  setForm((p) => ({ ...p, [item.key]: e.target.checked }))
                }
              />
              <span className="text-foreground">{item.label}</span>
            </label>
          ))}
        </div>

        {form.allowPastDateEditing && (
          <div className="w-64">
            <Input
              label="Past-date Edit Window (days, 0 = unlimited)"
              type="number"
              min={0}
              max={365}
              disabled={!canEdit}
              value={form.pastDateEditWindowDays}
              onChange={(e) =>
                setForm((p) => ({
                  ...p,
                  pastDateEditWindowDays: Math.max(0, Number(e.target.value) || 0),
                }))
              }
            />
          </div>
        )}
      </div>

      <div className="border-border bg-card space-y-4 rounded-xl border p-5 shadow-xs">
        <h3 className="text-foreground text-sm font-bold">
          Working Days &amp; Weekly Off
        </h3>
        <div className="flex flex-wrap gap-2">
          {DAY_LABELS.map((d) => {
            const active = form.workingDays.includes(d.index);
            return (
              <button
                key={d.index}
                type="button"
                disabled={!canEdit}
                onClick={() => toggleDay(d.index)}
                className={`rounded-lg border px-3 py-1.5 text-xs font-semibold transition ${
                  active
                    ? "border-primary bg-primary-soft text-primary"
                    : "border-border bg-background text-muted"
                }`}
              >
                {d.short}
              </button>
            );
          })}
        </div>
        <p className="text-muted text-xs">
          Highlighted days are working days; unselected days are treated as weekly offs.
        </p>
      </div>

      <div className="border-border bg-card space-y-4 rounded-xl border p-5 shadow-xs">
        <h3 className="text-foreground text-sm font-bold">Custom Holidays</h3>
        {canEdit && (
          <div className="flex flex-wrap items-end gap-2">
            <div className="w-44">
              <Input
                label="Holiday Date"
                type="date"
                value={holidayDate}
                onChange={(e) => setHolidayDate(e.target.value)}
              />
            </div>
            <div className="min-w-[200px] flex-1">
              <Input
                label="Holiday Name"
                value={holidayName}
                onChange={(e) => setHolidayName(e.target.value)}
                placeholder="e.g. Republic Day, Diwali..."
              />
            </div>
            <Button
              type="button"
              size="sm"
              variant="outline"
              leftIcon={<Plus className="h-3.5 w-3.5" />}
              onClick={addHoliday}
            >
              Add Holiday
            </Button>
          </div>
        )}
        {form.customHolidays.length === 0 ? (
          <p className="text-muted text-xs">No custom holidays configured.</p>
        ) : (
          <ul className="divide-border divide-y text-xs">
            {form.customHolidays.map((h) => (
              <li
                key={h.date}
                className="flex items-center justify-between py-2"
              >
                <span>
                  <span className="font-mono font-semibold">{h.date}</span> — {h.name}
                </span>
                {canEdit && (
                  <button
                    type="button"
                    onClick={() =>
                      setForm((p) => ({
                        ...p,
                        customHolidays: p.customHolidays.filter(
                          (x) => x.date !== h.date
                        ),
                      }))
                    }
                    className="text-danger hover:underline"
                    aria-label={`Remove ${h.name}`}
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                )}
              </li>
            ))}
          </ul>
        )}
      </div>

      {canEdit && (
        <div className="flex justify-end">
          <Button
            type="submit"
            loading={saving}
            leftIcon={<Save className="h-4 w-4" />}
          >
            Save Settings
          </Button>
        </div>
      )}
    </form>
  );
}
