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
const [, chapter02, chapter03] = earlyChapters;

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
});
