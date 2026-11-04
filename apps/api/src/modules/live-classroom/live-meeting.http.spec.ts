import { type INestApplication } from "@nestjs/common";
import { APP_GUARD, APP_PIPE } from "@nestjs/core";
import { ZodValidationPipe } from "nestjs-zod";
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
import { LiveMeetingController, LiveMeetingGuestController } from "./live-meeting.controller";
import { LiveMeetingService } from "./live-meeting.service";
import { LiveRoomActivityService } from "./live-room-activity.service";

describe("Meeting HTTP boundaries: guest surface vs authenticated management", () => {
  let app: INestApplication;
  let jwt: JwtService;
  const id = "11111111-1111-4111-8111-111111111111";
  const key = "k".repeat(43);
  const service = {
    status: vi.fn(async () => ({ state: "WAITING" })),
    token: vi.fn(async () => ({ token: "fixture" })),
    guestJoin: vi.fn(async () => ({ meetingId: id, guestKey: key, status: "PENDING" })),
    create: vi.fn(async () => ({ id })),
    end: vi.fn(async () => ({})),
    list: vi.fn(async () => []),
  };
  const prisma = {
    user: {
      findFirst: vi.fn(async ({ where }: { where: { id: string } }) => ({
        id: where.id,
        email: "fixture@example.test",
        role: where.id,
        status: "ACTIVE",
        sessionVersion: 0,
      })),
    },
  };
  beforeAll(async () => {
    const module = await Test.createTestingModule({
      imports: [
        PassportModule,
        JwtModule.register({ secret: "etra-meeting-local-test-secret" }),
        ThrottlerModule.forRoot([{ name: "default", ttl: 60_000, limit: 120 }]),
      ],
      controllers: [LiveMeetingGuestController, LiveMeetingController],
      providers: [
        JwtStrategy,
        { provide: ConfigService, useValue: new ConfigService({ JWT_ACCESS_SECRET: "etra-meeting-local-test-secret" }) },
        { provide: PrismaService, useValue: prisma },
        { provide: LiveMeetingService, useValue: service },
        { provide: LiveRoomActivityService, useValue: {} },
        // Same global validation as AppModule.
        { provide: APP_PIPE, useClass: ZodValidationPipe },
        { provide: APP_GUARD, useClass: ThrottlerGuard },
        { provide: APP_GUARD, useClass: JwtAuthGuard },
        { provide: APP_GUARD, useClass: RolesGuard },
      ],
    }).compile();
    app = module.createNestApplication();
    await app.init();
    jwt = module.get(JwtService);
  });
  afterAll(async () => app?.close());
  const bearer = (role: string) => `Bearer ${jwt.sign({ sub: role, email: "x@example.test", role, sv: 0 })}`;

  it("lets an anonymous guest reach the guest surface (role guard does not block it)", async () => {
    await request(app.getHttpServer())
      .post("/live-meetings/guest/join")
      .send({ invite: "A".repeat(43), displayName: "ضيف" })
      .expect(200);
    expect(service.guestJoin).toHaveBeenCalled();
    await request(app.getHttpServer()).get(`/live-meetings/guest/${id}`).set("x-etra-meeting-guest", key).expect(200);
  });

  it("rejects a guest request without a well-formed key before reaching the service", async () => {
    service.status.mockClear();
    await request(app.getHttpServer()).get(`/live-meetings/guest/${id}`).expect(401);
    await request(app.getHttpServer()).get(`/live-meetings/guest/${id}`).set("x-etra-meeting-guest", "short").expect(401);
    expect(service.status).not.toHaveBeenCalled();
  });

  it("validates guest input (no oversize names, no malformed invites)", async () => {
    await request(app.getHttpServer()).post("/live-meetings/guest/join").send({ invite: "bad", displayName: "x" }).expect(400);
    await request(app.getHttpServer()).post("/live-meetings/guest/join").send({ invite: "A".repeat(43), displayName: "y".repeat(80) }).expect(400);
  });

  it("never exposes management to anonymous callers or a guest key", async () => {
    await request(app.getHttpServer()).post("/live-meetings").send({}).expect(401);
    await request(app.getHttpServer()).post(`/live-meetings/${id}/end`).set("x-etra-meeting-guest", key).expect(401);
    await request(app.getHttpServer()).get(`/live-meetings/${id}`).expect(401);
  });

  it("allows mentors through the creation role guard while keeping listing administrative", async () => {
    await request(app.getHttpServer()).post("/live-meetings").set("Authorization", bearer("MENTOR")).send({ title: "abc", hostId: id }).expect(201);
    await request(app.getHttpServer()).get("/live-meetings").set("Authorization", bearer("STUDENT")).expect(403);
    await request(app.getHttpServer()).get("/live-meetings").set("Authorization", bearer("ADMIN")).expect(200);
  });
});
