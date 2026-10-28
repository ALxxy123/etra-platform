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

function routedDashboardPaths(): string[] {
  const path = "apps/web/prototype/AppRoutes.tsx";
  const text = readFileSync(resolve(root, path), "utf8");
  const file = ts.createSourceFile(
    path,
    text,
    ts.ScriptTarget.Latest,
    true,
    ts.ScriptKind.TSX,
  );
  const routes: string[] = [];
  const roles = new Set([
    "student",
    "mentor",
    "ambassador",
    "admin",
    "finance",
  ]);
  const attribute = (node: ts.JsxElement, name: string) => {
    const item = node.openingElement.attributes.properties.find(
      (property): property is ts.JsxAttribute =>
        ts.isJsxAttribute(property) && property.name.getText(file) === name,
    );
    return item?.initializer && ts.isStringLiteral(item.initializer)
      ? item.initializer.text
      : null;
  };
  const visit = (node: ts.Node) => {
    if (
      ts.isJsxElement(node) &&
      node.openingElement.tagName.getText(file) === "Route"
    ) {
      const role = attribute(node, "path");
      if (
        role &&
        roles.has(role) &&
        node.openingElement.getText(file).includes("DashboardLayout")
      ) {
        routes.push(`/${role}`);
        // مسار تخطيط بلا `path` (حارس مثل `GuidanceGate`) يلفّ صفحاته — تُقرأ
        // صفحاته كأنها أبناء مباشرون.
        const children = (parent: ts.JsxElement): ts.JsxChild[] =>
          parent.children.flatMap((child) =>
            ts.isJsxElement(child) &&
            child.openingElement.tagName.getText(file) === "Route" &&
            attribute(child, "path") === null
              ? children(child)
              : [child],
          );
        children(node).forEach((child) => {
          if (
            !ts.isJsxSelfClosingElement(child) ||
            child.tagName.getText(file) !== "Route"
          )
            return;
          const pathAttr = child.attributes.properties.find(
            (property): property is ts.JsxAttribute =>
              ts.isJsxAttribute(property) &&
              property.name.getText(file) === "path",
          );
          if (
            pathAttr?.initializer &&
            ts.isStringLiteral(pathAttr.initializer)
          ) {
            routes.push(`/${role}/${pathAttr.initializer.text}`);
          }
        });
        return;
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(file);
  return routes.sort();
}

describe("dashboard contracts", () => {
  it("covers every role and uses unique routes", () => {
    const routes = DASHBOARD_CONTRACTS.map((item) => item.route);
    expect(new Set(routes).size).toBe(routes.length);
    expect(new Set(DASHBOARD_CONTRACTS.map((item) => item.role))).toEqual(
      new Set(["STUDENT", "MENTOR", "AMBASSADOR", "ADMIN", "FINANCE"]),
    );
    expect(routes).toEqual(
      expect.arrayContaining([
        "/student",
        "/mentor",
        "/ambassador",
        "/admin",
        "/finance",
      ]),
    );
  });

  it("matches the routed dashboard pages exactly", () => {
    expect(DASHBOARD_CONTRACTS.map((item) => item.route).sort()).toEqual(
      routedDashboardPaths(),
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

/*
 * لا نعيد محرر learn/code المتقاعد. مساحة التدريب الجديدة طلبها المالك
 * ضمن guidance/playground؛ تختلف عن شاشة CodeSnippet القديمة.
 */
describe("المحرر المتقاعد ومساحة التدريب الجديدة", () => {
  const files = [
    "apps/web/prototype/AppRoutes.tsx",
    "apps/web/prototype/nav/config.ts",
    "apps/web/prototype/dashboard-contracts.ts",
    "apps/web/prototype/lib/collaborationApi.ts",
  ];

  it("لا يبقى أثر له في التنقّل ولا المسارات ولا العقود", () => {
    for (const file of files) {
      const source = readFileSync(resolve(root, file), "utf8");
      expect(source, file).not.toContain("learn/code");
      expect(source, file).not.toContain("CodeSnippet");
    }
  });
  it("يربط مساحة التدريب المعتمدة بمسار طالب وعقد شاشة", () => {
    expect(routedDashboardPaths()).toContain("/student/guidance/playground");
    expect(
      DASHBOARD_CONTRACTS.some(
        (c) =>
          c.route === "/student/guidance/playground" && c.role === "STUDENT",
      ),
    ).toBe(true);
  });
});
