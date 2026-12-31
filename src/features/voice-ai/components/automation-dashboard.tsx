"use client";

import * as React from "react";
import { AlertOctagon, Calendar, CheckCircle2, Play, RefreshCw, ShieldCheck } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";

interface OverviewMetrics {
  emergency_stop_active: boolean;
  active_rules: number;
  draft_campaigns: number;
  scheduled_jobs: number;
  eligible_records: number;
  excluded_records: number;
  pending_human_reviews: number;
  payment_promises: number;
  pending_payment_verifications: number;
  suppressed_contacts: number;
  completed_sandbox_sessions: number;
  failed_jobs: number;
  estimated_usage_cost_usd: number;
}

interface CampaignItem {
  campaign_id: string;
  name: string;
  state: string;
  eligible_count: number;
  excluded_count: number;
  completed_jobs: number;
  cancelled_jobs: number;
  skipped_jobs: number;
  estimated_cost_usd: number;
}

export function AutomationDashboard() {
  const [overview, setOverview] = React.useState<OverviewMetrics | null>(null);
  const [campaigns, setCampaigns] = React.useState<CampaignItem[]>([]);
  const [campaignName, setCampaignName] = React.useState("");
  const [busy, setBusy] = React.useState(false);

  const load = React.useCallback(async () => {
    const [ovRes, cpRes] = await Promise.all([
      fetch("/api/su/voice-ai/automation/overview", { cache: "no-store" }),
      fetch("/api/su/voice-ai/automation/campaigns", { cache: "no-store" }),
    ]);
    const ovJson = (await ovRes.json().catch(() => null)) as { ok?: boolean; data?: OverviewMetrics } | null;
    const cpJson = (await cpRes.json().catch(() => null)) as { ok?: boolean; data?: CampaignItem[] } | null;
    if (ovJson?.ok && ovJson.data) setOverview(ovJson.data);
    if (cpJson?.ok && cpJson.data) setCampaigns(cpJson.data);
  }, []);

  React.useEffect(() => {
    const t = window.setTimeout(() => void load(), 0);
    return () => window.clearTimeout(t);
  }, [load]);

  async function createCampaign() {
    if (!campaignName.trim()) return;
    setBusy(true);
    try {
      await fetch("/api/su/voice-ai/automation/campaigns", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: campaignName.trim() }),
      });
      setCampaignName("");
      await load();
    } finally {
      setBusy(false);
    }
  }

  async function runAction(id: string, action: "submit" | "approve" | "schedule" | "run_sandbox" | "cancel") {
    setBusy(true);
    try {
      await fetch(`/api/su/voice-ai/automation/campaigns/${encodeURIComponent(id)}/action`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action }),
      });
      await load();
    } finally {
      setBusy(false);
    }
  }

  async function toggleEmergencyStop() {
    const next = !(overview?.emergency_stop_active ?? false);
    await fetch(`/api/su/voice-ai/automation/emergency-stop?active=${String(next)}`, {
      method: "POST",
    });
    await load();
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-amber-500/30 bg-amber-500/5 px-4 py-2.5 text-xs">
        <div className="flex items-center gap-2 font-medium text-amber-700 dark:text-amber-300">
          <ShieldCheck className="h-4 w-4" />
          Sandbox Fee Reminder Automation — Outbound calling disabled; zero production fee mutations.
        </div>
        <div className="flex items-center gap-2">
          <Button size="sm" variant="outline" onClick={() => void load()}>
            <RefreshCw className="h-3.5 w-3.5" /> Refresh
          </Button>
          <Button
            size="sm"
            variant={overview?.emergency_stop_active ? "primary" : "destructive"}
            onClick={() => void toggleEmergencyStop()}
          >
            <AlertOctagon className="h-3.5 w-3.5" />
            {overview?.emergency_stop_active ? "Release Emergency Stop" : "Emergency Stop"}
          </Button>
        </div>
      </div>

      <div className="grid grid-cols-2 gap-3 text-xs md:grid-cols-4">
        <Card>
          <CardHeader className="pb-1">
            <CardTitle className="text-xs font-medium">Eligible / Excluded</CardTitle>
          </CardHeader>
          <CardContent className="text-lg font-bold">
            {overview?.eligible_records ?? 0} / {overview?.excluded_records ?? 0}
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="pb-1">
            <CardTitle className="text-xs font-medium">Active Rules / Campaigns</CardTitle>
          </CardHeader>
          <CardContent className="text-lg font-bold">
            {overview?.active_rules ?? 0} / {overview?.draft_campaigns ?? 0}
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="pb-1">
            <CardTitle className="text-xs font-medium">Pending Reviews / Promises</CardTitle>
          </CardHeader>
          <CardContent className="text-lg font-bold">
            {overview?.pending_human_reviews ?? 0} / {overview?.payment_promises ?? 0}
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="pb-1">
            <CardTitle className="text-xs font-medium">Sandbox Done / Est. Cost</CardTitle>
          </CardHeader>
          <CardContent className="text-lg font-bold">
            {overview?.completed_sandbox_sessions ?? 0} ($
            {(overview?.estimated_usage_cost_usd ?? 0).toFixed(4)})
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-sm">
            <Calendar className="h-4 w-4 text-primary" />
            Fee Reminder Campaign Manager (Sandbox)
          </CardTitle>
          <CardDescription className="text-xs">
            Consent, opt-out, dispute, and minor-protection exclusions cannot be overridden.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-3 text-xs">
          <div className="flex flex-wrap gap-2">
            <Input
              value={campaignName}
              onChange={(e) => setCampaignName(e.target.value)}
              placeholder="New sandbox campaign name..."
              className="h-8 max-w-sm text-xs"
            />
            <Button size="sm" variant="primary" disabled={busy} onClick={() => void createCampaign()}>
              Create Draft
            </Button>
          </div>
          {campaigns.length === 0 ? (
            <p className="text-muted">No sandbox campaigns created yet.</p>
          ) : (
            <div className="space-y-2">
              {campaigns.map((c) => (
                <div
                  key={c.campaign_id}
                  className="border-border flex flex-wrap items-center justify-between gap-2 rounded border p-3"
                >
                  <div>
                    <div className="flex items-center gap-2 font-semibold">
                      <span>{c.name}</span>
                      <Badge variant={c.state === "COMPLETED" ? "success" : "outline"}>
                        {c.state}
                      </Badge>
                    </div>
                    <div className="text-muted text-[10px]">
                      Eligible: {c.eligible_count} | Excluded: {c.excluded_count} | Completed:{" "}
                      {c.completed_jobs} | Cancelled: {c.cancelled_jobs} | Est: $
                      {c.estimated_cost_usd.toFixed(4)}
                    </div>
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {c.state === "DRAFT" && (
                      <Button size="sm" variant="outline" onClick={() => void runAction(c.campaign_id, "submit")}>
                        Submit
                      </Button>
                    )}
                    {c.state === "REVIEW_REQUIRED" && (
                      <Button size="sm" variant="primary" onClick={() => void runAction(c.campaign_id, "approve")}>
                        <CheckCircle2 className="h-3.5 w-3.5" /> Approve
                      </Button>
                    )}
                    {c.state === "APPROVED" && (
                      <Button size="sm" variant="outline" onClick={() => void runAction(c.campaign_id, "schedule")}>
                        Schedule
                      </Button>
                    )}
                    {c.state === "SCHEDULED" && (
                      <Button size="sm" variant="primary" onClick={() => void runAction(c.campaign_id, "run_sandbox")}>
                        <Play className="h-3.5 w-3.5" /> Run Sandbox
                      </Button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
