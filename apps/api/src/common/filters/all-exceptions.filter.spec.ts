import {
  BadRequestException,
  HttpStatus,
  Logger,
  ServiceUnavailableException,
} from '@nestjs/common';
import type { ArgumentsHost } from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';
import { AllExceptionsFilter } from './all-exceptions.filter';

/**
 * مضيف طلب مصغَّر: يكفي المرشِّح منه الطلب والاستجابة.
 */
function host(url = '/api/courses') {
  const json = vi.fn();
  const status = vi.fn().mockReturnValue({ json });
  const response = { status };
  const request = { method: 'POST', url };

  return {
    json,
    status,
    host: {
      switchToHttp: () => ({
        getResponse: () => response,
        getRequest: () => request,
      }),
    } as unknown as ArgumentsHost,
  };
}

/** خطأ Prisma كما يصل فعلاً: كائن يحمل `code` نصّياً. */
function prismaError(code: string) {
  return Object.assign(new Error(`prisma ${code}`), { code });
}

describe('AllExceptionsFilter — أخطاء القاعدة المعروفة', () => {
  const filter = new AllExceptionsFilter();

  it('keeps sandbox query content out of error logs and error response paths', () => {
    const log = vi
      .spyOn(Logger.prototype, 'error')
      .mockImplementation(() => {});
    try {
      const ctx = host(
        '/API/Admin/AI-Support/TEST/?question=private-person@example.test',
      );
      filter.catch(new ServiceUnavailableException('safe fallback'), ctx.host);
      expect(JSON.stringify(log.mock.calls)).not.toContain('private-person');
      expect(ctx.json).toHaveBeenCalledWith(
        expect.objectContaining({ path: '/api/admin/ai-support/test' }),
      );
    } finally {
      log.mockRestore();
    }
  });

  it.each([
    ['P2002', HttpStatus.CONFLICT, 'القيمة مستخدمة مسبقاً'],
    ['P2025', HttpStatus.NOT_FOUND, 'العنصر المطلوب غير موجود'],
    ['P2003', HttpStatus.BAD_REQUEST, 'مرجع غير صالح في البيانات المرسلة'],
  ])('%s يردّ %i برسالة مفهومة', (code, expected, message) => {
    const ctx = host();

    filter.catch(prismaError(code as string), ctx.host);

    expect(ctx.status).toHaveBeenCalledWith(expected);
    expect(ctx.json).toHaveBeenCalledWith(
      expect.objectContaining({ success: false, error: message }),
    );
  });

  /**
   * الحارس الأهم: توسيع التعيين حتى يبتلع أخطاء الخادم يُسكت التنبيهات
   * ويُطيل عمر العطل. ما ليس في القائمة يبقى ٥٠٠.
   */
  it('يُبقي الخطأ غير المعروف على ٥٠٠', () => {
    const ctx = host();

    filter.catch(prismaError('P1001'), ctx.host);

    expect(ctx.status).toHaveBeenCalledWith(HttpStatus.INTERNAL_SERVER_ERROR);
    expect(ctx.json).toHaveBeenCalledWith(
      expect.objectContaining({ error: 'Internal server error' }),
    );
  });

  it('يُبقي الخطأ العاري على ٥٠٠', () => {
    const ctx = host();

    filter.catch(new Error('boom'), ctx.host);

    expect(ctx.status).toHaveBeenCalledWith(HttpStatus.INTERNAL_SERVER_ERROR);
  });

  it('لا يمسّ استثناءات HTTP الصريحة', () => {
    const ctx = host();

    filter.catch(new BadRequestException('حقل ناقص'), ctx.host);

    expect(ctx.status).toHaveBeenCalledWith(HttpStatus.BAD_REQUEST);
  });
});
