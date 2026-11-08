import { describe, expect, it, vi } from "vitest";
import { currentProfile, profileAttributes, safeAvatarUrl } from "./participant-profile";

describe("safeAvatarUrl", () => {
  it("keeps https photos and same-origin paths", () => {
    expect(safeAvatarUrl("https://lh3.googleusercontent.com/a/abc=s96-c")).toBe("https://lh3.googleusercontent.com/a/abc=s96-c");
    expect(safeAvatarUrl("/uploads/avatars/u1.webp")).toBe("/uploads/avatars/u1.webp");
  });

  it("drops anything a browser could misuse or that is not a photo link", () => {
    for (const bad of [
      "javascript:alert(1)",
      "data:image/svg+xml;base64,AAAA",
      "http://insecure.example/a.png",
      "//evil.example/a.png",
      "/\\evil.example",
      "https://user:pass@example.com/a.png",
      `https://example.com/${"a".repeat(600)}`,
      "   ",
      null,
      undefined,
    ]) {
      expect(safeAvatarUrl(bad as string | null | undefined)).toBeNull();
    }
  });
});

describe("currentProfile", () => {
  it("uses the platform name and photo as they are now", async () => {
    const db = vi.fn(async () => ({ fullName: "ريم العتيبي", avatarUrl: "/uploads/r.webp" }));
    await expect(currentProfile(db, "u1", "اسم قديم")).resolves.toEqual({ name: "ريم العتيبي", avatarUrl: "/uploads/r.webp" });
  });

  it("never blocks entry: a failed lookup falls back to the session name", async () => {
    const db = vi.fn(async () => { throw new Error("db down"); });
    await expect(currentProfile(db, "u1", "خالد")).resolves.toEqual({ name: "خالد", avatarUrl: null });
  });

  it("adds the avatar attribute only when there is a photo", () => {
    expect(profileAttributes({ avatarUrl: null })).toEqual({});
    expect(profileAttributes({ avatarUrl: "/uploads/x.webp" })).toEqual({ avatar: "/uploads/x.webp" });
  });
});
