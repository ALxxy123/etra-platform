import { describe, expect, it } from "vitest";
import { validateEnv } from "../../config/env.validation";
import { livekitEndpoint } from "../../config/livekit-endpoint";
import {
  permissionsPolicy,
  PERMISSIONS_POLICY,
  resolveCspHosts,
} from "../../config/security-headers";

const base = {
  // تطوير محلي كما في `.env.example`: البوابة الوهمية تتطلب إعلانه صراحة.
  NODE_ENV: "development",
  DATABASE_URL: "postgresql://local:local@localhost:5432/etra_test",
  JWT_ACCESS_SECRET: "local-test-secret-32-characters-min",
};
const enabled = {
  ...base,
  LIVE_CLASSROOM_ENABLED: "true",
  LIVE_CLASSROOM_TEST_USER_IDS: "11111111-1111-4111-8111-111111111111",
  LIVEKIT_URL: "wss://live.example.test",
  LIVEKIT_API_KEY: "test-key",
  LIVEKIT_API_SECRET: "test-secret",
};

describe("Classroom private-test configuration and document policy", () => {
  it("defaults to allowlist and permits staff mode without UUID maintenance", () => {
    expect(validateEnv(base).LIVE_CLASSROOM_ACCESS_MODE).toBe("allowlist");
    expect(validateEnv(base).LIVE_MEETING_GUESTS_ENABLED).toBe("false");
    expect(validateEnv({ ...enabled, LIVE_CLASSROOM_ACCESS_MODE: "staff", LIVE_CLASSROOM_TEST_USER_IDS: "" }).LIVE_CLASSROOM_TEST_USER_IDS).toBe("");
    expect(() => validateEnv({ ...enabled, LIVE_CLASSROOM_ACCESS_MODE: "public" })).toThrow("LIVE_CLASSROOM_ACCESS_MODE");
    expect(() => validateEnv({ ...enabled, LIVE_CLASSROOM_ACCESS_MODE: "staff", LIVE_CLASSROOM_TEST_USER_IDS: "*" })).toThrow("LIVE_CLASSROOM_TEST_USER_IDS");
  });
  it("permits a real local server only in explicitly declared development/test", () => {
    expect(livekitEndpoint("ws://127.0.0.1:17880", "development").host).toBe(
      "127.0.0.1:17880",
    );
    expect(
      validateEnv({
        ...enabled,
        NODE_ENV: "test",
        LIVEKIT_URL: "ws://127.0.0.1:17880",
      }).LIVEKIT_URL,
    ).toBe("ws://127.0.0.1:17880");
    expect(() => livekitEndpoint("ws://127.0.0.1:17880", "production")).toThrow(
      "wss",
    );
    expect(() => livekitEndpoint("ws://127.0.0.1:17880", undefined)).toThrow(
      "wss",
    );
    expect(() => livekitEndpoint("ws://10.0.0.1:17880", "test")).toThrow("wss");
  });
  it("is disabled without requiring LiveKit credentials", () => {
    expect(validateEnv(base).LIVE_CLASSROOM_ENABLED).toBe("false");
    expect(permissionsPolicy({})).toBe(PERMISSIONS_POLICY);
    expect(
      resolveCspHosts({ LIVEKIT_URL: enabled.LIVEKIT_URL }).connect,
    ).not.toContain(enabled.LIVEKIT_URL);
  });
  it.each([
    "LIVEKIT_URL",
    "LIVEKIT_API_KEY",
    "LIVEKIT_API_SECRET",
    "LIVE_CLASSROOM_TEST_USER_IDS",
  ])("rejects enabled testing without %s", (key) => {
    expect(() => validateEnv({ ...enabled, [key]: "" })).toThrow(key);
  });
  it.each(["*", "not-a-uuid"])(
    "rejects an unsafe private allowlist (%s)",
    (ids) => {
      expect(() =>
        validateEnv({ ...enabled, LIVE_CLASSROOM_TEST_USER_IDS: ids }),
      ).toThrow("LIVE_CLASSROOM_TEST_USER_IDS");
    },
  );
  it.each([
    "ws://live.example.test",
    "wss://key:secret@live.example.test",
    "wss://live.example.test/path",
    "wss://live.example.test?secret=value",
  ])("rejects non-origin URLs without logging them", (url) => {
    expect(() => validateEnv({ ...enabled, LIVEKIT_URL: url })).toThrow(
      "LIVEKIT_URL",
    );
  });
  it("requires the access reconciler scheduler", () => {
    expect(() =>
      validateEnv({ ...enabled, SCHEDULER_ENABLED: "false" }),
    ).toThrow("SCHEDULER_ENABLED");
  });
  it("allows same-origin capture only when enabled and permits the configured signalling origins", () => {
    expect(validateEnv(enabled).LIVE_CLASSROOM_ENABLED).toBe("true");
    const policy = permissionsPolicy(enabled);
    expect(policy).toContain("camera=(self)");
    expect(policy).toContain("microphone=(self)");
    expect(policy).toContain("display-capture=(self)");
    expect(policy).toContain('payment=(self "https://billing.streampay.sa")');
    expect(resolveCspHosts(enabled).connect).toContain(
      "wss://live.example.test",
    );
    expect(resolveCspHosts(enabled).connect).toContain(
      "https://live.example.test",
    );
  });
});
