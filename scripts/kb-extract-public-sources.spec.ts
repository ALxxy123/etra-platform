import { COMMERCIAL_REGISTRATION, CONTACT } from '../packages/constants/src/brand';
import { describe, expect, it } from 'vitest';
import { assertAllowedSourceUrl } from '../apps/api/src/modules/knowledge/knowledge-source';
import { detectContentFlags } from '../apps/api/src/modules/knowledge/knowledge-content';
import { PAGE_SPECS, extractAll, extractPage, readConstants, sha256 } from './kb-extract-public-sources.mjs';

const BRAND_SOURCE = `
export const BRAND = { legalName: 'إترا تيك', origin: 'https://etra.sa' } as const;
export const CONTACT = { email: 'support@example.test', phoneE164: '966500000000', phoneDisplay: '+966 50 000 0000' } as const;
export const COMMERCIAL_REGISTRATION = { number: '1000000000', authority: 'وزارة التجارة' } as const;
`;

const PAGE_SOURCE = `
const LAST_UPDATED = "٣ سبتمبر ٢٠٢٦";
const refundSections: Section[] = [
  {
    id: "scope",
    title: "النطاق",
    content: (
      <>
        <p>توضّح هذه السياسة متى يحقّ لك الاسترداد من {BRAND.legalName} عبر <span dir="ltr">{SITE_HOST}</span>.</p>
        <ul><li><strong>المسجَّلة:</strong> ثلاثة أيام</li><li>الإرشاد: {"  "}أربع وعشرون ساعة</li></ul>
      </>
    ),
  },
  { id: "contact", title: "التواصل", content: <ContactCard intro="لأي استفسار:" /> },
];
export function RefundPolicyPage() {
  return <LegalPage badge="سياسة" title="سياسة الاسترجاع" lead="متى يحقّ لك الاسترداد." sections={refundSections} lastUpdated={LAST_UPDATED} />;
}
export function AboutPage() {
  return (<div><h1>عن إترا</h1><p>{BRAND.legalName} منصة سعودية. {UNKNOWN.value}</p></div>);
}
`;

const files: Record<string, string> = {
  'packages/constants/src/brand.ts': BRAND_SOURCE,
  'apps/web/fake/page.tsx': PAGE_SOURCE,
};
const read = (rel: string) => files[rel] ?? '';
const constants = readConstants(BRAND_SOURCE);

describe('kb-extract-public-sources (synthetic sources)', () => {
  const refundSpec = {
    key: 'refund_policy',
    category: 'POLICY_FINANCIAL',
    url: 'https://etra.sa/refund-policy',
    file: 'apps/web/fake/page.tsx',
    fn: 'RefundPolicyPage',
    sectionsVar: 'refundSections',
  };

  it('reads the shared constants, including the derived site host', () => {
    expect(constants).toMatchObject({
      'BRAND.legalName': 'إترا تيك',
      'CONTACT.email': 'support@example.test',
      'COMMERCIAL_REGISTRATION.number': '1000000000',
      SITE_HOST: 'etra.sa',
    });
  });

  it('extracts sections, resolves constants and expands the contact card from the same sources', () => {
    const page = extractPage(refundSpec, constants, read);
    expect(page.title).toBe('سياسة الاسترجاع');
    expect(page.lead).toBe('متى يحقّ لك الاسترداد.');
    expect(page.lastUpdatedLabel).toBe('٣ سبتمبر ٢٠٢٦');
    expect(page.sections.map((s) => s.id)).toEqual(['scope', 'contact']);
    expect(page.text).toContain('الاسترداد من إترا تيك عبر etra.sa.');
    expect(page.text).toContain('المسجَّلة: ثلاثة أيام');
    expect(page.text).toContain('البريد الإلكتروني: support@example.test');
    expect(page.text).toContain('الهاتف وواتساب: +966 50 000 0000');
    expect(page.unresolvedPlaceholders).toEqual([]);
    expect(page.sourceUrl).toBe('https://etra.sa/refund-policy');
    expect(page.sourceFile).toBe('apps/web/fake/page.tsx');
  });

  it('is deterministic: identical sources give identical hashes, a changed word changes the hash', () => {
    const a = extractPage(refundSpec, constants, read);
    const b = extractPage(refundSpec, constants, read);
    expect(a.contentHash).toBe(b.contentHash);
    const changed = extractPage(refundSpec, constants, (rel) => read(rel).replace('ثلاثة أيام', 'سبعة أيام'));
    expect(changed.contentHash).not.toBe(a.contentHash);
    expect(a.contentHash).toBe(sha256(a.text));
  });

  it('reports unresolved placeholders instead of silently dropping them', () => {
    const page = extractPage(
      { key: 'about_etra', category: 'COMPANY', url: 'https://etra.sa/about', file: 'apps/web/fake/page.tsx', fn: 'AboutPage' },
      constants,
      read,
    );
    expect(page.text).toContain('إترا تيك منصة سعودية.');
    expect(page.unresolvedPlaceholders).toEqual(['UNKNOWN.value']);
    // …and the knowledge-base content checker refuses to let that through unacknowledged.
    expect(detectContentFlags(page.title, page.text)).toContain('unresolved_placeholder');
  });

  it('returns an empty page (not a crash) when a function is missing', () => {
    const page = extractPage({ ...refundSpec, fn: 'Nope', sectionsVar: undefined }, constants, read);
    expect(page.sections).toEqual([]);
  });
});

describe('kb-extract-public-sources (the real repository sources)', () => {
  const result = extractAll();

  it('extracts the public legal, policy and company pages that the website is built from', () => {
    expect(result.pages.map((p: { key: string }) => p.key)).toEqual([
      'privacy_policy',
      'terms_and_conditions',
      'refund_policy',
      'about_etra',
    ]);
    const sections = Object.fromEntries(result.pages.map((p: { key: string; sections: unknown[] }) => [p.key, p.sections.length]));
    expect(sections.privacy_policy).toBeGreaterThanOrEqual(8);
    expect(sections.terms_and_conditions).toBeGreaterThanOrEqual(12);
    expect(sections.refund_policy).toBeGreaterThanOrEqual(7);
  });

  it('publishes the official contact details exactly as the shared constants define them', () => {
    expect(result.contact).toMatchObject({
      email: CONTACT.email,
      phoneE164: CONTACT.phoneE164,
      phoneDisplay: CONTACT.phoneDisplay,
      commercialRegistration: COMMERCIAL_REGISTRATION.number,
    });
  });

  it('leaves no unresolved placeholder and only allowlisted public source URLs', () => {
    for (const page of result.pages) {
      expect(page.unresolvedPlaceholders, page.key).toEqual([]);
      expect(() => assertAllowedSourceUrl(page.sourceUrl), page.key).not.toThrow();
      expect(page.text.length, page.key).toBeGreaterThan(400);
    }
  });

  it('raises no content flag on the genuine policies (so a flag really means something changed or is hostile)', () => {
    for (const page of result.pages) {
      expect(detectContentFlags(page.title, page.text), page.key).toEqual([]);
    }
  });

  it('never extracts dynamic or private pages: they are listed as deferred with a reason', () => {
    const extractedUrls = PAGE_SPECS.map((spec: { url: string }) => spec.url);
    for (const deferred of result.deferredPages) {
      expect(extractedUrls).not.toContain(deferred.url);
      expect(deferred.reason.length).toBeGreaterThan(10);
    }
    expect(result.deferredPages.map((d: { url: string }) => d.url)).toEqual(
      expect.arrayContaining(['https://etra.sa/bootcamps', 'https://etra.sa/store/products', 'https://etra.sa/cart']),
    );
  });

  it('is deterministic across runs', () => {
    expect(extractAll().pages.map((p: { contentHash: string }) => p.contentHash)).toEqual(
      result.pages.map((p: { contentHash: string }) => p.contentHash),
    );
  });
});
