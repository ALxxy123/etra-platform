import { describe, expect, it } from "vitest";
import {
  externalRecipients,
  externalUnsubscribeToken,
  verifyExternalUnsubscribeToken,
} from "./external-marketing";

describe("external marketing unsubscribe", () => {
  it("signs the email and rejects forged, malformed and cross-key tokens", () => {
    const token = externalUnsubscribeToken("sara@example.com", "secret");
    expect(verifyExternalUnsubscribeToken(token, "secret")).toBe(
      "sara@example.com",
    );
    expect(() => verifyExternalUnsubscribeToken(token, "other")).toThrow();
    expect(() =>
      verifyExternalUnsubscribeToken(token + ".extra", "secret"),
    ).toThrow();
    expect(() =>
      verifyExternalUnsubscribeToken("forged.token", "secret"),
    ).toThrow();
    const [payload, signature] = token.split(".");
    expect(() =>
      verifyExternalUnsubscribeToken(`${payload}x.${signature}`, "secret"),
    ).toThrow();
  });
  it("rejects duplicate emails after normalization and oversized names", () => {
    expect(() =>
      externalRecipients([
        { email: "SARA@example.com", fullName: "سارة" },
        { email: "sara@example.com", fullName: "" },
      ]),
    ).toThrow();
    expect(() =>
      externalRecipients([
        { email: "sara@example.com", fullName: "a".repeat(101) },
      ]),
    ).toThrow();
    expect(() =>
      externalRecipients([{ email: "bad", fullName: "" }]),
    ).toThrow();
  });
});
