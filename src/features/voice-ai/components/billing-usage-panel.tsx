"use client";

import * as React from "react";
import { Coins, RefreshCw } from "lucide-react";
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

interface BillingOverview {
  profitability?: {
    accounts_count: number;
    unsettled_prepaid_credits_paise: number;
    reserved_credits_paise: number;
    settled_usage_paise: number;
    invoices_count: number;
  } | null;
  pricing?: {
    versions?: Array<{ version_id: string; label: string; status: string }>;
  } | null;
}

function inr(paise: number): string {
  return `₹${(paise / 100).toLocaleString("en-IN", { minimumFractionDigits: 2 })}`;
}

export function BillingUsagePanel() {
  const [data, setData] = React.useState<BillingOverview | null>(null);
  const [loading, setLoading] = React.useState(false);
  const [errorMsg, setErrorMsg] = React.useState<string | null>(null);

  const load = React.useCallback(async () => {
    setLoading(true);
    setErrorMsg(null);
    try {
      const res = await fetch("/api/su/voice-ai/billing/overview", {
        cache: "no-store",
      });
      const json = (await res.json()) as {
        ok: boolean;
        data?: BillingOverview;
        error?: { message?: string };
      };
      if (!res.ok || !json.ok || !json.data) {
        setErrorMsg(json.error?.message || "Failed to load AI billing overview.");
        return;
      }
      setData(json.data);
    } catch {
      setErrorMsg("Network error while loading AI billing overview.");
    } finally {
      setLoading(false);
    }
  }, []);

  React.useEffect(() => {
    let active = true;
    fetch("/api/su/voice-ai/billing/overview", { cache: "no-store" })
      .then((res) =>
        res.json().then((json) => ({
          ok: res.ok,
          json: json as {
            ok: boolean;
            data?: BillingOverview;
            error?: { message?: string };
          },
        }))
      )
      .then(({ ok, json }) => {
        if (!active) return;
        if (!ok || !json.ok || !json.data) {
          setErrorMsg(json.error?.message || "Failed to load AI billing overview.");
          return;
        }
        setData(json.data);
      })
      .catch(() => {
        if (active) setErrorMsg("Network error while loading AI billing overview.");
      });
    return () => {
      active = false;
    };
  }, []);

  const prof = data?.profitability;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="text-foreground flex items-center gap-2 text-base font-semibold">
            <Coins className="text-primary h-4 w-4" aria-hidden="true" />
            AI Billing, Credits &amp; Usage (Sandbox)
          </h3>
          <p className="text-muted text-xs">
            Strictly separated from student fee ledgers. Existing ₹0/₹499/₹999 plans preserved.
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
            <CardTitle className="text-xs font-medium">Billing Accounts</CardTitle>
          </CardHeader>
          <CardContent className="text-foreground text-base font-bold">
            {prof?.accounts_count ?? 0}
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="pb-1">
            <CardTitle className="text-xs font-medium">Prepaid Credits</CardTitle>
          </CardHeader>
          <CardContent className="text-foreground text-base font-bold">
            {inr(prof?.unsettled_prepaid_credits_paise ?? 0)}
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="pb-1">
            <CardTitle className="text-xs font-medium">Reserved Credits</CardTitle>
          </CardHeader>
          <CardContent className="text-foreground text-base font-bold">
            {inr(prof?.reserved_credits_paise ?? 0)}
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="pb-1">
            <CardTitle className="text-xs font-medium">Settled Usage</CardTitle>
          </CardHeader>
          <CardContent className="text-foreground text-base font-bold">
            {inr(prof?.settled_usage_paise ?? 0)}
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="text-sm">Pricing Versions</CardTitle>
          <CardDescription className="text-xs">
            Published versions are immutable. No fabricated GST rates or live charges.
          </CardDescription>
        </CardHeader>
        <CardContent className="divide-border divide-y text-xs">
          {(data?.pricing?.versions ?? []).map((v) => (
            <div key={v.version_id} className="flex items-center justify-between py-2">
              <div>
                <p className="text-foreground font-mono">{v.version_id}</p>
                <p className="text-muted">{v.label}</p>
              </div>
              <Badge variant="outline">{v.status}</Badge>
            </div>
          ))}
        </CardContent>
      </Card>
    </div>
  );
}
