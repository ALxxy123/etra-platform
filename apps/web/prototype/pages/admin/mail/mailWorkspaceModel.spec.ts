import { describe, expect, it } from "vitest";
import {
  parseRecipientInput,
  recipientAddition,
  draftProblem,
  emptyDraft,
} from "./mailWorkspaceModel";

describe("manual mail recipients", () => {
  it("accepts pasted lists with Arabic and English separators and deduplicates case-insensitively", () => {
    expect(
      parseRecipientInput(
        " A@Example.com، b@example.com;\nc@example.com ؛ a@example.com ",
        ["b@example.com"],
      ),
    ).toEqual({
      emails: ["b@example.com", "a@example.com", "c@example.com"],
      invalid: [],
      overflow: false,
    });
  });
  it("keeps invalid tokens visible and never truncates an over-limit list silently", () => {
    expect(
      parseRecipientInput("bad user@ wrong@.com person@example.com").invalid,
    ).toEqual(["bad", "user@", "wrong@.com"]);
    expect(
      parseRecipientInput(
        Array.from({ length: 101 }, (_, i) => `a${i}@example.com`).join(","),
      ).overflow,
    ).toBe(true);
  });
  it("requires a complete message and paired safe CTA for sending", () => {
    expect(draftProblem(emptyDraft())).toBeTruthy();
    const draft = {
      ...emptyDraft(),
      subject: "موضوع",
      body: "نص الرسالة",
      recipients: ["a@example.com"],
    };
    expect(draftProblem(draft)).toBeNull();
    expect(draftProblem({ ...draft, ctaLabel: "فتح" })).toBeTruthy();
    expect(
      draftProblem({
        ...draft,
        ctaLabel: "فتح",
        ctaUrl: "https://user:secret@example.com",
      }),
    ).toBeTruthy();
  });
  it("retains a rejected overflow paste so sending cannot silently omit those recipients", () => {
    const pasted = Array.from(
      { length: 100 },
      (_, i) => `new${i}@example.com`,
    ).join(",");
    const result = recipientAddition(pasted, ["original@example.com"]);
    expect(result.pending).toBe(pasted);
    expect(result.recipients).toEqual(["original@example.com"]);
    expect(result.error).toBeTruthy();
  });
});
