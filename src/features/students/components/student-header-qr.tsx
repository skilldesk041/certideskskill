"use client";

import * as React from "react";
import { QrCode, RefreshCw } from "lucide-react";

export function StudentHeaderQr({
  studentId,
  studentCode,
}: {
  studentId: string;
  studentCode: string;
}) {
  const [qrDataUrl, setQrDataUrl] = React.useState<string | null>(null);
  const [expiresAt, setExpiresAt] = React.useState<string | null>(null);
  const [loading, setLoading] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);

  const loadQr = React.useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(
        `/api/institute/students/${encodeURIComponent(studentId)}/direct-login`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ purpose: "qr_login", expiryMinutes: 15 }),
        }
      );
      const json = (await res.json()) as {
        ok?: boolean;
        data?: { qrDataUrl?: string; expiresAt?: string };
        error?: { message?: string };
      };
      if (!res.ok || !json.ok || !json.data?.qrDataUrl) {
        setError(json.error?.message ?? "Failed to load QR");
        return;
      }
      setQrDataUrl(json.data.qrDataUrl);
      setExpiresAt(json.data.expiresAt ?? null);
    } catch {
      setError("Network error");
    } finally {
      setLoading(false);
    }
  }, [studentId]);

  const expiryLabel = React.useMemo(() => {
    if (!expiresAt) return "15 min valid";
    const parsed = Date.parse(expiresAt);
    if (!Number.isFinite(parsed)) return "15 min valid";
    return (
      "Exp " +
      new Intl.DateTimeFormat("en-IN", {
        hour: "2-digit",
        minute: "2-digit",
        timeZone: "Asia/Kolkata",
      }).format(new Date(parsed))
    );
  }, [expiresAt]);

  return (
    <div className="border-border bg-surface/60 flex w-full shrink-0 items-center gap-2.5 rounded-2xl border p-2.5 sm:w-auto sm:flex-col sm:items-center sm:gap-1.5 sm:p-2 print:hidden">
      <button
        type="button"
        onClick={loadQr}
        disabled={loading}
        title={qrDataUrl ? "Reload Quick Login QR" : "Generate Quick Login QR"}
        className="border-border bg-background hover:border-primary/50 relative flex size-24 shrink-0 cursor-pointer items-center justify-center overflow-hidden rounded-xl border p-1 transition-colors disabled:opacity-60"
      >
        {qrDataUrl ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={qrDataUrl}
            alt={`Quick login QR code for ${studentCode}`}
            className="size-full object-contain"
          />
        ) : (
          <div className="text-muted flex flex-col items-center gap-1 text-center">
            <QrCode className="text-primary size-8" aria-hidden />
            <span className="text-[10px] leading-tight font-medium">
              {loading ? "Loading…" : "Click for QR"}
            </span>
          </div>
        )}
      </button>

      <div className="flex min-w-0 flex-1 flex-col items-start gap-1 sm:w-full sm:flex-none sm:items-center">
        <div className="flex w-full items-center justify-between gap-1.5 sm:justify-center">
          <span className="text-foreground text-[11px] font-semibold whitespace-nowrap">
            Quick Login QR
          </span>
          <button
            type="button"
            onClick={loadQr}
            disabled={loading}
            aria-label={qrDataUrl ? "Reload QR code" : "Generate QR code"}
            title={qrDataUrl ? "Reload QR code" : "Generate QR code"}
            className="border-border bg-background text-muted hover:bg-surface hover:text-primary inline-flex size-6 shrink-0 cursor-pointer items-center justify-center rounded-md border transition-colors disabled:opacity-50"
          >
            <RefreshCw
              className={`size-3 ${loading ? "animate-spin" : ""}`}
              aria-hidden
            />
          </button>
        </div>
        {error ? (
          <span className="text-danger text-[10px]">{error}</span>
        ) : (
          <span className="text-muted text-[10px] whitespace-nowrap">
            {qrDataUrl ? expiryLabel : "Scan to login"}
          </span>
        )}
      </div>
    </div>
  );
}
