import { readdirSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import ts from "typescript";
import { describe, expect, it } from "vitest";

/**
 * حارسان لعطلين وقعا فعلاً ونجَوا من كل الفحوص القائمة.
 *
 * `dashboard-contracts.spec.ts` يمسك الأزرار الخاملة، لكنه مقصور على مصادر
 * لوحات التحكم — والعطلان وقعا في الواجهة العامة. وفحصه لا يرى النوع الأول
 * أصلاً: زرّ داخل نموذج ليس «بلا حدث»، فالنموذج يحمل `onSubmit`، لكن الزرّ
 * لا يبلغه.
 */

const WEB = resolve(import.meta.dirname, "..");
const SKIP = new Set([
  "node_modules",
  "dist",
  "out",
  ".next",
  ".turbo",
  "coverage",
]);

function tsxFiles(dir: string, acc: string[] = []): string[] {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.isDirectory()) {
      if (!SKIP.has(entry.name)) tsxFiles(join(dir, entry.name), acc);
    } else if (entry.name.endsWith(".tsx")) {
      acc.push(join(dir, entry.name));
    }
  }
  return acc;
}

const FILES = tsxFiles(WEB);

function parse(path: string): ts.SourceFile {
  return ts.createSourceFile(
    path,
    readFileSync(path, "utf8"),
    ts.ScriptTarget.Latest,
    true,
    ts.ScriptKind.TSX,
  );
}

function attrsOf(
  node: ts.JsxOpeningElement | ts.JsxSelfClosingElement,
): Set<string> {
  return new Set(
    node.attributes.properties
      .filter(ts.isJsxAttribute)
      .map((attribute) => attribute.name.getText()),
  );
}

/** نصّ السمة إن كانت حرفية — لتمييز `type="submit"` عن `type="button"`. */
function attrText(
  node: ts.JsxOpeningElement | ts.JsxSelfClosingElement,
  name: string,
): string | null {
  for (const property of node.attributes.properties) {
    if (!ts.isJsxAttribute(property)) continue;
    if (property.name.getText() !== name) continue;
    const value = property.initializer;
    if (value && ts.isStringLiteral(value)) return value.text;
    return null;
  }
  return null;
}

/**
 * أزرار داخل `<form onSubmit>` لا تبلغ المعالج.
 *
 * **العطل الأصلي:** مكوّن `Button` افتراضه `type = 'button'`، فأي زرّ داخل نموذج
 * بلا `type="submit"` وبلا `onClick` خامل تماماً. وقع ثلاث مرّات في
 * `publicScreens.tsx`، فعطّل قمع تجنيد المرشدين وقمع استعادة كلمة المرور معاً.
 */
function unreachableSubmits(file: ts.SourceFile): number[] {
  const failures: number[] = [];

  const scanForm = (form: ts.Node) => {
    const visit = (node: ts.Node) => {
      if (ts.isJsxOpeningElement(node) || ts.isJsxSelfClosingElement(node)) {
        const tag = node.tagName.getText();
        if (tag === "Button" || tag === "button") {
          const attrs = attrsOf(node);
          const reaches =
            attrText(node, "type") === "submit" ||
            attrs.has("onClick") ||
            attrs.has("formAction") ||
            // زرّ يخرج من النموذج بالتنقّل لا بالإرسال
            attrs.has("to") ||
            attrs.has("href");
          if (!reaches) {
            failures.push(
              file.getLineAndCharacterOfPosition(node.getStart(file)).line + 1,
            );
          }
        }
      }
      ts.forEachChild(node, visit);
    };
    ts.forEachChild(form, visit);
  };

  const findForms = (node: ts.Node) => {
    if (ts.isJsxElement(node)) {
      const open = node.openingElement;
      if (open.tagName.getText() === "form" && attrsOf(open).has("onSubmit")) {
        scanForm(node);
      }
    }
    ts.forEachChild(node, findForms);
  };

  findForms(file);
  return failures;
}

describe("أزرار النماذج تبلغ معالجها", () => {
  it('لا زرّ داخل <form onSubmit> بلا type="submit" أو onClick', () => {
    const failures: Record<string, number[]> = {};
    for (const path of FILES) {
      const lines = unreachableSubmits(parse(path));
      if (lines.length) failures[path.replace(WEB, "apps/web")] = lines;
    }
    expect(failures).toEqual({});
  });
});

describe("تسجيل الخروج يُبطل الجلسة على الخادم", () => {
  /**
   * `logoutEtraSession` يمسح التخزين المحلي وحده، بينما كعكة التحديث `httpOnly`
   * وصفّها في القاعدة يبقيان صالحَين أسبوعاً — فمن يجلس على الجهاز بعد «الخروج»
   * ينادي `POST /auth/refresh` ويحصل على توكن جديد. `logoutEverywhere` ينادي
   * `/auth/logout` أولاً ثم ينظّف.
   */
  const LOGOUT_UI = [
    resolve(import.meta.dirname, "layouts/DashboardLayout.tsx"),
    resolve(import.meta.dirname, "layouts/public/PublicHeader.tsx"),
  ];

  it("واجهات الخروج تستعمل logoutEverywhere لا التنظيف المحلي", () => {
    for (const path of LOGOUT_UI) {
      const source = readFileSync(path, "utf8");
      const code = source
        .replace(/\/\*[\s\S]*?\*\//g, " ")
        .replace(/^\s*\/\/.*$/gm, " ");

      expect(code, `${path} لا ينادي logoutEverywhere`).toContain(
        "logoutEverywhere",
      );
      expect(code, `${path} ما زال ينظّف محلياً وحده`).not.toContain(
        "logoutEtraSession",
      );
    }
  });

  it("logoutEverywhere ينادي المسار ويُبقي التنظيف في finally", () => {
    const client = readFileSync(
      resolve(import.meta.dirname, "lib/backendClient.ts"),
      "utf8",
    );
    const body = client.slice(
      client.indexOf("export async function logoutEverywhere"),
    );

    expect(body).toContain("/auth/logout");
    // بدون الكعكة لا يستطيع الخادم مسحها ولا إبطال الصفّ.
    expect(body).toMatch(/credentials:\s*['"]include['"]/);
    // عطل شبكة يجب ألّا يحبس المستخدم داخل جلسة يريد الخروج منها.
    expect(body).toMatch(/finally\s*\{[^}]*logoutEtraSession\(\)/);
  });
});
