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
      /\.etra-slide-shell\.is-active\s+\.mvp-hero__definition\.reveal\s*\{[^}]*animation-name:\s*etra-reveal-centered/,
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

  it("keeps typography fixed to the 1920 by 1080 canvas at responsive viewports", () => {
    expect(css.match(/--etra-title-size:\s*76px/g) ?? []).toHaveLength(2);
    expect(css.match(/--etra-body-size:\s*32px/g) ?? []).toHaveLength(2);
    expect(css).not.toMatch(/--etra-(?:title|body)-size:\s*clamp\(/);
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

  it("starts entry motion only when the slide shell becomes active", () => {
    expect(css).toMatch(
      /\.etra-slide-shell\.is-active\s+\.etra-title-block\s*\{[^}]*animation:\s*etra-title-entry/,
    );
    expect(css).toMatch(
      /\.etra-slide-shell\.is-active\s+\.reveal\s*\{[^}]*animation:\s*etra-reveal/,
    );
    expect(css).toMatch(
      /\.etra-slide-shell\.is-active\s+\.etra-illustration--float\s*\{[^}]*animation:[^}]*etra-illustration-entry[^}]*etra-illustration-float/s,
    );
    expect(css).not.toMatch(/(?:^|\n)\.etra-title-block\s*\{[^}]*animation:/);
    expect(css).not.toMatch(/(?:^|\n)\.reveal\s*\{[^}]*animation:/);
    expect(css).not.toMatch(
      /(?:^|\n)\.etra-illustration(?:--(?:float|drift|pulse|none))?\s*\{[^}]*animation:/,
    );
  });

  it("styles the frame corner and sizes the fill-image illustration parent", () => {
    const cornerMarkRule = css.match(
      /\.etra-slide__corner-mark\s*\{[^}]*\}/s,
    )?.[0];
    expect(cornerMarkRule).toBeDefined();
    expect(cornerMarkRule).toMatch(
      /position:\s*absolute[^}]*width:\s*180px[^}]*height:\s*8px[^}]*background:\s*var\(--etra-primary\)/s,
    );

    const opacityMatch = cornerMarkRule?.match(
      /opacity:\s*([+-]?(?:\d+(?:\.\d*)?|\.\d+))/,
    );
    expect(opacityMatch).toBeDefined();
    const cornerOpacity = Number(opacityMatch?.[1]);
    expect(cornerOpacity).toBeGreaterThan(0);
    expect(cornerOpacity).toBeLessThanOrEqual(0.05);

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

  it("preserves static layout transforms when motion is disabled or printed", () => {
    const reducedMotionCss = css.slice(
      css.indexOf("@media (prefers-reduced-motion: reduce)"),
      css.indexOf("@page"),
    );
    const printCss = css.slice(css.indexOf("@media print"));
    const broadTransformReset =
      /(?:\.etra-title-block|\.etra-illustration|\.reveal|\*)[^\{]*\{[^}]*transform:\s*none/;

    expect(reducedMotionCss).not.toMatch(broadTransformReset);
    expect(printCss).not.toMatch(broadTransformReset);
    expect(reducedMotionCss).toMatch(
      /\.mvp-hero__definition\.reveal\s*\{[^}]*transform:\s*translateX\(-50%\)/,
    );
    expect(printCss).toMatch(
      /\.mvp-hero__definition\.reveal\s*\{[^}]*transform:\s*translateX\(-50%\)\s*!important/,
    );
  });

  it("contains absolute step numbers inside their idea stage", () => {
    expect(css).toMatch(/\.idea-stage\s*\{[^}]*position:\s*relative/);
  });

  it("keeps late-slide illustrations bounded in their in-flow grid cells", () => {
    expect(css).toMatch(
      /\.advisor-layout \.etra-illustration,[\s\S]*?\.closing-layout \.etra-illustration\s*\{[^}]*position:\s*relative[^}]*inset:\s*auto[^}]*max-height:\s*100%/,
    );
    expect(css).toMatch(
      /\.prompt-composition,[\s\S]*?\.tasks-composition\s*\{[^}]*grid-template-rows:\s*auto minmax\(0, 1fr\) auto[^}]*min-height:\s*0/,
    );
  });

  it("keeps the exercise illustration and priority list inside their layout bounds", () => {
    expect(css).toMatch(
      /\.exercise-slide \.etra-illustration\s*\{[^}]*inset-inline-start:\s*0/s,
    );
    expect(css).toMatch(
      /\.priority-slide \.mvp-side\s*\{[^}]*padding:\s*28px 44px/s,
    );
    expect(css).toMatch(
      /\.priority-slide \.mvp-side li\s*\{[^}]*padding:\s*7px 0/s,
    );
  });
});
