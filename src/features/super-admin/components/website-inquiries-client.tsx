"use client";

import * as React from "react";
import { CheckCircle2, Mail, MessageSquare } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import type {
  WebsiteInquiryRecord,
  WebsiteInquiryStatus,
} from "@/services/website-inquiry.service";

export function WebsiteInquiriesClient({
  initialInquiries,
}: {
  initialInquiries: WebsiteInquiryRecord[];
}) {
  const [inquiries, setInquiries] = React.useState(initialInquiries);
  const [filter, setFilter] = React.useState<"all" | WebsiteInquiryStatus>("all");
  const [updatingId, setUpdatingId] = React.useState<string | null>(null);

  const filtered = React.useMemo(
    () =>
      filter === "all" ? inquiries : inquiries.filter((item) => item.status === filter),
    [inquiries, filter]
  );

  const handleStatusChange = async (id: string, status: WebsiteInquiryStatus) => {
    setUpdatingId(id);
    try {
      const res = await fetch("/api/su/website-inquiries", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id, status }),
      });
      const json = (await res.json()) as {
        ok: boolean;
        data?: { inquiry: WebsiteInquiryRecord };
      };
      if (res.ok && json.ok && json.data) {
        setInquiries((prev) =>
          prev.map((item) => (item.id === id ? json.data!.inquiry : item))
        );
      }
    } finally {
      setUpdatingId(null);
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="bg-surface inline-flex gap-1 rounded-xl p-1">
          {(["all", "new", "reviewed", "replied"] as const).map((tab) => (
            <button
              key={tab}
              type="button"
              onClick={() => setFilter(tab)}
              className={`rounded-lg px-3 py-1.5 text-xs font-semibold capitalize transition ${
                filter === tab
                  ? "bg-primary text-white shadow-xs"
                  : "text-muted hover:text-foreground"
              }`}
            >
              {tab} (
              {tab === "all"
                ? inquiries.length
                : inquiries.filter((i) => i.status === tab).length}
              )
            </button>
          ))}
        </div>
      </div>

      {filtered.length === 0 ? (
        <Card>
          <CardContent className="text-muted py-12 text-center text-sm">
            No website inquiries in this view yet.
          </CardContent>
        </Card>
      ) : (
        <div className="space-y-3">
          {filtered.map((item) => (
            <Card key={item.id}>
              <CardHeader className="border-border flex flex-row flex-wrap items-center justify-between gap-2 border-b pb-3">
                <div className="flex items-center gap-2.5">
                  <div className="bg-primary/10 text-primary flex h-9 w-9 items-center justify-center rounded-lg">
                    <Mail className="h-4 w-4" aria-hidden="true" />
                  </div>
                  <div>
                    <CardTitle className="text-sm">{item.name}</CardTitle>
                    <p className="text-muted font-mono text-xs">
                      {item.email} &bull; {item.createdAt.slice(0, 16).replace("T", " ")}
                    </p>
                  </div>
                </div>
                <Badge
                  variant={
                    item.status === "replied"
                      ? "success"
                      : item.status === "reviewed"
                        ? "primary"
                        : "warning"
                  }
                >
                  {item.status.toUpperCase()}
                </Badge>
              </CardHeader>
              <CardContent className="space-y-3 pt-3 text-sm">
                <div className="bg-surface/70 border-border flex items-start gap-2 rounded-xl border p-3">
                  <MessageSquare
                    className="text-muted mt-0.5 h-4 w-4 shrink-0"
                    aria-hidden="true"
                  />
                  <p className="text-foreground whitespace-pre-wrap">{item.message}</p>
                </div>
                <div className="flex flex-wrap items-center justify-end gap-2">
                  <a
                    href={`mailto:${encodeURIComponent(item.email)}?subject=${encodeURIComponent("Re: Your CertiDesk Inquiry")}`}
                    className="border-border bg-surface text-foreground hover:bg-background inline-flex h-8 items-center rounded-lg border px-3 text-xs font-medium"
                  >
                    Reply via Email
                  </a>
                  {item.status === "new" && (
                    <Button
                      size="sm"
                      variant="outline"
                      loading={updatingId === item.id}
                      onClick={() => handleStatusChange(item.id, "reviewed")}
                    >
                      Mark Reviewed
                    </Button>
                  )}
                  {item.status !== "replied" && (
                    <Button
                      size="sm"
                      loading={updatingId === item.id}
                      leftIcon={<CheckCircle2 className="h-3.5 w-3.5" />}
                      onClick={() => handleStatusChange(item.id, "replied")}
                    >
                      Mark Replied
                    </Button>
                  )}
                </div>
              </CardContent>
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}
