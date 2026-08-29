import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import ts from "typescript";
import { describe, expect, it } from "vitest";
import { DASHBOARD_CONTRACTS } from "./dashboard-contracts";

const root = resolve(__dirname, "..", "..", "..");
const sources = Array.from(
  new Set(DASHBOARD_CONTRACTS.map((item) => item.source)),
);

function inertControls(path: string): number[] {
  const text = readFileSync(resolve(root, path), "utf8");
  const file = ts.createSourceFile(
    path,
    text,
    ts.ScriptTarget.Latest,
    true,
    ts.ScriptKind.TSX,
  );
  const failures: number[] = [];
  const visit = (node: ts.Node) => {
    if (ts.isJsxOpeningElement(node) || ts.isJsxSelfClosingElement(node)) {
      const name = node.tagName.getText(file);
      if (name === "Button" || name === "button") {
        const attrs = new Set(
          node.attributes.properties
            .filter(ts.isJsxAttribute)
            .map((attribute) => attribute.name.getText(file)),
        );
        const actionable =
          attrs.has("onClick") ||
          attrs.has("to") ||
          attrs.has("formAction") ||
          (attrs.has("type") && node.getText(file).includes("submit"));
        if (!actionable) {
          failures.push(
            file.getLineAndCharacterOfPosition(node.getStart(file)).line + 1,
          );
        }
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(file);
  return failures;
}

describe("dashboard contracts", () => {
  it("covers every role and uses unique routes", () => {
    const routes = DASHBOARD_CONTRACTS.map((item) => item.route);
    expect(new Set(routes).size).toBe(routes.length);
    expect(new Set(DASHBOARD_CONTRACTS.map((item) => item.role))).toEqual(
      new Set(["STUDENT", "MENTOR", "AMBASSADOR", "ADMIN"]),
    );
    expect(routes).toEqual(
      expect.arrayContaining(["/student", "/mentor", "/ambassador", "/admin"]),
    );
  });

  it("does not import demo fixtures or use the lossy dashboard hook", () => {
    for (const path of sources) {
      const source = readFileSync(resolve(root, path), "utf8");
      expect(source).not.toMatch(/from\s+['"][^'"]*fixtures\//);
      expect(source).not.toMatch(
        /\b(?:mock|fake|dummy)(?:Data|Rows|Users|Courses)\b/i,
      );
      expect(source).not.toContain("useBackendData(");
    }
  });

  it("has no visible inert control", () => {
    const failures = Object.fromEntries(
      sources
        .map((path): [string, number[]] => [path, inertControls(path)])
        .filter((entry) => entry[1].length > 0),
    );
    expect(failures).toEqual({});
  });

  it("does not expose discontinued subscription reporting", () => {
    const source = sources
      .map((path) => readFileSync(resolve(root, path), "utf8"))
      .join("\n");
    expect(source).not.toContain("/reports/admin/subscriptions");
    expect(source).not.toContain("خطط الاشتراك");
  });
});
