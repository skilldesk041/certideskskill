"use client";

import * as React from "react";
import { Receipt, RefreshCw, ShieldCheck } from "lucide-react";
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

interface PaymentOverview {
  summary?: {
    total_requested_paise: number;
    total_paid_paise: number;
    pending_requests: number;
    partially_paid_requests: number;
    paid_requests: number;
    reconciliation_exceptions: number;
    receipts_issued: number;
    requests: Array<{
      request_id: string;
      student_ref: string;
      requested_amount_paise: number;
      paid_amount_paise: number;
      state: string;
      is_sandbox: boolean;
    }>;
    exceptions: Array<{
      exception_id: string;
      exception_type: string;
      detail: string;
      resolved: boolean;
    }>;
  } | null;
}

function formatInrFromPaise(paise: number): string {
  return `₹${(paise / 100).toLocaleString("en-IN", { minimumFractionDigits: 2 })}`;
}

export function PaymentManagementPanel() {
  const [data, setData] = React.useState<PaymentOverview | null>(null);
  const [loading, setLoading] = React.useState(false);
  const [errorMsg, setErrorMsg] = React.useState<string | null>(null);

  const load = React.useCallback(async () => {
    setLoading(true);
    setErrorMsg(null);
    try {
      const res = await fetch("/api/su/voice-ai/payments/overview", {
        cache: "no-store",
      });
      const json = (await res.json()) as {
        ok: boolean;
        data?: PaymentOverview;
        error?: { message?: string };
      };
      if (!res.ok || !json.ok || !json.data) {
        setErrorMsg(json.error?.message || "Failed to load payment overview.");
        return;
      }
      setData(json.data);
    } catch {
      setErrorMsg("Network error while loading payment overview.");
    } finally {
      setLoading(false);
    }
  }, []);

  React.useEffect(() => {
    let active = true;
    fetch("/api/su/voice-ai/payments/overview", { cache: "no-store" })
      .then((res) =>
        res.json().then((json) => ({
          ok: res.ok,
          json: json as {
            ok: boolean;
            data?: PaymentOverview;
            error?: { message?: string };
          },
        }))
      )
      .then(({ ok, json }) => {
        if (!active) return;
        if (!ok || !json.ok || !json.data) {
          setErrorMsg(json.error?.message || "Failed to load payment overview.");
          return;
        }
        setData(json.data);
      })
      .catch(() => {
        if (active) setErrorMsg("Network error while loading payment overview.");
      });
    return () => {
      active = false;
    };
  }, []);

  const summary = data?.summary;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="text-foreground flex items-center gap-2 text-base font-semibold">
            <Receipt className="text-primary h-4 w-4" aria-hidden="true" />
            Smart Payments &amp; Reconciliation (Sandbox)
          </h3>
          <p className="text-muted text-xs">
            Single source of truth uses integer paise matching CertiDesk fee ledgers.
            Live payments remain disabled.
          </p>
        </div>
        <Button size="sm" variant="outline" onClick={load} disabled={loading}>
          {loading ? (
            <Spinner className="mr-1.5 h-3.5 w-3.5" />
          ) : (
            <RefreshCw className="mr-1.5 h-3.5 w-3.5" aria-hidden="true" />
          )}
          Refresh
        </Button>
      </div>

      {errorMsg ? (
        <div className="border-danger/40 text-danger rounded-md border p-2.5 font-mono text-xs">
          {errorMsg}
        </div>
      ) : null}

      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <Card>
          <CardHeader className="pb-1">
            <CardTitle className="text-xs font-medium">Requested (Sandbox)</CardTitle>
          </CardHeader>
          <CardContent className="text-foreground text-base font-bold">
            {formatInrFromPaise(summary?.total_requested_paise ?? 0)}
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="pb-1">
            <CardTitle className="text-xs font-medium">Verified Paid</CardTitle>
          </CardHeader>
          <CardContent className="text-foreground text-base font-bold">
            {formatInrFromPaise(summary?.total_paid_paise ?? 0)}
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="pb-1">
            <CardTitle className="text-xs font-medium">Receipts Issued</CardTitle>
          </CardHeader>
          <CardContent className="text-foreground text-base font-bold">
            {summary?.receipts_issued ?? 0}
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="pb-1">
            <CardTitle className="text-xs font-medium">Recon Exceptions</CardTitle>
          </CardHeader>
          <CardContent className="text-foreground text-base font-bold">
            {summary?.reconciliation_exceptions ?? 0}
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-1.5 text-sm">
            <ShieldCheck className="text-primary h-4 w-4" aria-hidden="true" />
            Payment Requests ({summary?.requests?.length ?? 0})
          </CardTitle>
          <CardDescription className="text-xs">
            No fabricated revenue or live merchant transactions.
          </CardDescription>
        </CardHeader>
        <CardContent className="text-xs">
          {(summary?.requests?.length ?? 0) === 0 ? (
            <p className="text-muted">No sandbox payment requests created yet.</p>
          ) : (
            <div className="divide-border divide-y">
              {summary?.requests?.map((req) => (
                <div key={req.request_id} className="flex items-center justify-between py-2">
                  <div>
                    <p className="text-foreground font-mono">{req.request_id}</p>
                    <p className="text-muted">
                      {req.student_ref} &bull; Req{" "}
                      {formatInrFromPaise(req.requested_amount_paise)} &bull; Paid{" "}
                      {formatInrFromPaise(req.paid_amount_paise)}
                    </p>
                  </div>
                  <Badge variant="outline">{req.state}</Badge>
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
