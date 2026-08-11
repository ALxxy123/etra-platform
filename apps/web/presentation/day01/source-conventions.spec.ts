import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

const read = (path: string) =>
  readFileSync(resolve(process.cwd(), path), "utf8");

const earlyChapters = [
  "apps/web/presentation/day01/slides/Chapter01.tsx",
  "apps/web/presentation/day01/slides/Chapter02.tsx",
  "apps/web/presentation/day01/slides/Chapter03.tsx",
].map(read);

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
      expect(source).toContain(`<SlideIllustration slide={${slide}}`);
    }
    expect(source).not.toContain('tone="dark"');
    expect(source).not.toContain("inverted");
  });
});
