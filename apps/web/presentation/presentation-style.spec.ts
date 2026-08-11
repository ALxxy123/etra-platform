import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const presentationCssPath = fileURLToPath(
  new URL("../styles/presentation.css", import.meta.url),
);

describe("presentation motion styles", () => {
  const css = readFileSync(presentationCssPath, "utf8");

  it("preserves horizontal centering while revealing the MVP definition", () => {
    expect(css).toMatch(
      /\.mvp-hero__definition\.reveal\s*\{[^}]*animation-name:\s*etra-reveal-centered/,
    );
    expect(css).toMatch(
      /@keyframes etra-reveal-centered\s*\{[\s\S]*?translate\(-50%,\s*24px\)[\s\S]*?translate\(-50%,\s*0\)/,
    );
    expect(css).toMatch(
      /@media print[\s\S]*?\.mvp-hero__definition\.reveal\s*\{[^}]*transform:\s*translateX\(-50%\)\s*!important/,
    );
  });

  it("uses layout-aware zoom for print instead of transform shrink-to-fit", () => {
    expect(css).toMatch(/@page\s*\{[^}]*size:\s*13\.333333in 7\.5in/);
    expect(css).toMatch(
      /@media print[\s\S]*?\.etra-slide\s*\{[^}]*zoom:\s*0\.6666667[^}]*transform:\s*none\s*!important/,
    );
  });

  it("defines the approved white executive design tokens", () => {
    expect(css).toContain("--etra-primary: #5234b7");
    expect(css).toContain("--etra-secondary: #8d5cc2");
    expect(css).toContain("--etra-ink: #18151d");
    expect(css).toContain("--etra-muted: #6f6976");
    expect(css).toContain("--etra-soft: #f5f2fa");
    expect(css).toContain("--etra-line: #e8e3ed");
    expect(css).toContain("font-family: var(--font-presentation)");
  });

  it("keeps every slide white and has no dark slide variant", () => {
    expect(css).toMatch(/\.etra-slide\s*\{[^}]*background:\s*#fff/is);
    expect(css).not.toContain(".etra-slide--dark");
    expect(css).not.toMatch(
      /background:\s*(linear-gradient|radial-gradient)[^;]*#(?:5234b7|6f3cc3)/i,
    );
  });

  it("supports restrained illustration motion and reduced motion", () => {
    expect(css).toContain("@keyframes etra-illustration-float");
    expect(css).toContain("@keyframes etra-illustration-drift");
    expect(css).toContain("@keyframes etra-illustration-pulse");
    expect(css).toContain("@media (prefers-reduced-motion: reduce)");
    expect(css).toMatch(/prefers-reduced-motion:[\s\S]*animation:\s*none/);
  });

  it("styles the frame corner and sizes the fill-image illustration parent", () => {
    expect(css).toMatch(
      /\.etra-slide__corner-mark\s*\{[^}]*position:\s*absolute[^}]*width:\s*180px[^}]*height:\s*8px[^}]*background:\s*var\(--etra-primary\)/s,
    );
    expect(css).toMatch(
      /\.etra-illustration\s*\{[^}]*position:\s*absolute[^}]*width:\s*720px[^}]*height:\s*720px/s,
    );
    expect(css).toMatch(
      /\.etra-illustration img\s*\{[^}]*object-fit:\s*contain/s,
    );
  });

  it("forces final visible states for print", () => {
    expect(css).toMatch(/@media print[\s\S]*animation:\s*none\s*!important/);
    expect(css).toMatch(/@media print[\s\S]*opacity:\s*1\s*!important/);
    expect(css).toMatch(/@media print[\s\S]*transform:\s*none\s*!important/);
  });
});
