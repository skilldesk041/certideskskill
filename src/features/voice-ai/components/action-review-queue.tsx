"use client";

import * as React from "react";
import { CheckCircle2, RefreshCw, ShieldCheck, XCircle } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";

interface ProposalItem {
  id: string;
  studentCode: string;
  actionType: string;
  reviewStatus: "pending" | "approved" | "rejected";
  validationStatus: string;
  proposedValues: Record<string, unknown>;
  verifiedSnapshot: Record<string, unknown>;
  createdAt: string;
  feeMutationApplied: false;
}

export function ActionReviewQueue() {
  const [items, setItems] = React.useState<ProposalItem[]>([]);
  const [loading, setLoading] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);

  const load = React.useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch("/api/su/voice-ai/integration/actions", { cache: "no-store" });
      const json = (await res.json()) as {
        ok?: boolean;
        data?: ProposalItem[];
        error?: { message?: string };
      };
      if (!res.ok || !json.ok) {
        setError(json.error?.message || "Integration review queue unavailable.");
        return;
      }
      setItems(json.data ?? []);
    } catch {
      setError("Network error while loading action review queue.");
    } finally {
      setLoading(false);
    }
  }, []);

  React.useEffect(() => {
    const t = window.setTimeout(() => void load(), 0);
    return () => window.clearTimeout(t);
  }, [load]);

  async function decide(id: string, status: "approved" | "rejected") {
    await fetch(`/api/su/voice-ai/integration/actions/${encodeURIComponent(id)}/review`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ status }),
    });
    await load();
  }

  return (
    <Card>
      <CardHeader className="flex flex-row items-center justify-between gap-2">
        <div>
          <CardTitle className="flex items-center gap-2 text-sm">
            <ShieldCheck className="h-4 w-4 text-primary" />
            AI Action Review Queue
          </CardTitle>
          <CardDescription className="text-xs">
            Approving a proposal creates a follow-up entry only — fee balances are never modified.
          </CardDescription>
        </div>
        <Button size="sm" variant="outline" onClick={() => void load()} disabled={loading}>
          <RefreshCw className="h-3.5 w-3.5" /> Refresh
        </Button>
      </CardHeader>
      <CardContent className="space-y-2.5 text-xs">
        {error && (
          <div className="rounded border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-amber-700 dark:text-amber-300">
            {error}
          </div>
        )}
        {items.length === 0 ? (
          <p className="text-muted">No AI action proposals pending review.</p>
        ) : (
          items.map((p) => (
            <div
              key={p.id}
              className="border-border flex flex-wrap items-center justify-between gap-2 rounded border p-3"
            >
              <div className="space-y-0.5">
                <div className="flex items-center gap-2 font-semibold">
                  <span>{p.actionType}</span>
                  <Badge variant="outline">{p.studentCode}</Badge>
                  <Badge
                    variant={
                      p.reviewStatus === "approved"
                        ? "success"
                        : p.reviewStatus === "rejected"
                          ? "danger"
                          : "warning"
                    }
                  >
                    {p.reviewStatus}
                  </Badge>
                </div>
                <div className="text-muted font-mono text-[10px]">
                  {JSON.stringify(p.proposedValues)}
                </div>
              </div>
              {p.reviewStatus === "pending" && (
                <div className="flex items-center gap-1.5">
                  <Button size="sm" variant="primary" onClick={() => void decide(p.id, "approved")}>
                    <CheckCircle2 className="h-3.5 w-3.5" /> Approve
                  </Button>
                  <Button size="sm" variant="outline" onClick={() => void decide(p.id, "rejected")}>
                    <XCircle className="h-3.5 w-3.5" /> Reject
                  </Button>
                </div>
              )}
            </div>
          ))
        )}
      </CardContent>
    </Card>
  );
}
