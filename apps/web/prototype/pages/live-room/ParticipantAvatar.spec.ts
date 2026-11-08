import { describe, expect, it } from "vitest";
import { avatarOf, hueFor, initialOf } from "./ParticipantAvatar";

describe("room participant photos", () => {
  it("shows only the server-signed photo, and only safe shapes of it", () => {
    expect(avatarOf({ attributes: { avatar: "https://lh3.googleusercontent.com/a/x=s96-c" } })).toBe("https://lh3.googleusercontent.com/a/x=s96-c");
    expect(avatarOf({ attributes: { avatar: "/uploads/avatars/u.webp" } })).toBe("/uploads/avatars/u.webp");
    expect(avatarOf({ attributes: { avatar: "javascript:alert(1)" } })).toBeNull();
    expect(avatarOf({ attributes: { avatar: "//evil.example/a.png" } })).toBeNull();
    expect(avatarOf({ attributes: {} })).toBeNull();
    expect(avatarOf(undefined)).toBeNull();
  });

  it("uses one letter from the first real word, skipping titles", () => {
    expect(initialOf("أ. خالد المضيف")).toBe("خ");
    expect(initialOf("ريم العتيبي")).toBe("ر");
    expect(initialOf("sara")).toBe("S");
    expect(initialOf("  ")).toBe("؟");
  });

  it("gives the same person the same colour every time", () => {
    expect(hueFor("etra-user-1")).toBe(hueFor("etra-user-1"));
    expect(typeof hueFor("guest-9")).toBe("number");
  });
});
