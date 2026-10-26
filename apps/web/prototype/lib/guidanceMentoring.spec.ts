import { describe, expect, it } from "vitest";
import {
  assignmentInput,
  canAssign,
  type MentorMatch,
} from "./guidanceMentoring";

const mentorId = "11111111-1111-4111-8111-111111111111";
const previousId = "22222222-2222-4222-8222-222222222222";
const candidate: MentorMatch = {
  mentorId,
  userId: "user",
  fullName: "مرشد",
  eligible: true,
  blockers: [],
  reasons: ["مجال مناسب"],
  active: 1,
  maxActive: 5,
};

describe("guidance assignment approval", () => {
  it("sends an explicit null for a reviewed first assignment and trims the recorded reason", () => {
    expect(
      assignmentInput(
        { mentor: null },
        mentorId,
        "  اختيار المرشد المناسب للمسار  ",
      ),
    ).toEqual({
      mentorId,
      replaceMentorId: null,
      reason: "اختيار المرشد المناسب للمسار",
    });
  });
  it("preserves the reviewed mentor id when reassigning instead of silently replacing a newer assignment", () => {
    expect(
      assignmentInput(
        { mentor: { id: previousId, fullName: "سابق" } },
        mentorId,
        "تغيير بسبب التخصص المناسب",
      ).replaceMentorId,
    ).toBe(previousId);
  });
  it("requires the trimmed reason to be 10–500 characters", () => {
    expect(canAssign({ mentor: null }, candidate, "  قصير  ")).toBe(false);
    expect(
      canAssign({ mentor: null }, candidate, "سبب واضح لاعتماد المرشد"),
    ).toBe(true);
    expect(canAssign({ mentor: null }, candidate, "أ".repeat(501))).toBe(false);
    expect(() => assignmentInput({ mentor: null }, mentorId, "قصير")).toThrow();
  });
  it("does not allow an ineligible candidate or reassignment to the current mentor", () => {
    expect(
      canAssign(
        { mentor: null },
        { ...candidate, eligible: false, blockers: ["سعة ممتلئة"] },
        "سبب واضح لاعتماد المرشد",
      ),
    ).toBe(false);
    expect(
      canAssign(
        { mentor: { id: mentorId, fullName: "حالي" } },
        candidate,
        "سبب واضح لاعتماد المرشد",
      ),
    ).toBe(false);
    expect(
      canAssign(
        { mentor: { id: previousId, fullName: "سابق" } },
        candidate,
        "سبب واضح لاعتماد المرشد",
      ),
    ).toBe(true);
  });
});
