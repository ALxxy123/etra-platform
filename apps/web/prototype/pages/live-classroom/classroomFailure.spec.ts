import { describe, expect, it } from "vitest";
import { ConnectionError } from "livekit-client";
import { classroomFailure } from "./classroomFailure";

describe("Classroom connection failures", () => {
  it("explains denied access without rendering SDK payloads or token-bearing URLs", () => {
    const message = classroomFailure(
      ConnectionError.notAllowed(
        "wss://private.example/rtc?access_token=sensitive-value",
        403,
      ),
    );
    expect(message).toContain("رُفض اتصال الفصل");
    expect(message).not.toContain("sensitive-value");
    expect(message).not.toContain("private.example");
  });
  it("provides a network recovery action", () => {
    expect(
      classroomFailure(
        ConnectionError.serverUnreachable("private network details"),
      ),
    ).toContain("أعد الدخول");
  });
  it("does not expose unknown exceptions", () => {
    expect(
      classroomFailure(new Error("private implementation details")),
    ).not.toContain("private implementation");
  });
});
