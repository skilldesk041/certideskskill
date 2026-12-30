"use client";

import * as React from "react";
import Link from "next/link";
import {
  AlertCircle,
  Archive,
  ArchiveRestore,
  Calendar,
  CheckCircle2,
  Mail,
  MessageCircle,
  MessageSquarePlus,
  Pencil,
  Phone,
  Plus,
  Trash2,
  UserPlus,
  X,
} from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { SearchWithCategory } from "@/components/ui/search-with-category";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { Button, buttonVariants } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { buildWhatsAppLink } from "@/lib/finance/fee-followups";
import type { InquiryRecord, InquiryStatus } from "@/services/inquiry.service";
import type { CourseRecord } from "@/types/academic";

type ExtendedInquiry = InquiryRecord & { archived?: boolean };

const STATUS_BADGE: Record<
  InquiryStatus,
  { label: string; variant: "primary" | "warning" | "success" | "danger" | "outline" }
> = {
  new: { label: "New", variant: "primary" },
  contacted: { label: "Contacted", variant: "outline" },
  follow_up: { label: "Follow-up", variant: "warning" },
  converted: { label: "Converted", variant: "success" },
  lost: { label: "Closed / Lost", variant: "danger" },
};

const SOURCE_OPTIONS = [
  { value: "Walk-in", label: "Walk-in" },
  { value: "Phone Call", label: "Phone Call" },
  { value: "WhatsApp", label: "WhatsApp" },
  { value: "Referral", label: "Referral" },
  { value: "Social Media", label: "Social Media" },
];

export function InquiriesClient({
  initialInquiries,
  courses,
}: {
  initialInquiries: InquiryRecord[];
  courses: CourseRecord[];
}) {
  const [inquiries, setInquiries] = React.useState<ExtendedInquiry[]>(
    initialInquiries as ExtendedInquiry[]
  );
  const [search, setSearch] = React.useState("");
  const [statusFilter, setStatusFilter] = React.useState<string>("all");

  // New inquiry form
  const [studentName, setStudentName] = React.useState("");
  const [phone, setPhone] = React.useState("");
  const [email, setEmail] = React.useState("");
  const [courseInterest, setCourseInterest] = React.useState(courses[0]?.name ?? "");
  const [source, setSource] = React.useState("Walk-in");
  const [followUpDate, setFollowUpDate] = React.useState("");
  const [notes, setNotes] = React.useState("");
  const [creating, setCreating] = React.useState(false);

  // Follow-up editor
  const [activeId, setActiveId] = React.useState<string | null>(null);
  const [followUpNote, setFollowUpNote] = React.useState("");
  const [nextFollowUpDate, setNextFollowUpDate] = React.useState("");
  const [nextStatus, setNextStatus] = React.useState<InquiryStatus>("follow_up");
  const [updatingId, setUpdatingId] = React.useState<string | null>(null);

  // Edit modal
  const [editItem, setEditItem] = React.useState<ExtendedInquiry | null>(null);
  const [editName, setEditName] = React.useState("");
  const [editPhone, setEditPhone] = React.useState("");
  const [editEmail, setEditEmail] = React.useState("");
  const [editCourse, setEditCourse] = React.useState("");
  const [editSource, setEditSource] = React.useState("Walk-in");
  const [editFollowUpDate, setEditFollowUpDate] = React.useState("");

  // Delete confirmation modal
  const [deleteTarget, setDeleteTarget] = React.useState<ExtendedInquiry | null>(null);

  const [viewTab, setViewTab] = React.useState<"active" | "converted" | "archived">(
    "active"
  );

  const [feedback, setFeedback] = React.useState<{
    type: "success" | "error";
    text: string;
  } | null>(null);

  const todayIst = React.useMemo(
    () =>
      new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Kolkata" }).format(new Date()),
    []
  );

  const activeInquiries = React.useMemo(
    () =>
      inquiries.filter(
        (i) => !i.archived && i.status !== "converted" && i.status !== "lost"
      ),
    [inquiries]
  );
  const convertedInquiries = React.useMemo(
    () => inquiries.filter((i) => !i.archived && i.status === "converted"),
    [inquiries]
  );
  const archivedInquiries = React.useMemo(
    () => inquiries.filter((i) => Boolean(i.archived) || i.status === "lost"),
    [inquiries]
  );

  const followUpDueCount = React.useMemo(
    () =>
      activeInquiries.filter(
        (i) =>
          i.status === "follow_up" ||
          (Boolean(i.followUpDate) && i.followUpDate! <= todayIst)
      ).length,
    [activeInquiries, todayIst]
  );

  const conversionRate = React.useMemo(() => {
    const total = inquiries.filter((i) => !i.archived).length;
    if (total === 0) return 0;
    return Math.round((convertedInquiries.length / total) * 100);
  }, [inquiries, convertedInquiries.length]);

  const filtered = React.useMemo(() => {
    const q = search.trim().toLowerCase();
    const base =
      viewTab === "converted"
        ? convertedInquiries
        : viewTab === "archived"
          ? archivedInquiries
          : activeInquiries;
    return base.filter((item) => {
      if (statusFilter !== "all" && item.status !== statusFilter) return false;
      if (!q) return true;
      return (
        item.studentName.toLowerCase().includes(q) ||
        item.phone.toLowerCase().includes(q) ||
        item.email.toLowerCase().includes(q) ||
        item.courseInterest.toLowerCase().includes(q)
      );
    });
  }, [
    viewTab,
    activeInquiries,
    convertedInquiries,
    archivedInquiries,
    search,
    statusFilter,
  ]);

  const handleCreate = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setFeedback(null);
    setCreating(true);
    try {
      const res = await fetch("/api/institute/inquiries", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          studentName,
          phone,
          email,
          courseInterest,
          source,
          followUpDate,
          notes,
        }),
      });
      const json = (await res.json()) as {
        ok: boolean;
        data?: { inquiry: ExtendedInquiry };
        error?: { message?: string };
      };
      if (!res.ok || !json.ok || !json.data) {
        setFeedback({
          type: "error",
          text: json.error?.message ?? "Could not save inquiry.",
        });
        return;
      }
      setInquiries((prev) => [json.data!.inquiry, ...prev]);
      setStudentName("");
      setPhone("");
      setEmail("");
      setFollowUpDate("");
      setNotes("");
      setFeedback({ type: "success", text: "Inquiry added successfully." });
    } catch {
      setFeedback({ type: "error", text: "Network error while saving inquiry." });
    } finally {
      setCreating(false);
    }
  };

  const patchInquiry = async (
    payload: Record<string, unknown>,
    successMsg: string
  ): Promise<boolean> => {
    const id = String(payload.id ?? "");
    setFeedback(null);
    setUpdatingId(id);
    try {
      const res = await fetch("/api/institute/inquiries", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const json = (await res.json()) as {
        ok: boolean;
        data?: { inquiry: ExtendedInquiry };
        error?: { message?: string };
      };
      if (!res.ok || !json.ok || !json.data) {
        setFeedback({
          type: "error",
          text: json.error?.message ?? "Could not update inquiry.",
        });
        return false;
      }
      setInquiries((prev) =>
        prev.map((item) => (item.id === id ? json.data!.inquiry : item))
      );
      setFeedback({ type: "success", text: successMsg });
      return true;
    } catch {
      setFeedback({ type: "error", text: "Network error while updating inquiry." });
      return false;
    } finally {
      setUpdatingId(null);
    }
  };

  const openFollowUp = (item: ExtendedInquiry) => {
    setActiveId(item.id);
    setNextStatus(item.status === "new" ? "follow_up" : item.status);
    setNextFollowUpDate(item.followUpDate || "");
    setFollowUpNote("");
  };

  const handleUpdateFollowUp = async (id: string) => {
    const ok = await patchInquiry(
      {
        id,
        status: nextStatus,
        followUpDate: nextFollowUpDate,
        followUpNote,
      },
      "Follow-up updated successfully."
    );
    if (ok) {
      setActiveId(null);
      setFollowUpNote("");
    }
  };

  const openEditModal = (item: ExtendedInquiry) => {
    setEditItem(item);
    setEditName(item.studentName);
    setEditPhone(item.phone);
    setEditEmail(item.email || "");
    setEditCourse(item.courseInterest || "");
    setEditSource(item.source || "Walk-in");
    setEditFollowUpDate(item.followUpDate || "");
  };

  const handleSaveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editItem) return;
    const ok = await patchInquiry(
      {
        id: editItem.id,
        prospectName: editName.trim(),
        phone: editPhone.trim(),
        email: editEmail.trim(),
        courseName: editCourse.trim(),
        source: editSource,
        followUpDate: editFollowUpDate,
      },
      "Inquiry details updated."
    );
    if (ok) setEditItem(null);
  };

  const handleDelete = async () => {
    if (!deleteTarget) return;
    setFeedback(null);
    setUpdatingId(deleteTarget.id);
    try {
      const res = await fetch(
        `/api/institute/inquiries?id=${encodeURIComponent(deleteTarget.id)}`,
        { method: "DELETE" }
      );
      const json = (await res.json()) as {
        ok: boolean;
        error?: { message?: string };
      };
      if (!res.ok || !json.ok) {
        setFeedback({
          type: "error",
          text: json.error?.message ?? "Could not delete inquiry.",
        });
        return;
      }
      setInquiries((prev) => prev.filter((i) => i.id !== deleteTarget.id));
      setDeleteTarget(null);
      setFeedback({ type: "success", text: "Inquiry deleted." });
    } catch {
      setFeedback({ type: "error", text: "Network error while deleting inquiry." });
    } finally {
      setUpdatingId(null);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-foreground text-2xl font-bold tracking-tight">
            Admission Inquiries &amp; Follow-ups
          </h1>
          <p className="text-muted mt-1 text-sm">
            Record walk-in or phone inquiries, schedule follow-up dates, and track
            conversions to student admissions.
          </p>
        </div>
        <Link
          prefetch={false}
          href="/institute/students/new"
          className={buttonVariants({ variant: "primary", size: "md" })}
        >
          <UserPlus className="mr-1.5 h-4 w-4" />
          Admit Student
        </Link>
      </div>

      {/* Quick Stats */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
        <button
          type="button"
          onClick={() => {
            setViewTab("active");
            setStatusFilter("all");
          }}
          className="border-border bg-card hover:border-primary/50 cursor-pointer rounded-xl border p-3.5 text-left shadow-xs transition"
        >
          <p className="text-muted text-xs font-medium">Active Leads</p>
          <p className="text-foreground mt-0.5 text-xl font-bold tabular-nums">
            {activeInquiries.length}
          </p>
        </button>
        <button
          type="button"
          onClick={() => {
            setViewTab("active");
            setStatusFilter("new");
          }}
          className="border-border bg-card hover:border-primary/50 cursor-pointer rounded-xl border p-3.5 text-left shadow-xs transition"
        >
          <p className="text-muted text-xs font-medium">New Leads</p>
          <p className="text-primary mt-0.5 text-xl font-bold tabular-nums">
            {activeInquiries.filter((i) => i.status === "new").length}
          </p>
        </button>
        <button
          type="button"
          onClick={() => {
            setViewTab("active");
            setStatusFilter("follow_up");
          }}
          className="border-border bg-card hover:border-primary/50 cursor-pointer rounded-xl border p-3.5 text-left shadow-xs transition"
        >
          <p className="text-muted text-xs font-medium">Follow-up Due</p>
          <p className="mt-0.5 text-xl font-bold text-amber-600 tabular-nums dark:text-amber-400">
            {followUpDueCount}
          </p>
        </button>
        <button
          type="button"
          onClick={() => {
            setViewTab("converted");
            setStatusFilter("all");
          }}
          className="border-border bg-card hover:border-primary/50 cursor-pointer rounded-xl border p-3.5 text-left shadow-xs transition"
        >
          <p className="text-muted text-xs font-medium">Converted</p>
          <p className="mt-0.5 text-xl font-bold text-emerald-600 tabular-nums dark:text-emerald-400">
            {convertedInquiries.length}
          </p>
        </button>
        <div className="border-border bg-card col-span-2 rounded-xl border p-3.5 shadow-xs sm:col-span-1">
          <p className="text-muted text-xs font-medium">Conversion Rate</p>
          <p className="text-foreground mt-0.5 text-xl font-bold tabular-nums">
            {conversionRate}%
          </p>
        </div>
      </div>

      {feedback ? (
        <div
          className={`flex items-center justify-between gap-2 rounded-lg border p-3 text-sm ${
            feedback.type === "success"
              ? "border-emerald-200 bg-emerald-50 text-emerald-800 dark:border-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-300"
              : "border-red-200 bg-red-50 text-red-700 dark:border-red-900 dark:bg-red-950/40 dark:text-red-300"
          }`}
        >
          <div className="flex items-center gap-2">
            {feedback.type === "success" ? (
              <CheckCircle2 className="h-4 w-4 shrink-0" />
            ) : (
              <AlertCircle className="h-4 w-4 shrink-0" />
            )}
            <span>{feedback.text}</span>
          </div>
          <button
            type="button"
            onClick={() => setFeedback(null)}
            aria-label="Dismiss message"
            className="opacity-70 hover:opacity-100"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      ) : null}

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        <Card className="lg:sticky lg:top-4 lg:col-span-1 lg:self-start">
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base">
              <Plus className="h-4 w-4" />
              New Inquiry
            </CardTitle>
          </CardHeader>
          <CardContent>
            <form onSubmit={handleCreate} className="space-y-3.5">
              <Input
                label="Student Name"
                placeholder="e.g. Rahul Kumar"
                value={studentName}
                onChange={(e) => setStudentName(e.target.value)}
                required
              />
              <Input
                label="Phone Number"
                placeholder="+91 98765 43210"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                required
              />
              <Input
                label="Email (Optional)"
                type="email"
                placeholder="student@example.com"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
              />
              {courses.length > 0 ? (
                <Select
                  label="Interested Course"
                  value={courseInterest}
                  onChange={(e) => setCourseInterest(e.target.value)}
                  options={courses.map((c) => ({ value: c.name, label: c.name }))}
                />
              ) : (
                <Input
                  label="Interested Course"
                  placeholder="e.g. ADCA, CCC"
                  value={courseInterest}
                  onChange={(e) => setCourseInterest(e.target.value)}
                />
              )}
              <div className="grid grid-cols-2 gap-3">
                <Select
                  label="Source"
                  value={source}
                  onChange={(e) => setSource(e.target.value)}
                  options={SOURCE_OPTIONS}
                />
                <Input
                  label="Follow-up Date"
                  type="date"
                  value={followUpDate}
                  onChange={(e) => setFollowUpDate(e.target.value)}
                />
              </div>
              <Input
                label="Initial Notes"
                placeholder="Fee discussed, wants morning batch..."
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
              />
              <Button type="submit" fullWidth loading={creating}>
                Save Inquiry
              </Button>
            </form>
          </CardContent>
        </Card>

        <div className="space-y-4 lg:col-span-2">
          <div
            role="tablist"
            aria-label="Inquiry views"
            className="border-border flex flex-wrap gap-1 border-b"
          >
            {(
              [
                {
                  id: "active",
                  label: `Active Leads (${activeInquiries.length})`,
                },
                {
                  id: "converted",
                  label: `Converted (${convertedInquiries.length})`,
                },
                {
                  id: "archived",
                  label: `Closed / Archived (${archivedInquiries.length})`,
                },
              ] as const
            ).map((tab) => {
              const isActive = viewTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={isActive}
                  onClick={() => {
                    setViewTab(tab.id);
                    setStatusFilter("all");
                  }}
                  className={`border-b-2 px-3.5 py-2 text-sm font-medium whitespace-nowrap transition ${
                    isActive
                      ? "border-primary text-primary font-semibold"
                      : "text-muted hover:text-foreground border-transparent"
                  }`}
                >
                  {tab.label}
                </button>
              );
            })}
          </div>

          <SearchWithCategory
            value={search}
            onChange={setSearch}
            category={statusFilter}
            onCategoryChange={setStatusFilter}
            categories={
              viewTab === "active"
                ? [
                    { value: "all", label: "All Active" },
                    { value: "new", label: "New" },
                    { value: "contacted", label: "Contacted" },
                    { value: "follow_up", label: "Follow-up" },
                  ]
                : viewTab === "converted"
                  ? [{ value: "all", label: "Converted" }]
                  : [
                      { value: "all", label: "All Closed" },
                      { value: "lost", label: "Closed / Lost" },
                    ]
            }
            placeholder="Search by name, phone, email, or course..."
            showEmptyHint={filtered.length === 0}
          />

          {filtered.length === 0 ? (
            <Card>
              <CardContent className="text-muted py-10 text-center text-sm">
                {viewTab === "converted"
                  ? "No converted inquiries yet. Mark an active lead as Converted after admission."
                  : viewTab === "archived"
                    ? "No closed or archived inquiries."
                    : "No active inquiries pending. Add a new inquiry from the form on the left."}
              </CardContent>
            </Card>
          ) : (
            filtered.map((item) => {
              const badge = STATUS_BADGE[item.status] ?? STATUS_BADGE.new;
              const isEditing = activeId === item.id;
              const isBusy = updatingId === item.id;
              const isArchived = Boolean(item.archived);
              const admitHref = `/institute/students/new?${new URLSearchParams({
                name: item.studentName,
                phone: item.phone,
                ...(item.email ? { email: item.email } : {}),
              }).toString()}`;

              return (
                <Card key={item.id}>
                  <CardContent className="space-y-3 pt-5">
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <h3 className="text-foreground font-semibold">
                            {item.studentName}
                          </h3>
                          <Badge variant={badge.variant}>{badge.label}</Badge>
                          <select
                            aria-label={`Change status for ${item.studentName}`}
                            value={item.status}
                            disabled={isBusy}
                            onChange={(e) => {
                              const next = e.target.value as InquiryStatus;
                              const msg =
                                next === "converted"
                                  ? `${item.studentName} marked as Converted and moved to the Converted tab.`
                                  : next === "lost"
                                    ? `${item.studentName} marked as Closed / Lost and moved to Closed / Archived.`
                                    : `Status changed to ${STATUS_BADGE[next]?.label ?? next}.`;
                              void patchInquiry({ id: item.id, status: next }, msg);
                            }}
                            className="border-border bg-surface text-foreground h-7 rounded-md border px-2 text-[11px] font-medium focus:outline-none"
                          >
                            <option value="new">New</option>
                            <option value="contacted">Contacted</option>
                            <option value="follow_up">Follow-up</option>
                            <option value="converted">Converted</option>
                            <option value="lost">Closed / Lost</option>
                          </select>
                        </div>
                        <div className="text-muted mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs">
                          <a
                            href={`tel:${item.phone}`}
                            className="text-foreground hover:text-primary inline-flex items-center gap-1 font-medium"
                          >
                            <Phone className="h-3.5 w-3.5" />
                            {item.phone}
                          </a>
                          {item.email ? (
                            <a
                              href={`mailto:${item.email}`}
                              className="hover:text-primary inline-flex items-center gap-1"
                            >
                              <Mail className="h-3.5 w-3.5" />
                              {item.email}
                            </a>
                          ) : null}
                          {item.courseInterest ? (
                            <span>Course: {item.courseInterest}</span>
                          ) : null}
                          <span>Source: {item.source}</span>
                          {item.followUpDate &&
                          item.status !== "converted" &&
                          item.status !== "lost" ? (
                            <span
                              className={`inline-flex items-center gap-1 font-medium ${
                                item.followUpDate < todayIst
                                  ? "text-danger"
                                  : "text-amber-600 dark:text-amber-400"
                              }`}
                            >
                              <Calendar className="h-3.5 w-3.5" />
                              {item.followUpDate < todayIst
                                ? `Overdue: ${item.followUpDate}`
                                : `Follow-up: ${item.followUpDate}`}
                            </span>
                          ) : null}
                        </div>
                      </div>
                    </div>

                    {/* Full Action Bar */}
                    <div className="border-border flex flex-wrap items-center gap-1.5 border-t pt-3">
                      <a
                        href={`tel:${item.phone}`}
                        className={buttonVariants({ variant: "outline", size: "sm" })}
                      >
                        <Phone className="mr-1 h-3.5 w-3.5" />
                        Call
                      </a>
                      <a
                        href={
                          buildWhatsAppLink(
                            item.phone,
                            `Hello ${item.studentName}, thank you for inquiring about ${item.courseInterest || "our courses"}. How can we help you with admission?`
                          ) ?? undefined
                        }
                        target="_blank"
                        rel="noopener noreferrer"
                        className={buttonVariants({ variant: "outline", size: "sm" })}
                      >
                        <MessageCircle className="mr-1 h-3.5 w-3.5 text-emerald-600" />
                        WhatsApp
                      </a>
                      <Button
                        size="sm"
                        variant={isEditing ? "primary" : "outline"}
                        onClick={() =>
                          isEditing ? setActiveId(null) : openFollowUp(item)
                        }
                      >
                        <MessageSquarePlus className="mr-1 h-3.5 w-3.5" />
                        {isEditing ? "Cancel" : "Follow-up"}
                      </Button>
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => openEditModal(item)}
                      >
                        <Pencil className="mr-1 h-3.5 w-3.5" />
                        Edit
                      </Button>
                      {item.status !== "converted" ? (
                        <Link
                          prefetch={false}
                          href={admitHref}
                          className={buttonVariants({ variant: "primary", size: "sm" })}
                        >
                          <UserPlus className="mr-1 h-3.5 w-3.5" />
                          Admit
                        </Link>
                      ) : null}
                      <Button
                        size="sm"
                        variant="outline"
                        loading={isBusy}
                        onClick={() =>
                          void patchInquiry(
                            { id: item.id, archived: !isArchived },
                            isArchived ? "Inquiry restored." : "Inquiry archived."
                          )
                        }
                      >
                        {isArchived ? (
                          <>
                            <ArchiveRestore className="mr-1 h-3.5 w-3.5" />
                            Restore
                          </>
                        ) : (
                          <>
                            <Archive className="mr-1 h-3.5 w-3.5" />
                            Archive
                          </>
                        )}
                      </Button>
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => setDeleteTarget(item)}
                        className="text-danger hover:bg-danger/10"
                      >
                        <Trash2 className="mr-1 h-3.5 w-3.5" />
                        Delete
                      </Button>
                    </div>

                    {item.followUps && item.followUps.length > 0 ? (
                      <div className="border-border bg-surface space-y-1.5 rounded-lg border p-2.5 text-xs">
                        {item.followUps.slice(0, 4).map((f) => (
                          <div key={f.id} className="flex justify-between gap-2">
                            <span className="text-foreground">{f.note}</span>
                            <span className="text-muted shrink-0">
                              {f.createdAt.slice(0, 10)}
                            </span>
                          </div>
                        ))}
                      </div>
                    ) : null}

                    {isEditing ? (
                      <div className="border-border space-y-3 border-t pt-3">
                        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                          <Select
                            label="Status"
                            value={nextStatus}
                            onChange={(e) =>
                              setNextStatus(e.target.value as InquiryStatus)
                            }
                            options={[
                              { value: "new", label: "New" },
                              { value: "contacted", label: "Contacted" },
                              { value: "follow_up", label: "Follow-up" },
                              { value: "converted", label: "Converted" },
                              { value: "lost", label: "Closed / Lost" },
                            ]}
                          />
                          <Input
                            label="Next Follow-up Date"
                            type="date"
                            value={nextFollowUpDate}
                            onChange={(e) => setNextFollowUpDate(e.target.value)}
                          />
                        </div>
                        <Input
                          label="Follow-up Note"
                          placeholder="Called student, will visit tomorrow..."
                          value={followUpNote}
                          onChange={(e) => setFollowUpNote(e.target.value)}
                        />
                        <div className="flex justify-end gap-2">
                          <Button
                            size="sm"
                            loading={isBusy}
                            onClick={() => void handleUpdateFollowUp(item.id)}
                          >
                            Save Follow-up
                          </Button>
                        </div>
                      </div>
                    ) : null}
                  </CardContent>
                </Card>
              );
            })
          )}
        </div>
      </div>

      {/* Edit Inquiry Modal */}
      {editItem ? (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-xs"
          onClick={() => setEditItem(null)}
        >
          <div
            className="border-border bg-background w-full max-w-md rounded-2xl border p-5 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="mb-4 flex items-center justify-between">
              <h3 className="text-foreground text-base font-bold">Edit Inquiry</h3>
              <button
                type="button"
                onClick={() => setEditItem(null)}
                aria-label="Close"
                className="text-muted hover:bg-surface rounded-lg p-1"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <form onSubmit={handleSaveEdit} className="space-y-3">
              <Input
                label="Student Name"
                value={editName}
                onChange={(e) => setEditName(e.target.value)}
                required
              />
              <Input
                label="Phone Number"
                value={editPhone}
                onChange={(e) => setEditPhone(e.target.value)}
                required
              />
              <Input
                label="Email"
                type="email"
                value={editEmail}
                onChange={(e) => setEditEmail(e.target.value)}
              />
              {courses.length > 0 ? (
                <Select
                  label="Interested Course"
                  value={editCourse}
                  onChange={(e) => setEditCourse(e.target.value)}
                  options={courses.map((c) => ({ value: c.name, label: c.name }))}
                />
              ) : (
                <Input
                  label="Interested Course"
                  value={editCourse}
                  onChange={(e) => setEditCourse(e.target.value)}
                />
              )}
              <div className="grid grid-cols-2 gap-3">
                <Select
                  label="Source"
                  value={editSource}
                  onChange={(e) => setEditSource(e.target.value)}
                  options={SOURCE_OPTIONS}
                />
                <Input
                  label="Follow-up Date"
                  type="date"
                  value={editFollowUpDate}
                  onChange={(e) => setEditFollowUpDate(e.target.value)}
                />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <Button type="button" variant="outline" onClick={() => setEditItem(null)}>
                  Cancel
                </Button>
                <Button type="submit" loading={updatingId === editItem.id}>
                  Save Changes
                </Button>
              </div>
            </form>
          </div>
        </div>
      ) : null}

      {/* Delete Confirmation Modal */}
      {deleteTarget ? (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-xs"
          onClick={() => setDeleteTarget(null)}
        >
          <div
            className="border-border bg-background w-full max-w-sm space-y-4 rounded-2xl border p-5 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <h3 className="text-foreground text-base font-bold">Delete Inquiry?</h3>
            <p className="text-muted text-xs">
              Are you sure you want to remove the inquiry for{" "}
              <strong className="text-foreground">{deleteTarget.studentName}</strong> (
              {deleteTarget.phone})?
            </p>
            <div className="flex justify-end gap-2">
              <Button
                type="button"
                variant="outline"
                onClick={() => setDeleteTarget(null)}
              >
                Cancel
              </Button>
              <Button
                type="button"
                className="bg-danger text-white hover:opacity-90"
                loading={updatingId === deleteTarget.id}
                onClick={() => void handleDelete()}
              >
                Delete
              </Button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
