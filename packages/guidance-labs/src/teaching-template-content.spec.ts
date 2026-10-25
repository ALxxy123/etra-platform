import { describe, it, expect } from "vitest";
import { LAB_TEMPLATES } from "./templates";
import { teachingChecks } from "./schema";
import { frameworkAvailable } from "./playground";
import { runInNewContext } from "node:vm";
import ts from "typescript";
describe("specific, reviewable training templates", () => {
  it("keeps all 22 stable IDs and meaningful acceptance cases and environment notes", () => {
    expect(LAB_TEMPLATES).toHaveLength(22);
    for (const [i, t] of LAB_TEMPLATES.entries()) {
      expect(t.id).toBe(`template${i + 1}`);
      expect(
        teachingChecks(t.definition).every((c) => c.passed),
        t.definition.title,
      ).toBe(true);
      expect(t.definition.rubric.reduce((n, c) => n + c.weight, 0)).toBe(100);
      expect(t.definition.environmentNote!.length).toBeGreaterThan(40);
    }
  });
  it("JS reference meets all public edge cases, unlike the incomplete starter", () => {
    const d = LAB_TEMPLATES.find((t) =>
      t.definition.title.startsWith("JavaScript ·"),
    )!.definition;
    const output: string[] = [];
    runInNewContext(d.solutionFiles[0]!.content, {
      console: { log: (v: string) => output.push(v) },
    });
    expect(output.map((v) => JSON.parse(v))).toEqual([
      { total: 40, average: 13.33 },
      { total: 0, average: 0 },
      { total: 10, average: 10 },
    ]);
    expect(d.starterFiles[0]!.content).toContain("TODO");
  });
  it("TS reference returns a new affordable list and handles boundaries", () => {
    const d = LAB_TEMPLATES.find((t) =>
      t.definition.title.startsWith("TypeScript · نمذجة"),
    )!.definition;
    const code = ts.transpileModule(
      d.solutionFiles[0]!.content +
        '\nglobalThis.result=filterAffordable([{name:"boundary",price:100},{name:"bad",price:-2}],100);',
      { compilerOptions: { target: ts.ScriptTarget.ES2022 } },
    ).outputText;
    const context = { console: { log: () => {} }, result: undefined };
    runInNewContext(code, context);
    expect(JSON.parse(JSON.stringify(context.result))).toEqual([
      { name: "boundary", price: 100 },
    ]);
  });
  it("does not advertise the broken Svelte provider while preserving schema history", () => {
    expect(frameworkAvailable("svelte")).toBe(false);
    expect(frameworkAvailable("angular")).toBe(true);
    expect(LAB_TEMPLATES.some((t) => t.definition.framework === "svelte")).toBe(
      true,
    );
  });
});
