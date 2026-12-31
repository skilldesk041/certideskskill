"use client";

import * as React from "react";
import {
  Activity,
  CheckCircle2,
  Cpu,
  PhoneOff,
  PlugZap,
  RefreshCw,
  ShieldAlert,
  Square,
  Terminal,
  XCircle,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Spinner } from "@/components/ui/spinner";
import type { VoiceAiStatusReport } from "@/services/voice-ai.service";
import { VoiceStudioPlayground } from "./voice-studio-playground";

interface SessionEventLog {
  id: string;
  timestamp: string;
  level: "info" | "warn" | "error" | "success";
  source: string;
  message: string;
}

export function VoiceAiDevConsole({
  initialStatus,
}: {
  initialStatus: VoiceAiStatusReport;
}) {
  const [status, setStatus] = React.useState<VoiceAiStatusReport>(initialStatus);
  const [refreshing, setRefreshing] = React.useState(false);
  const [creating, setCreating] = React.useState(false);
  const [activeSessionId, setActiveSessionId] = React.useState<string | null>(null);
  const [wsState, setWsState] = React.useState<
    "disconnected" | "connecting" | "connected" | "error"
  >("disconnected");
  const [wsLatencyMs, setWsLatencyMs] = React.useState<number | null>(null);
  const [lastError, setLastError] = React.useState<string | null>(initialStatus.error);
  const [logs, setLogs] = React.useState<SessionEventLog[]>([
    {
      id: "init",
      timestamp: initialStatus.checkedAt,
      level: initialStatus.backendReachable ? "success" : "warn",
      source: "status",
      message: initialStatus.backendReachable
        ? `Connected to Voice AI backend (${initialStatus.latencyMs ?? 0}ms).`
        : initialStatus.error || "Voice AI backend unreachable.",
    },
  ]);

  const wsRef = React.useRef<WebSocket | null>(null);
  const pingSentAtRef = React.useRef<number | null>(null);

  const appendLog = React.useCallback(
    (level: SessionEventLog["level"], source: string, message: string) => {
      setLogs((prev) =>
        [
          {
            id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
            timestamp: new Date().toISOString(),
            level,
            source,
            message,
          },
          ...prev,
        ].slice(0, 50)
      );
    },
    []
  );

  React.useEffect(() => {
    return () => {
      if (wsRef.current) {
        wsRef.current.close();
        wsRef.current = null;
      }
    };
  }, []);

  async function handleRefreshStatus() {
    setRefreshing(true);
    setLastError(null);
    try {
      const res = await fetch("/api/su/voice-ai/status", { cache: "no-store" });
      const json = (await res.json()) as {
        ok: boolean;
        data?: VoiceAiStatusReport;
        error?: { message?: string };
      };
      if (!res.ok || !json.ok || !json.data) {
        const msg = json.error?.message || "Failed to refresh Voice AI status.";
        setLastError(msg);
        appendLog("error", "status", msg);
        return;
      }
      setStatus(json.data);
      setLastError(json.data.error);
      appendLog(
        json.data.backendReachable ? "success" : "warn",
        "status",
        json.data.backendReachable
          ? `Health check OK in ${json.data.latencyMs ?? 0}ms.`
          : json.data.error || "Backend unreachable."
      );
    } catch {
      const msg = "Network error while checking Voice AI status.";
      setLastError(msg);
      appendLog("error", "status", msg);
    } finally {
      setRefreshing(false);
    }
  }

  async function handleCreateAndConnectSession() {
    setCreating(true);
    setLastError(null);
    try {
      const res = await fetch("/api/su/voice-ai/sessions", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ purpose: "dev_console_diagnostic" }),
      });
      const json = (await res.json()) as {
        ok: boolean;
        data?: { session: { session_id: string }; wsUrl: string };
        error?: { code?: string; message?: string };
      };
      if (!res.ok || !json.ok || !json.data) {
        const msg = json.error?.message || "Failed to create diagnostic session.";
        setLastError(msg);
        appendLog("error", "session", msg);
        return;
      }

      const { session, wsUrl } = json.data;
      setActiveSessionId(session.session_id);
      appendLog("success", "session", `Created session ${session.session_id}.`);

      if (wsRef.current) {
        wsRef.current.close();
      }
      setWsState("connecting");
      const socket = new WebSocket(wsUrl);
      wsRef.current = socket;

      socket.onopen = () => {
        setWsState("connected");
        appendLog("info", "ws", "WebSocket transport opened.");
      };

      socket.onmessage = (event) => {
        try {
          const parsed = JSON.parse(String(event.data)) as {
            type?: string;
            payload?: Record<string, unknown>;
          };
          if (parsed.type === "pong" && pingSentAtRef.current !== null) {
            const rtt = Math.round(performance.now() - pingSentAtRef.current);
            setWsLatencyMs(rtt);
            pingSentAtRef.current = null;
            appendLog("success", "ws", `Received pong (${rtt}ms RTT).`);
            return;
          }
          appendLog(
            parsed.type === "error"
              ? "error"
              : parsed.type === "provider_unavailable"
                ? "warn"
                : "info",
            "ws",
            `Event '${parsed.type ?? "unknown"}': ${JSON.stringify(parsed.payload ?? {})}`
          );
          if (parsed.type === "session_ended") {
            setWsState("disconnected");
            setActiveSessionId(null);
          }
        } catch {
          appendLog("warn", "ws", "Received non-JSON WebSocket frame.");
        }
      };

      socket.onerror = () => {
        setWsState("error");
        setLastError("WebSocket connection error.");
        appendLog("error", "ws", "WebSocket encountered an error.");
      };

      socket.onclose = (ev) => {
        setWsState("disconnected");
        appendLog("info", "ws", `WebSocket closed (code ${ev.code}).`);
      };
    } catch {
      const msg = "Failed to initialize Voice AI diagnostic session.";
      setLastError(msg);
      appendLog("error", "session", msg);
    } finally {
      setCreating(false);
    }
  }

  function handleSendWsEvent(type: "ping" | "start" | "stop" | "cancel") {
    const socket = wsRef.current;
    if (!socket || socket.readyState !== WebSocket.OPEN) {
      appendLog("warn", "ws", "WebSocket is not open.");
      return;
    }
    if (type === "ping") {
      pingSentAtRef.current = performance.now();
    }
    socket.send(JSON.stringify({ type, payload: { source: "dev_console" } }));
    appendLog("info", "ws", `Sent '${type}' event.`);
  }

  async function handleCancelSession() {
    if (!activeSessionId) return;
    if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
      handleSendWsEvent("cancel");
      return;
    }
    const res = await fetch(
      `/api/su/voice-ai/sessions/${encodeURIComponent(activeSessionId)}`,
      { method: "DELETE" }
    );
    if (res.ok) {
      appendLog("info", "session", `Cancelled session ${activeSessionId}.`);
      setActiveSessionId(null);
    } else {
      appendLog("error", "session", `Failed to cancel session ${activeSessionId}.`);
    }
  }

  const providerEntries = Object.entries(status.providers);

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <div className="flex items-center gap-2">
            <h2 className="text-foreground text-xl font-bold tracking-tight">
              AI Voice Automation Dev Console
            </h2>
            <Badge variant="outline">Phase 1 Foundation</Badge>
          </div>
          <p className="text-muted text-sm">
            Restricted Super Admin diagnostics. Outbound calling is strictly disabled.
          </p>
        </div>
        <Button
          variant="outline"
          size="sm"
          onClick={handleRefreshStatus}
          disabled={refreshing}
        >
          {refreshing ? (
            <Spinner className="mr-2 h-4 w-4" />
          ) : (
            <RefreshCw className="mr-2 h-4 w-4" aria-hidden="true" />
          )}
          Refresh Status
        </Button>
      </div>

      {/* Top status summary cards */}
      <div className="grid grid-cols-1 gap-4 md:grid-cols-4">
        <Card>
          <CardHeader className="flex flex-row items-center justify-between pb-2">
            <CardTitle className="text-sm font-medium">Backend Service</CardTitle>
            {status.backendReachable ? (
              <CheckCircle2 className="text-success h-4 w-4" aria-hidden="true" />
            ) : (
              <XCircle className="text-danger h-4 w-4" aria-hidden="true" />
            )}
          </CardHeader>
          <CardContent>
            <div className="text-foreground text-lg font-bold">
              {status.backendReachable ? "Connected" : "Offline"}
            </div>
            <p className="text-muted text-xs">
              Latency: {status.latencyMs !== null ? `${status.latencyMs}ms` : "—"}
            </p>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="flex flex-row items-center justify-between pb-2">
            <CardTitle className="text-sm font-medium">Feature Flag</CardTitle>
            <ShieldAlert className="text-muted h-4 w-4" aria-hidden="true" />
          </CardHeader>
          <CardContent>
            <Badge variant={status.featureEnabled ? "success" : "outline"}>
              {status.featureEnabled ? "Enabled" : "Disabled (Default)"}
            </Badge>
            <p className="text-muted mt-1 text-xs">Key: {status.featureFlagKey}</p>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="flex flex-row items-center justify-between pb-2">
            <CardTitle className="text-sm font-medium">Outbound Calling</CardTitle>
            <PhoneOff className="text-danger h-4 w-4" aria-hidden="true" />
          </CardHeader>
          <CardContent>
            <Badge variant="outline">Blocked / Disabled</Badge>
            <p className="text-muted mt-1 text-xs">No real calls permitted in Phase 1</p>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="flex flex-row items-center justify-between pb-2">
            <CardTitle className="text-sm font-medium">WebSocket Latency</CardTitle>
            <Activity className="text-primary h-4 w-4" aria-hidden="true" />
          </CardHeader>
          <CardContent>
            <div className="text-foreground text-lg font-bold">
              {wsLatencyMs !== null ? `${wsLatencyMs}ms` : "—"}
            </div>
            <p className="text-muted text-xs capitalize">State: {wsState}</p>
          </CardContent>
        </Card>
      </div>

      {lastError ? (
        <Card className="border-danger/40">
          <CardHeader className="pb-2">
            <CardTitle className="text-danger text-sm">Error Diagnostics</CardTitle>
          </CardHeader>
          <CardContent className="text-foreground font-mono text-xs">
            {lastError}
          </CardContent>
        </Card>
      ) : null}

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        {/* Providers */}
        <Card>
          <CardHeader>
            <div className="flex items-center gap-2">
              <Cpu className="text-primary h-4 w-4" aria-hidden="true" />
              <CardTitle className="text-base">Provider Availability</CardTitle>
            </div>
            <CardDescription>
              Unconfigured providers explicitly report unavailable states.
            </CardDescription>
          </CardHeader>
          <CardContent>
            {providerEntries.length === 0 ? (
              <p className="text-muted text-sm">
                Start the FastAPI backend to inspect provider readiness.
              </p>
            ) : (
              <div className="divide-border divide-y text-sm">
                {providerEntries.map(([key, info]) => (
                  <div key={key} className="flex items-start justify-between gap-3 py-2.5">
                    <div>
                      <p className="text-foreground font-medium uppercase">{key}</p>
                      <p className="text-muted text-xs">
                        Adapter: {info.provider}
                        {info.reason ? ` — ${info.reason}` : ""}
                      </p>
                    </div>
                    <Badge variant={info.available ? "success" : "outline"}>
                      {info.available ? "Available" : "Unavailable"}
                    </Badge>
                  </div>
                ))}
              </div>
            )}
          </CardContent>
        </Card>

        {/* Configuration summary */}
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Configuration Summary</CardTitle>
            <CardDescription>
              Safe server-side summary (backend secrets are never exposed).
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-2 text-xs">
            <div className="flex justify-between">
              <span className="text-muted">Service Host</span>
              <span className="text-foreground font-mono">
                {status.configSummary.serviceUrlHost}
              </span>
            </div>
            <div className="flex justify-between">
              <span className="text-muted">Flag Source</span>
              <span className="text-foreground font-mono">
                {status.featureFlagSource}
              </span>
            </div>
            <div className="flex justify-between">
              <span className="text-muted">Dev Auth Secret Configured</span>
              <span className="text-foreground font-mono">
                {status.configSummary.devAuthSecretConfigured ? "yes" : "no"}
              </span>
            </div>
            <div className="flex justify-between">
              <span className="text-muted">Firebase Credentials on Voice Service</span>
              <span className="text-foreground font-mono">
                {status.readiness?.firebaseCredentialsConfigured ? "yes" : "no"}
              </span>
            </div>
            <div className="flex justify-between">
              <span className="text-muted">Max Concurrent Sessions</span>
              <span className="text-foreground font-mono">
                {status.configSummary.maxConcurrentSessions ?? "—"}
              </span>
            </div>
            <div className="flex justify-between">
              <span className="text-muted">Max Sessions / Institute</span>
              <span className="text-foreground font-mono">
                {status.configSummary.maxConcurrentSessionsPerInstitute ?? "—"}
              </span>
            </div>
            <div className="flex justify-between">
              <span className="text-muted">Max Duration (seconds)</span>
              <span className="text-foreground font-mono">
                {status.configSummary.sessionMaxDurationSeconds ?? "—"}
              </span>
            </div>
          </CardContent>
        </Card>
      </div>

      {/* Voice Studio Speech Recognition Playground */}
      <VoiceStudioPlayground backendReachable={status.backendReachable} />

      {/* Session & WebSocket tester */}
      <Card>
        <CardHeader>
          <div className="flex items-center gap-2">
            <PlugZap className="text-primary h-4 w-4" aria-hidden="true" />
            <CardTitle className="text-base">
              Session &amp; WebSocket Lifecycle Test
            </CardTitle>
          </div>
          <CardDescription>
            Creates a synthetic diagnostic session (no real phone call or student PII).
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="flex flex-wrap items-center gap-2">
            <Button
              size="sm"
              onClick={handleCreateAndConnectSession}
              disabled={creating || !status.backendReachable}
            >
              {creating ? <Spinner className="mr-2 h-4 w-4" /> : null}
              Create &amp; Connect Session
            </Button>
            <Button
              variant="outline"
              size="sm"
              onClick={() => handleSendWsEvent("ping")}
              disabled={wsState !== "connected"}
            >
              Send Ping
            </Button>
            <Button
              variant="outline"
              size="sm"
              onClick={() => handleSendWsEvent("start")}
              disabled={wsState !== "connected"}
            >
              Test Start (STT Check)
            </Button>
            <Button
              variant="outline"
              size="sm"
              onClick={() => handleSendWsEvent("stop")}
              disabled={wsState !== "connected"}
            >
              Stop (Complete)
            </Button>
            <Button
              variant="outline"
              size="sm"
              onClick={handleCancelSession}
              disabled={!activeSessionId}
            >
              <Square className="mr-1.5 h-3.5 w-3.5" aria-hidden="true" />
              Cancel
            </Button>
            {activeSessionId ? (
              <span className="text-muted font-mono text-xs">
                Session: {activeSessionId}
              </span>
            ) : null}
          </div>

          <div className="bg-surface/60 border-border rounded-lg border p-3">
            <div className="mb-2 flex items-center gap-1.5 text-xs font-semibold">
              <Terminal className="h-3.5 w-3.5" aria-hidden="true" />
              Session Event Logs
            </div>
            <div className="max-h-56 space-y-1 overflow-y-auto font-mono text-xs">
              {logs.map((entry) => (
                <div key={entry.id} className="text-muted">
                  <span className="text-foreground/70">
                    [{entry.timestamp.slice(11, 19)}]
                  </span>{" "}
                  <span className="uppercase">{entry.level}</span>{" "}
                  <span>[{entry.source}]</span> {entry.message}
                </div>
              ))}
            </div>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
