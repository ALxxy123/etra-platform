import { describe, expect, it } from "vitest";
import { mailDraftSchema, readyDraftSchema } from "./mail-workspace.dto";
import { renderCorrespondence } from "./mail-workspace.template";

const draft = {
  subject: "شراكة مع اترا",
  body: "أهلًا بكم\nيسعدنا التواصل معكم.",
  recipients: ["person@example.com"],
};
describe("official correspondence", () => {
  it("permits incomplete drafts but requires a subject, body and recipient to send", () => {
    expect(mailDraftSchema.safeParse({}).success).toBe(true);
    expect(readyDraftSchema.safeParse({}).success).toBe(false);
    expect(readyDraftSchema.safeParse(draft).success).toBe(true);
  });
  it("normalizes and deduplicates addresses and rejects invalid recipients and over-limit lists", () => {
    expect(
      mailDraftSchema.parse({ recipients: ["A@EXAMPLE.COM", "a@example.com"] })
        .recipients,
    ).toEqual(["a@example.com"]);
    expect(mailDraftSchema.safeParse({ recipients: ["broken"] }).success).toBe(
      false,
    );
    expect(
      mailDraftSchema.safeParse({
        recipients: Array.from({ length: 101 }, (_, i) => `a${i}@example.com`),
      }).success,
    ).toBe(false);
  });
  it.each([
    "javascript:alert(1)",
    "http://example.com",
    "https://user:secret@example.com",
    "//evil.test",
  ])("rejects unsafe CTA %s", (ctaUrl) => {
    expect(mailDraftSchema.safeParse({ ctaUrl, ctaLabel: "فتح" }).success).toBe(
      false,
    );
  });
  it("escapes all user text and keeps the official layout with a public logo", () => {
    const message = renderCorrespondence(
      mailDraftSchema.parse({
        ...draft,
        subject: "<img onerror=alert(1)>",
        body: "<script>alert(1)</script>",
        greeting: "سعادة <b>العميل</b>",
        actionText: "<iframe>",
      }),
    );
    expect(message.html).toContain("&lt;script&gt;");
    expect(message.html).not.toContain("<script>");
    expect(message.html).toContain("/email-assets/etra-logo.png");
    expect(message.html).toContain("OFFICIAL CORRESPONDENCE");
    expect(message.html).not.toContain("{{");
    expect(message.text).toContain("<script>alert(1)</script>");
  });
  it("omits CTA and action section when empty, and escapes a valid CTA", () => {
    const html = renderCorrespondence(mailDraftSchema.parse(draft)).html;
    expect(html).not.toContain("الإجراء المطلوب");
    expect(html).not.toContain('class="cta-link"');
    const linked = renderCorrespondence(
      mailDraftSchema.parse({
        ...draft,
        ctaLabel: "التفاصيل",
        ctaUrl: "https://etra.sa/?a=1&b=2",
      }),
    ).html;
    expect(linked).toContain("https://etra.sa/?a=1&amp;b=2");
  });
});
