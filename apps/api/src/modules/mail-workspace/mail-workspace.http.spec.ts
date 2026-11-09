import type { INestApplication } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { APP_GUARD, APP_PIPE } from "@nestjs/core";
import { JwtService } from "@nestjs/jwt";
import { PassportModule } from "@nestjs/passport";
import type { NestExpressApplication } from "@nestjs/platform-express";
import { Test } from "@nestjs/testing";
import { ThrottlerGuard, ThrottlerModule } from "@nestjs/throttler";
import { ZodValidationPipe } from "nestjs-zod";
import request from "supertest";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { JwtAuthGuard } from "../../common/guards/jwt-auth.guard";
import { RolesGuard } from "../../common/guards/roles.guard";
import { createApiEdgeMiddleware } from "../../config/api-edge.middleware";
import { configureRequestBodyParsing } from "../../config/request-body";
import { JwtStrategy } from "../auth/strategies/jwt.strategy";
import { MailWorkspaceController } from "./mail-workspace.controller";
import { MailWorkspaceService } from "./mail-workspace.service";

const id = "11111111-1111-4111-8111-111111111111";
const draft = {
  subject: "اختبار طلب",
  body: "محتوى تجريبي",
  recipients: ["person@example.test"],
};
const endpoints = [
  ["get", ""],
  ["get", "/settings"],
  ["get", `/${id}`],
  ["post", ""],
  ["patch", `/${id}`],
  ["delete", `/${id}`],
  ["post", "/preview"],
  ["post", "/test"],
  ["post", `/${id}/send`],
] as const;
describe("mail HTTP security boundary (real JWT, roles, validation and throttle)", () => {
  let app: INestApplication;
  const secret = "mail-audit-synthetic-jwt-secret-32-chars";
  const jwt = new JwtService({ secret });
  const users = new Map<string, Record<string, unknown>>();
  const service = Object.fromEntries(
    [
      "settings",
      "list",
      "create",
      "get",
      "update",
      "remove",
      "preview",
      "test",
      "queue",
    ].map((name) => [name, vi.fn(async () => ({}))]),
  );
  const token = (role = "ADMIN", claims: Record<string, unknown> = {}) => {
    const sub = `${role.toLowerCase()}-fixture`;
    users.set(sub, {
      id: sub,
      role,
      status: "ACTIVE",
      email: "fixture@example.test",
      fullName: "Fixture",
      sessionVersion: 0,
    });
    return jwt.sign(
      { sub, role, sessionVersion: 0, ...claims },
      { expiresIn: "5m" },
    );
  };
  beforeEach(async () => {
    users.clear();
    Object.values(service).forEach((method) => method.mockClear());
    const config = new ConfigService({ JWT_ACCESS_SECRET: secret });
    const module = await Test.createTestingModule({
      imports: [
        PassportModule.register({ defaultStrategy: "jwt" }),
        ThrottlerModule.forRoot([{ name: "default", ttl: 60_000, limit: 120 }]),
      ],
      controllers: [MailWorkspaceController],
      providers: [
        { provide: MailWorkspaceService, useValue: service },
        {
          provide: JwtStrategy,
          useFactory: () =>
            new JwtStrategy(config, {
              user: {
                findFirst: async ({ where }: { where: { id: string } }) =>
                  users.get(where.id),
              },
            } as never),
        },
        { provide: APP_PIPE, useClass: ZodValidationPipe },
        { provide: APP_GUARD, useClass: ThrottlerGuard },
        { provide: APP_GUARD, useClass: JwtAuthGuard },
        { provide: APP_GUARD, useClass: RolesGuard },
      ],
    }).compile();
    const expressApp = module.createNestApplication<NestExpressApplication>({
      logger: false,
      rawBody: true,
      bodyParser: false,
    });
    expressApp.setGlobalPrefix("api");
    configureRequestBodyParsing(expressApp);
    expressApp.use("/api", createApiEdgeMiddleware(["https://etra.test"]));
    app = expressApp;
    await app.init();
  });
  afterEach(async () => {
    await app?.close();
  });

  it("denies unauthenticated access to every mail route before any service executes", async () => {
    const http = request(app.getHttpServer());
    for (const [method, path] of endpoints)
      expect(
        (await http[method](`/api/mail-workspace${path}`).send({})).status,
      ).toBe(401);
    Object.values(service).forEach((method) =>
      expect(method).not.toHaveBeenCalled(),
    );
  });
  it.each(["STUDENT", "MENTOR", "AMBASSADOR", "FINANCE"])(
    "denies %s even with a forged ADMIN role claim in a correctly signed token",
    async (role) => {
      const bearer = token(role, { role: "ADMIN" });
      const http = request(app.getHttpServer());
      for (const [method, path] of endpoints)
        expect(
          (
            await http[method](`/api/mail-workspace${path}`)
              .set("Authorization", `Bearer ${bearer}`)
              .send({})
          ).status,
        ).toBe(403);
      Object.values(service).forEach((method) =>
        expect(method).not.toHaveBeenCalled(),
      );
    },
  );
  it("rejects expired, incorrectly signed, revoked and disabled administrator sessions", async () => {
    const valid = token();
    const invalid = [
      jwt.sign({ sub: "admin-fixture", exp: 1 }),
      new JwtService({ secret: "wrong-key" }).sign({ sub: "admin-fixture" }),
    ];
    for (const bearer of invalid)
      expect(
        (
          await request(app.getHttpServer())
            .get("/api/mail-workspace/settings")
            .set("Authorization", `Bearer ${bearer}`)
        ).status,
      ).toBe(401);
    users.get("admin-fixture")!.sessionVersion = 1;
    expect(
      (
        await request(app.getHttpServer())
          .get("/api/mail-workspace/settings")
          .set("Authorization", `Bearer ${valid}`)
      ).status,
    ).toBe(401);
    users.get("admin-fixture")!.sessionVersion = 0;
    users.get("admin-fixture")!.status = "DISABLED";
    expect(
      (
        await request(app.getHttpServer())
          .get("/api/mail-workspace/settings")
          .set("Authorization", `Bearer ${valid}`)
      ).status,
    ).toBe(401);
  });
  it("normalizes valid input, rejects unknown fields, unsafe links and recipient overflow", async () => {
    const bearer = token();
    expect(
      (
        await request(app.getHttpServer())
          .post("/api/mail-workspace")
          .set("Authorization", `Bearer ${bearer}`)
          .send({
            ...draft,
            recipients: [" PERSON@EXAMPLE.TEST ", "person@example.test"],
          })
      ).status,
    ).toBe(201);
    expect(service.create).toHaveBeenCalledWith(
      "admin-fixture",
      expect.objectContaining({ recipients: ["person@example.test"] }),
    );
    for (const body of [
      { ...draft, sender: "attacker@example.test" },
      { ...draft, ctaLabel: "فتح", ctaUrl: "javascript:alert(1)" },
      {
        ...draft,
        ctaLabel: "فتح",
        ctaUrl: "https://user:password@example.test",
      },
      {
        ...draft,
        recipients: Array.from({ length: 101 }, (_, i) => `p${i}@example.test`),
      },
    ])
      expect(
        (
          await request(app.getHttpServer())
            .post("/api/mail-workspace")
            .set("Authorization", `Bearer ${bearer}`)
            .send(body)
        ).status,
      ).toBe(400);
    expect(service.create).toHaveBeenCalledTimes(1);
  });
  it("accepts the full documented body and recipient limits rather than rejecting a valid draft at 100KB", async () => {
    const bearer = token();
    const body = {
      ...draft,
      body: "界".repeat(30_000),
      recipients: Array.from(
        { length: 100 },
        (_, i) =>
          `p${i}${"a".repeat(50)}@${"b".repeat(60)}.${"c".repeat(60)}.test`,
      ),
    };
    expect(Buffer.byteLength(JSON.stringify(body))).toBeGreaterThan(100 * 1024);
    expect(
      (
        await request(app.getHttpServer())
          .post("/api/mail-workspace")
          .set("Authorization", `Bearer ${bearer}`)
          .send(body)
      ).status,
    ).toBe(201);
  });
  it("enforces the real five-per-minute test-send throttle", async () => {
    const bearer = token();
    for (let i = 0; i < 5; i++)
      expect(
        (
          await request(app.getHttpServer())
            .post("/api/mail-workspace/test")
            .set("Authorization", `Bearer ${bearer}`)
            .send({ draft, email: "test@example.test" })
        ).status,
      ).toBe(201);
    expect(
      (
        await request(app.getHttpServer())
          .post("/api/mail-workspace/test")
          .set("Authorization", `Bearer ${bearer}`)
          .send({ draft, email: "test@example.test" })
      ).status,
    ).toBe(429);
    expect(service.test).toHaveBeenCalledTimes(5);
  });
  it("never forwards prototype keys or inherited administrator flags from raw JSON", async () => {
    const response = await request(app.getHttpServer())
      .post("/api/mail-workspace")
      .set("Authorization", `Bearer ${token()}`)
      .set("Content-Type", "application/json")
      .send('{"__proto__":{"admin":true}}');
    if (response.status === 400) {
      expect(service.create).not.toHaveBeenCalled();
      return;
    }
    expect(response.status).toBe(201);
    const accepted = (
      service.create!.mock.calls as unknown as unknown[][]
    )[0]![1] as Record<string, unknown>;
    expect(Object.getPrototypeOf(accepted)).toBe(Object.prototype);
    expect(Object.hasOwn(accepted, "__proto__")).toBe(false);
    expect("admin" in accepted).toBe(false);
    expect(({} as Record<string, unknown>).admin).toBeUndefined();
  });
  it("rejects missing or invalid revisions and invalid ids before editing or queueing", async () => {
    const bearer = token();
    for (const body of [
      {},
      { revision: -1 },
      { revision: 1.5 },
      { revision: "0" },
    ]) {
      expect(
        (
          await request(app.getHttpServer())
            .post(`/api/mail-workspace/${id}/send`)
            .set("Authorization", `Bearer ${bearer}`)
            .send(body)
        ).status,
      ).toBe(400);
    }
    expect(
      (
        await request(app.getHttpServer())
          .patch(`/api/mail-workspace/${id}`)
          .set("Authorization", `Bearer ${bearer}`)
          .send({ draft })
      ).status,
    ).toBe(400);
    expect(
      (
        await request(app.getHttpServer())
          .get("/api/mail-workspace/not-a-uuid")
          .set("Authorization", `Bearer ${bearer}`)
      ).status,
    ).toBe(400);
    expect(service.queue).not.toHaveBeenCalled();
    expect(
      (
        await request(app.getHttpServer())
          .delete(`/api/mail-workspace/${id}`)
          .set("Authorization", `Bearer ${bearer}`)
      ).status,
    ).toBe(400);
    expect(
      (
        await request(app.getHttpServer())
          .delete(`/api/mail-workspace/${id}?revision=-1`)
          .set("Authorization", `Bearer ${bearer}`)
      ).status,
    ).toBe(400);
    expect(service.remove).not.toHaveBeenCalled();
    expect(service.update).not.toHaveBeenCalled();
    expect(service.get).not.toHaveBeenCalled();
  });
  it("retains a bounded body limit for the mail endpoint and the smaller limit elsewhere", async () => {
    const bearer = token();
    expect(
      (
        await request(app.getHttpServer())
          .post("/api/mail-workspace")
          .set("Authorization", `Bearer ${bearer}`)
          .send({ body: "x".repeat(270_000) })
      ).status,
    ).toBe(413);
    expect(
      (
        await request(app.getHttpServer())
          .post("/api/ordinary-endpoint")
          .send({ body: "x".repeat(110_000) })
      ).status,
    ).toBe(413);
  });
  it("uses no-store for sensitive data and grants no cross-origin access to untrusted sites", async () => {
    const response = await request(app.getHttpServer())
      .get("/api/mail-workspace/settings")
      .set("Authorization", `Bearer ${token()}`)
      .set("Origin", "https://attacker.test");
    expect(response.status).toBe(200);
    expect(response.headers["cache-control"]).toContain("no-store");
    expect(response.headers["access-control-allow-origin"]).toBeUndefined();
  });
});
