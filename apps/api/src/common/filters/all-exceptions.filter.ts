import {
  ArgumentsHost,
  Catch,
  ExceptionFilter,
  HttpException,
  HttpStatus,
  Logger,
} from '@nestjs/common';
import * as Sentry from '@sentry/nestjs';
import type { Request, Response } from 'express';
import { sentryEnabled } from '../../instrument';
import { monitoringRequestUrl } from '../../sentry-scrub';

/**
 * أخطاء القاعدة المعروفة → ردود مفهومة.
 *
 * بدونها كان كل خرق قيد يصل المستخدم بجملة «Internal server error» وحدها: لا
 * تدلّه على ما فعل، ولا تدلّ المطوّر على موضع العطل إلا بالرجوع للسجلّ. وهذه
 * الأخطاء الثلاثة **مدخلات لا أعطال خادم**، فمكانها ٤xx.
 *
 * ولا يُوسَّع هذا التعيين: ما ليس في القائمة يبقى ٥٠٠ ويُسجَّل ويُرفع للمراقبة.
 * تحويل كل استثناء إلى ٤xx يُسكت التنبيهات ويُطيل عمر العطل الحقيقي.
 */
const PRISMA_FAULTS: Record<string, { status: HttpStatus; message: string }> = {
  P2002: {
    status: HttpStatus.CONFLICT,
    message: 'القيمة مستخدمة مسبقاً',
  },
  P2025: {
    status: HttpStatus.NOT_FOUND,
    message: 'العنصر المطلوب غير موجود',
  },
  P2003: {
    status: HttpStatus.BAD_REQUEST,
    message: 'مرجع غير صالح في البيانات المرسلة',
  },
};

/**
 * يُميَّز خطأ Prisma بالبنية لا بـ`instanceof`: المرشِّح يعمل فوق عميل مولَّد،
 * وقد تتعدّد نسخه في شجرة الاعتماديات فيفشل الفحص بالنوع بينما الكائن صحيح.
 */
function mapPrismaError(
  exception: unknown,
): { status: HttpStatus; message: string } | null {
  if (typeof exception !== 'object' || exception === null) return null;
  const code = (exception as { code?: unknown }).code;
  if (typeof code !== 'string') return null;
  return PRISMA_FAULTS[code] ?? null;
}

/** معالج أخطاء موحّد لكل الـ backend */
@Catch()
export class AllExceptionsFilter implements ExceptionFilter {
  private readonly logger = new Logger(AllExceptionsFilter.name);

  catch(exception: unknown, host: ArgumentsHost): void {
    const ctx = host.switchToHttp();
    const response = ctx.getResponse<Response>();
    const request = ctx.getRequest<Request>();

    const prismaFault = mapPrismaError(exception);

    const status =
      exception instanceof HttpException
        ? exception.getStatus()
        : (prismaFault?.status ?? HttpStatus.INTERNAL_SERVER_ERROR);

    const message =
      exception instanceof HttpException
        ? exception.getResponse()
        : (prismaFault?.message ?? 'Internal server error');

    if (status >= 500) {
      this.logger.error(
        `${request.method} ${monitoringRequestUrl(request.url)}`,
        exception instanceof Error ? exception.stack : String(exception),
      );
      // ٥xx فقط: أخطاء المدخلات (4xx) سلوك متوقّع، وإرسالها يُغرق التنبيهات
      // بضجيج فيضيع الخطأ الحقيقي بينها.
      this.report(exception, request);
    }

    response.status(status).json({
      success: false,
      statusCode: status,
      path: monitoringRequestUrl(request.url),
      timestamp: new Date().toISOString(),
      error: message,
    });
  }

  /**
   * يرفع الخطأ لمنصّة المراقبة مع أقل سياق يكفي لتشخيصه: المسار والمعرّف
   * الداخلي للمستخدم — بلا بريد ولا اسم ولا ترويسات (انظر `scrub` في
   * instrument.ts). لا يُرمى من هنا خطأ أبداً: فشل الإبلاغ يجب ألّا يحوّل
   * خطأ ٥٠٠ إلى انهيار في الاستجابة نفسها.
   */
  private report(exception: unknown, request: Request): void {
    if (!sentryEnabled) return;
    try {
      const user = (request as Request & { user?: { id?: string; role?: string } })
        .user;
      Sentry.withScope((scope) => {
        scope.setContext('request', {
          method: request.method,
          url: monitoringRequestUrl(request.url),
        });
        if (user?.id) scope.setUser({ id: user.id });
        if (user?.role) scope.setTag('role', user.role);
        Sentry.captureException(exception);
      });
    } catch (reportingError) {
      this.logger.warn(
        `تعذّر رفع الخطأ لمنصّة المراقبة: ${String(reportingError)}`,
      );
    }
  }
}
