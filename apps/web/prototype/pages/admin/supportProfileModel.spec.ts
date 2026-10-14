import { describe, expect, it } from "vitest";
import {
  profileLink,
  safeSupportFileUrl,
  supportDate,
} from "./supportProfileModel";

describe("support person details", () => {
  it("links to the correct admin profile for each role", () => {
    expect(profileLink("u", "STUDENT")).toBe("/admin/users/students/u");
    expect(profileLink("u", "MENTOR")).toBe("/admin/users/mentors/u");
    expect(profileLink("u", "AMBASSADOR")).toBe("/admin/users/ambassadors/u");
    expect(profileLink("u", "FINANCE")).toBeNull();
  });
  it("formats real dates safely and avoids invalid dates in the UI", () => {
    expect(supportDate(null)).toBe("—");
    expect(supportDate("bad")).toBe("—");
    expect(supportDate("2026-10-14T12:00:00Z")).not.toBe("—");
  });
  it("rejects executable file links from submissions", () => {
    expect(safeSupportFileUrl("javascript:alert(1)")).toBeNull();
    expect(safeSupportFileUrl("//example.com/file")).toBeNull();
    expect(safeSupportFileUrl("https://example.com/file.pdf")).toBe(
      "https://example.com/file.pdf",
    );
  });
});
