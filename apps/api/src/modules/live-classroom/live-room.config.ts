import { ConfigService } from "@nestjs/config";

export const CLASSROOM_ROOM_PREFIX = "etra-classroom-v1-";
export const MEETING_ROOM_PREFIX = "etra-meeting-v1-";
export const LIVE_ROOM_PREFIXES = [CLASSROOM_ROOM_PREFIX, MEETING_ROOM_PREFIX];
export const ROOM_EVENT_TOPIC = "etra.room";

export type RoomKind = "CLASSROOM" | "MEETING";
/** Server-assigned, visible to every participant through LiveKit attributes. */
export type RoomRole =
  | "host"
  | "cohost"
  | "moderator"
  | "student"
  | "participant"
  | "guest";

function intFrom(
  config: ConfigService,
  key: string,
  fallback: number,
  min: number,
  max: number,
) {
  const raw = Number(config.get<string>(key));
  if (!Number.isFinite(raw)) return fallback;
  return Math.min(max, Math.max(min, Math.floor(raw)));
}

/**
 * Conservative defaults for the unmeasured 2 vCPU / 4 GB SFU. They are limits,
 * not capacity claims; raise them only after a load test on the real VPS.
 */
export function liveLimits(config: ConfigService) {
  return {
    classroomParticipants: intFrom(config, "LIVE_CLASSROOM_MAX_PARTICIPANTS", 20, 2, 200),
    meetingParticipants: intFrom(config, "LIVE_MEETING_MAX_PARTICIPANTS", 12, 2, 50),
    concurrentRooms: intFrom(config, "LIVE_MAX_CONCURRENT_ROOMS", 4, 1, 50),
    retentionDays: intFrom(config, "LIVE_ROOM_RETENTION_DAYS", 30, 1, 365),
  };
}

export function guestsEnabled(config: ConfigService) {
  return config.get<string>("LIVE_MEETING_GUESTS_ENABLED") === "true";
}

/** Identity namespaces cannot collide: users are `etra-<uuid>`, guests `guest-<uuid>`. */
export const userIdentity = (userId: string) => `etra-${userId}`;
export const guestIdentity = (participantId: string) => `guest-${participantId}`;
