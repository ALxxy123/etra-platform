/**
 * تهيئة مراقبة الأخطاء (Sentry).
 *
 * ⚠️ يجب أن يُستورد هذا الملف **قبل أي وحدة أخرى** في `main.ts`: الـSDK يُرقِّع
 * وحدات Node (http، express، pg…) لحظة تحميله، فأي وحدة حُمِّلت قبله تفوته
 * تماماً ولا تُرصد أخطاؤها.
 *
 * بلا `SENTRY_DSN` لا يُستدعى `init` إطلاقاً — لا شبكة ولا ترقيع ولا تكلفة،
 * فالتطوير المحلي والاختبارات تعمل كما هي بلا أي إعداد.
 */
import 'dotenv/config';
import * as Sentry from '@sentry/nestjs';
import { join } from 'node:path';
import { readBuildInfo } from './common/build-info';
import { scrubSentryEvent } from './sentry-scrub';

const dsn = process.env.SENTRY_DSN?.trim();

/** هل المراقبة فعّالة فعلاً؟ يستعملها المعالج العام لتفادي عمل بلا فائدة. */
export const sentryEnabled = Boolean(dsn);

function defaultRelease(): string | undefined {
  const { version } = readBuildInfo(join(__dirname, 'build-info.json'));
  return version ? `etra-api@${version}` : undefined;
}

if (dsn) {
  Sentry.init({
    dsn,
    environment:
      process.env.SENTRY_ENVIRONMENT ?? process.env.NODE_ENV ?? 'development',
    // بلا ضبط صريح يُشتقّ من بصمة البناء (`dist/build-info.json`)، فيُعرف
    // أيّ إصدار أدخل الخطأ دون متغيّر يُنسى تحديثه مع كل نشر.
    release: process.env.SENTRY_RELEASE?.trim() || defaultRelease(),
    // ١٠٪ افتراضاً: يكفي لرصد التدهور بلا استهلاك الحصّة المجانية.
    tracesSampleRate: Number(process.env.SENTRY_TRACES_SAMPLE_RATE ?? '0.1'),
    // لا نرسل بيانات المستخدم تلقائياً؛ المعالج العام يُلحق المعرّف فقط.
    dataCollection: {
      userInfo: false,
      cookies: false,
      httpHeaders: {
        request: { deny: ['forwarded', '-ip', 'remote-', 'via', '-user', 'authorization', 'cookie', 'x-api-key'] },
        response: { deny: ['forwarded', '-ip', 'remote-', 'via', '-user', 'authorization', 'set-cookie', 'x-api-key'] },
      },
      httpBodies: [],
      urlQueryParams: { deny: ['forwarded', '-ip', 'remote-', 'via', '-user', 'token', 'jwt', 'api_key', 'apikey'] },
      genAI: { inputs: false, outputs: false },
      databaseQueryData: false,
      graphQL: { document: false, variables: false },
    },
    beforeSend: scrubSentryEvent,
    beforeSendTransaction: scrubSentryEvent,
  });
}
