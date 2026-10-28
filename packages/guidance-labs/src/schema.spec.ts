import { describe, it, expect } from "vitest";
import {
  LAB_TEMPLATES,
  definitionSchema,
  fileSchema,
  publicDefinition,
  normalizeNotebook,
  payloadSchema,
  gradeReview,
  submissionIssues,
  colabLink,
  safeLink,
  figmaEmbed,
} from "./index";
describe("Guidance lab contracts", () => {
  it.each(LAB_TEMPLATES)("$id is an editable valid template", (t) => {
    expect(definitionSchema.safeParse(t.definition).success).toBe(true);
    expect(t.definition.rubric.reduce((n, c) => n + c.weight, 0)).toBe(100);
  });
  it("rejects extra grade fields, invalid weights, paths and oversized files", () => {
    const d = structuredClone(LAB_TEMPLATES[0].definition);
    d.rubric[0].weight = 99;
    expect(definitionSchema.safeParse(d).success).toBe(false);
    expect(
      payloadSchema.safeParse({ files: [], links: [], notes: "", score: 100 })
        .success,
    ).toBe(false);
    for (const name of [
      "../secret.py",
      "/root.py",
      "a//b.py",
      ".env",
      "evil.exe",
    ])
      expect(fileSchema.safeParse({ name, content: "test" }).success).toBe(
        false,
      );
    expect(
      fileSchema.safeParse({ name: "ok.py", content: "x".repeat(128001) })
        .success,
    ).toBe(false);
  });
  it("strips solutions and never treats notebook outputs as trustworthy artifacts", () => {
    const d = LAB_TEMPLATES[0].definition;
    expect("solution" in publicDefinition(d)).toBe(false);
    expect("solutionFiles" in publicDefinition(d)).toBe(false);
    const doc = {
      nbformat: 4,
      metadata: { widgets: "secret" },
      cells: [
        {
          cell_type: "code",
          source: "print(1)",
          metadata: { secret: "token" },
          execution_count: 22,
          outputs: [{ data: { "text/html": "<script>attack()</script>" } }],
        },
      ],
    };
    const n = JSON.parse(normalizeNotebook(JSON.stringify(doc)));
    expect(n.cells[0].outputs).toEqual([]);
    expect(n.cells[0].execution_count).toBe(null);
    expect(JSON.stringify(n)).not.toContain("attack");
    expect(JSON.stringify(n)).not.toContain("secret");
  });
  it("rejects malicious external URLs and makes canonical launch/embed links", () => {
    for (const s of [
      "javascript:alert(1)",
      "https://figma.com.evil.test/proto/ABC/x",
      "http://github.com/a/b",
      "https://127.0.0.1/a",
      "https://user:pass@github.com/a/b",
    ])
      expect(safeLink(s)).toBe(false);
    expect(
      colabLink("https://github.com/acme/labs/blob/abc123/test.ipynb"),
    ).toBe(
      "https://colab.research.google.com/github/acme/labs/blob/abc123/test.ipynb",
    );
    expect(
      figmaEmbed(
        "https://www.figma.com/proto/ABC123/test?node-id=1-2&token=secret",
      ),
    ).toBe("https://embed.figma.com/proto/ABC123?embed-host=etra&node-id=1-2");
  });
  it("requires actual submission evidence, not a supplied passed flag", () => {
    const d = LAB_TEMPLATES[0].definition;
    expect(
      submissionIssues(d, { files: [], links: [], notes: "" }).length,
    ).toBeGreaterThan(0);
    expect(
      submissionIssues(d, {
        files: d.starterFiles,
        links: [],
        notes: "شرح كافٍ للخطوات والنتائج التي توصلت لها",
      }),
    ).toEqual([]);
  });
  it("computes review score from exact criteria and enforces maxima", () => {
    const d = LAB_TEMPLATES[0].definition,
      review = {
        revision: 1,
        verdict: "reviewed",
        feedback: "مراجعة الاختبار المحلية",
        criteria: d.rubric.map((c) => ({
          id: c.id,
          points: c.weight,
          comment: "",
        })),
      };
    expect(gradeReview(d, review).score).toBe(100);
    expect(
      gradeReview(d, { ...review, verdict: "changes_requested" }).passed,
    ).toBe(false);
    expect(() => gradeReview(d, { ...review, score: 100 })).toThrow();
    review.criteria[0].points = 100;
    expect(() => gradeReview(d, review)).toThrow();
  });
});
