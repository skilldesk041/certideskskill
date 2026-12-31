import "server-only";
import crypto from "node:crypto";
import { getServerEnv } from "@/config/env.server";
import { getAdminFirestore } from "@/lib/firebase/admin";
import { AuthError } from "@/lib/security/session";
import { recordAuditLog } from "./audit.service";
import { evaluateFeatureFlag, type FeatureFlagRecord } from "./feature-flags.service";
import type { SessionUser } from "@/types/auth";

export const VOICE_AI_FEATURE_FLAG_KEY = "ai_voice_automation";

export interface VoiceAiProviderStatus {
  provider: string;
  available: boolean;
  reason?: string;
  outbound_enabled?: boolean;
}

export interface VoiceAiStatusReport {
  checkedAt: string;
  featureFlagKey: string;
  featureEnabled: boolean;
  featureFlagSource: "firestore" | "env_default_off" | "kill_switch";
  envEnabled: boolean;
  outboundCallingEnabled: false;
  backendUrlConfigured: boolean;
  backendReachable: boolean;
  latencyMs: number | null;
  health: {
    status: string;
    version: string | null;
    environment: string | null;
  } | null;
  readiness: {
    ready: boolean;
    authReady: boolean;
    firebaseCredentialsConfigured: boolean;
    devAuthEnabled: boolean;
    mode: string | null;
  } | null;
  providers: Record<string, VoiceAiProviderStatus>;
  sessionStates: string[];
  configSummary: {
    serviceUrlHost: string;
    devAuthSecretConfigured: boolean;
    maxConcurrentSessions: number | null;
    maxConcurrentSessionsPerInstitute: number | null;
    sessionMaxDurationSeconds: number | null;
  };
  error: string | null;
}

/**
 * Resolves whether AI Voice Automation is enabled for a given context.
 * Unlike general feature flags, missing records ALWAYS default to false.
 */
export function resolveVoiceAiEnabledDefaultOff(
  flag:
    | Pick<
        FeatureFlagRecord,
        "globalEnabled" | "killSwitchActive" | "planAllowlist" | "instituteOverrides"
      >
    | null
    | undefined,
  envEnabled: boolean,
  context: { instituteId?: string; planId?: string } = {}
): { enabled: boolean; source: "firestore" | "env_default_off" | "kill_switch" } {
  if (!flag) {
    return { enabled: envEnabled, source: "env_default_off" };
  }
  if (flag.killSwitchActive) {
    return { enabled: false, source: "kill_switch" };
  }
  return {
    enabled: evaluateFeatureFlag(flag, context),
    source: "firestore",
  };
}

export async function isVoiceAiFeatureEnabled(
  context: { instituteId?: string; planId?: string } = {}
): Promise<{ enabled: boolean; source: "firestore" | "env_default_off" | "kill_switch" }> {
  const env = getServerEnv();
  try {
    const doc = await getAdminFirestore()
      .collection("featureFlags")
      .doc(VOICE_AI_FEATURE_FLAG_KEY)
      .get();
    const flag = doc.exists ? (doc.data() as FeatureFlagRecord | undefined) : null;
    return resolveVoiceAiEnabledDefaultOff(flag, env.VOICE_AI_ENABLED, context);
  } catch {
    return { enabled: false, source: "env_default_off" };
  }
}

export function createVoiceAiDevToken(
  user: SessionUser,
  secret: string,
  ttlSeconds = 900
): string {
  const payload = {
    uid: user.uid,
    email: user.email,
    role: user.role,
    ...(user.instituteId ? { instituteId: user.instituteId } : {}),
    exp: Math.floor(Date.now() / 1000) + ttlSeconds,
  };
  const encoded = Buffer.from(JSON.stringify(payload), "utf8").toString("base64url");
  const signature = crypto
    .createHmac("sha256", secret)
    .update(encoded)
    .digest("base64url");
  return `dev.${encoded}.${signature}`;
}

function getSafeServiceHost(rawUrl: string): string {
  try {
    const parsed = new URL(rawUrl);
    return parsed.host;
  } catch {
    return "invalid-url";
  }
}

async function fetchJsonWithTimeout(
  url: string,
  init: RequestInit = {},
  timeoutMs = 3500
): Promise<{ ok: boolean; status: number; body: Record<string, unknown> | null }> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      ...init,
      cache: "no-store",
      signal: controller.signal,
    });
    const body = (await res.json().catch(() => null)) as Record<string, unknown> | null;
    return { ok: res.ok, status: res.status, body };
  } finally {
    clearTimeout(timer);
  }
}

function buildBackendAuthHeader(user: SessionUser): string {
  const env = getServerEnv();
  if (env.NODE_ENV !== "production" && env.VOICE_AI_DEV_AUTH_SECRET) {
    return `Bearer ${createVoiceAiDevToken(user, env.VOICE_AI_DEV_AUTH_SECRET)}`;
  }
  throw new AuthError(
    503,
    "VOICE_AI_AUTH_NOT_CONFIGURED",
    "Voice AI backend authentication is not configured in this environment. Set VOICE_AI_DEV_AUTH_SECRET for local development."
  );
}

export async function getVoiceAiStatusReport(
  actor: SessionUser
): Promise<VoiceAiStatusReport> {
  if (actor.role !== "super_admin") {
    throw new AuthError(403, "FORBIDDEN", "Super Admin authorization required.");
  }

  const env = getServerEnv();
  const baseUrl = env.VOICE_AI_SERVICE_URL.replace(/\/+$/, "");
  const flagState = await isVoiceAiFeatureEnabled();
  const checkedAt = new Date().toISOString();

  const baseReport: VoiceAiStatusReport = {
    checkedAt,
    featureFlagKey: VOICE_AI_FEATURE_FLAG_KEY,
    featureEnabled: flagState.enabled,
    featureFlagSource: flagState.source,
    envEnabled: env.VOICE_AI_ENABLED,
    outboundCallingEnabled: false,
    backendUrlConfigured: Boolean(env.VOICE_AI_SERVICE_URL),
    backendReachable: false,
    latencyMs: null,
    health: null,
    readiness: null,
    providers: {},
    sessionStates: [],
    configSummary: {
      serviceUrlHost: getSafeServiceHost(baseUrl),
      devAuthSecretConfigured: Boolean(env.VOICE_AI_DEV_AUTH_SECRET),
      maxConcurrentSessions: null,
      maxConcurrentSessionsPerInstitute: null,
      sessionMaxDurationSeconds: null,
    },
    error: null,
  };

  const startedAt = Date.now();
  try {
    const [healthRes, readyRes, capsRes] = await Promise.all([
      fetchJsonWithTimeout(`${baseUrl}/health`),
      fetchJsonWithTimeout(`${baseUrl}/ready`),
      fetchJsonWithTimeout(`${baseUrl}/api/v1/capabilities`),
    ]);
    baseReport.latencyMs = Date.now() - startedAt;
    baseReport.backendReachable = healthRes.ok;

    const healthData = (healthRes.body?.data ?? null) as Record<string, unknown> | null;
    if (healthData) {
      baseReport.health = {
        status: String(healthData.status ?? "unknown"),
        version: typeof healthData.version === "string" ? healthData.version : null,
        environment:
          typeof healthData.environment === "string" ? healthData.environment : null,
      };
    }

    const readyData = (readyRes.body?.data ?? null) as Record<string, unknown> | null;
    if (readyData) {
      baseReport.readiness = {
        ready: Boolean(readyData.ready),
        authReady: Boolean(readyData.auth_ready),
        firebaseCredentialsConfigured: Boolean(readyData.firebase_credentials_configured),
        devAuthEnabled: Boolean(readyData.dev_auth_enabled),
        mode: typeof readyData.mode === "string" ? readyData.mode : null,
      };
      if (readyData.providers && typeof readyData.providers === "object") {
        baseReport.providers = readyData.providers as Record<string, VoiceAiProviderStatus>;
      }
    }

    const capsData = (capsRes.body?.data ?? null) as Record<string, unknown> | null;
    if (capsData) {
      if (Array.isArray(capsData.session_states)) {
        baseReport.sessionStates = capsData.session_states.map((s) => String(s));
      }
      const configObj = capsData.configuration as Record<string, unknown> | undefined;
      const limitsObj = configObj?.limits as Record<string, unknown> | undefined;
      if (limitsObj) {
        baseReport.configSummary.maxConcurrentSessions =
          typeof limitsObj.max_concurrent_sessions === "number"
            ? limitsObj.max_concurrent_sessions
            : null;
        baseReport.configSummary.maxConcurrentSessionsPerInstitute =
          typeof limitsObj.max_concurrent_sessions_per_institute === "number"
            ? limitsObj.max_concurrent_sessions_per_institute
            : null;
        baseReport.configSummary.sessionMaxDurationSeconds =
          typeof limitsObj.session_max_duration_seconds === "number"
            ? limitsObj.session_max_duration_seconds
            : null;
      }
    }

    if (!healthRes.ok) {
      baseReport.error = `Voice AI service responded with HTTP ${healthRes.status}.`;
    }
  } catch (err) {
    baseReport.latencyMs = Date.now() - startedAt;
    baseReport.error =
      err instanceof Error && err.name === "AbortError"
        ? "Voice AI backend health check timed out."
        : "Voice AI backend is unreachable. Start the FastAPI service locally on port 8090.";
  }

  return baseReport;
}

export async function createVoiceAiDevSession(
  actor: SessionUser,
  input: { purpose?: string | undefined; instituteId?: string | undefined }
): Promise<{
  session: Record<string, unknown>;
  wsUrl: string;
}> {
  if (actor.role !== "super_admin") {
    throw new AuthError(403, "FORBIDDEN", "Super Admin authorization required.");
  }

  const env = getServerEnv();
  const baseUrl = env.VOICE_AI_SERVICE_URL.replace(/\/+$/, "");
  const authHeader = buildBackendAuthHeader(actor);

  const res = await fetchJsonWithTimeout(`${baseUrl}/api/v1/sessions`, {
    method: "POST",
    headers: {
      Authorization: authHeader,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      purpose: input.purpose || "dev_console_diagnostic",
      ...(input.instituteId ? { institute_id: input.instituteId } : {}),
    }),
  });

  if (!res.ok || !res.body?.data) {
    const errObj = res.body?.error as Record<string, unknown> | undefined;
    throw new AuthError(
      res.status >= 400 ? res.status : 502,
      typeof errObj?.code === "string" ? errObj.code : "VOICE_AI_SESSION_FAILED",
      typeof errObj?.message === "string"
        ? errObj.message
        : "Failed to create Voice AI diagnostic session."
    );
  }

  const session = res.body.data as Record<string, unknown>;
  const sessionId = String(session.session_id ?? "");
  const token = authHeader.replace(/^Bearer\s+/i, "");
  const wsBase = baseUrl.replace(/^http/i, "ws");
  const wsUrl = `${wsBase}/api/v1/voice/stream?session_id=${encodeURIComponent(sessionId)}&token=${encodeURIComponent(token)}`;

  await recordAuditLog({
    action: "VOICE_AI_SESSION_CREATED",
    actorUid: actor.uid,
    actorRole: actor.role,
    instituteId: typeof session.institute_id === "string" ? session.institute_id : null,
    targetId: sessionId,
    resourceType: "voice_ai_session",
    result: "success",
  }).catch(() => undefined);

  return { session, wsUrl };
}

export async function cancelVoiceAiDevSession(
  actor: SessionUser,
  sessionId: string
): Promise<Record<string, unknown>> {
  if (actor.role !== "super_admin") {
    throw new AuthError(403, "FORBIDDEN", "Super Admin authorization required.");
  }

  const env = getServerEnv();
  const baseUrl = env.VOICE_AI_SERVICE_URL.replace(/\/+$/, "");
  const authHeader = buildBackendAuthHeader(actor);

  const res = await fetchJsonWithTimeout(
    `${baseUrl}/api/v1/sessions/${encodeURIComponent(sessionId)}`,
    {
      method: "DELETE",
      headers: {
        Authorization: authHeader,
      },
    }
  );

  if (!res.ok || !res.body?.data) {
    const errObj = res.body?.error as Record<string, unknown> | undefined;
    throw new AuthError(
      res.status >= 400 ? res.status : 502,
      typeof errObj?.code === "string" ? errObj.code : "VOICE_AI_CANCEL_FAILED",
      typeof errObj?.message === "string"
        ? errObj.message
        : "Failed to cancel Voice AI diagnostic session."
    );
  }

  await recordAuditLog({
    action: "VOICE_AI_SESSION_CANCELLED",
    actorUid: actor.uid,
    actorRole: actor.role,
    targetId: sessionId,
    resourceType: "voice_ai_session",
    result: "success",
  }).catch(() => undefined);

  return res.body.data as Record<string, unknown>;
}

export async function proxyVoiceAiRequest(
  actor: SessionUser,
  path: string,
  init: RequestInit = {},
  timeoutMs = 25000
): Promise<{ ok: boolean; status: number; body: Record<string, unknown> | null }> {
  if (actor.role !== "super_admin") {
    throw new AuthError(403, "FORBIDDEN", "Super Admin authorization required.");
  }

  const env = getServerEnv();
  const baseUrl = env.VOICE_AI_SERVICE_URL.replace(/\/+$/, "");
  const authHeader = buildBackendAuthHeader(actor);
  const safePath = path.startsWith("/") ? path : `/${path}`;

  return fetchJsonWithTimeout(
    `${baseUrl}${safePath}`,
    {
      ...init,
      headers: {
        Authorization: authHeader,
        "Content-Type": "application/json",
        ...(init.headers || {}),
      },
    },
    timeoutMs
  );
}
