import { describe, expect, it } from 'vitest';
import { upsertCertificateTemplateSchema } from './certificate.schema';
import { updateCourseSchema } from './course.schema';
import { createPartnerSchema, partnershipLine } from './partner.schema';

const valid = {
  backgroundUrl: 'https://files.etra.sa/certificate-templates/template.png',
  backgroundKey: 'certificate-templates/2026-09-03/template.png',
  width: 1600,
  height: 1131,
  fields: [
    {
      key: 'studentName',
      x: 20,
      y: 45,
      width: 60,
      fontSize: 4,
      color: '#17211B',
      align: 'center',
    },
  ],
};

describe('upsertCertificateTemplateSchema', () => {
  it('accepts a percentage-based template with the student name', () => {
    expect(upsertCertificateTemplateSchema.parse(valid)).toMatchObject(valid);
  });

  it('rejects templates without a student-name field', () => {
    expect(() =>
      upsertCertificateTemplateSchema.parse({ ...valid, fields: [] }),
    ).toThrow(/اسم الطالب/);
  });

  it('rejects unknown keys, invalid colours, and out-of-range percentages', () => {
    for (const field of [
      { ...valid.fields[0], key: 'unknown' },
      { ...valid.fields[0], color: 'purple' },
      { ...valid.fields[0], x: 101 },
    ])
      expect(() =>
        upsertCertificateTemplateSchema.parse({ ...valid, fields: [field] }),
      ).toThrow();
  });

  it('rejects WEBP storage keys because the server renderer accepts PNG/JPEG only', () => {
    expect(() =>
      upsertCertificateTemplateSchema.parse({
        ...valid,
        backgroundUrl:
          'https://files.etra.sa/certificate-templates/template.webp',
        backgroundKey: 'certificate-templates/template.webp',
      }),
    ).toThrow(/PNG|JPEG/);
  });
});

describe('partner schemas', () => {
  const P1 = '11111111-1111-4111-8111-111111111111';
  const P2 = '22222222-2222-4222-8222-222222222222';
  const P3 = '33333333-3333-4333-8333-333333333333';
  const P4 = '44444444-4444-4444-8444-444444444444';

  it('accepts up to three distinct partners on a bootcamp', () => {
    const links = [P1, P2, P3].map((partnerId) => ({
      partnerId,
      type: 'PARTNERSHIP',
    }));
    expect(updateCourseSchema.parse({ partners: links }).partners).toHaveLength(
      3,
    );
  });

  it('rejects a fourth partner and a duplicate partner', () => {
    const four = [P1, P2, P3, P4].map((partnerId) => ({
      partnerId,
      type: 'PARTNERSHIP',
    }));
    expect(updateCourseSchema.safeParse({ partners: four }).success).toBe(
      false,
    );
    const dup = [P1, P1].map((partnerId) => ({
      partnerId,
      type: 'SPONSORSHIP',
    }));
    expect(updateCourseSchema.safeParse({ partners: dup }).success).toBe(false);
  });

  it('leaves partners untouched when omitted from a partial update', () => {
    expect(
      updateCourseSchema.parse({ title: 'عنوان المعسكر' }),
    ).not.toHaveProperty('partners');
  });

  it('rejects an unknown partnership type and a non-http website', () => {
    expect(
      updateCourseSchema.safeParse({
        partners: [{ partnerId: P1, type: 'OWNER' }],
      }).success,
    ).toBe(false);
    expect(
      createPartnerSchema.safeParse({
        name: 'جهة',
        slug: 'org',
        websiteUrl: 'javascript:alert(1)',
      }).success,
    ).toBe(false);
    expect(
      createPartnerSchema.safeParse({
        name: 'جهة',
        slug: 'org',
        websiteUrl: 'https://org.sa',
      }).success,
    ).toBe(true);
  });

  it('groups names under each relationship wording', () => {
    expect(
      partnershipLine([
        { name: 'أ', type: 'PARTNERSHIP' },
        { name: 'ب', type: 'PARTNERSHIP' },
        { name: 'ج', type: 'ACCREDITATION' },
      ]),
    ).toBe('بالشراكة مع أ وب · معتمد من ج');
  });

  it('allows the partnerLine field in certificate templates', () => {
    const fields = [
      ...valid.fields,
      { ...valid.fields[0]!, key: 'partnerLine', y: 70 },
    ];
    expect(
      upsertCertificateTemplateSchema.safeParse({ ...valid, fields }).success,
    ).toBe(true);
  });
});

import {
  certificateStudentNameSchema,
  certificateClaimSchema,
} from './certificate.schema';
describe('confirmed certificate name', () => {
  it('normalizes Arabic and English names without account changes', () => {
    expect(certificateStudentNameSchema.parse('  محمد   علي  ')).toBe(
      'محمد علي',
    );
    expect(certificateStudentNameSchema.parse("Anne-Marie O'Neil")).toBe(
      "Anne-Marie O'Neil",
    );
  });
  it.each([
    'محمد١',
    'John2',
    '<b>John</b>',
    'John😀',
    'John\u202eSmith',
    'John\nSmith',
    'A',
    'أ'.repeat(121),
  ])('rejects unsafe or invalid names %s', (value) => {
    expect(certificateStudentNameSchema.safeParse(value).success).toBe(false);
  });
  it('requires explicit true confirmation', () => {
    expect(
      certificateClaimSchema.safeParse({
        enrollmentId: '00000000-0000-4000-8000-000000000001',
        studentName: 'John Smith',
        confirmed: false,
      }).success,
    ).toBe(false);
  });
});
