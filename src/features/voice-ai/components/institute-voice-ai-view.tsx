"use client";

import * as React from "react";
import { PhoneOff, RefreshCw, ShieldCheck } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { ActionReviewQueue } from "./action-review-queue";

interface EligibilityItem {
  student: {
    studentId: string;
    studentCode: string;
    displayName: string;
    courseName: string;
    status: string;
  };
  eligibility: {
    eligible: boolean;
    category: string;
    reasons: string[];
  };
  overduePaise: number;
}

export function InstituteVoiceAiView() {
  const [items, setItems] = React.useState<EligibilityItem[]>([]);
  const [loading, setLoading] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);

  const loadEligibility = React.useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch("/api/su/voice-ai/integration/defaulters?limit=25", {
        cache: "no-store",
      });
      const json = (await res.json()) as {
        ok?: boolean;
        data?: { items?: EligibilityItem[] };
        error?: { message?: string };
      };
      if (!res.ok || !json.ok) {
        setError(json.error?.message || "Could not load reminder eligibility preview.");
        return;
      }
      setItems(json.data?.items ?? []);
    } catch {
      setError("Network error while loading eligibility preview.");
    } finally {
      setLoading(false);
    }
  }, []);

  React.useEffect(() => {
    const t = window.setTimeout(() => void loadEligibility(), 0);
    return () => window.clearTimeout(t);
  }, [loadEligibility]);

  const eligibleCount = items.filter((i) => i.eligibility.eligible).length;
  const excludedCount = items.length - eligibleCount;

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-amber-500/30 bg-amber-500/5 px-4 py-2.5 text-xs">
        <div className="flex items-center gap-2 font-medium text-amber-700 dark:text-amber-300">
          <ShieldCheck className="h-4 w-4" />
          AI Voice Reminders (Sandbox Preview) — Consent-gated, tenant-isolated, read-only fee
          summaries.
        </div>
        <Badge variant="danger">
          <PhoneOff className="mr-1 h-3 w-3" /> Outbound Calling: Disabled
        </Badge>
      </div>

      <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
        <Card>
          <CardHeader className="pb-1">
            <CardTitle className="text-xs font-medium">Students Evaluated</CardTitle>
          </CardHeader>
          <CardContent className="text-2xl font-bold">{items.length}</CardContent>
        </Card>
        <Card>
          <CardHeader className="pb-1">
            <CardTitle className="text-xs font-medium">Eligible (Consent Verified)</CardTitle>
          </CardHeader>
          <CardContent className="text-2xl font-bold text-emerald-600">{eligibleCount}</CardContent>
        </Card>
        <Card>
          <CardHeader className="pb-1">
            <CardTitle className="text-xs font-medium">Excluded / Suppressed</CardTitle>
          </CardHeader>
          <CardContent className="text-2xl font-bold text-amber-600">{excludedCount}</CardContent>
        </Card>
      </div>

      <ActionReviewQueue />

      <Card>
        <CardHeader className="flex flex-row items-center justify-between gap-2">
          <div>
            <CardTitle className="text-sm">Reminder Eligibility Preview (Your Institute)</CardTitle>
            <CardDescription className="text-xs">
              Shows exact reasons why each student is eligible or excluded before any reminder.
            </CardDescription>
          </div>
          <Button
            size="sm"
            variant="outline"
            onClick={() => void loadEligibility()}
            disabled={loading}
          >
            <RefreshCw className="h-3.5 w-3.5" /> Refresh
          </Button>
        </CardHeader>
        <CardContent className="space-y-2 text-xs">
          {error && (
            <div className="rounded border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-amber-700 dark:text-amber-300">
              {error}
            </div>
          )}
          {items.length === 0 ? (
            <p className="text-muted">No student fee records found for preview.</p>
          ) : (
            items.map((item) => (
              <div
                key={item.student.studentId}
                className="border-border flex flex-wrap items-center justify-between gap-2 rounded border p-3"
              >
                <div className="space-y-0.5">
                  <div className="flex items-center gap-2 font-semibold">
                    <span>{item.student.displayName}</span>
                    <Badge variant="outline">{item.student.studentCode}</Badge>
                    <Badge variant="outline">{item.student.status}</Badge>
                  </div>
                  <p className="text-muted text-[11px]">
                    {item.eligibility.reasons.join(" ")}
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <span className="font-mono font-semibold">
                    ₹{(item.overduePaise / 100).toLocaleString("en-IN")}
                  </span>
                  <Badge variant={item.eligibility.eligible ? "success" : "warning"}>
                    {item.eligibility.category}
                  </Badge>
                </div>
              </div>
            ))
          )}
        </CardContent>
      </Card>
    </div>
  );
}
