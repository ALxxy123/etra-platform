import { describe, expect, it } from "vitest";
import {
  assignmentPayload,
  draftForAssignment,
  localDateTime,
} from "./assignmentDraft";

describe("mentor assignment draft", () => {
  it("clears optional fields when editing and preserves the required project brief", () => {
    const draft = draftForAssignment();
    Object.assign(draft, {
      title: "  مشروع التخرج  ",
      kind: "PROJECT",
      isRequired: true,
      requirements: "موقع متجاوب",
      deliverables: "رابط المشروع",
      rubric: "جودة التطبيق",
      maxScore: "200",
    });
    expect(assignmentPayload(draft)).toEqual({
      title: "مشروع التخرج",
      kind: "PROJECT",
      isRequired: true,
      description: null,
      requirements: "موقع متجاوب",
      deliverables: "رابط المشروع",
      rubric: "جودة التطبيق",
      maxScore: 200,
      dueAt: null,
    });
  });

  it("round trips deadlines through the local date-time input without shifting the instant", () => {
    const deadline = "2026-10-01T16:30:00.000Z";
    const draft = draftForAssignment({
      id: "work",
      title: "واجب",
      maxScore: 100,
      dueAt: deadline,
    });
    expect(draft.dueAt).toBe(localDateTime(deadline));
    expect(assignmentPayload(draft).dueAt).toBe(deadline);
  });

  it("rejects blank title, fractional or out-of-range score and invalid deadline", () => {
    const draft = { ...draftForAssignment(), title: "واجب" };
    for (const maxScore of ["", "0", "1.5", "1001"])
      expect(() => assignmentPayload({ ...draft, maxScore })).toThrow();
    expect(() => assignmentPayload({ ...draft, title: "  " })).toThrow();
    expect(() => assignmentPayload({ ...draft, dueAt: "invalid" })).toThrow();
  });
});
