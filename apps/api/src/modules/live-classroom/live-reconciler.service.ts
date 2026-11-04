import {
  Injectable,
  Logger,
  OnApplicationBootstrap,
  ServiceUnavailableException,
} from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { Interval } from "@nestjs/schedule";
import { PrismaService } from "../../database/prisma/prisma.service";
import { LivekitService } from "./livekit.service";
import { LiveHealthService } from "./live-health.service";
import { LiveRoomActivityService } from "./live-room-activity.service";
import { CLASSROOM_RECONCILE_MS, LiveClassroomService } from "./live-classroom.service";
import { LiveMeetingService } from "./live-meeting.service";
import { CLASSROOM_ROOM_PREFIX, MEETING_ROOM_PREFIX, liveLimits } from "./live-room.config";

const HOURLY = 3_600_000;
const ORPHAN_GRACE_S = 30;

/**
 * One bounded loop for all live rooms: re-verify access, mirror SFU presence,
 * retire replayed rooms, and keep the health signal that admissions depend on.
 * Each pass is skipped while the previous one is still running (no pile-up).
 */
@Injectable()
export class LiveReconcilerService implements OnApplicationBootstrap {
  private readonly logger = new Logger(LiveReconcilerService.name);
  private running = false;
  private lastHousekeeping = 0;

  constructor(
    private readonly prisma: PrismaService,
    private readonly livekit: LivekitService,
    private readonly health: LiveHealthService,
    private readonly activity: LiveRoomActivityService,
    private readonly classrooms: LiveClassroomService,
    private readonly meetings: LiveMeetingService,
    private readonly config: ConfigService,
  ) {}

  onApplicationBootstrap() {
    // Do not make the first instructor wait for the first interval after a deploy.
    void this.tick();
  }

  @Interval(CLASSROOM_RECONCILE_MS)
  async tick() {
    if (!this.classrooms.enabled() || this.running) return;
    this.running = true;
    try {
      this.health.beginTick();
      const startedAt = Date.now();
      const rooms = await this.livekit.rooms();
      const latency = Date.now() - startedAt;
      await this.classrooms.reconcileRooms();
      await this.meetings.reconcileRooms();
      await this.purgeOrphans(rooms);
      if (Date.now() - this.lastHousekeeping > HOURLY) {
        this.lastHousekeeping = Date.now();
        await this.activity.purge(liveLimits(this.config).retentionDays);
        await this.meetings.expireStale();
      }
      this.health.success(latency, rooms.length);
    } catch (error) {
      this.health.failure(error instanceof ServiceUnavailableException ? "sfu_unreachable" : "unknown");
      // SDK errors can carry request data. Never log their payload or tokens.
      this.logger.error("Live room reconciliation failed; new admissions fail closed after 15 seconds.");
    } finally {
      this.running = false;
    }
  }

  /** Replayed self-hosted tokens may recreate retired rooms; delete only our namespaces. */
  private async purgeOrphans(rooms: Awaited<ReturnType<LivekitService["rooms"]>>) {
    for (const room of rooms) {
      let current: { running: boolean; currentName: string | null } | null = null;
      if (room.name.startsWith(CLASSROOM_ROOM_PREFIX)) {
        const row = await this.prisma.liveClassroom.findFirst({
          where: { OR: [{ roomName: room.name }, { retiredRoomNames: { has: room.name } }] },
        });
        current = row ? { running: row.state === "RUNNING", currentName: row.roomName } : null;
      } else if (room.name.startsWith(MEETING_ROOM_PREFIX)) {
        const row = await this.prisma.liveMeeting.findFirst({
          where: { OR: [{ roomName: room.name }, { retiredRoomNames: { has: room.name } }] },
        });
        current = row ? { running: row.status === "RUNNING", currentName: row.roomName } : null;
      } else continue;
      if (current?.running && current.currentName === room.name) continue;
      // A start/rotation transaction may not have committed yet. Newly created rooms
      // get a grace period; nobody can obtain a token for them before commit.
      if (current || Date.now() / 1000 - Number(room.creationTime) > ORPHAN_GRACE_S)
        await this.livekit.close(room.name);
    }
  }
}
