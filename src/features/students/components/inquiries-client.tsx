"use client";

import * as React from "react";
import Link from "next/link";
import {
  AlertCircle,
  Archive,
  Calendar,
  CheckCircle2,
  MessageSquarePlus,
  Phone,
  Plus,
  UserPlus,
} from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { Button, buttonVariants } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import type { InquiryRecord, InquiryStatus } from "@/services/inquiry.service";
import type { CourseRecord } from "@/types/academic";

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

export function InquiriesClient({
  initialInquiries,
  courses,
}: {
  initialInquiries: InquiryRecord[];
  courses: CourseRecord[];
}) {
  const [inquiries, setInquiries] = React.useState(initialInquiries);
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
  const [updating, setUpdating] = React.useState(false);

  const [showArchived, setShowArchived] = React.useState(false);

  const [feedback, setFeedback] = React.useState<{
    type: "success" | "error";
    text: string;
  } | null>(null);

  const filtered = React.useMemo(() => {
    const q = search.trim().toLowerCase();
    return inquiries.filter((item) => {
      const isArchived = Boolean(
        (item as InquiryRecord & { archived?: boolean }).archived
      );
      if (showArchived !== isArchived) return false;
      if (statusFilter !== "all" && item.status !== statusFilter) return false;
      if (!q) return true;
      return (
        item.studentName.toLowerCase().includes(q) ||
        item.phone.toLowerCase().includes(q) ||
        item.courseInterest.toLowerCase().includes(q)
      );
    });
  }, [inquiries, search, statusFilter, showArchived]);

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
        data?: { inquiry: InquiryRecord };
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

  const openFollowUp = (item: InquiryRecord) => {
    setActiveId(item.id);
    setNextStatus(item.status === "new" ? "follow_up" : item.status);
    setNextFollowUpDate(item.followUpDate || "");
    setFollowUpNote("");
  };

  const handleUpdateFollowUp = async (id: string) => {
    setFeedback(null);
    setUpdating(true);
    try {
      const res = await fetch("/api/institute/inquiries", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          id,
          status: nextStatus,
          followUpDate: nextFollowUpDate,
          followUpNote,
        }),
      });
      const json = (await res.json()) as {
        ok: boolean;
        data?: { inquiry: InquiryRecord };
        error?: { message?: string };
      };
      if (!res.ok || !json.ok || !json.data) {
        setFeedback({
          type: "error",
          text: json.error?.message ?? "Could not update inquiry.",
        });
        return;
      }
      setInquiries((prev) =>
        prev.map((item) => (item.id === id ? json.data!.inquiry : item))
      );
      setActiveId(null);
      setFollowUpNote("");
      setFeedback({ type: "success", text: "Follow-up updated." });
    } catch {
      setFeedback({ type: "error", text: "Network error while updating." });
    } finally {
      setUpdating(false);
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
          href="/institute/students/new"
          className={buttonVariants({ variant: "primary", size: "md" })}
        >
          <UserPlus className="mr-1.5 h-4 w-4" />
          Admit Student
        </Link>
      </div>

      {feedback ? (
        <div
          className={`flex items-center gap-2 rounded-lg border p-3 text-sm ${
            feedback.type === "success"
              ? "border-emerald-200 bg-emerald-50 text-emerald-800 dark:border-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-300"
              : "border-red-200 bg-red-50 text-red-700 dark:border-red-900 dark:bg-red-950/40 dark:text-red-300"
          }`}
        >
          {feedback.type === "success" ? (
            <CheckCircle2 className="h-4 w-4 shrink-0" />
          ) : (
            <AlertCircle className="h-4 w-4 shrink-0" />
          )}
          <span>{feedback.text}</span>
        </div>
      ) : null}

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        <Card className="lg:col-span-1">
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
                  options={[
                    { value: "Walk-in", label: "Walk-in" },
                    { value: "Phone Call", label: "Phone Call" },
                    { value: "WhatsApp", label: "WhatsApp" },
                    { value: "Referral", label: "Referral" },
                    { value: "Social Media", label: "Social Media" },
                  ]}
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
          <div className="flex flex-wrap items-center gap-2">
            <Button
              type="button"
              size="sm"
              variant={!showArchived ? "primary" : "outline"}
              onClick={() => setShowArchived(false)}
            >
              Active Inquiries (
              {
                inquiries.filter(
                  (i) => !(i as InquiryRecord & { archived?: boolean }).archived
                ).length
              }
              )
            </Button>
            <Button
              type="button"
              size="sm"
              variant={showArchived ? "primary" : "outline"}
              onClick={() => setShowArchived(true)}
            >
              <Archive className="mr-1.5 h-3.5 w-3.5" aria-hidden="true" />
              Archived (
              {
                inquiries.filter((i) =>
                  Boolean((i as InquiryRecord & { archived?: boolean }).archived)
                ).length
              }
              )
            </Button>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <div className="min-w-[220px] flex-1">
              <Input
                placeholder="Search by name, phone, or course..."
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
            </div>
            <div className="w-44">
              <Select
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value)}
                options={[
                  { value: "all", label: "All Statuses" },
                  { value: "new", label: "New" },
                  { value: "contacted", label: "Contacted" },
                  { value: "follow_up", label: "Follow-up" },
                  { value: "converted", label: "Converted" },
                  { value: "lost", label: "Closed / Lost" },
                ]}
              />
            </div>
          </div>

          {filtered.length === 0 ? (
            <Card>
              <CardContent className="text-muted py-10 text-center text-sm">
                No inquiries found. Add your first inquiry from the form on the left.
              </CardContent>
            </Card>
          ) : (
            filtered.map((item) => {
              const badge = STATUS_BADGE[item.status] ?? STATUS_BADGE.new;
              const isEditing = activeId === item.id;
              return (
                <Card key={item.id}>
                  <CardContent className="space-y-3 pt-5">
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div>
                        <div className="flex items-center gap-2">
                          <h3 className="text-foreground font-semibold">
                            {item.studentName}
                          </h3>
                          <Badge variant={badge.variant}>{badge.label}</Badge>
                        </div>
                        <div className="text-muted mt-1 flex flex-wrap items-center gap-3 text-xs">
                          <span className="inline-flex items-center gap-1">
                            <Phone className="h-3.5 w-3.5" />
                            {item.phone}
                          </span>
                          {item.courseInterest ? (
                            <span>Course: {item.courseInterest}</span>
                          ) : null}
                          <span>Source: {item.source}</span>
                          {item.followUpDate ? (
                            <span className="inline-flex items-center gap-1 text-amber-600 dark:text-amber-400">
                              <Calendar className="h-3.5 w-3.5" />
                              Follow-up: {item.followUpDate}
                            </span>
                          ) : null}
                        </div>
                      </div>
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() =>
                          isEditing ? setActiveId(null) : openFollowUp(item)
                        }
                      >
                        <MessageSquarePlus className="mr-1.5 h-3.5 w-3.5" />
                        {isEditing ? "Cancel" : "Follow-up"}
                      </Button>
                    </div>

                    {item.followUps && item.followUps.length > 0 ? (
                      <div className="border-border bg-surface space-y-1.5 rounded-lg border p-2.5 text-xs">
                        {item.followUps.slice(0, 3).map((f) => (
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
                            loading={updating}
                            onClick={() => handleUpdateFollowUp(item.id)}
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
    </div>
  );
}
