import { Injectable, Logger, type OnApplicationBootstrap } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { tabbyQaEmails } from '../config/env.validation';
import { describeMailChain, mailProviderChain } from '../modules/mail/mail.service';

/**
 * تقرير حالة التكاملات عند الإقلاع.
 *
 * سبب وجوده: كل تكامل هنا يُفعَّل بمتغيّر بيئة، وكلها **تفشل بصمت** حين
 * تغيب — الرفع يردّ «غير مهيّأ»، والمراقبة لا ترسل، والرسائل لا تخرج. وحتى
 * لو ضُبطت، فمتغيّرات البيئة تُقرأ عند الإقلاع وحده، فتعديلها بلا إعادة
 * تشغيل لا يصل العملية العاملة.
 *
 * فبلا هذا السطر كان السؤال «هل وصل المفتاح؟» يحتاج محاولة حقيقية بحساب
 * مصرَّح له. الآن يجيب عنه السجل مباشرة بعد كل نشر.
 *
 * ⚠️ يطبع **حالة** لا **قيماً**: أسماء حاويات ونطاقات عامة فقط. لا مفتاح
 * ولا سرّ ولا جزء منه — السجلات تُقرأ من لوحة الاستضافة ومن أي أداة تجمعها.
 */
@Injectable()
export class StartupReportService implements OnApplicationBootstrap {
  private readonly logger = new Logger('Startup');

  constructor(private readonly config: ConfigService) {}

  private has(...keys: string[]): boolean {
    return keys.some((key) => Boolean(this.config.get<string>(key)?.trim()));
  }

  /** سلسلة مزوّدي البريد بالأسماء فقط، وتحذير إن لم يكن لها احتياطي. */
  private mailState(): string {
    const chain = mailProviderChain((key) => this.config.get<string>(key));
    if (chain.length === 0) return '⚠ معطّل — لا رموز تحقق ولا إيصالات';
    if (chain.length === 1) return `مهيّأ · ${describeMailChain(chain)} · ⚠ بلا مزوّد احتياطي`;
    return `مهيّأ · ${describeMailChain(chain)} (تحويل تلقائي)`;
  }

  /** يُظهر مضيف الرابط فقط — لا مساره ولا معاملاته. */
  private host(...keys: string[]): string | null {
    for (const key of keys) {
      const value = this.config.get<string>(key)?.trim();
      if (!value) continue;
      try {
        return new URL(value).host;
      } catch {
        return value.slice(0, 40);
      }
    }
    return null;
  }

  /**
   * الحالة والوضع ومن يراه — لا قيمة مفتاح ولا بريد (يُطبع عدد القائمة).
   * نسيان إعادة تسجيل الـwebhook بمفتاح الإنتاج أشيع أخطاء الإطلاق عند تابي.
   */
  private tabbyState(): string {
    const enabled = this.config.get<boolean | string>('TABBY_ENABLED');
    if (
      !(enabled === true || enabled === 'true') ||
      !this.has('TABBY_SECRET_KEY') ||
      !this.has('TABBY_PUBLIC_KEY')
    ) {
      return 'معطّل';
    }
    const live = this.config.get<string>('TABBY_MODE') === 'live';
    const audience = live
      ? 'حيّ · للجميع'
      : `تجريبي · لحسابات الفحص (${tabbyQaEmails(this.config.get<string>('TABBY_QA_EMAILS')).length})`;
    return this.has('TABBY_WEBHOOK_SECRET')
      ? `مهيّأ · ${audience} · سرّ webhook مضبوط`
      : `⚠ مهيّأ · ${audience} · بلا سرّ webhook — كل إشعار يُرفض`;
  }

  onApplicationBootstrap(): void {
    const storageReady = this.has('R2_ENDPOINT', 'R2_ACCOUNT_ID') &&
      this.has('R2_ACCESS_KEY_ID') &&
      this.has('R2_SECRET_ACCESS_KEY');
    const publicHost = this.host('R2_PUBLIC_URL', 'R2_PUBLIC_BASE_URL');
    const bucket =
      this.config.get<string>('R2_BUCKET_NAME') ??
      this.config.get<string>('R2_BUCKET') ??
      'etra-files';

    const rows: Array<[string, string]> = [
      [
        'التخزين (R2)',
        storageReady
          ? `مهيّأ · ${bucket} → ${publicHost ?? '⚠ بلا نطاق عرض'}`
          : 'معطّل — الرفع سيردّ «غير مهيّأ»',
      ],
      [
        'الفيديو (Bunny)',
        !this.has('BUNNY_STREAM_API_KEY')
          ? 'معطّل'
          : this.has('BUNNY_STREAM_TOKEN_KEY')
            ? 'مهيّأ · روابط تشغيل موقّعة'
            : // بلا مفتاح التوقيع يُسلَّم رابط التضمين الخام: يعمل لأي أحد
              // وإلى الأبد، فمشترٍ واحد يكفي لتوزيع مقاطع المعسكر.
              '⚠ مهيّأ · روابط تشغيل غير موقّعة (دائمة ويمكن مشاركتها)',
      ],
      [
        'بوابة الدفع',
        `${this.config.get<string>('PAYMENT_GATEWAY') ?? 'mock'} · ` +
          (this.has('STREAMPAY_WEBHOOK_SECRET')
            ? 'سرّ webhook مضبوط'
            : '⚠ بلا سرّ webhook — كل حدث يُرفض'),
      ],
      ['تقسيط تابي', this.tabbyState()],
      [
        'البريد',
        this.mailState(),
      ],
      [
        'قناة الرسائل',
        this.config.get<string>('MESSAGE_CHANNEL_PROVIDER') ?? 'none',
      ],
      [
        'مراقبة الأخطاء',
        this.has('SENTRY_DSN') ? 'مهيّأة' : 'معطّلة',
      ],
      ['البحث (Meili)', this.has('MEILI_HOST') ? 'مهيّأ' : 'احتياطي على القاعدة'],
      ['الطوابير (Redis)', this.has('REDIS_URL') ? 'مهيّأ' : 'معطّل'],
      ['دخول قوقل', this.has('GOOGLE_CLIENT_ID') ? 'مهيّأ' : 'معطّل'],
      [
        'Discord',
        this.has('DISCORD_CLIENT_ID') &&
        this.has('DISCORD_CLIENT_SECRET') &&
        this.has('DISCORD_REDIRECT_URI') &&
        this.has('DISCORD_BOT_TOKEN')
          ? 'مهيّأ'
          : this.has('DISCORD_CLIENT_ID', 'DISCORD_BOT_TOKEN')
            ? '⚠ ناقص — يلزم CLIENT_ID وCLIENT_SECRET وREDIRECT_URI وBOT_TOKEN'
            : 'معطّل',
      ],
    ];

    const width = Math.max(...rows.map(([label]) => label.length));
    this.logger.log('حالة التكاملات:');
    for (const [label, state] of rows) {
      this.logger.log(`  ${label.padEnd(width)}  ${state}`);
    }
  }
}
