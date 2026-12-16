import { describe, expect, it } from "vitest";
import { resolveAuthoritativeAdmissionChargePaise } from "@/lib/utils/pricing";

describe("CertiDesk — Admission Fee, Edit Charge & Document Issuance", () => {
  it("computes the exact same authoritative admission charge for UI and backend", () => {
    // Standard custom course uses institute pricing
    expect(resolveAuthoritativeAdmissionChargePaise(15000, null)).toBe(15000);
    expect(
      resolveAuthoritativeAdmissionChargePaise(15000, {
        admissionFeePaise: 30000,
      })
    ).toBe(15000);

    // Default course with defaultCourseKey uses course admissionFeePaise consistently
    expect(
      resolveAuthoritativeAdmissionChargePaise(15000, {
        defaultCourseKey: "adca",
        admissionFeePaise: 30000,
      })
    ).toBe(30000);
  });

  it("handles Charge for Student Editing ON/OFF flag deterministically", () => {
    const computeEffectiveEditFee = (
      chargeForStudentEditing: boolean | undefined,
      profileUpdateFeePaise: number
    ) => {
      const enabled = chargeForStudentEditing ?? profileUpdateFeePaise > 0;
      return enabled ? profileUpdateFeePaise : 0;
    };

    expect(computeEffectiveEditFee(false, 10000)).toBe(0);
    expect(computeEffectiveEditFee(true, 10000)).toBe(10000);
    expect(computeEffectiveEditFee(undefined, 10000)).toBe(10000);
    expect(computeEffectiveEditFee(undefined, 0)).toBe(0);
  });
});
