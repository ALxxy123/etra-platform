import { describe, it, expect } from "vitest";
import { runtimeCsp } from "@etra/guidance-labs";
import { acceptedRuntimeMessage } from "./runtimeSandbox";
describe("isolated runtime boundaries", () => {
  it("limits scripts and connections to public runtime assets, not API endpoints", () => {
    const csp = runtimeCsp("https://etra.example");
    expect(csp).toContain("sandbox allow-scripts;");
    expect(csp).not.toContain("allow-same-origin");
    expect(csp).toContain("connect-src https://etra.example/labs/runtime/;");
    expect(csp).not.toContain("connect-src https://etra.example;");
    expect(csp).toContain("frame-ancestors 'self'");
  });
  it("rejects hostile origins rather than interpolating arbitrary CSP text", () => {
    for (const origin of [
      "javascript:alert(1)",
      "https://example.com/evil",
      "https://user:pass@example.com",
      "https://example.com; script-src *",
    ])
      expect(() => runtimeCsp(origin)).toThrow();
  });
  it("requires the right channel and bounded output; accepts no arbitrary protocol", () => {
    const nonce = "a".repeat(32);
    expect(
      acceptedRuntimeMessage({ nonce, type: "done", lines: ["hello"] }, nonce),
    ).toBe(true);
    for (const data of [
      { nonce: "b".repeat(32), type: "done" },
      { nonce, type: "grade", score: 100 },
      { nonce, type: "done", lines: ["x".repeat(24001)] },
      { nonce, type: "done", lines: Array(201).fill("a") },
      null,
    ])
      expect(acceptedRuntimeMessage(data, nonce)).toBe(false);
  });
});
