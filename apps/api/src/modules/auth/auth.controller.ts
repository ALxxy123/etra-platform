import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Post,
  Query,
  Req,
  Res,
} from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import type { Request, Response } from 'express';
import { AUTH } from '@etra/constants';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { Public } from '../../common/decorators/public.decorator';
import { authCookieOptions } from '../../config/cookie-options';
import {
  AcademicEmailNotAllowedException,
  AuthService,
  isOtpChallenge,
  isTotpChallenge,
  type AuthResult,
  type TotpChallenge,
} from './auth.service';
import { TOTP_CHALLENGE_TTL_SECONDS } from './tokens.service';
import { GoogleService } from './google.service';
import {
  BootstrapAdminDto,
  LoginDto,
  RegisterDto,
  RequestResetDto,
  ResendOtpDto,
  ResetPasswordDto,
  TotpLoginDto,
  VerifyOtpDto,
} from './dto/auth.dto';

const REFRESH_COOKIE_MAX_AGE = 7 * 24 * 60 * 60 * 1000;
const GOOGLE_STATE_COOKIE = 'etra_oauth_state';
const GOOGLE_STATE_MAX_AGE = 10 * 60 * 1000;
/**
 * إثبات «اجتاز الخطوة الأولى» بانتظار رمز تطبيق المصادقة. كوكي `httpOnly` لا
 * حقل في الردّ: السكربت لا يراه، ومسار قوقل (إعادة توجيه) يحمله بلا شيء في
 * العنوان — المسار نفسه لكلمة المرور وقوقل.
 */
const TOTP_CHALLENGE_COOKIE = 'etra_totp';

@ApiTags('auth')
@Controller('auth')
export class AuthController {
  constructor(
    private readonly authService: AuthService,
    private readonly google: GoogleService,
  ) {}

  @Public()
  @Post('bootstrap-admin')
  async bootstrapAdmin(
    @Body() dto: BootstrapAdminDto,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    const result = await this.authService.bootstrapAdmin(dto, this.meta(req));
    return this.respondWithSession(res, result);
  }

  /** التسجيل يعيد تحدّي رمز التحقق لا جلسة — الجلسة بعد `verify-otp`. */
  @Public()
  @Throttle({ default: { ttl: 60_000, limit: 10 } })
  @Post('register')
  async register(@Body() dto: RegisterDto, @Req() req: Request) {
    return this.authService.register(dto, this.meta(req));
  }

  /** التحقق من الرمز: هنا تُصدر الجلسة للتسجيل والدخول معاً. */
  @Public()
  @Throttle({ default: { ttl: 60_000, limit: 10 } })
  @HttpCode(HttpStatus.OK)
  @Post('verify-otp')
  async verifyOtp(
    @Body() dto: VerifyOtpDto,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    const result = await this.authService.verifyOtp(dto, this.meta(req));
    if (isTotpChallenge(result)) return this.respondWithTotpChallenge(res, result);
    return this.respondWithSession(res, result);
  }

  /**
   * الخطوة الثانية: رمز تطبيق المصادقة أو رمز استرداد. الحدّ هنا انضباط؛
   * الدفاع الفعلي ضد التخمين قفلُ الحساب بعد محاولات خاطئة (`TotpService`).
   */
  @Public()
  @Throttle({ default: { ttl: 60_000, limit: 10 } })
  @HttpCode(HttpStatus.OK)
  @Post('verify-totp')
  async verifyTotp(
    @Body() dto: TotpLoginDto,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    const challenge = req.cookies?.[TOTP_CHALLENGE_COOKIE] as
      | string
      | undefined;
    const result = await this.authService.verifyTotp(
      challenge,
      dto.code,
      this.meta(req),
    );
    res.clearCookie(TOTP_CHALLENGE_COOKIE, this.cookieOptions());
    return this.respondWithSession(res, result);
  }

  /** حدّ ضيّق: كل نداء يرسل بريداً فعلياً. */
  @Public()
  @Throttle({ default: { ttl: 300_000, limit: 5 } })
  @HttpCode(HttpStatus.OK)
  @Post('resend-otp')
  resendOtp(@Body() dto: ResendOtpDto) {
    return this.authService.resendOtp(dto);
  }

  @Public()
  // حدّ ضيّق ضد تخمين كلمات المرور — الحدّ العام (120/دقيقة) واسع جداً لتسجيل الدخول
  @Throttle({ default: { ttl: 60_000, limit: 10 } })
  @HttpCode(HttpStatus.OK)
  @Post('login')
  async login(
    @Body() dto: LoginDto,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    const result = await this.authService.login(dto, this.meta(req));
    // تحدّي رمز: لا كوكي ولا رمز وصول حتى يُتحقَّق منه
    if (isOtpChallenge(result)) return result;
    if (isTotpChallenge(result)) return this.respondWithTotpChallenge(res, result);
    return this.respondWithSession(res, result);
  }

  @Public()
  @HttpCode(HttpStatus.OK)
  @Post('refresh')
  async refresh(
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    const raw = req.cookies?.[AUTH.REFRESH_COOKIE_NAME] as string | undefined;
    const result = await this.authService.refresh(raw ?? '');
    return this.respondWithSession(res, result);
  }

  @HttpCode(HttpStatus.OK)
  @Post('logout')
  async logout(
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    const raw = req.cookies?.[AUTH.REFRESH_COOKIE_NAME] as string | undefined;
    await this.authService.logout(raw);
    res.clearCookie(AUTH.REFRESH_COOKIE_NAME, this.cookieOptions());
    return { success: true };
  }

  @Get('me')
  me(@CurrentUser() user: unknown) {
    return user;
  }

  /** بداية تدفّق قوقل: نحفظ state في كوكي قصير العمر ثم نحوّل المتصفح. */
  @Public()
  @Throttle({ default: { ttl: 60_000, limit: 20 } })
  @Get('google')
  startGoogle(@Res() res: Response) {
    // المتصفح هنا في تنقّل عادي، فرسالة JSON بحالة 503 تظهر كصفحة خطأ خام.
    // نعيده لصفحة الدخول برسالة مفهومة بدلاً منها.
    if (!this.google.isConfigured) {
      const web = process.env.WEB_ORIGIN?.trim() || 'http://localhost:3000';
      return res.redirect(`${web}/login?google=disabled`);
    }

    const state = this.google.createState();
    res.cookie(GOOGLE_STATE_COOKIE, state, {
      ...this.cookieOptions(GOOGLE_STATE_MAX_AGE),
      // يجب أن يعود مع طلب قوقل القادم من نطاق خارجي
      sameSite: 'lax',
    });
    res.redirect(this.google.authorizeUrl(state));
  }

  /**
   * عودة قوقل. النتيجة **إعادة توجيه** لا JSON: المتصفح هنا في تنقّل عادي.
   * الجلسة تُسلَّم عبر كوكي التجديد فقط — لا رمز وصول في عنوان الصفحة
   * (يُسجَّل في تاريخ المتصفح وسجلات الوسطاء).
   */
  @Public()
  @Get('google/callback')
  async googleCallback(
    @Query('code') code: string | undefined,
    @Query('state') state: string | undefined,
    @Query('error') error: string | undefined,
    @Req() req: Request,
    @Res() res: Response,
  ) {
    const web =
      process.env.WEB_ORIGIN?.trim() || 'http://localhost:3000';
    const expected = req.cookies?.[GOOGLE_STATE_COOKIE] as string | undefined;
    res.clearCookie(GOOGLE_STATE_COOKIE, this.cookieOptions());

    // المستخدم ألغى، أو state مفقود/مختلف ⇒ لا نكمل
    if (error || !code || !state || !expected || state !== expected) {
      return res.redirect(`${web}/login?google=error`);
    }

    try {
      const profile = await this.google.exchangeCode(code);
      const result = await this.authService.loginWithGoogle(
        profile,
        this.meta(req),
      );

      // التحقق بخطوتين مفعّل ⇒ لا جلسة بعد. نعيده لصفحة الدخول وقد فُتحت على
      // شاشة الرمز. البريد وحده في العنوان — لا سرّ فيه، والجلسة لم تُصدر.
      if (isOtpChallenge(result)) {
        const params = new URLSearchParams({
          google: 'otp',
          email: result.email,
          sent: result.emailSent ? '1' : '0',
        });
        return res.redirect(`${web}/login?${params.toString()}`);
      }

      // تطبيق المصادقة مفعّل ⇒ لا جلسة بعد. الإثبات في كوكي، والعنوان لا
      // يحمل إلا إشارة فتح شاشة الرمز.
      if (isTotpChallenge(result)) {
        this.respondWithTotpChallenge(res, result);
        return res.redirect(`${web}/login?google=totp`);
      }

      res.cookie(
        AUTH.REFRESH_COOKIE_NAME,
        result.refreshToken,
        this.cookieOptions(REFRESH_COOKIE_MAX_AGE),
      );
      return res.redirect(`${web}/login?google=ok`);
    } catch (error) {
      // حساب قوقل ببريد جامعي: ليس فشلاً تقنياً بل قاعدة، ولها رسالتها التي
      // تدلّ على المخرج. `google=error` كانت ستقول «تعذّر الدخول، أعد
      // المحاولة» — فيعيد المحاولة بنفس البريد إلى ما لا نهاية.
      if (error instanceof AcademicEmailNotAllowedException) {
        return res.redirect(`${web}/login?google=university`);
      }
      return res.redirect(`${web}/login?google=error`);
    }
  }

  /**
   * حدّ ضيّق كـ`resend-otp`: كل نداء يرسل بريداً فعلياً.
   *
   * الحدّ العام (١٢٠/دقيقة) يعني قصف أي بريد مسجَّل بـ٧٬٢٠٠ رسالة/ساعة —
   * وليس إزعاج الضحية وحدها: يستنزف حصة المُرسِل المدفوعة، وقد يوسم نطاقنا
   * كمُرسِل مزعج فيتعطّل بريد المنصّة كلّه (رموز الدخول والإيصالات والشهادات).
   */
  @Public()
  @Throttle({ default: { ttl: 300_000, limit: 5 } })
  @HttpCode(HttpStatus.OK)
  @Post('request-reset')
  async requestReset(@Body() dto: RequestResetDto) {
    await this.authService.requestPasswordReset(dto.email, true, dto.next);
    // رسالة موحّدة لعدم كشف وجود البريد
    return { message: 'إن كان البريد مسجلاً فستصلك رسالة إعادة التعيين' };
  }

  /**
   * الرمز ٢٥٦ بت مُجزَّأ ووحيد الاستعمال، فالتخمين غير عملي أصلاً — الحدّ هنا
   * انضباط لا دفاع أوّل، ويمنع العبث بالمسار.
   */
  @Public()
  @Throttle({ default: { ttl: 60_000, limit: 10 } })
  @HttpCode(HttpStatus.OK)
  @Post('reset-password')
  async resetPassword(@Body() dto: ResetPasswordDto) {
    await this.authService.resetPassword(dto);
    return { message: 'تم تغيير كلمة المرور بنجاح' };
  }

  // ---- helpers ----

  private respondWithSession(
    res: Response,
    result: AuthResult,
  ): { user: AuthResult['user']; accessToken: string } {
    res.cookie(
      AUTH.REFRESH_COOKIE_NAME,
      result.refreshToken,
      this.cookieOptions(REFRESH_COOKIE_MAX_AGE),
    );
    return { user: result.user, accessToken: result.accessToken };
  }

  private respondWithTotpChallenge(
    res: Response,
    result: TotpChallenge,
  ): { requiresTotp: true } {
    res.cookie(
      TOTP_CHALLENGE_COOKIE,
      result.challengeToken,
      this.cookieOptions(TOTP_CHALLENGE_TTL_SECONDS * 1000),
    );
    return { requiresTotp: true };
  }

  private cookieOptions(maxAge?: number) {
    // الواجهة تُقدَّم من نفس أصل الـAPI ⇒ `lax` يكفي ويحمي من CSRF.
    // إن استُضيفت الواجهة على دومين آخر يلزم COOKIE_SAMESITE=none (مع HTTPS)،
    // وإلا لن يرسل المتصفح كوكي التجديد وستنقطع الجلسة عند كل تحديث صفحة.
    // الخصائص كلها ومبرراتها في `config/cookie-options.ts`.
    return authCookieOptions(process.env, maxAge);
  }

  private meta(req: Request): { userAgent?: string; ipAddress?: string } {
    return {
      userAgent: req.headers['user-agent'],
      ipAddress: req.ip,
    };
  }
}
