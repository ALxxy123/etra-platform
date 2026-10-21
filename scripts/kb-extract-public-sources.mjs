#!/usr/bin/env node
/**
 * Extracts the public ETRA website text from the repository sources that build it.
 *
 * Why this exists: https://etra.sa is a client-rendered application. Fetching a page over HTTP returns an
 * empty HTML shell ("جاري تحميل إترا..."), never the policy text. The text that visitors read is compiled
 * from these same TSX sources, so reading them is the only way to obtain the published wording without
 * asking anyone to retype it. Nothing here runs in production; the output is a reviewable JSON file.
 *
 *   node scripts/kb-extract-public-sources.mjs                 # print JSON to stdout
 *   node scripts/kb-extract-public-sources.mjs --out file.json # write it
 *   node scripts/kb-extract-public-sources.mjs --summary       # human summary only
 *
 * The output is deterministic (no timestamps) so a changed hash means the published wording changed.
 */
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const require = createRequire(path.join(root, 'apps/api/package.json'));
const ts = require('typescript');

/** Only static, public marketing/legal pages. Dynamic data (prices, seats, schedules) is deliberately absent. */
export const PAGE_SPECS = [
  { key: 'privacy_policy', category: 'POLICY_LEGAL', url: 'https://etra.sa/privacy', file: 'apps/web/prototype/pages/legalScreens.tsx', fn: 'PrivacyPage', sectionsVar: 'privacySections' },
  { key: 'terms_and_conditions', category: 'POLICY_LEGAL', url: 'https://etra.sa/terms', file: 'apps/web/prototype/pages/legalScreens.tsx', fn: 'TermsPage', sectionsVar: 'termsSections' },
  { key: 'refund_policy', category: 'POLICY_FINANCIAL', url: 'https://etra.sa/refund-policy', file: 'apps/web/prototype/pages/refundScreens.tsx', fn: 'RefundPolicyPage', sectionsVar: 'refundSections' },
  { key: 'about_etra', category: 'COMPANY', url: 'https://etra.sa/about', file: 'apps/web/prototype/pages/publicScreens.tsx', fn: 'AboutPage' },
];

/**
 * Public pages that exist but are NOT extracted for the knowledge base, with the reason. Recorded here so the
 * inventory cannot silently drift: marketing/UI pages mix interface labels with copy and need a dedicated,
 * reviewed extraction before anything from them may answer a customer.
 */
export const DEFERRED_PAGES = [
  { url: 'https://etra.sa/mentor-join', reason: 'recruitment landing page with interface mock-ups; FAQ in an accordion component' },
  { url: 'https://etra.sa/ambassador-join', reason: 'program page with a static FAQ mixed with commission tiers (financial); needs separate review' },
  { url: 'https://etra.sa/collaborate', reason: 'two external Jotform links; no policy text' },
  { url: 'https://etra.sa/bootcamps', reason: 'dynamic catalog (prices, dates, seats): Phase 3C live read-only data, never static knowledge' },
  { url: 'https://etra.sa/store/products', reason: 'dynamic products and prices: Phase 3C' },
  { url: 'https://etra.sa/cart', reason: 'dynamic checkout; payment methods depend on enabled gateways' },
  { url: 'https://etra.sa/blog', reason: 'editorial articles; not support policy' },
  { url: 'https://etra.sa/verify/:code', reason: 'certificate verification by code; per-certificate data' },
];

const CONSTANT_OBJECTS = ['BRAND', 'CONTACT', 'COMMERCIAL_REGISTRATION'];

function parse(file, text) {
  return ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
}

function stringOf(node) {
  if (!node) return null;
  if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) return node.text;
  return null;
}

/** BRAND / CONTACT / COMMERCIAL_REGISTRATION string members, read from the shared constants source. */
export function readConstants(brandSource) {
  const sf = parse('brand.ts', brandSource);
  const values = {};
  const visit = (node) => {
    if (ts.isVariableDeclaration(node) && ts.isIdentifier(node.name) && CONSTANT_OBJECTS.includes(node.name.text)) {
      let init = node.initializer;
      if (init && ts.isAsExpression(init)) init = init.expression;
      if (init && ts.isObjectLiteralExpression(init)) {
        for (const prop of init.properties) {
          if (!ts.isPropertyAssignment(prop) || !ts.isIdentifier(prop.name)) continue;
          const value = stringOf(prop.initializer);
          if (value !== null) values[`${node.name.text}.${prop.name.text}`] = value;
        }
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(sf);
  if (values['BRAND.origin']) values.SITE_HOST = values['BRAND.origin'].replace(/^https?:\/\//, '');
  return values;
}

function expressionText(expr, constants) {
  if (ts.isStringLiteral(expr) || ts.isNoSubstitutionTemplateLiteral(expr)) return expr.text;
  if (ts.isPropertyAccessExpression(expr) || ts.isIdentifier(expr)) {
    const name = expr.getText();
    return name in constants ? constants[name] : `{{${name}}}`;
  }
  return '';
}

/** Visible text of a JSX subtree: text nodes, string literals, resolved constants. Block elements break lines. */
function jsxText(node, constants) {
  const BLOCK = new Set(['p', 'li', 'h1', 'h2', 'h3', 'h4', 'div', 'section', 'br', 'tr', 'ul', 'ol']);
  let out = '';
  const walk = (n) => {
    if (ts.isJsxText(n)) {
      out += n.text.replace(/\s+/g, ' ');
    } else if (ts.isJsxExpression(n)) {
      if (n.expression) {
        if (ts.isJsxElement(n.expression) || ts.isJsxFragment(n.expression) || ts.isJsxSelfClosingElement(n.expression)) walk(n.expression);
        else if (ts.isConditionalExpression(n.expression)) {
          walk(n.expression.whenTrue);
        } else out += expressionText(n.expression, constants);
      }
    } else if (ts.isJsxElement(n)) {
      const tag = n.openingElement.tagName.getText();
      const block = BLOCK.has(tag);
      if (block) out += '\n';
      n.children.forEach(walk);
      if (block) out += '\n';
    } else if (ts.isJsxSelfClosingElement(n)) {
      const tag = n.tagName.getText();
      if (tag === 'br') out += '\n';
      // ContactCard renders its intro plus the official contact details from the shared constants.
      if (tag === 'ContactCard') {
        const intro = jsxAttrString(n, 'intro');
        out += `\n${intro ?? ''}\nالبريد الإلكتروني: ${constants['CONTACT.email'] ?? '{{CONTACT.email}}'}\nالهاتف وواتساب: ${constants['CONTACT.phoneDisplay'] ?? '{{CONTACT.phoneDisplay}}'}\n`;
      }
    } else if (ts.isJsxFragment(n)) {
      n.children.forEach(walk);
    } else if (ts.isParenthesizedExpression(n)) {
      walk(n.expression);
    } else {
      ts.forEachChild(n, walk);
    }
  };
  walk(node);
  return out
    .split('\n')
    .map((line) => line.replace(/\s+/g, ' ').trim())
    .filter(Boolean)
    .join('\n');
}

function jsxAttrString(opening, name) {
  for (const attr of opening.attributes.properties) {
    if (ts.isJsxAttribute(attr) && attr.name.text === name && attr.initializer) {
      const init = attr.initializer;
      if (ts.isStringLiteral(init)) return init.text;
    }
  }
  return null;
}

function findTopLevel(sf, name) {
  let found = null;
  sf.forEachChild((n) => {
    if (ts.isFunctionDeclaration(n) && n.name?.text === name) found = n;
    if (ts.isVariableStatement(n)) {
      for (const d of n.declarationList.declarations) if (ts.isIdentifier(d.name) && d.name.text === name) found = d;
    }
  });
  return found;
}

/** Sections declared as `{ id, title, content: <jsx> }` objects inside the named array constant. */
function readSections(sf, varName, constants) {
  const decl = findTopLevel(sf, varName);
  if (!decl?.initializer || !ts.isArrayLiteralExpression(decl.initializer)) return [];
  const sections = [];
  for (const element of decl.initializer.elements) {
    if (!ts.isObjectLiteralExpression(element)) continue;
    let id = null;
    let title = null;
    let content = null;
    for (const prop of element.properties) {
      if (!ts.isPropertyAssignment(prop) || !ts.isIdentifier(prop.name)) continue;
      if (prop.name.text === 'id') id = stringOf(prop.initializer);
      if (prop.name.text === 'title') title = stringOf(prop.initializer);
      if (prop.name.text === 'content') content = jsxText(prop.initializer, constants);
    }
    if (id && title) sections.push({ id, title, text: content ?? '' });
  }
  return sections;
}

function pageFunctionText(sf, fnName, constants) {
  const fn = findTopLevel(sf, fnName);
  if (!fn) return null;
  const lines = [];
  const visit = (n) => {
    if (ts.isJsxElement(n) || ts.isJsxSelfClosingElement(n)) {
      lines.push(jsxText(n, constants));
      return; // children already included
    }
    ts.forEachChild(n, visit);
  };
  visit(fn);
  return lines.join('\n');
}

function legalPageAttributes(sf, fnName) {
  const fn = findTopLevel(sf, fnName);
  const attrs = { title: null, lead: null, lastUpdated: null };
  if (!fn) return attrs;
  const visit = (n) => {
    if (ts.isJsxSelfClosingElement(n) && n.tagName.getText() === 'LegalPage') {
      attrs.title = jsxAttrString(n, 'title');
      attrs.lead = jsxAttrString(n, 'lead');
      return;
    }
    ts.forEachChild(n, visit);
  };
  visit(fn);
  return attrs;
}

function lastUpdatedConst(sf) {
  const decl = findTopLevel(sf, 'LAST_UPDATED');
  return decl?.initializer ? stringOf(decl.initializer) : null;
}

export function sha256(text) {
  return createHash('sha256').update(text, 'utf8').digest('hex');
}

/** Extracts one page. `readFile` is injectable so tests can use synthetic sources. */
export function extractPage(spec, constants, readFile) {
  const sf = parse(spec.file, readFile(spec.file));
  const attrs = legalPageAttributes(sf, spec.fn);
  const sections = spec.sectionsVar ? readSections(sf, spec.sectionsVar, constants) : [];
  const body = spec.sectionsVar
    ? sections.map((s) => `## ${s.title}\n${s.text}`).join('\n\n')
    : (pageFunctionText(sf, spec.fn, constants) ?? '');
  const unresolved = [...new Set([...body.matchAll(/\{\{([^}]+)\}\}/g)].map((m) => m[1]))];
  const title = attrs.title ?? spec.key;
  const text = `${title}\n${attrs.lead ?? ''}\n\n${body}`.trim();
  return {
    key: spec.key,
    locale: 'ar',
    category: spec.category,
    title,
    lead: attrs.lead,
    sourceUrl: spec.url,
    sourceFile: spec.file,
    lastUpdatedLabel: spec.sectionsVar ? lastUpdatedConst(sf) : null,
    sections: sections.map(({ id, title: t, text: x }) => ({ id, title: t, text: x })),
    text,
    unresolvedPlaceholders: unresolved,
    contentHash: sha256(text),
  };
}

export function extractAll(readFile = (rel) => readFileSync(path.join(root, rel), 'utf8')) {
  const constants = readConstants(readFile('packages/constants/src/brand.ts'));
  return {
    schema: 'etra-public-content/1',
    contact: {
      email: constants['CONTACT.email'] ?? null,
      phoneE164: constants['CONTACT.phoneE164'] ?? null,
      phoneDisplay: constants['CONTACT.phoneDisplay'] ?? null,
      commercialRegistration: constants['COMMERCIAL_REGISTRATION.number'] ?? null,
      commercialRegistrationAuthority: constants['COMMERCIAL_REGISTRATION.authority'] ?? null,
    },
    pages: PAGE_SPECS.map((spec) => extractPage(spec, constants, readFile)),
    deferredPages: DEFERRED_PAGES,
  };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  const result = extractAll();
  if (args.includes('--summary')) {
    console.log(JSON.stringify({ contact: result.contact }, null, 2));
    for (const p of result.pages) {
      console.log(`${p.key.padEnd(22)} ${p.sourceUrl.padEnd(36)} sections=${String(p.sections.length).padStart(2)} chars=${String(p.text.length).padStart(6)} unresolved=${p.unresolvedPlaceholders.length} updated=${p.lastUpdatedLabel ?? '-'} sha=${p.contentHash.slice(0, 12)}`);
    }
  } else {
    const json = JSON.stringify(result, null, 2);
    const outIndex = args.indexOf('--out');
    if (outIndex >= 0 && args[outIndex + 1]) writeFileSync(args[outIndex + 1], json);
    else console.log(json);
  }
}
