import { describe, expect, it, vi } from 'vitest';
import { CertificatesProcessor } from './certificates.processor';
import { RequiredWorkOutstandingError } from './required-work.error';

const job = {
  id: 'job-1',
  data: { enrollmentId: 'e-1', studentId: 's-1', courseId: 'c-1' },
} as never;

describe('CertificatesProcessor', () => {
  it('يتخطّى بهدوء شهادةً تنتظر مهاماً مطلوبة — لا إعادة محاولة', async () => {
    const generate = vi.fn().mockRejectedValue(new RequiredWorkOutstandingError(2));
    const processor = new CertificatesProcessor({ generate } as never);

    await expect(processor.process(job)).resolves.toEqual({ ok: false });
  });

  it('يرمي أي عطل آخر ليعيد الطابور المحاولة', async () => {
    const generate = vi.fn().mockRejectedValue(new Error('pdf failed'));
    const processor = new CertificatesProcessor({ generate } as never);

    await expect(processor.process(job)).rejects.toThrow('pdf failed');
  });
});
