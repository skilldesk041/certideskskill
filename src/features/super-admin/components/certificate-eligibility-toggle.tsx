"use client";

import * as React from "react";
import { Card, CardContent } from "@/components/ui/card";
import type { CertificateEligibilitySettings } from "@/services/certificate-eligibility.service";

export function CertificateEligibilityToggle({
  initialSettings,
}: {
  initialSettings: CertificateEligibilitySettings;
}) {
  const [settings, setSettings] = React.useState(initialSettings);
  const [saving, setSaving] = React.useState(false);

  const toggleField = async (
    key: "enableDurationRestriction" | "allowEarlyIssuance"
  ) => {
    const nextVal = !settings[key];
    setSettings((prev) => ({ ...prev, [key]: nextVal }));
    setSaving(true);
    try {
      const res = await fetch("/api/su/certificate-eligibility", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ [key]: nextVal }),
      });
      if (res.ok) {
        const json = (await res.json()) as {
          ok: boolean;
          data?: { settings: CertificateEligibilitySettings };
        };
        if (json.ok && json.data?.settings) {
          setSettings(json.data.settings);
        }
      }
    } finally {
      setSaving(false);
    }
  };

  return (
    <Card>
      <CardContent className="flex flex-wrap items-center justify-between gap-4 pt-5">
        <div>
          <p className="text-foreground text-sm font-semibold">
            Certificate Issuance &amp; Course Duration Control
          </p>
          <p className="text-muted text-xs">
            Control whether institutes can issue certificates before course duration
            is completed.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-4">
          <label className="flex cursor-pointer items-center gap-2 text-xs font-medium">
            <input
              type="checkbox"
              checked={settings.enableDurationRestriction}
              disabled={saving}
              onChange={() => void toggleField("enableDurationRestriction")}
              className="h-4 w-4 accent-blue-600"
            />
            <span>Enforce Duration Restriction</span>
          </label>
          <label className="flex cursor-pointer items-center gap-2 text-xs font-medium">
            <input
              type="checkbox"
              checked={settings.allowEarlyIssuance}
              disabled={saving}
              onChange={() => void toggleField("allowEarlyIssuance")}
              className="h-4 w-4 accent-emerald-600"
            />
            <span>Allow Early Issuance (Before Duration Complete)</span>
          </label>
        </div>
      </CardContent>
    </Card>
  );
}
