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

/** معالج أخطاء موحّد لكل الـ backend */
@Catch()
export class AllExceptionsFilter implements ExceptionFilter {
  private readonly logger = new Logger(AllExceptionsFilter.name);

  catch(exception: unknown, host: ArgumentsHost): void {
    const ctx = host.switchToHttp();
    const response = ctx.getResponse<Response>();
    const request = ctx.getRequest<Request>();

    const status =
      exception instanceof HttpException
        ? exception.getStatus()
        : HttpStatus.INTERNAL_SERVER_ERROR;

    const message =
      exception instanceof HttpException
        ? exception.getResponse()
        : 'Internal server error';

    if (status >= 500) {
      this.logger.error(
        `${request.method} ${request.url}`,
        exception instanceof Error ? exception.stack : String(exception),
      );
      // ٥xx فقط: أخطاء المدخلات (4xx) سلوك متوقّع، وإرسالها يُغرق التنبيهات
      // بضجيج فيضيع الخطأ الحقيقي بينها.
      this.report(exception, request);
    }

    response.status(status).json({
      success: false,
      statusCode: status,
      path: request.url,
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
          url: request.url,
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
