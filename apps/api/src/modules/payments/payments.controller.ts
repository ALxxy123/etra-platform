import {
  Body,
  Controller,
  ForbiddenException,
  Get,
  Header,
  Headers,
  HttpCode,
  HttpStatus,
  NotFoundException,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
  Req,
  Res,
  UseGuards,
  type RawBodyRequest,
} from '@nestjs/common';
import { OptionalJwtAuthGuard } from '../../common/guards/optional-jwt-auth.guard';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import type { Request, Response } from 'express';
import { PERMISSIONS, type Permission } from '@etra/constants';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { Public } from '../../common/decorators/public.decorator';
import { Permissions } from '../../common/decorators/permissions.decorator';
import { PaymentsService } from './payments.service';
import { ManualPaymentsService } from './manual-payments.service';
import { AbandonedCheckoutService } from './abandoned-checkout.service';
import {
  AdminPaymentsQueryDto,
  CreateCoursePaymentDto,
  CreateSubscriptionDto,
  QuoteDto,
  RefundPaymentDto,
  TabbyEligibilityDto,
} from './dto/payment.dto';
import { ManualOptionsDto, RecordManualPaymentDto } from './dto/manual-payment.dto';

@ApiTags('payments')
@Controller('payments')
export class PaymentsController {
  constructor(
    private readonly payments: PaymentsService,
    private readonly manualPayments: ManualPaymentsService,
    private readonly recovery: AbandonedCheckoutService,
  ) {}

  /**
   * تسعيرة ما سيُدفع، بلا إنشاء دفعة ولا أثر جانبي.
   *
   * وُجد ليُغني السلّة عن طرح الخصم في المتصفّح: خصم الطالب يُحسب على الخادم
   * ولا تعرف الواجهة نسبته، فأي حساب محلّي كان سيعرض سعراً غير الذي يُحاسَب.
   *
   * محدود المعدّل لأنه يقرأ الأسعار والكوبونات: بلا حدّ يصير أداة لاستكشاف
   * أي رموز الكوبونات صالحة بالتجريب.
   */
  @ApiBearerAuth()
  @Throttle({ default: { ttl: 60_000, limit: 20 } })
  @Post('quote')
  @HttpCode(HttpStatus.OK)
  quote(@CurrentUser('id') userId: string, @Body() dto: QuoteDto) {
    return this.payments.quote(userId, dto);
  }

  /**
   * طرق الدفع المتاحة — عامّ لأن صفحة المعسكر تعرض إعلان التقسيط للزائر.
   * المفتاح العام وحده؛ السرّي لا يغادر الخادم.
   *
   * `OptionalJwtAuthGuard`: في الوضع التجريبي تُحسب الإتاحة لبريد الجلسة
   * (حسابات فحص تابي)، و`@Public` وحده لا يملأ المستخدم.
   */
  @Public()
  @UseGuards(OptionalJwtAuthGuard)
  @Get('methods')
  methods(@CurrentUser('email') email?: string) {
    return this.payments.paymentMethods(email);
  }

  /**
   * الفحص المسبق لتابي. محدود المعدّل لسببين: يقرأ الكوبونات (كـ`quote`)،
   * ومفاتيح تابي التجريبية مسقوفة بعشرة جلسات كل عشر ثوانٍ.
   */
  @ApiBearerAuth()
  @Throttle({ default: { ttl: 60_000, limit: 10 } })
  @Post('tabby/eligibility')
  @HttpCode(HttpStatus.OK)
  tabbyEligibility(
    @CurrentUser('id') userId: string,
    @Body() dto: TabbyEligibilityDto,
    @CurrentUser('email') email?: string,
  ) {
    return this.payments.tabbyEligibility(
      userId,
      {
        courseId: dto.courseId,
        couponCode: dto.couponCode,
        phone: dto.phone,
      },
      email,
    );
  }

  /** البريد من الجلسة لا من الجسم: يحصر تابي التجريبي في حسابات الفحص. */
  @ApiBearerAuth()
  @Post('course')
  async payCourse(
    @CurrentUser('id') userId: string,
    @Body() dto: CreateCoursePaymentDto,
    @CurrentUser('email') email?: string,
    @Headers('idempotency-key') idempotencyKey?: string,
  ) {
    const result = await this.payments.createCoursePayment(userId, dto, email, idempotencyKey);
    if (dto.checkoutWhatsAppReminder && result.payment.status === 'PENDING') {
      await this.recovery.recordWhatsAppConsent(userId, result.payment.id, dto.checkoutWhatsAppReminder);
    }
    return result;
  }

  @ApiBearerAuth()
  @Header('Cache-Control', 'private, no-store')
  @Get('checkout-reminder')
  checkoutReminder(@CurrentUser('id') userId: string) {
    return this.recovery.whatsappOption(userId);
  }

  @ApiBearerAuth()
  @Header('Cache-Control', 'private, no-store')
  @Throttle({ default: { ttl: 60_000, limit: 20 } })
  @Get('mine/:id/resume')
  resumeCheckout(@CurrentUser('id') userId: string, @Param('id', ParseUUIDPipe) id: string) {
    return this.recovery.resume(userId, id);
  }

  @ApiBearerAuth()
  @Header('Cache-Control', 'private, no-store')
  @Throttle({ default: { ttl: 60_000, limit: 10 } })
  @Post('mine/:id/resume')
  @HttpCode(HttpStatus.OK)
  refreshCheckout(@CurrentUser('id') userId: string, @Param('id', ParseUUIDPipe) id: string) {
    return this.recovery.resume(userId, id, true);
  }

  /**
   * ⛔ **بيع الاشتراك موقوف.**
   *
   * الاشتراك كان يُباع (٤٩ ريال/شهر، ٤٩٩/سنة) ويُنشئ سجلّاً صحيحاً — **ولا
   * يمنح المشترك الوصول إلى أي محتوى**: `CourseAccessService` يشترط تسجيلاً
   * في الدورة بعينها ولا يفحص الاشتراك، و`hasActiveSubscription` لا تُستدعى
   * إلا لمنع شراء اشتراك ثانٍ. أي أنه يأخذ مالاً متكرّراً مقابل لا شيء،
   * ولا واجهة تُمكّن المشترك من الإلغاء.
   *
   * أُغلق هنا لا في الواجهة وحدها: إخفاء الصفحة لا يمنع نداء المسار مباشرة.
   *
   * **شرط إعادة الفتح** — الاثنان معاً لا أحدهما:
   * ١. `ensureCanAccessCourse` يمنح الوصول لحاملي اشتراك نشط.
   * ٢. شاشة للطالب يرى فيها اشتراكه ويُلغيه (`/subscriptions/mine` و
   *    `DELETE /subscriptions/:id` جاهزان بلا مستهلك).
   *
   * أُغلق وعدد الاشتراكات النشطة **صفر** (٤ معلَّقة لم تُدفع قط)، فلم يتأثّر
   * أحد. والمنطق أسفله (`createSubscriptionPayment`) سليم ويبقى كما هو.
   */
  @ApiBearerAuth()
  @Post('subscription')
  paySubscription(
    @CurrentUser('id') _userId: string,
    @Body() _dto: CreateSubscriptionDto,
  ): never {
    throw new ForbiddenException(
      'الاشتراك غير متاح للشراء حالياً. المعسكرات والورش تُشترى كلٌّ على حدة.',
    );
  }

  /**
   * تقرير دورة حياة روابط الدفع (dry-run قبل تفعيل الإيقاف الحيّ): ما سيُوقف،
   * وما ينتظر التأكيد أو المهلة، وما يحتاج مراجعة، وما استُثني لأنه سُوّي.
   * قراءةٌ من القاعدة وحدها — لا نداء للبوابة.
   */
  @ApiBearerAuth()
  @Permissions(PERMISSIONS.FINANCE_READ)
  @Get('admin/checkout-lifecycle')
  checkoutLifecycleReport() {
    return this.payments.checkoutLifecycleReport();
  }

  @ApiBearerAuth()
  @Permissions(PERMISSIONS.FINANCE_READ)
  @Get('admin/summary')
  adminSummary() {
    return this.payments.adminSummary();
  }

  @ApiBearerAuth()
  @Permissions(PERMISSIONS.FINANCE_READ)
  @Get('admin')
  adminList() {
    return this.payments.listAllForAdmin();
  }

  @ApiBearerAuth()
  @Permissions(PERMISSIONS.FINANCE_READ)
  @Get('admin/page')
  adminPage(@Query() query: AdminPaymentsQueryDto) {
    const { page, pageSize, ...filters } = query;
    return this.payments.listPageForAdmin(page, pageSize, filters);
  }

  /**
   * ما يحتاجه الأدمن ليقرّر قبل الضغط على «استرداد»: الضوابط التي يصطدم بها
   * هذا الاسترداد، وكم استهلك الطالب من المعسكر.
   */
  @ApiBearerAuth()
  @Permissions(PERMISSIONS.FINANCE_READ)
  @Get('admin/:id/refund-context')
  adminRefundContext(@Param('id') id: string) {
    return this.payments.refundContext(id);
  }

  /**
   * تسجيل تحويل بنكي تمّ خارج البوابة. يمنح الوصول ويُصدر الفاتورة والإيصال
   * ويقيّد حصة المرشد — لأنه يمرّ على خطّ التسوية نفسه الذي يمرّ عليه الشراء.
   */
  @ApiBearerAuth()
  @Permissions(PERMISSIONS.FINANCE_RECORD)
  @Post('admin/manual')
  adminRecordManual(
    @Body() dto: RecordManualPaymentDto,
    @CurrentUser('id') actorId: string,
    // قيدُ مبلغٍ دون المستحق قرارُ منحٍ لا قيدُ مال: يُحرَس في الخدمة بـ`access:grant`.
    @CurrentUser('permissions') actorPermissions: Permission[] | undefined,
  ) {
    return this.manualPayments.record(
      {
        studentId: dto.studentId,
        courseId: dto.courseId,
        amount: dto.amount,
        reference: dto.reference,
        transferredAt: dto.transferredAt,
        note: dto.note,
      },
      actorId,
      actorPermissions ?? [],
    );
  }

  @ApiBearerAuth()
  @Permissions(PERMISSIONS.FINANCE_RECORD)
  @Get('admin/manual/options')
  manualOptions(@Query() query: ManualOptionsDto) { return this.manualPayments.options(query.kind, query.q); }

  /**
   * تفاصيل دفعة واحدة وتشخيصها. **بعد** المسارات الثابتة تحت `admin/`
   * عمداً: Nest يطابق بترتيب التصريح، فلو سبقها لابتلع `admin/summary`.
   */
  @ApiBearerAuth()
  @Permissions(PERMISSIONS.FINANCE_READ)
  @Get('admin/:id')
  adminDetail(@Param('id', ParseUUIDPipe) id: string) {
    return this.payments.adminPaymentDetail(id);
  }

  /**
   * الاسترداد داخل النافذة متاح للمالية والأدمن. أمّا **تجاوز الضوابط**
   * (`override`) فيُحرَس داخل الخدمة لا هنا: الديكوريتر يحرس المسار كلّه،
   * والمطلوب حراسة وسيطٍ في جسم الطلب. ومنفّذه يُسجَّل في دفتر التدقيق باسمه.
   */
  /**
   * يصحّح حصة مرشد حُسبت على قيمة البيع في دفعة مموّلة من المحفظة (قبل 1.85.0)
   * إلى النسبة × المدفوع نقداً، ويقيّد الفرق في محفظة المرشد. صلاحية الاسترداد
   * لأنه يُنقص مال المرشد كالعكس تماماً.
   */
  @ApiBearerAuth()
  @Permissions(PERMISSIONS.FINANCE_REFUND)
  @Post('admin/:id/mentor-share-correction')
  adminCorrectMentorShare(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser('id') actorId: string,
  ) {
    return this.payments.correctWalletMentorShare(id, actorId);
  }

  @ApiBearerAuth()
  @Permissions(PERMISSIONS.FINANCE_REFUND)
  @Post('admin/:id/refund')
  adminRefund(
    @Param('id') id: string,
    @Body() dto: RefundPaymentDto,
    @CurrentUser('id') actorId: string,
    @CurrentUser('permissions') actorPermissions: Permission[] | undefined,
  ) {
    return this.payments.refundByAdmin(
      id,
      {
        reason: dto.reason,
        note: dto.note,
        override: dto.override,
        reverseReference: dto.reverseReference,
      },
      actorId,
      actorPermissions ?? [],
    );
  }

  @ApiBearerAuth()
  @Get('mine')
  mine(@CurrentUser('id') userId: string) {
    return this.payments.listMine(userId);
  }

  /**
   * حالة دفعة واحدة لصاحبها — يستطلعها الشراء بدل جلب التاريخ كلّه.
   *
   * ٤٠٤ لدفعة غير موجودة **ولدفعة غيرك سواء**: التمييز بينهما في رمز
   * الاستجابة يكشف وجود دفعات الآخرين. والملكية مفروضة في الاستعلام نفسه.
   */
  @ApiBearerAuth()
  @Get('mine/:id')
  mineById(
    @CurrentUser('id') userId: string,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.payments.findMineById(userId, id);
  }

  /**
   * مزامنة الدفعة مع بوابتها عند العودة من صفحة الدفع (تابي). الملكية في
   * الخدمة كـ`mine/:id`، والمعدّل محدود لأنه ينادي البوابة.
   */
  @ApiBearerAuth()
  @Throttle({ default: { ttl: 60_000, limit: 20 } })
  @Post('mine/:id/sync')
  @HttpCode(HttpStatus.OK)
  syncMine(
    @CurrentUser('id') userId: string,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.payments.syncMine(userId, id);
  }

  /**
   * إشعارات تابي — تُسجَّل بترويسة سرّية (`scripts/tabby-webhook.mjs`).
   * الحالة لا تُقرأ من الجسم بل من واجهة تابي؛ و٤٠٤ لدفعة لم تُحفظ بعد
   * مقصود لتعيد تابي المحاولة.
   */
  @Public()
  @Throttle({ default: { ttl: 60_000, limit: 120 } })
  @HttpCode(HttpStatus.OK)
  @Get('webhooks/tabby')
  tabbyWebhookProbe() {
    return { ok: true };
  }

  @Public()
  @Throttle({ default: { ttl: 60_000, limit: 120 } })
  @HttpCode(HttpStatus.OK)
  @Post('webhooks/tabby')
  async tabbyWebhook(
    @Req() req: RawBodyRequest<Request>,
    @Headers('x-etra-tabby-signature') signature?: string,
  ) {
    const rawBody = req.rawBody?.toString('utf8') ?? '';
    await this.payments.handleWebhook(rawBody, signature, 'TABBY');
    return { received: true };
  }

  /**
   * webhook عام من بوابة الدفع (بدون مصادقة JWT — يُتحقق بتوقيع HMAC على الجسم الخام).
   * StreamPay يرسل الترويسة `x-webhook-signature: t=..,v1=..`.
   */
  /**
   * ردّ تحقق للوحة البوابة: بعض البوابات تتحقق من صلاحية الرابط بطلب GET
   * وتتوقع 2xx قبل السماح بحفظ الـwebhook. لا يكشف شيئاً ولا يغيّر حالة.
   */
  @Public()
  @Throttle({ default: { ttl: 60_000, limit: 60 } })
  @HttpCode(HttpStatus.OK)
  @Get('webhook')
  webhookProbe() {
    return { ok: true };
  }

  @Public()
  @Throttle({ default: { ttl: 60_000, limit: 60 } })
  @HttpCode(HttpStatus.OK)
  @Post('webhook')
  async webhook(
    @Req() req: RawBodyRequest<Request>,
    @Headers('x-webhook-signature') signature?: string,
  ) {
    const rawBody = req.rawBody?.toString('utf8') ?? '';
    await this.payments.handleWebhook(rawBody, signature);
    return { received: true };
  }

  @Public()
  @Get('mock/checkout/:providerPaymentId')
  mockCheckout(
    @Param('providerPaymentId') providerPaymentId: string,
    @Res() res: Response,
  ) {
    this.assertMockGatewayAllowed();
    res.type('html').send(this.mockCheckoutHtml(providerPaymentId));
  }

  @Public()
  @HttpCode(HttpStatus.OK)
  @Post('mock/confirm/:providerPaymentId')
  async confirmMock(
    @Param('providerPaymentId') providerPaymentId: string,
    @Query('status') status: 'paid' | 'failed' = 'paid',
    @Res() res: Response,
  ) {
    this.assertMockGatewayAllowed();
    const payment = await this.payments.confirmMockPayment(
      providerPaymentId,
      status === 'failed' ? 'failed' : 'paid',
    );
    res.redirect(this.payments.resultUrl(payment));
  }

  /** بوابة الدفع الوهمية أداة تطوير — لا تُعرض إطلاقاً على خادم إنتاج */
  private assertMockGatewayAllowed(): void {
    if (process.env.NODE_ENV === 'production') {
      throw new NotFoundException();
    }
  }

  private mockCheckoutHtml(providerPaymentId: string): string {
    const encodedId = encodeURIComponent(providerPaymentId);
    const safeId = providerPaymentId.replace(/[<>&"']/g, '');
    return `<!doctype html>
<html lang="ar" dir="rtl">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>بوابة الدفع التجريبية | ETRA</title>
  <style>
    body { margin: 0; min-height: 100vh; display: grid; place-items: center; font-family: Arial, sans-serif; background: #f7faf8; color: #17211b; }
    main { width: min(92vw, 440px); background: white; border: 1px solid #dfe8e2; border-radius: 12px; padding: 28px; box-shadow: 0 18px 55px rgba(23, 33, 27, .08); }
    h1 { margin: 0 0 10px; font-size: 26px; }
    p { color: #607268; line-height: 1.7; }
    code { direction: ltr; display: block; overflow-wrap: anywhere; background: #f1f5f2; padding: 10px; border-radius: 8px; margin: 16px 0; }
    form { display: grid; gap: 10px; }
    button { border: 0; border-radius: 8px; padding: 12px 16px; font-weight: 700; cursor: pointer; }
    .success { background: #166534; color: white; }
    .failed { background: #fff1f2; color: #be123c; border: 1px solid #fecdd3; }
  </style>
</head>
<body>
  <main>
    <h1>بوابة الدفع التجريبية</h1>
    <p>هذه صفحة دفع وهمية للتطوير والاختبار، ولا تنفّذ أي عملية مالية حقيقية.</p>
    <code>${safeId}</code>
    <form method="post" action="/api/payments/mock/confirm/${encodedId}?status=paid">
      <button class="success" type="submit">تأكيد الدفع</button>
    </form>
    <form method="post" action="/api/payments/mock/confirm/${encodedId}?status=failed">
      <button class="failed" type="submit">محاكاة فشل الدفع</button>
    </form>
  </main>
</body>
</html>`;
  }
}
