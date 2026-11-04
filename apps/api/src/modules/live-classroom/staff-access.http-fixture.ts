import { APP_GUARD, APP_PIPE } from "@nestjs/core";
import { ConfigService } from "@nestjs/config";
import { JwtModule, JwtService } from "@nestjs/jwt";
import { PassportModule } from "@nestjs/passport";
import { Test } from "@nestjs/testing";
import { ThrottlerGuard, ThrottlerModule } from "@nestjs/throttler";
import { ZodValidationPipe } from "nestjs-zod";
import { JwtAuthGuard } from "../../common/guards/jwt-auth.guard";
import { RolesGuard } from "../../common/guards/roles.guard";
import { PrismaService } from "../../database/prisma/prisma.service";
import { JwtStrategy } from "../auth/strategies/jwt.strategy";
import { LiveClassroomController } from "./live-classroom.controller";
import { LiveClassroomService } from "./live-classroom.service";
import { LiveMeetingController, LiveMeetingGuestController } from "./live-meeting.controller";
import { LiveMeetingService } from "./live-meeting.service";
import { LiveRoomActivityService } from "./live-room-activity.service";

/** Real HTTP controllers, JWT strategy, guards and services; only storage/SFU are fixtures. */
export async function staffHttpApp(
  service: LiveClassroomService | LiveMeetingService,
  prisma: unknown,
  users: Map<string, { id: string; role: string; fullName: string; status: string }>,
) {
  const secret = "staff-authorization-local-test-secret";
  const module = await Test.createTestingModule({
    imports: [PassportModule, JwtModule.register({ secret }),
      ThrottlerModule.forRoot([{ name: "default", ttl: 60_000, limit: 1000 }])],
    controllers: service instanceof LiveClassroomService
      ? [LiveClassroomController] : [LiveMeetingController, LiveMeetingGuestController],
    providers: [JwtStrategy,
      { provide: ConfigService, useValue: new ConfigService({ JWT_ACCESS_SECRET: secret }) },
      { provide: PrismaService, useValue: {
        ...prisma as object,
        user: { findFirst: async ({ where }: { where: { id: string } }) => {
          const user = users.get(where.id);
          return user ? { ...user, email: "fixture@example.test", sessionVersion: 0 } : null;
        } },
      } },
      { provide: service instanceof LiveClassroomService ? LiveClassroomService : LiveMeetingService, useValue: service },
      { provide: LiveRoomActivityService, useValue: {} },
      { provide: APP_PIPE, useClass: ZodValidationPipe },
      { provide: APP_GUARD, useClass: ThrottlerGuard },
      { provide: APP_GUARD, useClass: JwtAuthGuard },
      { provide: APP_GUARD, useClass: RolesGuard },
    ],
  }).compile();
  const app = module.createNestApplication();
  await app.init();
  return { app, bearer: (id: string) => `Bearer ${module.get(JwtService).sign({ sub: id, sessionVersion: 0 })}` };
}
