import { createHash, createHmac, timingSafeEqual } from "node:crypto";

/**
 * The meeting's permanent share link (Google Meet style).
 *
 * Ordinary invite links are random secrets shown once: the database keeps only
 * their SHA-256, so a leaked database never yields a working link. The share
 * link keeps that property while staying copyable at any time: its secret is
 * *derived* — HMAC(server key, meetingId:inviteId) — instead of stored. The
 * row still holds only the hash, the server can recompute the link on demand,
 * and resetting it (a new invite id) kills the old one.
 *
 * The output has the exact shape of a random invite secret (32 bytes,
 * base64url, 43 chars), so redemption, guest entry, revocation and audit reuse
 * the existing, tested invite path unchanged.
 */
const PURPOSE = "etra/live-meeting/share-link/v1";

export const SHARE_LINK_LABEL = "رابط الاجتماع";

function derivedKey(serverKey: string) {
  // Key separation: never use the raw LiveKit/API secret as this HMAC's key.
  return createHmac("sha256", serverKey).update(PURPOSE).digest();
}

export function shareToken(serverKey: string, meetingId: string, inviteId: string) {
  return createHmac("sha256", derivedKey(serverKey)).update(`${meetingId}:${inviteId}`).digest("base64url");
}

const sha256 = (value: string) => createHash("sha256").update(value).digest("hex");

/** Whether a stored invite row is this meeting's share link (constant-time). */
export function isShareInvite(serverKey: string, meetingId: string, invite: { id: string; tokenHash: string }) {
  const expected = Buffer.from(sha256(shareToken(serverKey, meetingId, invite.id)));
  const stored = Buffer.from(invite.tokenHash);
  return expected.length === stored.length && timingSafeEqual(expected, stored);
}
