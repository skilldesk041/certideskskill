/**
 * Runtime environment classification and preview safety guards.
 * Uses standard Vercel environment variables (no paid custom environments needed).
 */

export type AppEnvironmentKind = "production" | "preview" | "development";

export function getAppEnvironment(): AppEnvironmentKind {
  const vercelEnv = process.env.VERCEL_ENV || process.env.NEXT_PUBLIC_VERCEL_ENV || "";
  if (vercelEnv === "production") return "production";
  if (vercelEnv === "preview") return "preview";
  return process.env.NODE_ENV === "production" ? "production" : "development";
}

export function isPreviewEnvironment(): boolean {
  return getAppEnvironment() === "preview";
}

export function isProductionEnvironment(): boolean {
  return getAppEnvironment() === "production";
}

export function assertOutboundActionsAllowedInEnv(): {
  allowed: boolean;
  reason: string | null;
} {
  if (isPreviewEnvironment()) {
    return {
      allowed: false,
      reason:
        "Outbound calls, live payments, and production notifications are disabled in Preview.",
    };
  }
  return { allowed: true, reason: null };
}
