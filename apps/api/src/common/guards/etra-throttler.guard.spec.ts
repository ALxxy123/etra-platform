import { createHmac } from "node:crypto";
import { Controller, Get, INestApplication, Module } from "@nestjs/common";
import { APP_GUARD } from "@nestjs/core";
import { Test } from "@nestjs/testing";
import { Throttle, ThrottlerModule } from "@nestjs/throttler";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { EtraThrottlerGuard, throttleTracker } from "./etra-throttler.guard";

const SECRET = "throttle-local-test-secret-at-least-32-chars";
const b64 = (value: object | string) =>
  Buffer.from(typeof value === "string" ? value : JSON.stringify(value)).toString("base64url");
function jwt(payload: object, secret = SECRET, header: object = { alg: "HS256", typ: "JWT" }) {
  const head = `${b64(header)}.${b64(payload)}`;
  return `${head}.${createHmac("sha256", secret).update(head).digest("base64url")}`;
}
const now = () => Math.floor(Date.now() / 1000);
const GUEST_KEY = "A".repeat(43);
const req = (headers: Record<string, string>, url = "/api/courses") => ({ headers, url, originalUrl: url });

describe("throttleTracker", () => {
  it("keys a verified access token by its user", () => {
    const token = jwt({ sub: "user-1", exp: now() + 600 });
    expect(throttleTracker(req({ authorization: `Bearer ${token}` }), SECRET)).toBe("user:user-1");
  });

  it("never trusts a forged, expired, unsigned or malformed bearer", () => {
    const cases = [
      jwt({ sub: "user-1", exp: now() + 600 }, "another-secret-entirely-not-ours-0000"),
      jwt({ sub: "user-1", exp: now() - 1 }),
      jwt({ sub: "user-1", exp: now() + 600 }, SECRET, { alg: "none" }),
      jwt({ sub: 42, exp: now() + 600 }),
      jwt({ exp: now() + 600 }),
      "not-a-jwt",
      "a.b.c",
    ];
    for (const token of cases) expect(throttleTracker(req({ authorization: `Bearer ${token}` }), SECRET)).toBeNull();
    expect(throttleTracker(req({ authorization: `Bearer ${jwt({ sub: "u", exp: now() + 60 })}` }), undefined)).toBeNull();
  });

  it("keys a meeting guest by their guest key, only on guest routes and only well-formed", () => {
    const tracker = throttleTracker(req({ "x-etra-meeting-guest": GUEST_KEY }, "/api/live-meetings/guest/abc"), SECRET);
    expect(tracker).toMatch(/^guest:[0-9a-f]{64}$/);
    expect(tracker).not.toContain(GUEST_KEY);
    expect(throttleTracker(req({ "x-etra-meeting-guest": GUEST_KEY }, "/api/auth/login"), SECRET)).toBeNull();
    expect(throttleTracker(req({ "x-etra-meeting-guest": "short" }, "/api/live-meetings/guest/abc"), SECRET)).toBeNull();
  });
});

@Controller("probe")
class ProbeController {
  @Get()
  @Throttle({ default: { limit: 2, ttl: 60_000 } })
  get() {
    return { ok: true };
  }
}
@Module({
  imports: [ThrottlerModule.forRoot([{ name: "default", ttl: 60_000, limit: 100 }])],
  controllers: [ProbeController],
  providers: [{ provide: APP_GUARD, useClass: EtraThrottlerGuard }],
})
class ProbeModule {}

/*
 * Regression (meetings 14, 16 and 22 Nov 2026): behind CranL's ingress every visitor
 * has the same req.ip, so all guests shared one per-route bucket. Polling exhausted
 * it, the status checks failed and every guest's page dropped the room at once.
 */
describe("EtraThrottlerGuard behind one shared proxy address", () => {
  let app: INestApplication;
  beforeAll(async () => {
    process.env.JWT_ACCESS_SECRET = SECRET;
    const module = await Test.createTestingModule({ imports: [ProbeModule] }).compile();
    app = module.createNestApplication();
    await app.init();
  });
  afterAll(async () => app?.close());

  it("gives every signed-in user their own bucket", async () => {
    const http = () => request(app.getHttpServer());
    for (const user of ["a", "b", "c"]) {
      const bearer = `Bearer ${jwt({ sub: `user-${user}`, exp: now() + 600 })}`;
      await http().get("/probe").set("Authorization", bearer).expect(200);
      await http().get("/probe").set("Authorization", bearer).expect(200);
      await http().get("/probe").set("Authorization", bearer).expect(429);
    }
  });

  it("still limits anonymous traffic by address", async () => {
    const http = () => request(app.getHttpServer());
    await http().get("/probe").expect(200);
    await http().get("/probe").expect(200);
    await http().get("/probe").expect(429);
    // A forged bearer does not escape the anonymous bucket.
    await http().get("/probe").set("Authorization", `Bearer ${jwt({ sub: "x", exp: now() + 60 }, "forged-secret-not-ours-000000000")}`).expect(429);
  });
});
