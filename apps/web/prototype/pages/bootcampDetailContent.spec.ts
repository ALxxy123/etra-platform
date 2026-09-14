import { describe, expect, it } from "vitest";
import {
  cleanBootcampDescription,
  formatContentDuration,
  formatLevel,
} from "./bootcampDetailContent";

describe("cleanBootcampDescription", () => {
  it("removes literal and encoded legacy HTML comments", () => {
    expect(
      cleanBootcampDescription(
        "<!-- تفاصيل المعسكر -->\nمقدمة\n&lt;!-- قسم قديم --&gt;\nالخاتمة",
      ),
    ).toBe("مقدمة\nالخاتمة");
  });

  it("turns common legacy markup into plain structured text", () => {
    expect(
      cleanBootcampDescription(
        "<h2>ماذا ستتعلم؟</h2><ul><li>التحليل</li><li><strong>التطبيق</strong></li></ul>",
      ),
    ).toBe("ماذا ستتعلم؟:\n- التحليل\n- التطبيق");
  });

  it("removes script bodies and decodes useful text entities", () => {
    expect(
      cleanBootcampDescription(
        '<script>alert("x")</script><p>العمل &amp; التعلّم&nbsp;معاً</p>',
      ),
    ).toBe("العمل & التعلّم معاً");
  });

  it("removes double-encoded comments and never throws for invalid numeric entities", () => {
    expect(
      cleanBootcampDescription(
        "&amp;lt;!-- تعليق قديم --&amp;gt;\nالنص &#99999999;",
      ),
    ).toBe("النص &#99999999;");
  });

  it("returns an empty string for content made only of comments and tags", () => {
    expect(cleanBootcampDescription("&lt;!-- قديم --&gt;<div> </div>")).toBe(
      "",
    );
  });
});

describe("programme decision facts", () => {
  it("maps stored course levels to Arabic labels without inventing unknown values", () => {
    expect(formatLevel("BEGINNER")).toBe("مبتدئ");
    expect(formatLevel("INTERMEDIATE")).toBe("متوسط");
    expect(formatLevel("ADVANCED")).toBe("متقدم");
    expect(formatLevel("CUSTOM")).toBe("CUSTOM");
    expect(formatLevel(" ")).toBeNull();
  });

  it("formats supplied content minutes as hours and remaining minutes", () => {
    expect(formatContentDuration(0)).toBeNull();
    expect(formatContentDuration(Number.POSITIVE_INFINITY)).toBeNull();
    expect(formatContentDuration(45)).toBe("٤٥ دقيقة محتوى");
    expect(formatContentDuration(120)).toBe("ساعتان محتوى");
    expect(formatContentDuration(195)).toBe("٣ ساعات و١٥ دقيقة محتوى");
  });
});
