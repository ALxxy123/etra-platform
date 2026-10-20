import { describe, expect, it } from 'vitest';
import { publicText, redactContactData } from './privacy';

describe('AI contact redaction across numeral scripts', () => {
  it.each(['+966555123456', '+٩٦٦٥٥٥١٢٣٤٥٦', '+۹۶۶۵۵۵۱۲۳۴۵۶'])(
    'redacts %s in questions, public text and replies',
    (phone) => {
      expect(redactContactData(`اتصل ${phone} الآن`)).toBe(
        'اتصل [redacted-number] الآن',
      );
      expect(publicText(`اتصل ${phone}`, 1200)).toBe('اتصل [redacted-number]');
    },
  );
  it.each(['2026-11-01', '2026-11-01 - 2026-12-01', '2026-11-01T12:00:00Z'])(
    'preserves published schedule %s',
    (date) => {
      expect(redactContactData(date)).toBe(date);
    },
  );
});
