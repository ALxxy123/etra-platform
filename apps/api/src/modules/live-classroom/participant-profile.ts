import { Logger } from "@nestjs/common";

const MAX_AVATAR_URL = 512;
const logger = new Logger("LiveParticipantProfile");

/**
 * The account photo as the room may show it, or null.
 *
 * It travels in a server-signed token attribute and every participant's
 * browser loads it, so only two shapes pass: an https URL, or a path on our
 * own origin (`/uploads/…`). Anything else — `javascript:`, `data:`, a
 * protocol-relative `//host`, an oversized value — is dropped rather than
 * forwarded to everyone in the room.
 */
export function safeAvatarUrl(raw: string | null | undefined): string | null {
  const value = raw?.trim();
  if (!value || value.length > MAX_AVATAR_URL) return null;
  if (value.startsWith("/") && !value.startsWith("//") && !/[\s\\]/.test(value)) return value;
  try {
    const url = new URL(value);
    return url.protocol === "https:" && !url.username && !url.password ? url.toString() : null;
  } catch {
    return null;
  }
}

export type ProfileLookup = (userId: string) => Promise<{ fullName: string; avatarUrl: string | null } | null>;

/** The one query every room uses — live account, current name and photo only. */
export const PROFILE_SELECT = { fullName: true, avatarUrl: true } as const;

/**
 * Name and photo as they are on the platform *now*. The session token carries
 * the name from login time; someone who renamed themselves or changed their
 * photo since must not appear in the room with the old one.
 *
 * Cosmetic by design: a failed lookup never blocks entering a room, it only
 * falls back to the session name and the initial.
 */
export async function currentProfile(lookup: ProfileLookup, userId: string, fallbackName: string) {
  try {
    const row = await lookup(userId);
    return {
      name: row?.fullName?.trim() || fallbackName,
      avatarUrl: safeAvatarUrl(row?.avatarUrl),
    };
  } catch (error) {
    logger.warn(`profile lookup failed: ${(error as Error).message}`);
    return { name: fallbackName, avatarUrl: null };
  }
}

/** Token attributes: the avatar key is present only when there is a photo. */
export function profileAttributes(profile: { avatarUrl: string | null }): Record<string, string> {
  return profile.avatarUrl ? { avatar: profile.avatarUrl } : {};
}
