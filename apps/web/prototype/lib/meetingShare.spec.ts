import { describe, expect, it } from "vitest";
import { invitationText, mailHref, whatsappHref } from "./meetingShare";

describe("meeting invitation", () => {
  const url = "https://etra.sa/meet/join/AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA";

  it("says the meeting is live when it is running", () => {
    const text = invitationText({ title: "متابعة الفريق", url, startAt: new Date().toISOString(), state: "RUNNING" });
    expect(text).toContain("دعوة إلى اجتماع على إترا: متابعة الفريق");
    expect(text).toContain("الاجتماع جارٍ الآن");
    expect(text).toContain(url);
  });

  it("includes the time for a scheduled meeting", () => {
    const text = invitationText({ title: "مقابلة", url, startAt: "2026-11-20T15:00:00.000Z", state: "WAITING" });
    expect(text).toContain("الموعد:");
    expect(text).not.toContain("جارٍ الآن");
  });

  it("encodes the invitation for WhatsApp and email", () => {
    const text = invitationText({ title: "a&b", url, state: "RUNNING" });
    expect(whatsappHref(text)).toBe(`https://wa.me/?text=${encodeURIComponent(text)}`);
    expect(mailHref("دعوة", text)).toMatch(/^mailto:\?subject=.+&body=.+/);
    expect(whatsappHref(text)).not.toContain("&b");
  });
});
