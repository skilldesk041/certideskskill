"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  Activity,
  Archive,
  ArrowRightLeft,
  BadgePercent,
  CalendarPlus,
  ChevronDown,
  Edit3,
  FileText,
  GraduationCap,
  IdCard,
  KeyRound,
  MessageCircle,
  PauseCircle,
  PlayCircle,
  Printer,
  RotateCcw,
  ShieldBan,
  ShieldCheck,
  Tag,
  UserCog,
  Wallet,
  X,
} from "lucide-react";
import { Button, buttonVariants } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge, StatusChip } from "@/components/ui/badge";
import {
  computeFeeWaiverImpact,
  isStudentEligibleForReactivation,
  LIFECYCLE_STATUSES,
  STUDENT_STATUS_META,
  STUDENT_TYPE_OPTIONS,
} from "@/lib/students/lifecycle";
import type { StudentRecord, StudentType } from "@/types/domain";
import type { StudentTypeChangePreview } from "@/services/student-lifecycle.service";

type ModalKey =
  | null
  | "status"
  | "type"
  | "tags"
  | "batch"
  | "course"
  | "extend"
  | "freeze"
  | "waiver"
  | "reactivate"
  | "archive"
  | "id_card"
  | "reset_password"
  | "portal_access";

interface CatalogCourse {
  id: string;
  name: string;
  code?: string;
  feePaise?: number;
  totalFeePaise?: number;
  durationMonths?: number;
  status?: string;
}

interface CatalogBatch {
  id: string;
  name: string;
  courseId?: string;
  courseName?: string;
  timing?: string;
  status?: string;
}

interface Props {
  student: StudentRecord;
  instituteName: string;
  pendingFeePaise: number;
  collectUrl: string;
  whatsappUrl: string | null;
  canEdit: boolean;
  canCollectFee: boolean;
  canFeesRead: boolean;
  canCommunicate: boolean;
  canIssueCert: boolean;
  mode: "header" | "panel";
}

function ModalShell({
  title,
  description,
  onClose,
  children,
}: {
  title: string;
  description?: string;
  onClose: () => void;
  children: React.ReactNode;
}) {
  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={title}
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-4 backdrop-blur-xs"
      onClick={onClose}
    >
      <div
        className="border-border bg-card max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-2xl border p-5 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="mb-4 flex items-start justify-between gap-3">
          <div>
            <h3 className="text-foreground text-base font-bold">{title}</h3>
            {description && <p className="text-muted mt-0.5 text-xs">{description}</p>}
          </div>
          <button
            type="button"
            aria-label="Close dialog"
            onClick={onClose}
            className="text-muted hover:bg-surface hover:text-foreground cursor-pointer rounded-lg p-1"
          >
            <X className="size-4" />
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}

const inr = (paise: number) =>
  new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: "INR",
    maximumFractionDigits: 2,
  }).format(paise / 100);

export function StudentLifecycleActions({
  student,
  instituteName,
  pendingFeePaise,
  collectUrl,
  whatsappUrl,
  canEdit,
  canCollectFee,
  canFeesRead,
  canCommunicate,
  canIssueCert,
  mode,
}: Props) {
  const router = useRouter();
  const base = "/institute/students/" + encodeURIComponent(student.id);
  const studentParam = "?studentId=" + encodeURIComponent(student.id);
  const eligibleReactivate = isStudentEligibleForReactivation(student.status);

  const [menuOpen, setMenuOpen] = React.useState(false);
  const [modal, setModal] = React.useState<ModalKey>(null);
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [success, setSuccess] = React.useState<string | null>(null);
  const [tempPassword, setTempPassword] = React.useState<string | null>(null);

  // Lazy-loaded catalog for batch/course transfer modals
  const [courses, setCourses] = React.useState<CatalogCourse[]>([]);
  const [batches, setBatches] = React.useState<CatalogBatch[]>([]);
  const [catalogLoaded, setCatalogLoaded] = React.useState(false);
  const [catalogLoading, setCatalogLoading] = React.useState(false);
  const [catalogError, setCatalogError] = React.useState<string | null>(null);

  // Form states
  const today = new Date().toISOString().slice(0, 10);
  const [nextStatus, setNextStatus] = React.useState(student.status);
  const [effectiveDate, setEffectiveDate] = React.useState(today);
  const [reason, setReason] = React.useState("");
  const [remarks, setRemarks] = React.useState("");
  const [leaveStartDate, setLeaveStartDate] = React.useState(today);
  const [expectedReturnDate, setExpectedReturnDate] = React.useState("");
  const [leaveFeePolicy, setLeaveFeePolicy] = React.useState<"pause" | "continue">(
    "pause"
  );
  const [completionDate, setCompletionDate] = React.useState(today);
  const [portalDisabled, setPortalDisabled] = React.useState(true);
  const [seatRetained, setSeatRetained] = React.useState(true);

  const [studentType, setStudentType] = React.useState<StudentType>(
    student.studentType ?? "regular"
  );
  const [certificateFee, setCertificateFee] = React.useState("");
  const [typePreview, setTypePreview] = React.useState<StudentTypeChangePreview | null>(
    null
  );
  const convertingToCertificate =
    studentType === "certificate_only" && student.studentType !== "certificate_only";
  const [tagsText, setTagsText] = React.useState((student.tags ?? []).join(", "));

  const [selectedBatchId, setSelectedBatchId] = React.useState(student.batchId ?? "");
  const [selectedBatchName, setSelectedBatchName] = React.useState(student.batchName);
  const [selectedCourseId, setSelectedCourseId] = React.useState(student.courseId ?? "");
  const [selectedCourseName, setSelectedCourseName] = React.useState(student.courseName);
  const [newEndDate, setNewEndDate] = React.useState(student.sessionToDate ?? "");
  const [adjustFeeRupees, setAdjustFeeRupees] = React.useState("0");

  const [waiverType, setWaiverType] = React.useState<"partial" | "full">("partial");
  const [waiverRupees, setWaiverRupees] = React.useState("");
  const [waiverIdempotencyKey, setWaiverIdempotencyKey] = React.useState("");
  const [resumeFees, setResumeFees] = React.useState(true);
  const [restorePortal, setRestorePortal] = React.useState(true);

  const menuRef = React.useRef<HTMLDivElement>(null);

  React.useEffect(() => {
    if (!menuOpen) return;
    const onDown = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setMenuOpen(false);
      }
    };
    document.addEventListener("mousedown", onDown);
    return () => document.removeEventListener("mousedown", onDown);
  }, [menuOpen]);

  const ensureCatalog = React.useCallback(async () => {
    if (catalogLoaded) return;
    setCatalogLoading(true);
    setCatalogError(null);
    try {
      const res = await fetch(
        `/api/institute/students/${encodeURIComponent(student.id)}/lifecycle?section=catalog`
      );
      const json = (await res.json()) as {
        data?: { courses?: CatalogCourse[]; batches?: CatalogBatch[] };
        error?: { message?: string };
      };
      if (!res.ok) {
        setCatalogError(json.error?.message ?? "Could not load courses/batches.");
        return;
      }
      setCourses((json.data?.courses ?? []).filter((c) => c.status !== "deleted"));
      setBatches((json.data?.batches ?? []).filter((b) => b.status !== "archived"));
      setCatalogLoaded(true);
    } catch {
      setCatalogError("Network error while loading courses and batches.");
    } finally {
      setCatalogLoading(false);
    }
  }, [catalogLoaded, student.id]);

  function openModal(key: ModalKey) {
    setMenuOpen(false);
    setError(null);
    setSuccess(null);
    setTempPassword(null);
    setReason("");
    setRemarks("");
    setModal(key);
    if (key === "type") {
      setStudentType(student.studentType ?? "regular");
      setCertificateFee("");
      setTypePreview(null);
    }
    if (key === "waiver") {
      setWaiverIdempotencyKey(
        `${student.id}_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`
      );
    }
    if (key === "batch" || key === "course" || key === "reactivate") {
      void ensureCatalog();
    }
  }

  function closeModal() {
    setModal(null);
    setError(null);
    setSuccess(null);
    setTempPassword(null);
  }

  async function callLifecycle(payload: Record<string, unknown>, okMsg: string) {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(
        `/api/institute/students/${encodeURIComponent(student.id)}/lifecycle`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payload),
        }
      );
      const json = (await res.json()) as { error?: { message?: string } };
      if (!res.ok) {
        setError(json.error?.message ?? "Operation failed.");
        return false;
      }
      setSuccess(okMsg);
      router.refresh();
      return true;
    } catch {
      setError("Network error. Please try again.");
      return false;
    } finally {
      setBusy(false);
    }
  }

  async function submitStatusChange(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(
        `/api/institute/students/${encodeURIComponent(student.id)}/status`,
        {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            status: nextStatus,
            effectiveDate,
            reason,
            remarks: remarks || undefined,
            ...(nextStatus === "on_leave"
              ? {
                  leaveStartDate,
                  expectedReturnDate: expectedReturnDate || undefined,
                  leaveFeePolicy,
                }
              : {}),
            ...(nextStatus === "completed" ? { completionDate } : {}),
            ...(nextStatus === "dropped" || nextStatus === "suspended"
              ? { portalAccessDisabled: portalDisabled, seatRetained }
              : {}),
          }),
        }
      );
      const json = (await res.json()) as { error?: { message?: string } };
      if (!res.ok) {
        setError(json.error?.message ?? "Could not update status.");
        return;
      }
      setSuccess(`Status updated to ${nextStatus.replace(/_/g, " ")}.`);
      router.refresh();
    } catch {
      setError("Network error. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  async function submitResetPassword() {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(
        `/api/institute/students/${encodeURIComponent(student.id)}`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ action: "reset_password" }),
        }
      );
      const json = (await res.json()) as {
        data?: { reset?: { temporaryPassword?: string } };
        error?: { message?: string };
      };
      if (!res.ok) {
        setError(json.error?.message ?? "Could not reset password.");
        return;
      }
      setTempPassword(json.data?.reset?.temporaryPassword ?? null);
      setSuccess("Temporary password generated.");
    } catch {
      setError("Network error. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  const waiverPreview = computeFeeWaiverImpact(
    pendingFeePaise,
    waiverType === "full"
      ? pendingFeePaise
      : Math.round((Number(waiverRupees) || 0) * 100)
  );

  const portalIsEnabled = student.portalAccessEnabled ?? student.status === "active";

  const secondaryMenuItems = [
    ...(canEdit
      ? [
          {
            label: "Change Status",
            icon: Activity,
            onClick: () => openModal("status"),
          },
          ...(eligibleReactivate
            ? [
                {
                  label: "Reactivate / Rejoin",
                  icon: RotateCcw,
                  onClick: () => openModal("reactivate"),
                },
              ]
            : []),
          {
            label: "Change Student Type",
            icon: UserCog,
            onClick: () => openModal("type"),
          },
          {
            label: "Edit Tags",
            icon: Tag,
            onClick: () => openModal("tags"),
          },
          {
            label: "Change Batch",
            icon: ArrowRightLeft,
            onClick: () => openModal("batch"),
          },
          {
            label: "Change Course",
            icon: GraduationCap,
            onClick: () => openModal("course"),
          },
          {
            label: "Extend Duration",
            icon: CalendarPlus,
            onClick: () => openModal("extend"),
          },
        ]
      : []),
    ...(canCollectFee
      ? [
          {
            label: student.feeFrozen ? "Unfreeze Fees" : "Freeze Fees",
            icon: student.feeFrozen ? PlayCircle : PauseCircle,
            onClick: () => openModal("freeze"),
          },
          {
            label: "Apply Fee Waiver",
            icon: BadgePercent,
            onClick: () => openModal("waiver"),
          },
        ]
      : []),
    {
      label: "Student ID Card",
      icon: IdCard,
      onClick: () => openModal("id_card"),
    },
    ...(canEdit
      ? [
          {
            label: "Reset Password",
            icon: KeyRound,
            onClick: () => openModal("reset_password"),
          },
          {
            label: portalIsEnabled ? "Disable Portal Access" : "Enable Portal Access",
            icon: portalIsEnabled ? ShieldBan : ShieldCheck,
            onClick: () => openModal("portal_access"),
          },
          ...(student.status !== "deleted"
            ? [
                {
                  label: "Archive Student",
                  icon: Archive,
                  onClick: () => openModal("archive"),
                  danger: true,
                },
              ]
            : []),
        ]
      : []),
  ];

  const dialogs = (
    <>
      {modal === "status" && (
        <ModalShell
          title="Manage Student Status"
          description={`Current status: ${STUDENT_STATUS_META[student.status]?.label ?? student.status}`}
          onClose={closeModal}
        >
          <form onSubmit={submitStatusChange} className="space-y-3 text-sm">
            <label className="block font-medium">
              New status
              <select
                value={nextStatus}
                onChange={(e) => setNextStatus(e.target.value as StudentRecord["status"])}
                className="border-border bg-background mt-1 block w-full rounded-lg border px-3 py-2 text-sm"
              >
                {LIFECYCLE_STATUSES.map((st) => (
                  <option key={st} value={st}>
                    {STUDENT_STATUS_META[st].label}
                  </option>
                ))}
              </select>
            </label>
            <Input
              type="date"
              label="Effective date"
              value={effectiveDate}
              onChange={(e) => setEffectiveDate(e.target.value)}
              required
            />
            {nextStatus === "on_leave" && (
              <div className="border-border bg-surface grid grid-cols-1 gap-3 rounded-xl border p-3 sm:grid-cols-2">
                <Input
                  type="date"
                  label="Leave start date"
                  value={leaveStartDate}
                  onChange={(e) => setLeaveStartDate(e.target.value)}
                  required
                />
                <Input
                  type="date"
                  label="Expected return date"
                  value={expectedReturnDate}
                  onChange={(e) => setExpectedReturnDate(e.target.value)}
                />
                <label className="block text-xs font-medium sm:col-span-2">
                  Fee policy during leave
                  <select
                    value={leaveFeePolicy}
                    onChange={(e) =>
                      setLeaveFeePolicy(e.target.value as "pause" | "continue")
                    }
                    className="border-border bg-background mt-1 block w-full rounded-lg border px-3 py-2 text-sm"
                  >
                    <option value="pause">Pause future recurring fees</option>
                    <option value="continue">Continue recurring fees</option>
                  </select>
                </label>
              </div>
            )}
            {nextStatus === "completed" && (
              <Input
                type="date"
                label="Actual completion date"
                value={completionDate}
                onChange={(e) => setCompletionDate(e.target.value)}
                required
              />
            )}
            {(nextStatus === "dropped" || nextStatus === "suspended") && (
              <div className="border-border bg-surface space-y-2 rounded-xl border p-3 text-xs">
                <label className="flex items-center gap-2">
                  <input
                    type="checkbox"
                    checked={portalDisabled}
                    onChange={(e) => setPortalDisabled(e.target.checked)}
                  />
                  Restrict student portal login access
                </label>
                {nextStatus === "suspended" && (
                  <label className="flex items-center gap-2">
                    <input
                      type="checkbox"
                      checked={seatRetained}
                      onChange={(e) => setSeatRetained(e.target.checked)}
                    />
                    Retain batch seat while suspended
                  </label>
                )}
                {nextStatus === "dropped" && (
                  <p className="text-muted">
                    Future recurring fees stop from the effective date. Existing dues and
                    payment records are preserved.
                  </p>
                )}
              </div>
            )}
            <Input
              label="Reason"
              placeholder="Explain why status is changing..."
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              required={STUDENT_STATUS_META[nextStatus]?.requiresReason}
            />
            <label className="block text-xs font-medium">
              Remarks (optional)
              <textarea
                rows={2}
                value={remarks}
                onChange={(e) => setRemarks(e.target.value)}
                className="border-border bg-background mt-1 block w-full rounded-lg border p-2 text-sm"
              />
            </label>
            {error && <p className="text-danger text-xs">{error}</p>}
            {success && <p className="text-success text-xs">{success}</p>}
            <div className="flex justify-end gap-2 pt-2">
              <Button type="button" variant="outline" size="sm" onClick={closeModal}>
                Cancel
              </Button>
              <Button type="submit" size="sm" loading={busy}>
                Confirm status change
              </Button>
            </div>
          </form>
        </ModalShell>
      )}

      {modal === "type" && (
        <ModalShell
          title="Change Student Type"
          description="Student type is independent of enrollment status."
          onClose={closeModal}
        >
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              const payload = { action: "change_type", studentType, reason };
              if (!convertingToCertificate) {
                await callLifecycle(payload, "Student type updated.");
                return;
              }
              const certificateFeePaise = Math.round(Number(certificateFee) * 100);
              if (typePreview) {
                setTypePreview(null);
                await callLifecycle(
                  {
                    ...payload,
                    certificateFeePaise,
                    confirmationVersion: typePreview.version,
                  },
                  "Student type updated."
                );
                return;
              }
              setBusy(true);
              setError(null);
              try {
                const response = await fetch(
                  `/api/institute/students/${encodeURIComponent(student.id)}/lifecycle`,
                  {
                    method: "POST",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({
                      ...payload,
                      certificateFeePaise,
                      preview: true,
                    }),
                  }
                );
                const json = await response.json();
                if (!response.ok || !json.data?.preview)
                  throw new Error(
                    json.error?.message || "Unable to preview financial changes."
                  );
                setTypePreview(json.data.preview);
              } catch (cause) {
                setError(
                  cause instanceof Error
                    ? cause.message
                    : "Unable to preview financial changes."
                );
              } finally {
                setBusy(false);
              }
            }}
            className="space-y-3 text-sm"
          >
            <div className="space-y-2">
              {STUDENT_TYPE_OPTIONS.map((opt) => (
                <label
                  key={opt.value}
                  className="border-border hover:bg-surface flex cursor-pointer items-start gap-2.5 rounded-xl border p-3"
                >
                  <input
                    type="radio"
                    name="studentType"
                    value={opt.value}
                    checked={studentType === opt.value}
                    onChange={() => {
                      setStudentType(opt.value);
                      setTypePreview(null);
                    }}
                    className="mt-1"
                  />
                  <span>
                    <strong className="block text-sm">{opt.label}</strong>
                    <span className="text-muted text-xs">{opt.description}</span>
                  </span>
                </label>
              ))}
            </div>
            {convertingToCertificate && (
              <Input
                label="One-time certificate fee (₹)"
                type="number"
                min="0"
                max="1000000"
                step="0.01"
                required
                value={certificateFee}
                onChange={(event) => {
                  setCertificateFee(event.target.value);
                  setTypePreview(null);
                }}
              />
            )}
            {typePreview && (
              <div
                className="border-border bg-surface space-y-1 rounded-lg border p-3"
                role="status"
              >
                <p>
                  Current course balance ₹
                  {(typePreview.currentPendingPaise / 100).toFixed(2)}
                </p>
                <p>
                  One-time certificate balance after conversion ₹
                  {(typePreview.newPendingPaise / 100).toFixed(2)}
                </p>
                <p>
                  Previous payments kept ₹
                  {(typePreview.preservedPaidPaise / 100).toFixed(2)}
                </p>
                <p>
                  The student will leave their assigned batch. Unpaid course installments
                  will be removed, and payment and receipt history will be preserved.
                </p>
              </div>
            )}
            <Input
              label="Reason (optional)"
              value={reason}
              onChange={(e) => setReason(e.target.value)}
            />
            {error && <p className="text-danger text-xs">{error}</p>}
            {success && <p className="text-success text-xs">{success}</p>}
            <div className="flex justify-end gap-2 pt-2">
              <Button type="button" variant="outline" size="sm" onClick={closeModal}>
                Close
              </Button>
              <Button type="submit" size="sm" loading={busy}>
                {typePreview
                  ? "Confirm conversion"
                  : convertingToCertificate
                    ? "Preview financial changes"
                    : "Save type"}
              </Button>
            </div>
          </form>
        </ModalShell>
      )}

      {modal === "tags" && (
        <ModalShell
          title="Manage Student Tags"
          description="Add comma-separated labels (e.g. Scholarship, Top Performer, Morning)."
          onClose={closeModal}
        >
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              const tags = tagsText
                .split(",")
                .map((t) => t.trim())
                .filter(Boolean);
              await callLifecycle({ action: "update_tags", tags }, "Student tags saved.");
            }}
            className="space-y-3 text-sm"
          >
            <Input
              label="Tags (comma-separated, max 12)"
              value={tagsText}
              onChange={(e) => setTagsText(e.target.value)}
              placeholder="Scholarship, Morning Batch, Placement Ready"
            />
            {error && <p className="text-danger text-xs">{error}</p>}
            {success && <p className="text-success text-xs">{success}</p>}
            <div className="flex justify-end gap-2 pt-2">
              <Button type="button" variant="outline" size="sm" onClick={closeModal}>
                Close
              </Button>
              <Button type="submit" size="sm" loading={busy}>
                Save tags
              </Button>
            </div>
          </form>
        </ModalShell>
      )}

      {modal === "batch" && (
        <ModalShell
          title="Transfer Batch"
          description="Historical attendance and payment records are preserved."
          onClose={closeModal}
        >
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              await callLifecycle(
                {
                  action: "transfer_batch",
                  batchId: selectedBatchId || null,
                  batchName: selectedBatchName,
                  effectiveDate,
                  reason,
                },
                "Student transferred to new batch."
              );
            }}
            className="space-y-3 text-sm"
          >
            <label className="block font-medium">
              Select batch
              <select
                value={selectedBatchId}
                onChange={(e) => {
                  const val = e.target.value;
                  setSelectedBatchId(val);
                  const b = batches.find((item) => item.id === val);
                  if (b) setSelectedBatchName(b.name);
                }}
                disabled={catalogLoading}
                className="border-border bg-background mt-1 block w-full rounded-lg border px-3 py-2 text-sm disabled:opacity-60"
              >
                <option value="">
                  {catalogLoading
                    ? "Loading batches..."
                    : batches.length > 0
                      ? "— Choose a batch —"
                      : "— No saved batches (enter custom below) —"}
                </option>
                {batches.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.name}
                    {b.timing ? ` (${b.timing})` : ""}
                    {b.courseName ? ` · ${b.courseName}` : ""}
                  </option>
                ))}
              </select>
            </label>
            {catalogError && <p className="text-danger text-xs">{catalogError}</p>}
            {!selectedBatchId && (
              <Input
                label="Custom batch name"
                value={selectedBatchName}
                onChange={(e) => setSelectedBatchName(e.target.value)}
                required
              />
            )}
            <Input
              type="date"
              label="Effective date"
              value={effectiveDate}
              onChange={(e) => setEffectiveDate(e.target.value)}
              required
            />
            <Input
              label="Reason"
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              required
            />
            {error && <p className="text-danger text-xs">{error}</p>}
            {success && <p className="text-success text-xs">{success}</p>}
            <div className="flex justify-end gap-2 pt-2">
              <Button type="button" variant="outline" size="sm" onClick={closeModal}>
                Close
              </Button>
              <Button type="submit" size="sm" loading={busy}>
                Transfer batch
              </Button>
            </div>
          </form>
        </ModalShell>
      )}

      {modal === "course" && (
        <ModalShell
          title="Transfer Course"
          description="Preserves all historical enrollment, attendance, marksheet, and payment records."
          onClose={closeModal}
        >
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              await callLifecycle(
                {
                  action: "transfer_course",
                  courseId: selectedCourseId || null,
                  courseName: selectedCourseName,
                  batchId: selectedBatchId || null,
                  batchName: selectedBatchName || undefined,
                  sessionToDate: newEndDate || undefined,
                  adjustFeePaise: Math.round((Number(adjustFeeRupees) || 0) * 100),
                  effectiveDate,
                  reason,
                },
                "Course transfer completed."
              );
            }}
            className="space-y-3 text-sm"
          >
            <label className="block font-medium">
              Select new course
              <select
                value={selectedCourseId}
                onChange={(e) => {
                  const val = e.target.value;
                  setSelectedCourseId(val);
                  const c = courses.find((item) => item.id === val);
                  if (c) setSelectedCourseName(c.name);
                }}
                disabled={catalogLoading}
                className="border-border bg-background mt-1 block w-full rounded-lg border px-3 py-2 text-sm disabled:opacity-60"
              >
                <option value="">
                  {catalogLoading
                    ? "Loading courses..."
                    : courses.length > 0
                      ? "— Choose a course —"
                      : "— No saved courses (enter custom below) —"}
                </option>
                {courses.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                    {c.code ? ` (${c.code})` : ""}
                    {typeof c.feePaise === "number" ? ` · ${inr(c.feePaise)}` : ""}
                  </option>
                ))}
              </select>
            </label>
            {!selectedCourseId && (
              <Input
                label="Custom course name"
                value={selectedCourseName}
                onChange={(e) => setSelectedCourseName(e.target.value)}
                required
              />
            )}
            <label className="block font-medium">
              Select target batch
              <select
                value={selectedBatchId}
                onChange={(e) => {
                  const val = e.target.value;
                  setSelectedBatchId(val);
                  const b = batches.find((item) => item.id === val);
                  if (b) setSelectedBatchName(b.name);
                }}
                disabled={catalogLoading}
                className="border-border bg-background mt-1 block w-full rounded-lg border px-3 py-2 text-sm disabled:opacity-60"
              >
                <option value="">
                  {catalogLoading
                    ? "Loading batches..."
                    : batches.length > 0
                      ? "— Keep current / choose batch —"
                      : "— No saved batches —"}
                </option>
                {batches.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.name}
                    {b.timing ? ` (${b.timing})` : ""}
                    {b.courseName ? ` · ${b.courseName}` : ""}
                  </option>
                ))}
              </select>
            </label>
            {catalogError && <p className="text-danger text-xs">{catalogError}</p>}
            <Input
              type="date"
              label="New course end date (optional)"
              value={newEndDate}
              onChange={(e) => setNewEndDate(e.target.value)}
            />
            {canCollectFee && (
              <Input
                type="number"
                step="1"
                label="Fee adjustment (₹, positive to add, negative to reduce)"
                value={adjustFeeRupees}
                onChange={(e) => setAdjustFeeRupees(e.target.value)}
              />
            )}
            <div className="border-border bg-surface rounded-xl border p-3 text-xs">
              <p className="font-semibold">Impact Preview</p>
              <p className="text-muted mt-1">
                From: <strong>{student.courseName || "Unassigned"}</strong> → To:{" "}
                <strong>{selectedCourseName || "—"}</strong>
              </p>
              <p className="text-muted">
                Current remaining fee: {inr(pendingFeePaise)} · Adjustment:{" "}
                {inr(Math.round((Number(adjustFeeRupees) || 0) * 100))}
              </p>
            </div>
            <Input
              label="Reason"
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              required
            />
            {error && <p className="text-danger text-xs">{error}</p>}
            {success && <p className="text-success text-xs">{success}</p>}
            <div className="flex justify-end gap-2 pt-2">
              <Button type="button" variant="outline" size="sm" onClick={closeModal}>
                Close
              </Button>
              <Button type="submit" size="sm" loading={busy}>
                Confirm transfer
              </Button>
            </div>
          </form>
        </ModalShell>
      )}

      {modal === "extend" && (
        <ModalShell
          title="Extend Course Duration"
          description="Updates scheduled end date and logs enrollment history."
          onClose={closeModal}
        >
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              await callLifecycle(
                {
                  action: "extend_duration",
                  newEndDate,
                  additionalFeePaise: Math.max(
                    0,
                    Math.round((Number(adjustFeeRupees) || 0) * 100)
                  ),
                  reason,
                },
                "Course duration extended."
              );
            }}
            className="space-y-3 text-sm"
          >
            <p className="text-muted text-xs">
              Current end date: <strong>{student.sessionToDate || "Not set"}</strong>
            </p>
            <Input
              type="date"
              label="New end date"
              value={newEndDate}
              onChange={(e) => setNewEndDate(e.target.value)}
              required
            />
            {canCollectFee && (
              <Input
                type="number"
                min="0"
                step="1"
                label="Additional extension fee (₹, optional)"
                value={adjustFeeRupees}
                onChange={(e) => setAdjustFeeRupees(e.target.value)}
              />
            )}
            <Input
              label="Reason"
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              required
            />
            {error && <p className="text-danger text-xs">{error}</p>}
            {success && <p className="text-success text-xs">{success}</p>}
            <div className="flex justify-end gap-2 pt-2">
              <Button type="button" variant="outline" size="sm" onClick={closeModal}>
                Close
              </Button>
              <Button type="submit" size="sm" loading={busy}>
                Extend duration
              </Button>
            </div>
          </form>
        </ModalShell>
      )}

      {modal === "freeze" && (
        <ModalShell
          title={student.feeFrozen ? "Unfreeze Student Fees" : "Freeze Student Fees"}
          description="Freezing pauses future fee generation while preserving existing dues and payment history."
          onClose={closeModal}
        >
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              await callLifecycle(
                { action: "freeze_fees", frozen: !student.feeFrozen, reason },
                student.feeFrozen ? "Fees unfrozen." : "Fees frozen."
              );
            }}
            className="space-y-3 text-sm"
          >
            <Input
              label="Reason"
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              required
            />
            {error && <p className="text-danger text-xs">{error}</p>}
            {success && <p className="text-success text-xs">{success}</p>}
            <div className="flex justify-end gap-2 pt-2">
              <Button type="button" variant="outline" size="sm" onClick={closeModal}>
                Cancel
              </Button>
              <Button type="submit" size="sm" loading={busy}>
                {student.feeFrozen ? "Unfreeze fees" : "Freeze fees"}
              </Button>
            </div>
          </form>
        </ModalShell>
      )}

      {modal === "waiver" && (
        <ModalShell
          title="Apply Fee Waiver"
          description="Records an authorized waiver adjustment without deleting historical payment transactions."
          onClose={closeModal}
        >
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              if (!waiverPreview.valid) {
                setError(waiverPreview.error ?? "Invalid waiver amount.");
                return;
              }
              await callLifecycle(
                {
                  action: "apply_waiver",
                  waiverType,
                  amountPaise: waiverPreview.appliedPaise,
                  reason,
                  idempotencyKey: waiverIdempotencyKey || `${student.id}_${waiverType}`,
                },
                `Waiver of ${inr(waiverPreview.appliedPaise)} applied.`
              );
            }}
            className="space-y-3 text-sm"
          >
            <div className="border-border bg-surface rounded-xl border p-3 text-xs">
              Current remaining fee: <strong>{inr(pendingFeePaise)}</strong>
            </div>
            <div className="flex gap-4 text-sm">
              <label className="flex items-center gap-2">
                <input
                  type="radio"
                  checked={waiverType === "partial"}
                  onChange={() => setWaiverType("partial")}
                />
                Partial waiver
              </label>
              <label className="flex items-center gap-2">
                <input
                  type="radio"
                  checked={waiverType === "full"}
                  onChange={() => setWaiverType("full")}
                />
                Full waiver
              </label>
            </div>
            {waiverType === "partial" && (
              <Input
                type="number"
                min="1"
                step="1"
                label="Waiver amount (₹)"
                value={waiverRupees}
                onChange={(e) => setWaiverRupees(e.target.value)}
                required
              />
            )}
            <div className="border-border bg-surface rounded-xl border p-3 text-xs">
              {waiverPreview.valid ? (
                <span>
                  Waiver: <strong>{inr(waiverPreview.appliedPaise)}</strong> · Remaining
                  after waiver: <strong>{inr(waiverPreview.remainingPaise)}</strong>
                </span>
              ) : (
                <span className="text-muted">{waiverPreview.error}</span>
              )}
            </div>
            <Input
              label="Authorization reason"
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              required
            />
            {error && <p className="text-danger text-xs">{error}</p>}
            {success && <p className="text-success text-xs">{success}</p>}
            <div className="flex justify-end gap-2 pt-2">
              <Button type="button" variant="outline" size="sm" onClick={closeModal}>
                Close
              </Button>
              <Button
                type="submit"
                size="sm"
                loading={busy}
                disabled={!waiverPreview.valid}
              >
                Apply waiver
              </Button>
            </div>
          </form>
        </ModalShell>
      )}

      {modal === "reactivate" && (
        <ModalShell
          title="Reactivate / Rejoin Student"
          description="Restores the existing student record without creating duplicate enrollments or fee installments."
          onClose={closeModal}
        >
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              await callLifecycle(
                {
                  action: "reactivate",
                  effectiveDate,
                  batchId: selectedBatchId || null,
                  batchName: selectedBatchName || undefined,
                  restorePortalAccess: restorePortal,
                  resumeFees,
                  reason,
                },
                "Student reactivated successfully."
              );
            }}
            className="space-y-3 text-sm"
          >
            <Input
              type="date"
              label="Rejoin effective date"
              value={effectiveDate}
              onChange={(e) => setEffectiveDate(e.target.value)}
              required
            />
            <label className="block font-medium">
              Select batch
              <select
                value={selectedBatchId}
                onChange={(e) => {
                  const val = e.target.value;
                  setSelectedBatchId(val);
                  const b = batches.find((item) => item.id === val);
                  if (b) setSelectedBatchName(b.name);
                }}
                disabled={catalogLoading}
                className="border-border bg-background mt-1 block w-full rounded-lg border px-3 py-2 text-sm disabled:opacity-60"
              >
                <option value="">
                  {catalogLoading
                    ? "Loading batches..."
                    : "— Keep current / choose batch —"}
                </option>
                {batches.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.name}
                    {b.timing ? ` (${b.timing})` : ""}
                  </option>
                ))}
              </select>
            </label>
            <label className="flex items-center gap-2 text-xs">
              <input
                type="checkbox"
                checked={restorePortal}
                onChange={(e) => setRestorePortal(e.target.checked)}
              />
              Restore student portal access
            </label>
            <label className="flex items-center gap-2 text-xs">
              <input
                type="checkbox"
                checked={resumeFees}
                onChange={(e) => setResumeFees(e.target.checked)}
              />
              Resume recurring fee tracking
            </label>
            <div className="border-border bg-surface rounded-xl border p-3 text-xs">
              Impact: Existing dues ({inr(pendingFeePaise)}) and all past records stay
              intact. No duplicate installments will be created.
            </div>
            <Input
              label="Reason"
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              required
            />
            {error && <p className="text-danger text-xs">{error}</p>}
            {success && <p className="text-success text-xs">{success}</p>}
            <div className="flex justify-end gap-2 pt-2">
              <Button type="button" variant="outline" size="sm" onClick={closeModal}>
                Cancel
              </Button>
              <Button type="submit" size="sm" loading={busy}>
                Reactivate student
              </Button>
            </div>
          </form>
        </ModalShell>
      )}

      {modal === "archive" && (
        <ModalShell
          title="Archive Student Record"
          description="Soft-archives the student, disables portal access, and preserves all financial and academic history."
          onClose={closeModal}
        >
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              await callLifecycle({ action: "archive", reason }, "Student archived.");
            }}
            className="space-y-3 text-sm"
          >
            <Input
              label="Archive reason"
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              required
            />
            {error && <p className="text-danger text-xs">{error}</p>}
            {success && <p className="text-success text-xs">{success}</p>}
            <div className="flex justify-end gap-2 pt-2">
              <Button type="button" variant="outline" size="sm" onClick={closeModal}>
                Cancel
              </Button>
              <Button type="submit" size="sm" variant="destructive" loading={busy}>
                Confirm archive
              </Button>
            </div>
          </form>
        </ModalShell>
      )}

      {modal === "reset_password" && (
        <ModalShell
          title="Reset Student Password"
          description="Generates a new temporary login password for this student."
          onClose={closeModal}
        >
          <div className="space-y-3 text-sm">
            {tempPassword ? (
              <div className="border-border bg-surface rounded-xl border p-3">
                <p className="text-muted text-xs">Temporary password:</p>
                <p className="mt-1 font-mono text-base font-bold select-all">
                  {tempPassword}
                </p>
              </div>
            ) : (
              <p className="text-muted text-xs">
                Confirm resetting the password for <strong>{student.fullName}</strong> (
                {student.studentCode}).
              </p>
            )}
            {error && <p className="text-danger text-xs">{error}</p>}
            {success && <p className="text-success text-xs">{success}</p>}
            <div className="flex justify-end gap-2 pt-2">
              <Button type="button" variant="outline" size="sm" onClick={closeModal}>
                Close
              </Button>
              {!tempPassword && (
                <Button size="sm" loading={busy} onClick={submitResetPassword}>
                  Reset password
                </Button>
              )}
            </div>
          </div>
        </ModalShell>
      )}

      {modal === "portal_access" && (
        <ModalShell
          title={portalIsEnabled ? "Disable Portal Access" : "Enable Portal Access"}
          description={
            portalIsEnabled
              ? "Student will be signed out and blocked from portal login."
              : "Student will regain access to the Student Portal."
          }
          onClose={closeModal}
        >
          <div className="space-y-3 text-sm">
            <Input
              label="Reason"
              value={reason}
              onChange={(e) => setReason(e.target.value)}
            />
            {error && <p className="text-danger text-xs">{error}</p>}
            {success && <p className="text-success text-xs">{success}</p>}
            <div className="flex justify-end gap-2 pt-2">
              <Button type="button" variant="outline" size="sm" onClick={closeModal}>
                Cancel
              </Button>
              <Button
                size="sm"
                loading={busy}
                onClick={async () => {
                  const res = await fetch(
                    `/api/institute/students/${encodeURIComponent(student.id)}/status`,
                    {
                      method: "PATCH",
                      headers: { "Content-Type": "application/json" },
                      body: JSON.stringify({
                        status: portalIsEnabled ? "disabled" : "active",
                        portalAccessDisabled: portalIsEnabled,
                        reason:
                          reason.trim() ||
                          (portalIsEnabled
                            ? "Portal access disabled"
                            : "Portal access enabled"),
                      }),
                    }
                  );
                  if (!res.ok) {
                    const j = (await res.json()) as { error?: { message?: string } };
                    setError(j.error?.message ?? "Failed to update portal access.");
                    return;
                  }
                  setSuccess(
                    portalIsEnabled ? "Portal access disabled." : "Portal access enabled."
                  );
                  router.refresh();
                }}
              >
                Confirm
              </Button>
            </div>
          </div>
        </ModalShell>
      )}

      {modal === "id_card" && (
        <ModalShell
          title="Student ID Card"
          description="Print-ready digital identity card."
          onClose={closeModal}
        >
          <div className="space-y-4">
            <div className="border-border bg-surface mx-auto max-w-xs overflow-hidden rounded-2xl border shadow-sm">
              <div className="bg-navy px-4 py-3 text-center text-white">
                <p className="text-xs font-semibold tracking-wider uppercase">
                  {instituteName}
                </p>
                <p className="text-[10px] text-white/75">Student Identity Card</p>
              </div>
              <div className="space-y-2 p-4 text-center text-xs">
                <p className="text-foreground text-base font-bold">{student.fullName}</p>
                <div className="flex justify-center gap-1.5">
                  <Badge variant="outline">{student.studentCode}</Badge>
                  <StatusChip status={student.status} />
                </div>
                <div className="border-border space-y-1 border-t pt-2 text-left">
                  <p>
                    <span className="text-muted">Course:</span>{" "}
                    <strong>{student.courseName || "—"}</strong>
                  </p>
                  <p>
                    <span className="text-muted">Batch:</span>{" "}
                    <strong>{student.batchName || "—"}</strong>
                  </p>
                  <p>
                    <span className="text-muted">Type:</span>{" "}
                    <strong className="capitalize">
                      {student.studentType ?? "regular"}
                    </strong>
                  </p>
                  <p>
                    <span className="text-muted">Phone:</span>{" "}
                    <strong>{student.phone || "—"}</strong>
                  </p>
                  {student.sessionToDate && (
                    <p>
                      <span className="text-muted">Valid Until:</span>{" "}
                      <strong>{student.sessionToDate}</strong>
                    </p>
                  )}
                </div>
              </div>
            </div>
            <div className="flex justify-end gap-2">
              <Button type="button" variant="outline" size="sm" onClick={closeModal}>
                Close
              </Button>
              <Button type="button" size="sm" onClick={() => window.print()}>
                <Printer className="size-4" aria-hidden /> Print ID Card
              </Button>
            </div>
          </div>
        </ModalShell>
      )}
    </>
  );

  if (mode === "panel") {
    return (
      <>
        <div className="grid grid-cols-2 gap-2">
          {canCollectFee && (
            <Link
              prefetch={false}
              href={collectUrl}
              className={buttonVariants({ size: "sm", variant: "outline" })}
            >
              <Wallet className="size-3.5" aria-hidden /> Collect fee
            </Link>
          )}
          {canEdit && (
            <button
              type="button"
              onClick={() => openModal("status")}
              className={buttonVariants({ size: "sm", variant: "outline" })}
            >
              <Activity className="size-3.5" aria-hidden /> Manage status
            </button>
          )}
          {canEdit && eligibleReactivate && (
            <button
              type="button"
              onClick={() => openModal("reactivate")}
              className={buttonVariants({ size: "sm", variant: "outline" })}
            >
              <RotateCcw className="size-3.5" aria-hidden /> Reactivate
            </button>
          )}
          {canEdit && (
            <button
              type="button"
              onClick={() => openModal("batch")}
              className={buttonVariants({ size: "sm", variant: "outline" })}
            >
              <ArrowRightLeft className="size-3.5" aria-hidden /> Change batch
            </button>
          )}
          {canEdit && (
            <button
              type="button"
              onClick={() => openModal("course")}
              className={buttonVariants({ size: "sm", variant: "outline" })}
            >
              <GraduationCap className="size-3.5" aria-hidden /> Change course
            </button>
          )}
          {canCollectFee && (
            <button
              type="button"
              onClick={() => openModal("waiver")}
              className={buttonVariants({ size: "sm", variant: "outline" })}
            >
              <BadgePercent className="size-3.5" aria-hidden /> Fee waiver
            </button>
          )}
          {canFeesRead && (
            <Link
              prefetch={false}
              href={base + "?tab=fees"}
              className={buttonVariants({ size: "sm", variant: "outline" })}
            >
              <Wallet className="size-3.5" aria-hidden /> Fee history
            </Link>
          )}
          <button
            type="button"
            onClick={() => openModal("id_card")}
            className={buttonVariants({ size: "sm", variant: "outline" })}
          >
            <IdCard className="size-3.5" aria-hidden /> ID card
          </button>
          {canEdit && (
            <Link
              prefetch={false}
              href={base + "?tab=manage#student-documents"}
              className={buttonVariants({ size: "sm", variant: "outline" })}
            >
              <FileText className="size-3.5" aria-hidden /> Documents
            </Link>
          )}
          {canEdit && (
            <Link
              prefetch={false}
              href={base + "?tab=notes"}
              className={buttonVariants({ size: "sm", variant: "outline" })}
            >
              <CalendarPlus className="size-3.5" aria-hidden /> Follow-up
            </Link>
          )}
          {canIssueCert && (
            <Link
              prefetch={false}
              href={"/institute/certificates" + studentParam}
              className={buttonVariants({ size: "sm", variant: "outline" })}
            >
              <Edit3 className="size-3.5" aria-hidden /> Certificate
            </Link>
          )}
          {canCommunicate && whatsappUrl && (
            <a
              href={whatsappUrl}
              target="_blank"
              rel="noopener noreferrer"
              className={buttonVariants({ size: "sm", variant: "outline" })}
            >
              <MessageCircle className="size-3.5" aria-hidden /> WhatsApp
            </a>
          )}
        </div>
        {dialogs}
      </>
    );
  }

  return (
    <>
      <div className="relative" ref={menuRef}>
        <Button
          type="button"
          size="sm"
          variant="outline"
          aria-expanded={menuOpen}
          aria-haspopup="menu"
          onClick={() => setMenuOpen((p) => !p)}
        >
          More Actions <ChevronDown className="size-3.5" aria-hidden />
        </Button>
        {menuOpen && (
          <div
            role="menu"
            className="border-border bg-card absolute right-0 z-40 mt-1.5 w-56 rounded-xl border p-1.5 shadow-xl"
          >
            {secondaryMenuItems.map((item) => {
              const Icon = item.icon;
              return (
                <button
                  key={item.label}
                  role="menuitem"
                  type="button"
                  onClick={item.onClick}
                  className={
                    "flex w-full cursor-pointer items-center gap-2 rounded-lg px-2.5 py-2 text-left text-xs font-medium " +
                    (item.danger
                      ? "text-danger hover:bg-danger/10"
                      : "text-foreground hover:bg-surface")
                  }
                >
                  <Icon className="size-3.5 shrink-0" aria-hidden />
                  {item.label}
                </button>
              );
            })}
          </div>
        )}
      </div>
      {dialogs}
    </>
  );
}
