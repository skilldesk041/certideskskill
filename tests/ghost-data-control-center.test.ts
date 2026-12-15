import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import {
  evaluateDocumentRelationship,
  type RelationshipEvaluationContext,
} from "@/services/ghost-data/relationship.service";
import { validateResourcePath } from "@/services/ghost-data/cleanup.service";

const baseCtx: RelationshipEvaluationContext = {
  existingInstituteIds: new Set(["inst_valid_1"]),
  existingUserUids: new Set(["uid_admin_1", "uid_student_1", "uid_su_1"]),
  existingAuthUids: new Set(["uid_admin_1", "uid_su_1"]),
  temporaryRetentionDays: 14,
};

describe("Ghost Data Control Center — Relationship & Classification Engine", () => {
  it("classifies a valid student belonging to an active institute as valid_active", () => {
    const res = evaluateDocumentRelationship(
      "students",
      "stu_1",
      { instituteId: "inst_valid_1", name: "Aarav", uid: "uid_student_1" },
      baseCtx
    );
    expect(res.category).toBe("valid_active");
    expect(res.relationshipStatus).toBe("valid");
  });

  it("classifies a student belonging to a deleted institute as confirmed_orphan", () => {
    const res = evaluateDocumentRelationship(
      "students",
      "stu_orphan",
      { instituteId: "inst_deleted_999", name: "Orphan Student" },
      baseCtx
    );
    expect(res.category).toBe("confirmed_orphan");
    expect(res.relationshipStatus).toBe("broken");
    expect(res.confidence).toBe("high");
  });

  it("protects historical payment records even if institute was deleted", () => {
    const res = evaluateDocumentRelationship(
      "payment_orders",
      "pay_1",
      { instituteId: "inst_deleted_999", amount: 5000 },
      baseCtx
    );
    expect(res.category).toBe("historical_record");
  });

  it("protects Super Admin accounts without an instituteId", () => {
    const res = evaluateDocumentRelationship(
      "users",
      "uid_su_1",
      { email: "su@certidesk.in", role: "super_admin", uid: "uid_su_1" },
      baseCtx
    );
    expect(res.category).toBe("valid_active");
    expect(res.relationshipStatus).toBe("independent");
  });

  it("classifies expired temporary securitySessions as expired_temporary", () => {
    const oldDate = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000).toISOString();
    const res = evaluateDocumentRelationship(
      "securitySessions",
      "ses_old",
      { userId: "uid_admin_1", status: "active", createdAt: oldDate },
      baseCtx
    );
    expect(res.category).toBe("expired_temporary");
  });

  it("blocks deletion of protected collections and invalid paths", () => {
    expect(validateResourcePath("audit_logs/aud_1").valid).toBe(false);
    expect(validateResourcePath("payment_orders/pay_1").valid).toBe(false);
    expect(validateResourcePath("invalid_path").valid).toBe(false);
    expect(validateResourcePath("students/stu_1").valid).toBe(true);
  });
});
