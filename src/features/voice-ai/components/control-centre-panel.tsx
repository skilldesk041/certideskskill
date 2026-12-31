"use client";

import * as React from "react";
import { AlertTriangle, BarChart3, History, RefreshCw } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Spinner } from "@/components/ui/spinner";
import { TelephonyGatewayPanel } from "./telephony-gateway-panel";
import { PaymentManagementPanel } from "./payment-management-panel";

interface ControlCentreData {
  overview?: {
    financial?: {
      total_requested_paise: number;
      total_paid_paise: number;
      reconciliation_exceptions: number;
      receipts_issued: number;
    };
    telephony?: {
      active_sandbox_calls: number;
      total_calls: number;
      global_kill_switch_active: boolean;
    };
    operations?: {
      open_incidents: number;
      total_incidents: number;
      audit_entries: number;
    };
  } | null;
  incidents?: {
    incidents?: Array<{
      incident_id: string;
      severity: string;
      service: string;
      title: string;
      status: string;
      occurrence_count: number;
    }>;
  } | null;
  auditLogs?: {
    audit_logs?: Array<{
      audit_id: string;
      action: string;
      actor_role: string;
      resource_ref: string;
      created_at: string;
    }>;
  } | null;
}

export function ControlCentrePanel() {
  const [dateRange, setDateRange] = React.useState("30d");
  const [subTab, setSubTab] = React.useState<
    "overview" | "telephony" | "payments" | "incidents" | "audit"
  >("overview");
  const [data, setData] = React.useState<ControlCentreData | null>(null);
  const [loading, setLoading] = React.useState(false);
  const [errorMsg, setErrorMsg] = React.useState<string | null>(null);

  const load = React.useCallback(async (range: string) => {
    setLoading(true);
    setErrorMsg(null);
    try {
      const res = await fetch(
        `/api/su/voice-ai/control-centre/overview?date_range=${encodeURIComponent(range)}&environment=sandbox`,
        { cache: "no-store" }
      );
      const json = (await res.json()) as {
        ok: boolean;
        data?: ControlCentreData;
        error?: { message?: string };
      };
      if (!res.ok || !json.ok || !json.data) {
        setErrorMsg(json.error?.message || "Failed to load Control Centre.");
        return;
      }
      setData(json.data);
    } catch {
      setErrorMsg("Network error while loading Control Centre.");
    } finally {
      setLoading(false);
    }
  }, []);

  React.useEffect(() => {
    let active = true;
    fetch(
      `/api/su/voice-ai/control-centre/overview?date_range=${encodeURIComponent(dateRange)}&environment=sandbox`,
      { cache: "no-store" }
    )
      .then((res) =>
        res.json().then((json) => ({
          ok: res.ok,
          json: json as {
            ok: boolean;
            data?: ControlCentreData;
            error?: { message?: string };
          },
        }))
      )
      .then(({ ok, json }) => {
        if (!active) return;
        if (!ok || !json.ok || !json.data) {
          setErrorMsg(json.error?.message || "Failed to load Control Centre.");
          return;
        }
        setData(json.data);
      })
      .catch(() => {
        if (active) setErrorMsg("Network error while loading Control Centre.");
      });
    return () => {
      active = false;
    };
  }, [dateRange]);

  const incidents = data?.incidents?.incidents ?? [];
  const audits = data?.auditLogs?.audit_logs ?? [];

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-1.5">
          {(
            [
              ["overview", "Overview"],
              ["telephony", "Telephony Gateway"],
              ["payments", "Payments"],
              ["incidents", "Incidents"],
              ["audit", "Audit Logs"],
            ] as const
          ).map(([id, label]) => (
            <Button
              key={id}
              size="sm"
              variant={subTab === id ? "primary" : "outline"}
              onClick={() => setSubTab(id)}
            >
              {label}
            </Button>
          ))}
        </div>
        <div className="flex items-center gap-2">
          <select
            aria-label="Date range"
            className="border-border bg-background text-foreground rounded-md border px-2 py-1 text-xs"
            value={dateRange}
            onChange={(e) => setDateRange(e.target.value)}
          >
            <option value="today">Today</option>
            <option value="7d">Last 7 days</option>
            <option value="30d">Last 30 days</option>
            <option value="month">Current month</option>
            <option value="fy">Current financial year</option>
          </select>
          <Button
            size="sm"
            variant="outline"
            onClick={() => load(dateRange)}
            disabled={loading}
          >
            {loading ? (
              <Spinner className="h-3.5 w-3.5" />
            ) : (
              <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
            )}
          </Button>
        </div>
      </div>

      {errorMsg ? (
        <div className="border-danger/40 text-danger rounded-md border p-2.5 font-mono text-xs">
          {errorMsg}
        </div>
      ) : null}

      {subTab === "overview" ? (
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <Card>
            <CardHeader className="pb-1">
              <CardTitle className="flex items-center gap-1.5 text-xs font-medium">
                <BarChart3 className="text-primary h-3.5 w-3.5" aria-hidden="true" />
                Verified Paid (Sandbox)
              </CardTitle>
            </CardHeader>
            <CardContent className="text-foreground text-lg font-bold">
              ₹{((data?.overview?.financial?.total_paid_paise ?? 0) / 100).toLocaleString("en-IN")}
            </CardContent>
          </Card>
          <Card>
            <CardHeader className="pb-1">
              <CardTitle className="text-xs font-medium">Active Sandbox Calls</CardTitle>
            </CardHeader>
            <CardContent className="text-foreground text-lg font-bold">
              {data?.overview?.telephony?.active_sandbox_calls ?? 0}
            </CardContent>
          </Card>
          <Card>
            <CardHeader className="pb-1">
              <CardTitle className="flex items-center gap-1.5 text-xs font-medium">
                <AlertTriangle className="text-warning h-3.5 w-3.5" aria-hidden="true" />
                Open Incidents
              </CardTitle>
            </CardHeader>
            <CardContent className="text-foreground text-lg font-bold">
              {data?.overview?.operations?.open_incidents ?? 0}
            </CardContent>
          </Card>
          <Card>
            <CardHeader className="pb-1">
              <CardTitle className="flex items-center gap-1.5 text-xs font-medium">
                <History className="text-muted h-3.5 w-3.5" aria-hidden="true" />
                Audit Entries
              </CardTitle>
            </CardHeader>
            <CardContent className="text-foreground text-lg font-bold">
              {data?.overview?.operations?.audit_entries ?? 0}
            </CardContent>
          </Card>
        </div>
      ) : null}

      {subTab === "telephony" ? <TelephonyGatewayPanel /> : null}
      {subTab === "payments" ? <PaymentManagementPanel /> : null}

      {subTab === "incidents" ? (
        <Card>
          <CardHeader>
            <CardTitle className="text-sm">Incident Management Centre</CardTitle>
            <CardDescription className="text-xs">
              Repeated outages are deduplicated automatically.
            </CardDescription>
          </CardHeader>
          <CardContent className="text-xs">
            {incidents.length === 0 ? (
              <p className="text-muted">No incidents recorded.</p>
            ) : (
              <div className="divide-border divide-y">
                {incidents.map((inc) => (
                  <div key={inc.incident_id} className="flex items-center justify-between py-2">
                    <div>
                      <p className="text-foreground font-medium">{inc.title}</p>
                      <p className="text-muted font-mono">
                        {inc.incident_id} &bull; {inc.service} &bull; x{inc.occurrence_count}
                      </p>
                    </div>
                    <Badge variant="outline">
                      {inc.severity} / {inc.status}
                    </Badge>
                  </div>
                ))}
              </div>
            )}
          </CardContent>
        </Card>
      ) : null}

      {subTab === "audit" ? (
        <Card>
          <CardHeader>
            <CardTitle className="text-sm">Immutable Audit Logs</CardTitle>
          </CardHeader>
          <CardContent className="text-xs">
            {audits.length === 0 ? (
              <p className="text-muted">No audit events recorded yet.</p>
            ) : (
              <div className="divide-border divide-y">
                {audits.map((a) => (
                  <div key={a.audit_id} className="flex items-center justify-between py-2">
                    <div>
                      <p className="text-foreground font-mono">{a.action}</p>
                      <p className="text-muted">
                        {a.actor_role} &bull; {a.resource_ref}
                      </p>
                    </div>
                    <span className="text-muted font-mono">{a.created_at.slice(11, 19)}</span>
                  </div>
                ))}
              </div>
            )}
          </CardContent>
        </Card>
      ) : null}
    </div>
  );
}
