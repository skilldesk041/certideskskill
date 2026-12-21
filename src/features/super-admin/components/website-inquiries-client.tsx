"use client";

import * as React from "react";
import {
  AlertCircle,
  CheckCircle2,
  Inbox,
  Mail,
  MessageSquare,
  RefreshCw,
  X,
} from "lucide-react";
import { cn } from "@/lib/cn";
import { Badge, type BadgeVariant } from "@/components/ui/badge";
import { Button, buttonVariants } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import type {
  WebsiteInquiryRecord,
  WebsiteInquiryStatus,
} from "@/services/website-inquiry.service";

type InquiryFilter = "all" | WebsiteInquiryStatus;

const FILTER_OPTIONS: Array<{ value: InquiryFilter; label: string }> = [
  { value: "all", label: "All" },
  { value: "new", label: "New" },
  { value: "reviewed", label: "Reviewed" },
  { value: "replied", label: "Replied" },
];

const STATUS_META: Record<
  WebsiteInquiryStatus,
  { label: string; variant: BadgeVariant }
> = {
  new: { label: "New", variant: "warning" },
  reviewed: { label: "Reviewed", variant: "primary" },
  replied: { label: "Replied", variant: "success" },
};

function formatInquiryDate(iso: string): string {
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) {
    return iso;
  }
  return parsed.toLocaleString("en-IN", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function formatSourceLabel(source: WebsiteInquiryRecord["source"]): string {
  if (source === "homepage_paper_plane") return "Homepage Contact Form";
  return source;
}

export function WebsiteInquiriesClient({
  initialInquiries,
  initialError = null,
}: {
  initialInquiries: WebsiteInquiryRecord[];
  initialError?: string | null;
}) {
  const [inquiries, setInquiries] = React.useState(initialInquiries);
  const [filter, setFilter] = React.useState<InquiryFilter>("all");
  const [updatingAction, setUpdatingAction] = React.useState<{
    id: string;
    status: WebsiteInquiryStatus;
  } | null>(null);
  const [refreshing, setRefreshing] = React.useState(false);
  const [error, setError] = React.useState<string | null>(initialError);
  const [loadFailed, setLoadFailed] = React.useState(Boolean(initialError));

  const counts = React.useMemo(() => {
    const result: Record<InquiryFilter, number> = {
      all: inquiries.length,
      new: 0,
      reviewed: 0,
      replied: 0,
    };
    for (const item of inquiries) {
      if (item.status === "new") result.new += 1;
      else if (item.status === "reviewed") result.reviewed += 1;
      else if (item.status === "replied") result.replied += 1;
    }
    return result;
  }, [inquiries]);

  const filtered = React.useMemo(
    () =>
      filter === "all" ? inquiries : inquiries.filter((item) => item.status === filter),
    [inquiries, filter]
  );

  const handleRefresh = async () => {
    setRefreshing(true);
    setError(null);
    try {
      const res = await fetch("/api/su/website-inquiries", { method: "GET" });
      const json = (await res.json().catch(() => null)) as {
        ok?: boolean;
        data?: { inquiries?: WebsiteInquiryRecord[] };
        error?: { message?: string };
      } | null;

      if (!res.ok || !json?.ok || !Array.isArray(json.data?.inquiries)) {
        setLoadFailed(true);
        setError(
          json?.error?.message ?? "Unable to load website inquiries. Please try again."
        );
        return;
      }

      setInquiries(json.data.inquiries);
      setLoadFailed(false);
    } catch {
      setLoadFailed(true);
      setError("Network error while loading website inquiries. Please try again.");
    } finally {
      setRefreshing(false);
    }
  };

  const handleStatusChange = async (id: string, status: WebsiteInquiryStatus) => {
    setUpdatingAction({ id, status });
    setError(null);
    try {
      const res = await fetch("/api/su/website-inquiries", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id, status }),
      });
      const json = (await res.json().catch(() => null)) as {
        ok?: boolean;
        data?: { inquiry?: WebsiteInquiryRecord };
        error?: { message?: string };
      } | null;

      if (!res.ok || !json?.ok || !json.data?.inquiry) {
        setError(
          json?.error?.message ?? `Unable to mark inquiry as ${status}. Please try again.`
        );
        return;
      }

      const updated = json.data.inquiry;
      setInquiries((prev) => prev.map((item) => (item.id === id ? updated : item)));
    } catch {
      setError(`Network error while updating inquiry status. Please try again.`);
    } finally {
      setUpdatingAction(null);
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div
          role="tablist"
          aria-label="Filter inquiries by status"
          className="border-border bg-background inline-flex max-w-full flex-wrap gap-1 rounded-xl border p-1"
        >
          {FILTER_OPTIONS.map((option) => {
            const active = filter === option.value;
            return (
              <button
                key={option.value}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setFilter(option.value)}
                className={cn(
                  "focus-visible:outline-primary cursor-pointer rounded-lg px-3 py-1.5 text-xs font-semibold whitespace-nowrap transition focus-visible:outline-2 focus-visible:outline-offset-2",
                  active
                    ? "bg-primary text-white shadow-xs"
                    : "text-muted hover:bg-surface hover:text-foreground"
                )}
              >
                {option.label}{" "}
                <span
                  className={cn("tabular-nums", active ? "text-white/90" : "text-muted")}
                >
                  ({counts[option.value]})
                </span>
              </button>
            );
          })}
        </div>

        <Button
          size="sm"
          variant="outline"
          loading={refreshing}
          leftIcon={<RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />}
          onClick={() => void handleRefresh()}
        >
          Refresh
        </Button>
      </div>

      {error && (
        <div
          role="alert"
          className="border-danger/30 bg-danger-soft text-danger flex flex-wrap items-start justify-between gap-3 rounded-xl border px-4 py-3 text-sm"
        >
          <div className="flex min-w-0 items-start gap-2.5">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
            <p className="min-w-0 break-words">{error}</p>
          </div>
          <div className="flex shrink-0 items-center gap-2">
            {loadFailed && (
              <Button
                size="sm"
                variant="outline"
                loading={refreshing}
                onClick={() => void handleRefresh()}
              >
                Retry
              </Button>
            )}
            <button
              type="button"
              aria-label="Dismiss error"
              onClick={() => setError(null)}
              className="hover:bg-danger/10 cursor-pointer rounded-md p-1 transition"
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>
        </div>
      )}

      {refreshing && inquiries.length === 0 ? (
        <div
          className="animate-pulse space-y-3"
          aria-busy="true"
          aria-label="Refreshing inquiries"
        >
          {[0, 1].map((idx) => (
            <div
              key={idx}
              className="border-border bg-background space-y-3 rounded-xl border p-4 sm:p-5"
            >
              <div className="bg-border/60 h-5 w-44 rounded" />
              <div className="bg-border/40 h-16 w-full rounded-xl" />
            </div>
          ))}
        </div>
      ) : filtered.length === 0 ? (
        <Card>
          <CardContent className="flex flex-col items-center justify-center gap-3 px-4 py-12 text-center">
            <div className="bg-surface border-border text-muted flex h-11 w-11 items-center justify-center rounded-xl border">
              <Inbox className="h-5 w-5" aria-hidden="true" />
            </div>
            <div className="space-y-1">
              <p className="text-foreground text-sm font-semibold">
                {loadFailed && inquiries.length === 0
                  ? "Could not display inquiries"
                  : filter === "all"
                    ? "No website inquiries yet"
                    : `No ${STATUS_META[filter].label.toLowerCase()} inquiries`}
              </p>
              <p className="text-muted max-w-md text-xs">
                {loadFailed && inquiries.length === 0
                  ? "Use the Retry button above to reload inquiries from the server."
                  : filter === "all"
                    ? "Messages submitted through the homepage contact form will appear here."
                    : `There are currently no inquiries marked as ${STATUS_META[filter].label.toLowerCase()}.`}
              </p>
            </div>
            {filter !== "all" && (
              <Button size="sm" variant="outline" onClick={() => setFilter("all")}>
                Show All Inquiries
              </Button>
            )}
          </CardContent>
        </Card>
      ) : (
        <div className="space-y-3">
          {filtered.map((item) => {
            const isUpdatingRow = updatingAction?.id === item.id;
            const isMarkingReviewed =
              isUpdatingRow && updatingAction.status === "reviewed";
            const isMarkingReplied = isUpdatingRow && updatingAction.status === "replied";
            const statusMeta = STATUS_META[item.status];

            return (
              <Card key={item.id}>
                <CardHeader className="border-border flex flex-row flex-wrap items-start justify-between gap-3 border-b pb-3">
                  <div className="flex min-w-0 items-start gap-3">
                    <div className="bg-primary-soft text-primary flex h-9 w-9 shrink-0 items-center justify-center rounded-lg">
                      <Mail className="h-4 w-4" aria-hidden="true" />
                    </div>
                    <div className="min-w-0">
                      <CardTitle className="truncate text-sm font-semibold">
                        {item.name}
                      </CardTitle>
                      <p className="text-muted mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs">
                        <span className="font-mono break-all">{item.email}</span>
                        <span aria-hidden="true">&bull;</span>
                        <span>{formatInquiryDate(item.createdAt)}</span>
                      </p>
                    </div>
                  </div>
                  <Badge variant={statusMeta.variant} className="shrink-0">
                    {statusMeta.label}
                  </Badge>
                </CardHeader>

                <CardContent className="space-y-3 pt-3 text-sm">
                  <div className="bg-surface/70 border-border flex items-start gap-2.5 rounded-xl border p-3">
                    <MessageSquare
                      className="text-muted mt-0.5 h-4 w-4 shrink-0"
                      aria-hidden="true"
                    />
                    <p className="text-foreground min-w-0 flex-1 break-words whitespace-pre-wrap">
                      {item.message}
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <p className="text-muted text-xs">
                      <span>{formatSourceLabel(item.source)}</span>
                      <span className="mx-1.5" aria-hidden="true">
                        &bull;
                      </span>
                      <span className="font-mono">{item.id}</span>
                      {item.updatedAt && item.updatedAt !== item.createdAt && (
                        <>
                          <span className="mx-1.5" aria-hidden="true">
                            &bull;
                          </span>
                          <span>Updated {formatInquiryDate(item.updatedAt)}</span>
                        </>
                      )}
                    </p>

                    <div className="flex flex-wrap items-center gap-2">
                      <a
                        href={`mailto:${encodeURIComponent(item.email)}?subject=${encodeURIComponent("Re: Your CertiDesk Inquiry")}`}
                        className={buttonVariants({
                          variant: "outline",
                          size: "sm",
                          className: "gap-1.5",
                        })}
                      >
                        <Mail className="h-3.5 w-3.5" aria-hidden="true" />
                        Reply via Email
                      </a>
                      {item.status === "new" && (
                        <Button
                          size="sm"
                          variant="outline"
                          disabled={isUpdatingRow}
                          loading={isMarkingReviewed}
                          onClick={() => void handleStatusChange(item.id, "reviewed")}
                        >
                          Mark Reviewed
                        </Button>
                      )}
                      {item.status !== "replied" && (
                        <Button
                          size="sm"
                          disabled={isUpdatingRow}
                          loading={isMarkingReplied}
                          leftIcon={
                            <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                          }
                          onClick={() => void handleStatusChange(item.id, "replied")}
                        >
                          Mark Replied
                        </Button>
                      )}
                    </div>
                  </div>
                </CardContent>
              </Card>
            );
          })}
        </div>
      )}
    </div>
  );
}
