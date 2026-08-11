import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { getDay01Illustration } from "./illustrations";

const read = (path: string) =>
  readFileSync(resolve(process.cwd(), path), "utf8");

const earlyChapters = [
  "apps/web/presentation/day01/slides/Chapter01.tsx",
  "apps/web/presentation/day01/slides/Chapter02.tsx",
  "apps/web/presentation/day01/slides/Chapter03.tsx",
].map(read);
const [chapter01, chapter02, chapter03] = earlyChapters;
const allChapters = Array.from({ length: 7 }, (_, index) =>
  read(`apps/web/presentation/day01/slides/Chapter0${index + 1}.tsx`),
);
const chapter05 = allChapters[4]!;

describe("Day 01 presentation source conventions", () => {
  it("renders one light slide style while chapters migrate", () => {
    const frame = read("apps/web/components/presentation/SlideFrame.tsx");
    const logo = read("apps/web/components/presentation/EtraLogo.tsx");

    expect(frame).toContain("className={`etra-slide etra-slide--light");
    expect(frame).not.toContain("etra-slide--${tone}");
    expect(logo).not.toContain("tone?: 'light' | 'dark'");
  });

  it("provides a shared illustration component backed by the manifest", () => {
    const illustration = read(
      "apps/web/components/presentation/SlideIllustration.tsx",
    );

    expect(illustration).toContain("getDay01Illustration(slide)");
    expect(illustration).toContain("etra-illustration--${motion}");
    expect(illustration).toContain("etra-illustration--${placement}");
  });

  it("uses one unique manifest illustration in each of slides 1 through 14", () => {
    const source = earlyChapters.join("\n");

    for (let slide = 1; slide <= 14; slide += 1) {
      const occurrences =
        source.match(
          new RegExp(`<SlideIllustration\\s+slide=\\{${slide}\\}`, "g"),
        ) ?? [];
      expect(occurrences, `slide ${slide}`).toHaveLength(1);
    }
    expect(source).not.toContain('tone="dark"');
    expect(source).not.toContain("inverted");
    expect(source).not.toContain("StorysetCredit");
    expect(source).not.toContain("storyset.com");
  });

  it("keeps early focus and process compositions free of brittle legacy positioning", () => {
    expect(getDay01Illustration(2).placement).toBe("spot");
    expect(chapter02).not.toContain("value-step");
    expect(chapter02).not.toContain('top: "560px"');
    expect(chapter03).toContain("mvp-comparison__visual");
    expect(chapter03).toContain("decision-focus");
  });

  it("uses one illustration per slide across the complete deck", () => {
    const source = allChapters.join("\n");

    for (let slide = 1; slide <= 28; slide += 1) {
      expect(source).toContain(`<SlideIllustration slide={${slide}}`);
    }
    expect(source.match(/<SlideIllustration slide=\{/g)).toHaveLength(28);
    expect(source).not.toMatch(/tone="dark"|inverted|StorysetCredit|storyset\.com/);
  });

  it("removes all legacy dark and attribution compatibility APIs", () => {
    const frame = read("apps/web/components/presentation/SlideFrame.tsx");
    const primitives = read(
      "apps/web/components/presentation/SlidePrimitives.tsx",
    );

    expect(frame).not.toContain("tone?: 'light' | 'dark'");
    expect(primitives).not.toContain("inverted");
    expect(primitives).not.toContain("StorysetCredit");
    expect(primitives).not.toContain("storyset.com");
  });

  it("keeps booking relationship cardinalities in their semantic order", () => {
    const userBookings =
      "{ cardinality: '1 — ∞', label: 'مستخدم واحد يرتبط بعدة حجوزات' }";
    const bookingConsultant =
      "{ cardinality: '∞ — 1', label: 'عدة حجوزات ترتبط بمستشار واحد' }";

    expect(chapter05).toContain(userBookings);
    expect(chapter05).toContain(bookingConsultant);
    expect(chapter05.indexOf(userBookings)).toBeLessThan(
      chapter05.indexOf(bookingConsultant),
    );
    expect(chapter05).toContain("aria-label={relationships[index].label}");
    expect(chapter05).toContain("{relationships[index].cardinality}");
  });

  it("measures the stage before first paint without breaking server rendering", () => {
    const presentation = read("apps/web/components/presentation/Presentation.tsx");

    expect(presentation).toContain("useLayoutEffect");
    expect(presentation).toContain("useState(0)");
    expect(presentation).not.toContain("useState(1)");
    expect(presentation).toMatch(
      /useLayoutEffect\(\(\) => \{[\s\S]*?initialScale[\s\S]*?style\.width[\s\S]*?style\.transform/,
    );
    expect(presentation).toMatch(
      /requestAnimationFrame\(\(\) => setScale\(initialScale\)\)/,
    );
  });

  it("uses full-width in-flow compositions on slides 3 and 4", () => {
    expect(getDay01Illustration(3).alt).toBe("شخص يحول فكرة مبهمة إلى تصور واضح");
    expect(chapter01).toContain('className="idea-product__body"');
    expect(chapter01).toContain('className="idea-product__visual"');
    expect(chapter01).not.toContain('className="etra-layout-process idea-product__flow"');
  });

  it("expresses acceptance and readiness checks semantically and conditionally", () => {
    const chapter06 = allChapters[5]!;
    const chapter07 = allChapters[6]!;

    expect(chapter06).toContain('className="acceptance-label"');
    expect(chapter06).toContain("aria-labelledby=");
    expect(chapter07).toContain("إذا تحققت العلامات الست، فالخطة جاهزة لليوم الثاني");
    expect(chapter07).toContain("كل الإجابات نعم؟");
    expect(chapter07).toContain('<ul className="readiness-checks">');
    expect(chapter07).toMatch(/questions\.map\([\s\S]*?<li/);
    expect(chapter07).not.toContain("نعم. الخطة جاهزة لليوم الثاني.");
  });
});
