import { type INestApplication } from "@nestjs/common";
import { APP_GUARD } from "@nestjs/core";
import { ConfigService } from "@nestjs/config";
import { JwtModule, JwtService } from "@nestjs/jwt";
import { PassportModule } from "@nestjs/passport";
import { Test } from "@nestjs/testing";
import { ThrottlerGuard, ThrottlerModule } from "@nestjs/throttler";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { JwtAuthGuard } from "../../common/guards/jwt-auth.guard";
import { RolesGuard } from "../../common/guards/roles.guard";
import { PrismaService } from "../../database/prisma/prisma.service";
import { JwtStrategy } from "../auth/strategies/jwt.strategy";
import { LiveClassroomController } from "./live-classroom.controller";
import { LiveClassroomService } from "./live-classroom.service";
import { LiveRoomActivityService } from "./live-room-activity.service";

describe("Classroom HTTP authentication and role boundaries", () => {
  let app: INestApplication;
  let jwt: JwtService;
  const id = "11111111-1111-4111-8111-111111111111";
  const service = {
    token: vi.fn(async () => ({ token: "fixture" })),
    start: vi.fn(),
    end: vi.fn(),
    block: vi.fn(),
    status: vi.fn(),
    availability: vi.fn(),
  };
  const prisma = {
    user: {
      findFirst: vi.fn(async ({ where }) => ({
        id: where.id,
        email: "fixture@example.test",
        role: where.id,
        status: where.id === "SUSPENDED" ? "SUSPENDED" : "ACTIVE",
        sessionVersion: 0,
      })),
    },
  };
  beforeAll(async () => {
    const module = await Test.createTestingModule({
      imports: [
        PassportModule,
        JwtModule.register({ secret: "etra-classroom-local-test-secret" }),
        ThrottlerModule.forRoot([{ name: "default", ttl: 60_000, limit: 120 }]),
      ],
      controllers: [LiveClassroomController],
      providers: [
        JwtStrategy,
        {
          provide: ConfigService,
          useValue: new ConfigService({
            JWT_ACCESS_SECRET: "etra-classroom-local-test-secret",
          }),
        },
        { provide: PrismaService, useValue: prisma },
        { provide: LiveClassroomService, useValue: service },
        { provide: LiveRoomActivityService, useValue: {} },
        { provide: APP_GUARD, useClass: ThrottlerGuard },
        { provide: APP_GUARD, useClass: JwtAuthGuard },
        { provide: APP_GUARD, useClass: RolesGuard },
      ],
    }).compile();
    app = module.createNestApplication();
    app.setGlobalPrefix("api");
    await app.init();
    jwt = app.get(JwtService);
  });
  afterAll(async () => {
    await app?.close();
  });
  const bearer = (role: string) =>
    `Bearer ${jwt.sign({ sub: role, sessionVersion: 0 })}`;

  it("rejects unauthenticated and suspended users before reaching the token service", async () => {
    await request(app.getHttpServer())
      .post(`/api/live-classroom/${id}/token`)
      .expect(401);
    await request(app.getHttpServer())
      .post(`/api/live-classroom/${id}/token`)
      .set("Authorization", bearer("SUSPENDED"))
      .expect(401);
    expect(service.token).not.toHaveBeenCalled();
  });
  it("rejects finance roles and student management actions", async () => {
    await request(app.getHttpServer())
      .post(`/api/live-classroom/${id}/start`)
      .set("Authorization", bearer("STUDENT"))
      .expect(403);
    await request(app.getHttpServer())
      .post(`/api/live-classroom/${id}/token`)
      .set("Authorization", bearer("FINANCE"))
      .expect(403);
    expect(service.start).not.toHaveBeenCalled();
  });
  it("validates session UUIDs and never caches token responses", async () => {
    await request(app.getHttpServer())
      .get("/api/live-classroom/not-a-uuid")
      .set("Authorization", bearer("STUDENT"))
      .expect(400);
    const result = await request(app.getHttpServer())
      .post(`/api/live-classroom/${id}/token`)
      .set("Authorization", bearer("STUDENT"))
      .send({ roomName: "attacker-room", identity: "attacker", role: "ADMIN" })
      .expect(201);
    expect(result.headers["cache-control"]).toBe("no-store");
    expect(service.token).toHaveBeenLastCalledWith(
      expect.objectContaining({ id: "STUDENT", role: "STUDENT" }),
      id,
    );
  });
  it("throttles repeated token requests at the HTTP boundary", async () => {
    const results = [];
    for (let i = 0; i < 13; i++)
      results.push(
        await request(app.getHttpServer())
          .post(`/api/live-classroom/${id}/token`)
          .set("Authorization", bearer("STUDENT")),
      );
    expect(results.at(-1)?.status).toBe(429);
  });
});
