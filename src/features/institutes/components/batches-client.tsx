"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { AlertCircle, Archive, CheckCircle2, Pencil, Plus, Trash2 } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent } from "@/components/ui/card";
import { MobileFab, ResponsiveFormModal } from "@/components/ui/responsive-form-modal";
import {
  ConfirmChangesModal,
  type ChangedFieldItem,
} from "@/components/ui/confirm-changes-modal";
import { Textarea } from "@/components/ui/textarea";
import type { BatchRecord, CourseRecord } from "@/types/academic";
import type { UserProfileRecord } from "@/types/domain";
import type { getBatchRoster } from "@/services/academic.service";
import { STUDENT_STATUS_META } from "@/lib/students/lifecycle";

function BatchRoster({ batch, onClose }: { batch: BatchRecord; onClose: () => void }) {
  const [roster, setRoster] =
    React.useState<Awaited<ReturnType<typeof getBatchRoster>>>();
  const [error, setError] = React.useState("");
  const [search, setSearch] = React.useState("");

  React.useEffect(() => {
    const controller = new AbortController();
    async function load() {
      try {
        const response = await fetch(
          `/api/institute/batches/${encodeURIComponent(batch.id)}?roster=1`,
          {
            signal: controller.signal,
          }
        );
        const result = await response.json();
        if (!response.ok || !result.ok)
          throw new Error(result.error?.message || "Unable to load students.");
        setRoster(result.data);
      } catch (cause) {
        if (!controller.signal.aborted) {
          setError(cause instanceof Error ? cause.message : "Unable to load students.");
        }
      }
    }
    void load();
    return () => controller.abort();
  }, [batch.id]);

  const details = roster?.batch ?? batch;
  const query = search.trim().toLowerCase();
  const students = roster?.students.filter((student) =>
    [student.fullName, student.studentCode].some((value) =>
      value.toLowerCase().includes(query)
    )
  );
  const activeSeatStudents =
    students?.filter(
      (student) =>
        student.status === "active" ||
        ((student.status === "suspended" || student.status === "on_leave") &&
          student.seatRetained !== false)
    ) ?? [];
  const releasedSeatStudents =
    students?.filter(
      (student) =>
        !(
          student.status === "active" ||
          ((student.status === "suspended" || student.status === "on_leave") &&
            student.seatRetained !== false)
        )
    ) ?? [];
  return (
    <ResponsiveFormModal
      open
      onClose={onClose}
      title={details.name}
      maxWidthClass="sm:max-w-4xl"
    >
      <dl className="mb-5 grid grid-cols-2 gap-3 text-sm sm:grid-cols-3">
        {[
          ["Course", details.courseName],
          ["Teacher", details.teacherName || "Unassigned"],
          ["Timing", details.timing],
          ["Capacity", details.capacity],
          ["Occupied", details.enrolledCount],
          ["Available", Math.max(0, details.capacity - details.enrolledCount)],
        ].map(([label, value]) => (
          <div key={label} className="border-border rounded-lg border p-3">
            <dt className="text-muted text-xs">{label}</dt>
            <dd className="font-medium">{value}</dd>
          </div>
        ))}
      </dl>
      {error ? (
        <p role="alert" className="text-danger text-sm">
          {error}
        </p>
      ) : !students ? (
        <p role="status" className="text-muted text-sm">
          Loading students…
        </p>
      ) : (
        <>
          <Input
            label="Search students"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
          />
          {students.length === 0 ? (
            <p className="text-muted mt-4 text-sm">
              {query
                ? "No matching students."
                : "No students are assigned to this batch."}
            </p>
          ) : (
            <div className="mt-4 space-y-5">
              <div>
                <h4 className="text-muted mb-1 text-xs font-semibold uppercase">
                  Occupying Seats ({activeSeatStudents.length})
                </h4>
                {activeSeatStudents.length === 0 ? (
                  <p className="text-muted py-2 text-xs">
                    All batch seats are currently available.
                  </p>
                ) : (
                  <ul className="divide-border divide-y">
                    {activeSeatStudents.map((student) => (
                      <li
                        key={student.id}
                        className="grid grid-cols-2 items-center gap-3 py-3 text-xs sm:grid-cols-5"
                      >
                        <div className="col-span-2 flex items-center gap-2">
                          {student.photoDataUrl ? (
                            // eslint-disable-next-line @next/next/no-img-element
                            <img
                              src={student.photoDataUrl}
                              alt=""
                              className="h-9 w-9 rounded-full object-cover"
                            />
                          ) : (
                            <span
                              aria-hidden="true"
                              className="bg-surface grid h-9 w-9 place-items-center rounded-full"
                            >
                              {student.fullName.slice(0, 1)}
                            </span>
                          )}
                          <div>
                            <p className="font-semibold">{student.fullName}</p>
                            <p className="text-muted">{student.studentCode}</p>
                          </div>
                        </div>
                        <div className="text-muted">
                          <p>Admitted {student.admissionDate || "—"}</p>
                          <p>Session ends {student.sessionToDate || "—"}</p>
                        </div>
                        <span>
                          <Badge variant="outline">
                            {STUDENT_STATUS_META[student.status]?.label ?? student.status}
                          </Badge>
                        </span>
                        <Link
                          className="text-primary font-medium hover:underline"
                          href={`/institute/students/${student.id}`}
                          prefetch={false}
                        >
                          View Profile
                        </Link>
                      </li>
                    ))}
                  </ul>
                )}
              </div>

              {releasedSeatStudents.length > 0 && (
                <div className="border-border border-t pt-3">
                  <h4 className="text-muted mb-1 text-xs font-semibold uppercase">
                    Seat Released / Past ({releasedSeatStudents.length})
                  </h4>
                  <ul className="divide-border divide-y">
                    {releasedSeatStudents.map((student) => (
                      <li
                        key={student.id}
                        className="grid grid-cols-2 items-center gap-3 py-2.5 text-xs opacity-80 sm:grid-cols-5"
                      >
                        <div className="col-span-2 flex items-center gap-2">
                          {student.photoDataUrl ? (
                            // eslint-disable-next-line @next/next/no-img-element
                            <img
                              src={student.photoDataUrl}
                              alt=""
                              className="h-8 w-8 rounded-full object-cover"
                            />
                          ) : (
                            <span
                              aria-hidden="true"
                              className="bg-surface grid h-8 w-8 place-items-center rounded-full"
                            >
                              {student.fullName.slice(0, 1)}
                            </span>
                          )}
                          <div>
                            <p className="font-semibold">{student.fullName}</p>
                            <p className="text-muted">{student.studentCode}</p>
                          </div>
                        </div>
                        <div className="text-muted">
                          <p>Admitted {student.admissionDate || "—"}</p>
                          <p>Session ends {student.sessionToDate || "—"}</p>
                        </div>
                        <span className="flex flex-wrap items-center gap-1">
                          <Badge variant="default">
                            {STUDENT_STATUS_META[student.status]?.label ?? student.status}
                          </Badge>
                          <span className="text-success text-[10px] font-medium">
                            Seat Free
                          </span>
                        </span>
                        <Link
                          className="text-primary font-medium hover:underline"
                          href={`/institute/students/${student.id}`}
                          prefetch={false}
                        >
                          View Profile
                        </Link>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          )}
        </>
      )}
    </ResponsiveFormModal>
  );
}

export function BatchesClient({
  initialBatches,
  courses,
  staffList,
  canWrite,
}: {
  initialBatches: BatchRecord[];
  courses: CourseRecord[];
  staffList: UserProfileRecord[];
  canWrite: boolean;
}) {
  const router = useRouter();
  const [batches, setBatches] = React.useState(initialBatches);
  const [viewingBatch, setViewingBatch] = React.useState<BatchRecord | null>(null);
  const [modalOpen, setModalOpen] = React.useState(false);
  const [name, setName] = React.useState("");
  const [courseId, setCourseId] = React.useState(courses[0]?.id ?? "");
  const [timing, setTiming] = React.useState("");
  const [teacherUid, setTeacherUid] = React.useState("");
  const [capacity, setCapacity] = React.useState("30");
  const [loading, setLoading] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [message, setMessage] = React.useState<string | null>(null);

  // Edit state
  const [editingBatch, setEditingBatch] = React.useState<BatchRecord | null>(null);
  const [editName, setEditName] = React.useState("");
  const [editCourseId, setEditCourseId] = React.useState("");
  const [editTiming, setEditTiming] = React.useState("");
  const [editTeacherUid, setEditTeacherUid] = React.useState("");
  const [editCapacity, setEditCapacity] = React.useState("30");
  const [editStatus, setEditStatus] = React.useState<BatchRecord["status"]>("active");
  const [editConfirmOpen, setEditConfirmOpen] = React.useState(false);
  const [pendingChanges, setPendingChanges] = React.useState<ChangedFieldItem[]>([]);

  // Delete/Archive state
  const [deletingBatch, setDeletingBatch] = React.useState<BatchRecord | null>(null);
  const [deleteReason, setDeleteReason] = React.useState("");
  const [deleteAction, setDeleteAction] = React.useState<"archive" | "delete">("archive");

  const activeTeachers = React.useMemo(
    () =>
      staffList.filter((s) => {
        const st = (s as { status?: string }).status ?? "active";
        return (
          !s.disabled && st !== "suspended" && st !== "inactive" && st !== "archived"
        );
      }),
    [staffList]
  );

  const openEditModal = (b: BatchRecord) => {
    setError(null);
    setMessage(null);
    setEditingBatch(b);
    setEditName(b.name);
    setEditCourseId(b.courseId);
    setEditTiming(b.timing);
    setEditTeacherUid(b.teacherUid ?? "");
    setEditCapacity(String(b.capacity));
    setEditStatus(b.status);
  };

  const prepareEditConfirm = (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingBatch) return;
    setError(null);

    const nextCap = Number(editCapacity);
    if (nextCap < editingBatch.enrolledCount) {
      setError(
        `Capacity (${nextCap}) cannot be lower than occupied seats (${editingBatch.enrolledCount}).`
      );
      return;
    }

    const changes: ChangedFieldItem[] = [];
    if (editName.trim() !== editingBatch.name) {
      changes.push({
        label: "Batch Name",
        previousValue: editingBatch.name,
        newValue: editName.trim(),
      });
    }
    if (editCourseId !== editingBatch.courseId) {
      const nextCourse = courses.find((c) => c.id === editCourseId)?.name ?? editCourseId;
      changes.push({
        label: "Course",
        previousValue: editingBatch.courseName,
        newValue: nextCourse,
      });
    }
    if (editTiming.trim() !== editingBatch.timing) {
      changes.push({
        label: "Timing",
        previousValue: editingBatch.timing,
        newValue: editTiming.trim(),
      });
    }
    const prevTeacher = editingBatch.teacherUid ?? "";
    if (editTeacherUid !== prevTeacher) {
      const nextTeacherName =
        activeTeachers.find((t) => t.uid === editTeacherUid)?.displayName ?? "Unassigned";
      changes.push({
        label: "Teacher",
        previousValue: editingBatch.teacherName ?? "Unassigned",
        newValue: nextTeacherName,
      });
    }
    if (nextCap !== editingBatch.capacity) {
      changes.push({
        label: "Capacity",
        previousValue: String(editingBatch.capacity),
        newValue: String(nextCap),
      });
    }
    if (editStatus !== editingBatch.status) {
      changes.push({
        label: "Status",
        previousValue: editingBatch.status,
        newValue: editStatus,
      });
    }

    if (changes.length === 0) {
      setEditingBatch(null);
      return;
    }
    setPendingChanges(changes);
    setEditConfirmOpen(true);
  };

  const handleConfirmEdit = async () => {
    if (!editingBatch) return;
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(`/api/institute/batches/${editingBatch.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: editName.trim(),
          courseId: editCourseId,
          timing: editTiming.trim(),
          teacherUid: editTeacherUid || null,
          capacity: Number(editCapacity),
          status: editStatus,
        }),
      });
      const json = (await res.json()) as {
        ok: boolean;
        data?: { batch: BatchRecord };
        error?: { message?: string };
      };
      if (!res.ok || !json.ok || !json.data) {
        setError(json.error?.message ?? "Failed to update batch.");
        setEditConfirmOpen(false);
        return;
      }
      setBatches((prev) =>
        prev.map((item) => (item.id === editingBatch.id ? json.data!.batch : item))
      );
      setMessage(`Batch "${json.data.batch.name}" updated.`);
      setEditConfirmOpen(false);
      setEditingBatch(null);
      router.refresh();
    } finally {
      setLoading(false);
    }
  };

  const handleConfirmDelete = async () => {
    if (!deletingBatch) return;
    if (deleteReason.trim().length < 4) {
      setError("Please enter a reason (at least 4 characters).");
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(`/api/institute/batches/${deletingBatch.id}`, {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          reason: deleteReason.trim(),
          action: deleteAction,
        }),
      });
      const json = (await res.json()) as {
        ok: boolean;
        data?: { archived: boolean; deleted: boolean; batchId: string };
        error?: { message?: string };
      };
      if (!res.ok || !json.ok || !json.data) {
        setError(json.error?.message ?? "Failed to process batch.");
        return;
      }
      if (json.data.deleted) {
        setBatches((prev) => prev.filter((item) => item.id !== deletingBatch.id));
        setMessage(`Batch "${deletingBatch.name}" deleted.`);
      } else {
        setBatches((prev) =>
          prev.map((item) =>
            item.id === deletingBatch.id ? { ...item, status: "archived" } : item
          )
        );
        setMessage(`Batch "${deletingBatch.name}" archived.`);
      }
      setDeletingBatch(null);
      setDeleteReason("");
      router.refresh();
    } finally {
      setLoading(false);
    }
  };

  const handleCreate = async (addAnother: boolean) => {
    setError(null);
    setMessage(null);
    setLoading(true);
    try {
      const res = await fetch("/api/institute/batches", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name,
          courseId,
          timing,
          teacherUid: teacherUid || null,
          capacity: Number(capacity),
          status: "active",
        }),
      });
      const json = (await res.json()) as {
        ok: boolean;
        data?: { batch: BatchRecord };
        error?: { message?: string };
      };
      if (!res.ok || !json.ok || !json.data) {
        setError(json.error?.message ?? "Failed to create batch.");
        return;
      }
      setBatches((prev) => [json.data!.batch, ...prev]);
      setName("");
      setTiming("");
      setMessage(`Batch "${json.data.batch.name}" created.`);
      if (!addAnother) setModalOpen(false);
      router.refresh();
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
        <div>
          <h2 className="text-foreground text-xl font-bold tracking-tight">
            Batches ({batches.length})
          </h2>
          <p className="text-muted text-xs">
            Manage active course batches, schedules, faculty assignments, and seat
            capacities.
          </p>
        </div>
        {canWrite && (
          <Button
            type="button"
            size="sm"
            className="hidden sm:inline-flex"
            leftIcon={<Plus className="h-4 w-4" aria-hidden="true" />}
            onClick={() => {
              setError(null);
              setModalOpen(true);
            }}
          >
            Add Batch
          </Button>
        )}
      </div>

      {message && (
        <div className="bg-success-soft text-success flex items-start gap-2 rounded-lg border border-emerald-200 p-3 text-xs dark:border-emerald-800/60">
          <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <span>{message}</span>
        </div>
      )}

      {batches.length === 0 ? (
        <Card>
          <CardContent className="text-muted py-12 text-center text-sm">
            No batches created yet. Click <strong>Add Batch</strong> to create one.
          </CardContent>
        </Card>
      ) : (
        <div className="border-border bg-background overflow-x-auto rounded-xl border">
          <table className="w-full min-w-[540px] border-collapse text-left text-sm">
            <thead>
              <tr className="border-border bg-surface/60 text-muted border-b text-xs font-semibold uppercase">
                <th className="px-4 py-3">Batch</th>
                <th className="px-4 py-3">Course</th>
                <th className="px-4 py-3">Timing</th>
                <th className="px-4 py-3">Teacher</th>
                <th className="px-4 py-3">Seats (Avail / Cap)</th>
                <th className="px-4 py-3">Status</th>
                {canWrite && <th className="px-4 py-3 text-right">Actions</th>}
              </tr>
            </thead>
            <tbody className="divide-border/70 divide-y">
              {batches.map((b) => {
                const availableSeats = Math.max(0, b.capacity - b.enrolledCount);
                return (
                  <tr
                    key={b.id}
                    className="hover:bg-surface cursor-pointer"
                    onClick={() => setViewingBatch(b)}
                  >
                    <td className="px-4 py-3 font-medium">
                      <button
                        type="button"
                        className="cursor-pointer text-left hover:underline"
                        onClick={(event) => {
                          event.stopPropagation();
                          setViewingBatch(b);
                        }}
                      >
                        {b.name}
                      </button>
                    </td>
                    <td className="text-muted px-4 py-3">{b.courseName}</td>
                    <td className="px-4 py-3 text-xs">{b.timing}</td>
                    <td className="text-muted px-4 py-3 text-xs">
                      {b.teacherName ?? "Unassigned"}
                    </td>
                    <td className="px-4 py-3 text-xs">
                      <span className="text-foreground font-semibold">
                        {availableSeats} left
                      </span>{" "}
                      <span className="text-muted">
                        ({b.enrolledCount}/{b.capacity})
                      </span>
                    </td>
                    <td className="px-4 py-3">
                      <Badge variant={b.status === "active" ? "success" : "default"}>
                        {b.status}
                      </Badge>
                    </td>
                    {canWrite && (
                      <td className="px-4 py-3 text-right">
                        <div className="inline-flex items-center gap-1">
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            onClick={(event) => {
                              event.stopPropagation();
                              openEditModal(b);
                            }}
                            aria-label={`Edit ${b.name}`}
                          >
                            <Pencil className="h-3.5 w-3.5" />
                          </Button>
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            onClick={(event) => {
                              event.stopPropagation();
                              setError(null);
                              setDeletingBatch(b);
                              setDeleteReason("");
                              setDeleteAction(b.enrolledCount > 0 ? "archive" : "delete");
                            }}
                            aria-label={`Archive or delete ${b.name}`}
                          >
                            {b.enrolledCount > 0 ? (
                              <Archive className="h-3.5 w-3.5 text-amber-600" />
                            ) : (
                              <Trash2 className="h-3.5 w-3.5 text-red-600" />
                            )}
                          </Button>
                        </div>
                      </td>
                    )}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {viewingBatch && (
        <BatchRoster
          key={viewingBatch.id}
          batch={viewingBatch}
          onClose={() => setViewingBatch(null)}
        />
      )}

      {canWrite && (
        <MobileFab
          label="Add Batch"
          onClick={() => {
            setError(null);
            setModalOpen(true);
          }}
        />
      )}

      <ResponsiveFormModal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title="Add New Batch"
        subtitle="Assign course, schedule timing, teacher, and seat capacity."
      >
        {error && (
          <div
            role="alert"
            className="bg-danger-soft text-danger mb-4 flex items-start gap-2 rounded-lg border border-red-200 p-3 text-xs dark:border-red-800/60"
          >
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
            <span>{error}</span>
          </div>
        )}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void handleCreate(false);
          }}
          className="space-y-4"
        >
          <Input
            label="Batch Name"
            placeholder="e.g. Morning Batch A"
            value={name}
            onChange={(e) => setName(e.target.value)}
            required
          />
          <Select
            label="Course"
            value={courseId}
            onChange={(e) => setCourseId(e.target.value)}
            options={
              courses.length > 0
                ? courses.map((c) => ({ label: c.name, value: c.id }))
                : [{ label: "Create a course first", value: "" }]
            }
            required
          />
          <Input
            label="Timing"
            placeholder="Mon–Fri, 10:00 AM – 12:00 PM"
            value={timing}
            onChange={(e) => setTiming(e.target.value)}
            required
          />
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <Select
              label="Assign Teacher"
              value={teacherUid}
              onChange={(e) => setTeacherUid(e.target.value)}
              options={[
                { label: "Unassigned", value: "" },
                ...activeTeachers.map((s) => ({ label: s.displayName, value: s.uid })),
              ]}
            />
            <Input
              label="Capacity"
              type="number"
              min="1"
              value={capacity}
              onChange={(e) => setCapacity(e.target.value)}
              required
            />
          </div>
          <div className="border-border flex flex-wrap justify-end gap-2 border-t pt-4">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setModalOpen(false)}
            >
              Cancel
            </Button>
            <Button
              type="button"
              variant="outline"
              size="sm"
              loading={loading}
              disabled={courses.length === 0}
              onClick={() => void handleCreate(true)}
            >
              Save &amp; Add Another
            </Button>
            <Button
              type="submit"
              size="sm"
              loading={loading}
              disabled={courses.length === 0}
            >
              Create Batch
            </Button>
          </div>
        </form>
      </ResponsiveFormModal>

      {/* Edit Batch Modal */}
      <ResponsiveFormModal
        open={Boolean(editingBatch)}
        onClose={() => setEditingBatch(null)}
        title={`Edit Batch${editingBatch ? `: ${editingBatch.name}` : ""}`}
        subtitle="Update batch details, teacher, capacity, or status."
      >
        {error && (
          <div
            role="alert"
            className="bg-danger-soft text-danger mb-4 flex items-start gap-2 rounded-lg border border-red-200 p-3 text-xs"
          >
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
            <span>{error}</span>
          </div>
        )}
        <form onSubmit={prepareEditConfirm} className="space-y-4">
          <Input
            label="Batch Name"
            value={editName}
            onChange={(e) => setEditName(e.target.value)}
            required
          />
          <Select
            label="Course"
            value={editCourseId}
            onChange={(e) => setEditCourseId(e.target.value)}
            options={courses.map((c) => ({ label: c.name, value: c.id }))}
            required
          />
          <Input
            label="Timing"
            value={editTiming}
            onChange={(e) => setEditTiming(e.target.value)}
            required
          />
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <Select
              label="Assign Teacher"
              value={editTeacherUid}
              onChange={(e) => setEditTeacherUid(e.target.value)}
              options={[
                { label: "Unassigned", value: "" },
                ...activeTeachers.map((s) => ({ label: s.displayName, value: s.uid })),
              ]}
            />
            <Input
              label={`Capacity (Min: ${editingBatch?.enrolledCount ?? 1})`}
              type="number"
              min={Math.max(1, editingBatch?.enrolledCount ?? 1)}
              value={editCapacity}
              onChange={(e) => setEditCapacity(e.target.value)}
              required
            />
          </div>
          <Select
            label="Status"
            value={editStatus}
            onChange={(e) => setEditStatus(e.target.value as BatchRecord["status"])}
            options={[
              { label: "Active", value: "active" },
              { label: "Inactive", value: "inactive" },
              { label: "Completed", value: "completed" },
              { label: "Archived", value: "archived" },
            ]}
          />
          <div className="border-border flex justify-end gap-2 border-t pt-4">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setEditingBatch(null)}
            >
              Cancel
            </Button>
            <Button type="submit" size="sm">
              Review Changes
            </Button>
          </div>
        </form>
      </ResponsiveFormModal>

      <ConfirmChangesModal
        open={editConfirmOpen}
        onClose={() => setEditConfirmOpen(false)}
        onConfirm={handleConfirmEdit}
        recordLabel={editingBatch?.name ?? "Batch"}
        changes={pendingChanges}
        loading={loading}
      />

      {/* Archive / Delete Batch Modal */}
      <ResponsiveFormModal
        open={Boolean(deletingBatch)}
        onClose={() => setDeletingBatch(null)}
        title={
          deletingBatch && deletingBatch.enrolledCount > 0
            ? "Archive Batch"
            : "Delete or Archive Batch"
        }
        subtitle={
          deletingBatch
            ? `${deletingBatch.name} • ${deletingBatch.enrolledCount} assigned student(s)`
            : ""
        }
      >
        <div className="space-y-4">
          {error && (
            <div
              role="alert"
              className="bg-danger-soft text-danger flex items-start gap-2 rounded-lg border border-red-200 p-3 text-xs"
            >
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
              <span>{error}</span>
            </div>
          )}
          {deletingBatch && deletingBatch.enrolledCount > 0 ? (
            <div className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">
              This batch currently has{" "}
              <strong>{deletingBatch.enrolledCount} assigned student(s)</strong>. Unsafe
              deletion is blocked. You can safely <strong>archive</strong> this batch
              (preserving student records) or reassign students first.
            </div>
          ) : (
            <div className="rounded-lg border border-red-200 bg-red-50 p-3 text-xs text-red-900">
              No students are assigned to this batch. You may permanently delete it or
              archive it.
            </div>
          )}

          {deletingBatch && deletingBatch.enrolledCount === 0 && (
            <Select
              label="Action"
              value={deleteAction}
              onChange={(e) => setDeleteAction(e.target.value as "archive" | "delete")}
              options={[
                { label: "Archive Batch (Recommended)", value: "archive" },
                { label: "Permanently Delete Batch", value: "delete" },
              ]}
            />
          )}

          <Textarea
            label="Reason (Mandatory)"
            placeholder="Enter reason for archiving/deleting this batch..."
            value={deleteReason}
            onChange={(e) => setDeleteReason(e.target.value)}
            rows={3}
            required
          />

          <div className="border-border flex justify-end gap-2 border-t pt-4">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setDeletingBatch(null)}
              disabled={loading}
            >
              Cancel
            </Button>
            <Button
              type="button"
              variant="primary"
              size="sm"
              loading={loading}
              onClick={() => void handleConfirmDelete()}
            >
              {deleteAction === "delete" ? "Confirm Delete" : "Confirm Archive"}
            </Button>
          </div>
        </div>
      </ResponsiveFormModal>
    </div>
  );
}
