import { BadRequestException } from "@nestjs/common";
import { createZodDto } from "nestjs-zod";
import { z } from "zod";

/**
 * Strip control and bidi-control characters (keeping tab/newline) that can spoof
 * names or hide text. ASCII-only source on purpose: no invisible literals.
 */
const CONTROL = /(?![\t\n])[\p{Cc}\p{Bidi_Control}]/gu;
export const clean = (value: string) => value.replace(CONTROL, "").trim();

const text = (min: number, max: number) =>
  z
    .string()
    .transform(clean)
    .pipe(z.string().min(min, "النص قصير جداً").max(max, "النص طويل جداً"));

export const chatMessageSchema = z
  .object({
    body: text(1, 500),
    kind: z.enum(["MESSAGE", "QUESTION", "ANNOUNCEMENT"]).default("MESSAGE"),
  })
  .strict();
export class ChatMessageDto extends createZodDto(chatMessageSchema) {}

export const handSchema = z.object({ raised: z.boolean() }).strict();
export class HandDto extends createZodDto(handSchema) {}

export const chatPolicySchema = z.object({ enabled: z.boolean() }).strict();
export class ChatPolicyDto extends createZodDto(chatPolicySchema) {}

export const participantActionSchema = z
  .object({
    identity: z.string().regex(/^(etra|guest)-[0-9a-f-]{36}$/i, "مشارك غير صالح"),
  })
  .strict();
export class ParticipantActionDto extends createZodDto(participantActionSchema) {}

/** Host grants: at least one of speak/share must be given. */
export const grantSchema = z
  .object({
    identity: participantActionSchema.shape.identity,
    speak: z.boolean().optional(),
    share: z.boolean().optional(),
  })
  .strict()
  .refine((value) => value.speak !== undefined || value.share !== undefined, "حدّد الصلاحية المطلوبة");
export class GrantDto extends createZodDto(grantSchema) {}

export const POLL_MAX_OPTIONS = 6;

export const createPollSchema = z
  .object({
    question: text(3, 200),
    options: z
      .array(text(1, 80))
      .min(2, "أضف خيارين على الأقل")
      .max(POLL_MAX_OPTIONS, `الحد الأقصى ${POLL_MAX_OPTIONS} خيارات`)
      .refine((options) => new Set(options.map((o) => o.toLocaleLowerCase("ar"))).size === options.length, "الخيارات مكرّرة"),
  })
  .strict();
export class CreatePollDto extends createZodDto(createPollSchema) {}

export const votePollSchema = z.object({ option: z.number().int().min(0).max(POLL_MAX_OPTIONS - 1) }).strict();
export class VotePollDto extends createZodDto(votePollSchema) {}

/** Path-parameter variant of the identity rule; a malformed value is a 400, not a 500. */
export function parseIdentity(identity: string) {
  const parsed = participantActionSchema.safeParse({ identity });
  if (!parsed.success) throw new BadRequestException("مشارك غير صالح");
  return parsed.data.identity;
}

export const muteSchema = participantActionSchema
  .extend({ trackSid: z.string().regex(/^TR_[A-Za-z0-9]{4,40}$/, "مسار غير صالح") })
  .strict();
export class MuteDto extends createZodDto(muteSchema) {}

// zod 4 numbers already reject NaN/Infinity.
const metric = (max: number) => z.number().min(0).max(max).optional();
/** Client-reported quality sample. Bounded and never treated as server truth. */
export const telemetrySchema = z
  .object({
    quality: z.enum(["excellent", "good", "poor", "lost", "unknown"]),
    packetLossPct: metric(100),
    jitterMs: metric(10_000),
    rttMs: metric(60_000),
    reconnects: z.number().int().min(0).max(1000),
  })
  .strict();
export class TelemetryDto extends createZodDto(telemetrySchema) {}

/**
 * A browser's own account of its connection to the media server: when it lost
 * it, why the SDK says it ended, whether the device believed it was online, and
 * how long until it was back. Client-reported — never treated as server truth.
 */
export const connectionEventSchema = z
  .object({
    event: z.enum(["reconnecting", "reconnected", "disconnected", "rejoined"]),
    /** livekit-client DisconnectReason name, e.g. "SIGNAL_CLOSE". */
    reason: z.string().regex(/^[A-Z_]{1,40}$/, "سبب غير صالح").optional(),
    downMs: z.number().int().min(0).max(6 * 3_600_000).optional(),
    online: z.boolean().optional(),
  })
  .strict();
export class ConnectionEventDto extends createZodDto(connectionEventSchema) {}

const optionalDate = z.coerce.date().optional();

export const createMeetingSchema = z
  .object({
    title: text(3, 120),
    description: text(0, 1000).optional(),
    /** Omitted = the creator hosts the meeting themselves. */
    hostId: z.uuid().optional(),
    /** Omitted = instant meeting starting now. */
    startsAt: optionalDate,
    endsAt: optionalDate,
    inviteeIds: z.array(z.uuid()).max(100).default([]),
    /** Omitted = allowed when guests are enabled platform-wide (lobby still applies). */
    allowGuests: z.boolean().optional(),
    lobbyEnabled: z.boolean().default(true),
    participantsCanShare: z.boolean().default(false),
  })
  .strict();
export class CreateMeetingDto extends createZodDto(createMeetingSchema) {}

export const inviteUsersSchema = z
  .object({
    userIds: z.array(z.uuid()).min(1).max(100),
    role: z.enum(["PARTICIPANT", "COHOST"]).default("PARTICIPANT"),
  })
  .strict();
export class InviteUsersDto extends createZodDto(inviteUsersSchema) {}

export const createInviteLinkSchema = z
  .object({
    label: text(0, 80).optional(),
    expiresInHours: z.number().int().min(1).max(168).default(24),
    maxUses: z.number().int().min(1).max(200).optional(),
    allowGuests: z.boolean().default(false),
  })
  .strict();
export class CreateInviteLinkDto extends createZodDto(createInviteLinkSchema) {}

export const meetingAccessSchema = z
  .object({
    allowGuests: z.boolean().optional(),
    lobbyEnabled: z.boolean().optional(),
  })
  .strict();
export class MeetingAccessDto extends createZodDto(meetingAccessSchema) {}

/** Invite secrets are 32 random bytes in base64url (43 chars). */
export const inviteSecret = z.string().regex(/^[A-Za-z0-9_-]{43}$/, "رابط الدعوة غير صالح");

export const redeemInviteSchema = z.object({ invite: inviteSecret }).strict();
export class RedeemInviteDto extends createZodDto(redeemInviteSchema) {}

export const guestJoinSchema = z
  .object({ invite: inviteSecret, displayName: text(2, 40) })
  .strict();
export class GuestJoinDto extends createZodDto(guestJoinSchema) {}

export const decisionSchema = z
  .object({ decision: z.enum(["ADMIT", "REJECT"]) })
  .strict();
export class DecisionDto extends createZodDto(decisionSchema) {}
