import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import ts from 'typescript';
import { describe, expect, it } from 'vitest';

/**
 * حارس بنية الدفع — على **شجرة الصياغة** (TypeScript AST) لا على النصوص.
 *
 * ### لماذا AST
 *
 * حارسٌ يطابق النصّ يعطي ثقة زائفة: يمرّ تعليقٌ فيه `.createPayment(`، ويغيب
 * عنه `gateway['createPayment']` أو `const open = gateway.createPayment`. هنا
 * تُقرأ عُقد الشيفرة الفعلية: نداءات، وصول خصائص، أرقام حرفية، معاملات بانٍ —
 * فالتعليقات والنصوص لا تُحتسب، والالتفاف بالاسم البديل يُكتشف.
 *
 * ### ما يحرسه
 *
 * ١. لا جلسة لدى أي بوابة إلا من `PaymentsService.openGateway`، وفيها يسبق
 *    فحصُ الأهلية (ورميُ رفضه) نداءَ البوابة.
 * ٢. تابي لا يُحقن إلا في سجلّ البوابات — لا مسار يصل إليه متجاوزاً `forMethod`.
 * ٣. حدّ التقسيط لا يُكتب رقماً في الشيفرة (خادماً وواجهة) خارج كتالوج الإعدادات.
 * ٤. كل دفعة تُنشأ بحصة مرشد تحسبها `mentorShareOnCash` (سياسة النقد وحده).
 */

const ROOT = join(__dirname, '..', '..', '..', '..', '..');
const API_SRC = join(ROOT, 'apps/api/src');

function sources(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    if (['node_modules', 'dist', '.next', 'out'].includes(name) || name.startsWith('.')) continue;
    const path = join(dir, name);
    if (statSync(path).isDirectory()) sources(path, out);
    else if (/\.tsx?$/.test(name) && !/\.(spec|test|e2e)\.tsx?$/.test(name) && !name.includes('test-doubles')) {
      out.push(path);
    }
  }
  return out;
}

const parsed = new Map<string, ts.SourceFile>();
function parse(file: string): ts.SourceFile {
  let source = parsed.get(file);
  if (!source) {
    source = ts.createSourceFile(file, readFileSync(file, 'utf8'), ts.ScriptTarget.Latest, true,
      file.endsWith('.tsx') ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
    parsed.set(file, source);
  }
  return source;
}

function walk(node: ts.Node, visit: (node: ts.Node) => void): void {
  visit(node);
  ts.forEachChild(node, (child) => walk(child, visit));
}

/** كل إشارة إلى العضو `name` — `x.name` و`x['name']` — لا تعريفه. */
function memberReferences(source: ts.SourceFile, name: string): ts.Node[] {
  const found: ts.Node[] = [];
  walk(source, (node) => {
    if (ts.isPropertyAccessExpression(node) && node.name.text === name) found.push(node);
    if (ts.isElementAccessExpression(node) && ts.isStringLiteralLike(node.argumentExpression)
      && node.argumentExpression.text === name) found.push(node);
  });
  return found;
}

function enclosing<T extends ts.Node>(node: ts.Node, test: (n: ts.Node) => n is T): T | null {
  for (let current = node.parent; current; current = current.parent) if (test(current)) return current;
  return null;
}

const rel = (path: string) => relative(ROOT, path).replace(/\\/g, '/');
const apiFiles = sources(API_SRC);

describe('بنية أهلية الدفع (AST)', () => {
  it('لا جلسة لدى أي بوابة إلا من PaymentsService.openGateway', () => {
    const references = apiFiles.flatMap((file) =>
      memberReferences(parse(file), 'createPayment').map((node) => ({ file, node })));
    // تعريفات `createPayment` في المزوّدات ليست إشارات؛ الإشارة الوحيدة هي النداء.
    expect(references.map(({ file }) => rel(file))).toEqual(['apps/api/src/modules/payments/payments.service.ts']);

    const node = references[0]!.node;
    expect(ts.isCallExpression(node.parent) && node.parent.expression === node).toBe(true);
    const method = enclosing(node, ts.isMethodDeclaration);
    expect(method?.name.getText()).toBe('openGateway');
    expect(enclosing(method!, ts.isClassDeclaration)?.name?.text).toBe('PaymentsService');
  });

  it('في openGateway: فحص الأهلية ورمي رفضه يسبقان نداء البوابة', () => {
    const file = join(API_SRC, 'modules/payments/payments.service.ts');
    const call = memberReferences(parse(file), 'createPayment')[0]!;
    const method = enclosing(call, ts.isMethodDeclaration)!;

    let evaluated: ts.Node | null = null;
    let rejection: ts.ThrowStatement | null = null;
    walk(method, (node) => {
      if (!evaluated && ts.isCallExpression(node) && ts.isPropertyAccessExpression(node.expression)
        && node.expression.name.text === 'evaluateForProvider') evaluated = node;
      if (!rejection && ts.isThrowStatement(node) && node.expression && ts.isNewExpression(node.expression)
        && node.expression.expression.getText() === 'PaymentMethodIneligibleError') rejection = node;
    });
    expect(evaluated).not.toBeNull();
    expect(rejection).not.toBeNull();
    expect(evaluated!.getStart()).toBeLessThan(rejection!.getStart());
    expect(rejection!.getStart()).toBeLessThan(call.getStart());
    // والرمي داخل `if (!x.eligible)` لا خارجه: لا رمي دائم، ولا شرط معكوس.
    expect(enclosing(rejection!, ts.isIfStatement)?.expression.getText()).toMatch(/^!\s*\w+\.eligible$/);
  });

  it('مزوّد تابي لا يُحقن إلا في سجلّ البوابات (ووحدة الدفع تسجّله)', () => {
    const injectedIn = apiFiles.filter((file) => {
      let injected = false;
      walk(parse(file), (node) => {
        if (ts.isParameter(node) && node.type && ts.isTypeReferenceNode(node.type)
          && node.type.typeName.getText() === 'TabbyProvider') injected = true;
      });
      return injected;
    }).map(rel);
    expect(injectedIn).toEqual(['apps/api/src/modules/payments/payment-gateway.registry.ts']);
  });

  it('حدّ التقسيط لا يُكتب رقماً خارج كتالوج الإعدادات (خادماً وواجهة)', () => {
    const files = [
      ...apiFiles,
      ...['apps/web/prototype', 'apps/web/app', 'apps/web/lib', 'apps/web/components']
        .flatMap((dir) => sources(join(ROOT, dir))),
      ...sources(join(ROOT, 'packages/validators/src')),
    ];
    const offenders: string[] = [];
    for (const file of files) {
      if (file.endsWith('settings.catalog.ts')) continue;
      walk(parse(file), (node) => {
        if (ts.isNumericLiteral(node) && Number(node.text.replace(/_/g, '')) === 10_100) {
          offenders.push(`${rel(file)}:${parse(file).getLineAndCharacterOfPosition(node.getStart()).line + 1}`);
        }
      });
    }
    expect(offenders).toEqual([]);
  });

  it('كل دفعة تُنشأ بحصة مرشد تحسبها mentorShareOnCash (النقد وحده)', () => {
    const offenders: string[] = [];
    let checked = 0;
    for (const file of apiFiles) {
      walk(parse(file), (node) => {
        // `<x>.payment.create({ data: { ..., mentorShareAmount: <expr> } })`
        if (!ts.isCallExpression(node) || !ts.isPropertyAccessExpression(node.expression)) return;
        if (node.expression.name.text !== 'create') return;
        const target = node.expression.expression;
        if (!ts.isPropertyAccessExpression(target) || target.name.text !== 'payment') return;
        const [arg] = node.arguments;
        if (!arg || !ts.isObjectLiteralExpression(arg)) return;
        const data = arg.properties.find((p) => ts.isPropertyAssignment(p) && p.name.getText() === 'data');
        if (!data || !ts.isPropertyAssignment(data) || !ts.isObjectLiteralExpression(data.initializer)) return;
        const share = data.initializer.properties.find((p) => p.name?.getText() === 'mentorShareAmount');
        if (!share) return;
        checked += 1;
        const ok = ts.isPropertyAssignment(share) && ts.isCallExpression(share.initializer)
          && share.initializer.expression.getText() === 'mentorShareOnCash';
        if (!ok) offenders.push(`${rel(file)}:${parse(file).getLineAndCharacterOfPosition(share.getStart()).line + 1}`);
      });
    }
    expect(offenders).toEqual([]);
    // يجد الحارس فعلاً مواضع إنشاء الدفعة (البطاقة/تابي، المحفظة، التحويل، المقاعد) — لا يمرّ فارغاً.
    expect(checked).toBeGreaterThanOrEqual(4);
  });

  it('الواجهة تقارن بالدالة المشتركة لا بمقارنة محلية', () => {
    const tabby = parse(join(ROOT, 'apps/web/prototype/lib/tabby.ts'));
    const imports = tabby.statements.filter(ts.isImportDeclaration)
      .filter((decl) => (decl.moduleSpecifier as ts.StringLiteral).text === '@etra/validators')
      .flatMap((decl) => decl.importClause?.namedBindings && ts.isNamedImports(decl.importClause.namedBindings)
        ? decl.importClause.namedBindings.elements.map((el) => el.name.text) : []);
    expect(imports).toEqual(expect.arrayContaining(['evaluatePaymentAmount', 'sarToMinor']));
    // ولا مقارنة لـ`minAmountMinor` بعامل علاقي في الواجهة.
    const comparisons: string[] = [];
    walk(tabby, (node) => {
      if (ts.isBinaryExpression(node) && [ts.SyntaxKind.LessThanToken, ts.SyntaxKind.GreaterThanEqualsToken,
        ts.SyntaxKind.LessThanEqualsToken, ts.SyntaxKind.GreaterThanToken].includes(node.operatorToken.kind)
        && /minAmountMinor/.test(node.getText())) comparisons.push(node.getText());
    });
    expect(comparisons).toEqual([]);
  });
});
