import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import { isShareInvite, shareToken } from "./meeting-share-link";

const KEY = "test-server-key-not-a-real-secret";
const MEETING = "33333333-3333-4333-8333-333333333333";
const INVITE = "55555555-5555-4555-8555-555555555555";
const hash = (v: string) => createHash("sha256").update(v).digest("hex");

describe("meeting share link", () => {
  it("has the shape of an invite secret, so the existing join path accepts it", () => {
    expect(shareToken(KEY, MEETING, INVITE)).toMatch(/^[A-Za-z0-9_-]{43}$/);
  });

  it("is stable for the same link and different for another link, meeting or key", () => {
    const token = shareToken(KEY, MEETING, INVITE);
    expect(shareToken(KEY, MEETING, INVITE)).toBe(token);
    expect(shareToken(KEY, MEETING, "66666666-6666-4666-8666-666666666666")).not.toBe(token);
    expect(shareToken(KEY, "44444444-4444-4444-8444-444444444444", INVITE)).not.toBe(token);
    expect(shareToken("another-key", MEETING, INVITE)).not.toBe(token);
  });

  it("recognises its own row from the stored hash only, never an ordinary invite", () => {
    const token = shareToken(KEY, MEETING, INVITE);
    expect(isShareInvite(KEY, MEETING, { id: INVITE, tokenHash: hash(token) })).toBe(true);
    expect(isShareInvite(KEY, MEETING, { id: INVITE, tokenHash: hash("a-random-invite-secret") })).toBe(false);
    expect(isShareInvite(KEY, "44444444-4444-4444-8444-444444444444", { id: INVITE, tokenHash: hash(token) })).toBe(false);
  });
});
