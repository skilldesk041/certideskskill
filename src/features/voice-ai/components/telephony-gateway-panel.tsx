"use client";

import * as React from "react";
import { OctagonX, PhoneOff, RefreshCw, ShieldCheck } from "lucide-react";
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

interface OverviewResponse {
  providers?: {
    providers?: Record<
      string,
      {
        provider: string;
        available: boolean;
        is_sandbox: boolean;
        reason?: string | null;
        capabilities?: {
          display_name: string;
          bidirectional_ws_media: boolean;
          supported_codecs: string[];
          regulatory_notes: string;
        };
      }
    >;
  } | null;
  health?: {
    total_calls: number;
    active_sandbox_calls: number;
    global_outbound_enabled: boolean;
    global_kill_switch_active: boolean;
    webhooks?: { verified: number; rejected: number; duplicates: number };
  } | null;
  calls?: {
    calls?: Array<{
      call_id: string;
      direction: string;
      state: string;
      masked_contact: string;
      provider: string;
      is_sandbox: boolean;
    }>;
  } | null;
  compliance?: {
    production_ready: boolean;
    checklist?: Array<{ key: string; title: string; category: string; verified: boolean }>;
  } | null;
}

export function TelephonyGatewayPanel() {
  const [data, setData] = React.useState<OverviewResponse | null>(null);
  const [loading, setLoading] = React.useState(false);
  const [stopping, setStopping] = React.useState(false);
  const [errorMsg, setErrorMsg] = React.useState<string | null>(null);

  const loadOverview = React.useCallback(async () => {
    setLoading(true);
    setErrorMsg(null);
    try {
      const res = await fetch("/api/su/voice-ai/telephony/overview", {
        cache: "no-store",
      });
      const json = (await res.json()) as {
        ok: boolean;
        data?: OverviewResponse;
        error?: { message?: string };
      };
      if (!res.ok || !json.ok || !json.data) {
        setErrorMsg(json.error?.message || "Failed to load telephony gateway status.");
        return;
      }
      setData(json.data);
    } catch {
      setErrorMsg("Network error while querying telephony gateway.");
    } finally {
      setLoading(false);
    }
  }, []);

  React.useEffect(() => {
    let active = true;
    fetch("/api/su/voice-ai/telephony/overview", { cache: "no-store" })
      .then((res) =>
        res.json().then((json) => ({
          ok: res.ok,
          json: json as {
            ok: boolean;
            data?: OverviewResponse;
            error?: { message?: string };
          },
        }))
      )
      .then(({ ok, json }) => {
        if (!active) return;
        if (!ok || !json.ok || !json.data) {
          setErrorMsg(json.error?.message || "Failed to load telephony gateway status.");
          return;
        }
        setData(json.data);
      })
      .catch(() => {
        if (active) setErrorMsg("Network error while querying telephony gateway.");
      });
    return () => {
      active = false;
    };
  }, []);

  async function handleEmergencyStop() {
    setStopping(true);
    setErrorMsg(null);
    try {
      const res = await fetch("/api/su/voice-ai/telephony/emergency-stop", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ scope: "global", reason: "Dashboard emergency stop." }),
      });
      if (!res.ok) {
        setErrorMsg("Emergency stop failed.");
        return;
      }
      await loadOverview();
    } catch {
      setErrorMsg("Network error during emergency stop.");
    } finally {
      setStopping(false);
    }
  }

  const providerList = Object.values(data?.providers?.providers ?? {});
  const callList = data?.calls?.calls ?? [];
  const checklist = data?.compliance?.checklist ?? [];

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="text-foreground text-base font-semibold">
            Telephony Gateway (Sandbox Only)
          </h3>
          <p className="text-muted text-xs">
            Real outbound calling is strictly disabled pending telecom/DLT verification.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Button variant="outline" size="sm" onClick={loadOverview} disabled={loading}>
            {loading ? (
              <Spinner className="mr-1.5 h-3.5 w-3.5" />
            ) : (
              <RefreshCw className="mr-1.5 h-3.5 w-3.5" aria-hidden="true" />
            )}
            Refresh
          </Button>
          <Button
            variant="destructive"
            size="sm"
            onClick={handleEmergencyStop}
            disabled={stopping}
          >
            <OctagonX className="mr-1.5 h-3.5 w-3.5" aria-hidden="true" />
            Emergency Stop
          </Button>
        </div>
      </div>

      {errorMsg ? (
        <div className="border-danger/40 text-danger rounded-md border p-2.5 font-mono text-xs">
          {errorMsg}
        </div>
      ) : null}

      <div className="grid grid-cols-1 gap-3 md:grid-cols-4">
        <Card>
          <CardHeader className="flex flex-row items-center justify-between pb-1">
            <CardTitle className="text-xs font-medium">Production Calling</CardTitle>
            <PhoneOff className="text-danger h-4 w-4" aria-hidden="true" />
          </CardHeader>
          <CardContent>
            <Badge variant="outline">
              {data?.health?.global_outbound_enabled ? "Enabled" : "Disabled"}
            </Badge>
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="pb-1">
            <CardTitle className="text-xs font-medium">Kill Switch</CardTitle>
          </CardHeader>
          <CardContent>
            <Badge
              variant={data?.health?.global_kill_switch_active ? "danger" : "success"}
            >
              {data?.health?.global_kill_switch_active ? "Active (Blocked)" : "Armed / Standby"}
            </Badge>
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="pb-1">
            <CardTitle className="text-xs font-medium">Active Sandbox Calls</CardTitle>
          </CardHeader>
          <CardContent className="text-foreground text-lg font-bold">
            {data?.health?.active_sandbox_calls ?? 0}
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="pb-1">
            <CardTitle className="text-xs font-medium">Webhooks (OK / Rej / Dup)</CardTitle>
          </CardHeader>
          <CardContent className="text-foreground font-mono text-xs">
            {data?.health?.webhooks
              ? `${data.health.webhooks.verified} / ${data.health.webhooks.rejected} / ${data.health.webhooks.duplicates}`
              : "—"}
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="text-sm">Provider Matrix</CardTitle>
          <CardDescription className="text-xs">
            Honest capability &amp; availability report (zero fabricated connections).
          </CardDescription>
        </CardHeader>
        <CardContent className="divide-border divide-y text-xs">
          {providerList.length === 0 ? (
            <p className="text-muted">Connect to the Voice AI backend to inspect providers.</p>
          ) : (
            providerList.map((p) => (
              <div key={p.provider} className="flex flex-wrap items-start justify-between gap-2 py-2.5">
                <div>
                  <p className="text-foreground font-medium">
                    {p.capabilities?.display_name ?? p.provider}
                  </p>
                  <p className="text-muted">
                    Codecs: {p.capabilities?.supported_codecs?.join(", ") ?? "—"} &bull; WS
                    Media: {p.capabilities?.bidirectional_ws_media ? "Yes" : "No"}
                  </p>
                  {p.reason ? <p className="text-muted mt-0.5">{p.reason}</p> : null}
                </div>
                <Badge variant={p.available ? "success" : "outline"}>
                  {p.is_sandbox ? "Sandbox Ready" : p.available ? "Available" : "Unavailable"}
                </Badge>
              </div>
            ))
          )}
        </CardContent>
      </Card>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-1.5 text-sm">
              <ShieldCheck className="text-primary h-4 w-4" aria-hidden="true" />
              Compliance Readiness Checklist
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-1.5 text-xs">
            {checklist.map((item) => (
              <div key={item.key} className="flex items-center justify-between gap-2">
                <span className="text-foreground">{item.title}</span>
                <Badge variant={item.verified ? "success" : "outline"}>
                  {item.verified ? "Verified" : "Pending"}
                </Badge>
              </div>
            ))}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="text-sm">Sandbox Call Monitor</CardTitle>
          </CardHeader>
          <CardContent className="text-xs">
            {callList.length === 0 ? (
              <p className="text-muted">No sandbox calls recorded yet.</p>
            ) : (
              <div className="divide-border divide-y">
                {callList.map((c) => (
                  <div key={c.call_id} className="flex items-center justify-between py-2">
                    <div>
                      <p className="text-foreground font-mono">{c.call_id}</p>
                      <p className="text-muted">
                        {c.direction} &bull; {c.masked_contact} &bull; {c.provider}
                      </p>
                    </div>
                    <Badge variant="outline">{c.state}</Badge>
                  </div>
                ))}
              </div>
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
