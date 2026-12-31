import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import {
  createVoiceAiDevToken,
  resolveVoiceAiEnabledDefaultOff,
} from "@/services/voice-ai.service";
import type { SessionUser } from "@/types/auth";

describe("Voice AI Phase 1 frontend integration", () => {
  it("defaults feature flag to false when Firestore doc is absent", () => {
    expect(resolveVoiceAiEnabledDefaultOff(null, false)).toEqual({
      enabled: false,
      source: "env_default_off",
    });
  });

  it("forces false when kill switch is active even if globalEnabled is true", () => {
    expect(
      resolveVoiceAiEnabledDefaultOff(
        {
          globalEnabled: true,
          killSwitchActive: true,
          planAllowlist: [],
          instituteOverrides: {},
        },
        true
      )
    ).toEqual({
      enabled: false,
      source: "kill_switch",
    });
  });

  it("respects institute overrides from Firestore feature flag", () => {
    const flag = {
      globalEnabled: false,
      killSwitchActive: false,
      planAllowlist: [],
      instituteOverrides: { inst_alpha: true, inst_beta: false },
    };
    expect(
      resolveVoiceAiEnabledDefaultOff(flag, false, { instituteId: "inst_alpha" }).enabled
    ).toBe(true);
    expect(
      resolveVoiceAiEnabledDefaultOff(flag, false, { instituteId: "inst_beta" }).enabled
    ).toBe(false);
  });

  it("signs dev tokens compatible with FastAPI dev token format", () => {
    const user: SessionUser = {
      uid: "su_test_01",
      email: "su@example.test",
      role: "super_admin",
      instituteId: null,
      studentId: null,
      permissions: [],
      mustChangePassword: false,
    };
    const token = createVoiceAiDevToken(user, "synthetic-secret-key-32bytes", 300);
    const parts = token.split(".");
    expect(parts.length).toBe(3);
    expect(parts[0]).toBe("dev");
    const decoded = JSON.parse(
      Buffer.from(parts[1]!, "base64url").toString("utf8")
    ) as Record<string, unknown>;
    expect(decoded.uid).toBe("su_test_01");
    expect(decoded.role).toBe("super_admin");
    expect(typeof decoded.exp).toBe("number");
  });
});
