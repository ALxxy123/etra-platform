import { describe, expect, it } from 'vitest';
import { databaseConnection } from './database-tls';

const URL_NO_VERIFY =
  'postgresql://app:pw@db.example:5432/etra?sslmode=no-verify&application_name=etra';
const PEM = '-----BEGIN CERTIFICATE-----\nMIIB\n-----END CERTIFICATE-----\n';

describe('databaseConnection', () => {
  it('بلا شهادة: الاتصال كما هو تماماً', () => {
    expect(databaseConnection(URL_NO_VERIFY, undefined)).toEqual({
      connectionString: URL_NO_VERIFY,
    });
  });

  /**
   * `sslmode=no-verify` يقبل أي شهادة، فمن يعترض الطريق إلى القاعدة (وهي على
   * عنوان عام) يقرأ الاستعلامات وكلمة المرور. بشهادة CA يُتحقَّق من الخادم.
   */
  it('بشهادة: يتحقق من الخادم ويُسقط sslmode الذي كان سيُبطل التحقق', () => {
    const out = databaseConnection(URL_NO_VERIFY, PEM);

    expect(out.ssl).toEqual({ ca: PEM, rejectUnauthorized: true });
    expect(out.connectionString).not.toContain('sslmode');
    expect(out.connectionString).toContain('application_name=etra');
  });

  it('يقبل الشهادة مرمَّزة base64 (لوحات النشر لا تحفظ الأسطر المتعدّدة)', () => {
    const out = databaseConnection(URL_NO_VERIFY, Buffer.from(PEM).toString('base64'));
    expect(out.ssl?.ca).toBe(PEM);
  });

  it('يرفض قيمة ليست شهادة بدل الاتصال بلا تحقق', () => {
    expect(() => databaseConnection(URL_NO_VERIFY, 'not-a-cert')).toThrow(
      /DATABASE_CA_CERT/,
    );
  });
});
