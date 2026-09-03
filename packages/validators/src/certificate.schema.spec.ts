import { describe, expect, it } from 'vitest';
import { upsertCertificateTemplateSchema } from './certificate.schema';

const valid = {
  backgroundUrl: 'https://files.etra.sa/certificate-templates/template.png',
  backgroundKey: 'certificate-templates/2026-09-03/template.png',
  width: 1600,
  height: 1131,
  fields: [{ key: 'studentName', x: 20, y: 45, width: 60, fontSize: 4, color: '#17211B', align: 'center' }],
};

describe('upsertCertificateTemplateSchema', () => {
  it('accepts a percentage-based template with the student name', () => {
    expect(upsertCertificateTemplateSchema.parse(valid)).toMatchObject(valid);
  });

  it('rejects templates without a student-name field', () => {
    expect(() => upsertCertificateTemplateSchema.parse({ ...valid, fields: [] })).toThrow(/اسم الطالب/);
  });

  it('rejects unknown keys, invalid colours, and out-of-range percentages', () => {
    for (const field of [
      { ...valid.fields[0], key: 'unknown' },
      { ...valid.fields[0], color: 'purple' },
      { ...valid.fields[0], x: 101 },
    ]) expect(() => upsertCertificateTemplateSchema.parse({ ...valid, fields: [field] })).toThrow();
  });

  it('rejects WEBP storage keys because the server renderer accepts PNG/JPEG only', () => {
    expect(() => upsertCertificateTemplateSchema.parse({
      ...valid,
      backgroundUrl: 'https://files.etra.sa/certificate-templates/template.webp',
      backgroundKey: 'certificate-templates/template.webp',
    })).toThrow(/PNG|JPEG/);
  });
});
