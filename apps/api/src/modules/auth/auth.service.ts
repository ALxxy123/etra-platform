import { createHash, randomBytes } from 'node:crypto';
import {
  BadRequestException,
  ConflictException,
  HttpException,
  HttpStatus,
  Injectable,
  Logger,
  ServiceUnavailableException,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import * as argon2 from 'argon2';
import type { User } from '@prisma/client';
import { ROLE_PERMISSIONS, ROLES } from '@etra/constants';
import type { AuthUser } from '@etra/types';
import type {
  BootstrapAdminInput,
  LoginInput,
  RegisterInput,
  ResendOtpInput,
  ResetPasswordInput,
  VerifyOtpInput,
} from '@etra/validators';
import { ACADEMIC_EMAIL_MESSAGE, isAcademicEmail } from '@etra/validators';
import { PrismaService } from '../../database/prisma/prisma.service';
import { MailService } from '../mail/mail.service';
import { passwordResetEmail } from '../mail/mail.templates';
import { SettingsService } from '../settings/settings.service';
import { BadgeDispatcher } from '../badges/badge.dispatcher';
import { TokensService } from './tokens.service';
import { OtpService } from './otp.service';
import { TotpService } from './totp.service';
import type { GoogleProfile } from './google.service';

export interface AuthResult {
  user: AuthUser;
  accessToken: string;
  refreshToken: string;
}

/** ردّ «لم تكتمل المصادقة بعد» — الواجهة تعرض شاشة الرمز عند رؤيته. */
export interface OtpChallenge {
  requiresOtp: true;
  purpose: 'REGISTER' | 'LOGIN';
  email: string;
  /** هل قبِل مزوّد البريد الرسالة فعلاً — يفرّق بين «لم يصل» و«لم يُرسَل». */
  emailSent: boolean;
}

/**
 * الخطوة الأولى اجتيزت والحساب مفعّلٌ عليه تطبيق المصادقة: لا جلسة بعد.
 * `challengeToken` لا يغادر الخادم إلى السكربت — الكونترولر يضعه كوكي
 * `httpOnly` قصيرة العمر، و`verify-totp` يقرؤها.
 */
export interface TotpChallenge {
  requiresTotp: true;
  challengeToken: string;
}

export type LoginOutcome = AuthResult | OtpChallenge | TotpChallenge;

export function isOtpChallenge(result: LoginOutcome): result is OtpChallenge {
  return 'requiresOtp' in result;
}

export function isTotpChallenge(result: LoginOutcome): result is TotpChallenge {
  return 'requiresTotp' in result;
}

/**
 * بريد جامعي حاول أن يصير بريد حساب.
 *
 * صنفٌ خاص لا `BadRequestException` عامّ: مسار قوقل **إعادة توجيه لا JSON**،
 * فالكونترولر يحتاج أن يميّز هذا المنع بالذات ليعيد المستخدم برسالة تدلّه على
 * المخرج، بدل `?google=error` التي تقول «تعذّر الدخول» فتتركه في الفخّ نفسه.
 */
export class AcademicEmailNotAllowedException extends BadRequestException {
  constructor() {
    super(ACADEMIC_EMAIL_MESSAGE);
  }
}

const RESET_TTL_MS = 60 * 60 * 1000; // ساعة واحدة

@Injectable()
export class AuthService {
  private readonly logger = new Logger(AuthService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly tokens: TokensService,
    private readonly config: ConfigService,
    private readonly mail: MailService,
    private readonly otp: OtpService,
    private readonly settings: SettingsService,
    private readonly badges: BadgeDispatcher,
    private readonly totp: TotpService,
  ) {}

  /**
   * التسجيل لا يمنح جلسة مباشرة: يُنشأ الحساب معلّقاً ويُرسل رمز تحقق، فلا
   * يدخل أحد ببريد لا يملكه. الجلسة تُصدر بعد `verifyOtp`.
   */
  async register(
    input: RegisterInput,
    _meta?: { userAgent?: string; ipAddress?: string },
  ): Promise<OtpChallenge> {
    const email = input.email.toLowerCase();
    const existing = await this.prisma.user.findUnique({ where: { email } });
    if (existing) {
      throw new ConflictException('البريد الإلكتروني مستخدم مسبقاً');
    }
    await this.assertUsableAsAccountEmail(email);

    const passwordHash = await argon2.hash(input.password);

    // ننشئ المستخدم + المحفظة في معاملة واحدة، وبروفايل السفير إن لزم
    const user = await this.prisma.user.create({
      data: {
        email,
        passwordHash,
        fullName: input.fullName,
        phone: input.phone,
        role: ROLES.STUDENT,
        status: 'PENDING',
        wallet: { create: {} },
      },
    });

    this.logger.log(`New user registered (pending verification): ${user.id}`);
    const { sent } = await this.otp.issue(user, 'REGISTER');
    return {
      requiresOtp: true,
      purpose: 'REGISTER',
      email: user.email,
      emailSent: sent,
    };
  }

  /**
   * التحقق من الرمز ثم إصدار الجلسة. عند التسجيل يُفعَّل الحساب هنا — وهذه
   * أول لحظة نتأكد فيها أن البريد يخصّ صاحبه فعلاً.
   */
  async verifyOtp(
    input: VerifyOtpInput,
    meta?: { userAgent?: string; ipAddress?: string },
  ): Promise<AuthResult | TotpChallenge> {
    const user = await this.prisma.user.findFirst({
      where: { email: input.email.toLowerCase(), deletedAt: null },
    });
    // لا نكشف عدم وجود البريد — نفس رسالة الرمز الخاطئ
    if (!user) {
      throw new BadRequestException('الرمز غير صحيح أو منتهي الصلاحية');
    }

    // رمز التسجيل لا يعيد إحياء حساب غيّرت الإدارة حالته بعد إصدار الرمز.
    // التسجيل وحده ينتقل من PENDING إلى ACTIVE؛ أما LOGIN فيتطلب حساباً نشطاً.
    //
    // وحسابٌ نشطٌ أصلاً يمرّ في مسار REGISTER: الحكم عليه للرمز لا للحالة.
    // رمزُه مُستهلَك فيردّ `otp.verify` بـ«الرمز غير صحيح أو منتهي الصلاحية»
    // (400). والردّ بـ401 «الحساب غير نشط» كان يكذب — الحساب نشط — ويصنع
    // كاشفاً للحسابات: 401 لمن فُعّل بريده و400 لمن لا وجود له.
    const acceptable =
      input.purpose === 'REGISTER' ? ['PENDING', 'ACTIVE'] : ['ACTIVE'];
    if (!acceptable.includes(user.status)) {
      throw new UnauthorizedException(
        user.status === 'SUSPENDED'
          ? 'الحساب موقوف، تواصل مع الدعم'
          : 'الحساب غير نشط، تواصل مع الدعم',
      );
    }

    await this.otp.verify(user.id, input.purpose, input.code);

    const activated =
      input.purpose === 'REGISTER'
        ? await this.prisma.user.update({
            where: { id: user.id },
            data: {
              status: 'ACTIVE',
              emailVerifiedAt: user.emailVerifiedAt ?? new Date(),
              lastLoginAt: new Date(),
            },
          })
        : await this.prisma.user.update({
            where: { id: user.id },
            data: { lastLoginAt: new Date() },
          });

    if (activated.status === 'SUSPENDED') {
      throw new UnauthorizedException('الحساب موقوف، تواصل مع الدعم');
    }

    // أوسمة إنشاء الحساب تُبثّ عند **التفعيل** لا عند الإنشاء: الحساب يبقى
    // `PENDING` حتى يثبت أن البريد يخصّ صاحبه، ومنح وسام قبلها يعني أوسمة
    // لبريد لم يتحقّق منه أحد.
    if (input.purpose === 'REGISTER') {
      await this.emitAccountCreated(activated.id);
    }

    this.logger.log(`OTP verified (${input.purpose}): ${activated.id}`);
    // رمز البريد لا يُغني عن تطبيق المصادقة: حسابٌ فعّله بعد صدور هذا الرمز
    // يمرّ بالخطوة الثانية كغيره.
    return (
      (await this.totpChallengeFor(activated)) ??
      this.issueSession(activated, meta)
    );
  }

  /**
   * يبثّ حدثَي إنشاء الحساب معاً.
   *
   * حدثان لا واحد: `ACCOUNT_CREATED` لأوسمة «أهلاً بك»، و`EARLY_REGISTRATION`
   * لأوسمة «أول ٥٠ مشتركاً» التي تُقاس بمقياس `REGISTRATION_ORDER`. فصلهما
   * يتيح للإدارة إنشاء النوعين من اللوحة بلا كود، ويمنع اضطرار وسام الترحيب
   * لحمل شرط ترتيب لا يعنيه.
   *
   * `dispatch` لا ترمي أصلاً، لكن `.catch()` هنا حارس صريح: التسجيل يجب
   * ألّا يفشل بسبب وسام مهما حدث في المستقبل.
   */
  /**
   * هل يصلح هذا العنوان بريداً أساسياً لحسابٍ **جديد**؟
   *
   * حارسان لا واحد، لأنهما يمسكان حالتين مختلفتين:
   *
   * 1. `isAcademicEmail` — حكمٌ على شكل النطاق، فيشمل جامعةً لم تُسجَّل عندنا
   *    بعد. (`tvtc.edu.sa` كان «نطاقاً غير مدعوم» يوم وقع فيه أحدهم بالفعل،
   *    فحارسٌ يسأل جدول الجامعات وحده كان سيمرّره.)
   * 2. عنوانٌ هو بالفعل `studentEmail` لحسابٍ آخر — يمسك المعاهد التي لا
   *    ينتهي نطاقها بلاحقة أكاديمية أصلاً، وقد وُثّقت بالإثبات اليدوي.
   *
   * الردّ في الحالة الثانية **نصّ «مستخدم مسبقاً» نفسه** الذي يردّه التسجيل
   * لأي بريد مأخوذ: تمييزه كان سيصنع أداة تكشف بريد أيّ طالبٍ موثَّق.
   *
   * ولا يُستدعى إلا عند إنشاء حساب: الحسابات القائمة ببريد جامعي تدخل كعادتها.
   */
  private async assertUsableAsAccountEmail(email: string): Promise<void> {
    if (isAcademicEmail(email)) {
      throw new AcademicEmailNotAllowedException();
    }

    const usedForVerification = await this.prisma.user.findFirst({
      where: { studentEmail: email },
      select: { id: true },
    });
    if (usedForVerification) {
      throw new ConflictException('البريد الإلكتروني مستخدم مسبقاً');
    }
  }

  private async emitAccountCreated(userId: string): Promise<void> {
    for (const eventType of [
      'ACCOUNT_CREATED',
      'EARLY_REGISTRATION',
    ] as const) {
      await this.badges
        .dispatch({
          userId,
          eventType,
          sourceEventId: `user:${userId}:created`,
        })
        .catch(() => undefined);
    }
  }

  /**
   * إعادة إرسال الرمز. لا يكشف وجود البريد من عدمه — يرجع نفس الرد دائماً،
   * وإلا صار أداة لمعرفة من هو مسجَّل في المنصة.
   */
  async resendOtp(input: ResendOtpInput): Promise<OtpChallenge> {
    const user = await this.prisma.user.findFirst({
      where: { email: input.email.toLowerCase(), deletedAt: null },
    });

    let sent = false;
    if (user && user.status !== 'SUSPENDED') {
      ({ sent } = await this.otp.issue(user, input.purpose));
    }

    return {
      requiresOtp: true,
      purpose: input.purpose,
      email: input.email.toLowerCase(),
      emailSent: sent,
    };
  }

  async bootstrapAdmin(
    input: BootstrapAdminInput,
    meta?: { userAgent?: string; ipAddress?: string },
  ): Promise<AuthResult> {
    const existingAdmin = await this.prisma.user.count({
      where: { role: 'ADMIN', deletedAt: null },
    });
    if (existingAdmin > 0) {
      throw new ConflictException('تم إنشاء حساب مدير مسبقاً');
    }

    const expectedToken = this.config.get<string>('ADMIN_BOOTSTRAP_TOKEN');
    if (expectedToken && input.token !== expectedToken) {
      throw new UnauthorizedException('رمز تهيئة المدير غير صحيح');
    }
    if (
      !expectedToken &&
      this.config.get<string>('NODE_ENV') === 'production'
    ) {
      throw new UnauthorizedException('ADMIN_BOOTSTRAP_TOKEN مطلوب في الإنتاج');
    }

    const email = input.email.toLowerCase();
    const existing = await this.prisma.user.findUnique({ where: { email } });
    if (existing)
      throw new ConflictException('البريد الإلكتروني مستخدم مسبقاً');

    const user = await this.prisma.user.create({
      data: {
        email,
        passwordHash: await argon2.hash(input.password),
        fullName: input.fullName,
        phone: input.phone,
        role: 'ADMIN',
        status: 'ACTIVE',
        wallet: { create: {} },
      },
    });

    this.logger.log(`Bootstrap admin created: ${user.id}`);
    return this.issueSession(user, meta);
  }

  /**
   * هل يلزم هذا المستخدمَ رمزٌ عند الدخول؟ مصدر القرار واحد لمسار كلمة المرور
   * ومسار قوقل معاً، فلا ينفلت أحدهما من البوّابة كما حصل سابقاً.
   *
   * الإدارة مستثناة بقرار مالك المنصة: حسابات الإدارة هنا مربوطة بقوقل بلا
   * كلمة مرور، فتعطّل البريد يقفل اللوحة كلها بلا طريق دخول بديل.
   * المقابل مقبولٌ ما دامت حسابات الإدارة على قوقل (وله تحققه بخطوتين).
   *
   * و`loginOtpExemptAt` إعفاءٌ لحسابٍ بعينه يمنحه الأدمن من اللوحة: بديل
   * دقيق عن تعطيل الإعداد للمنصّة كلها حين يتعذّر على حسابٍ واحد استلام
   * الرمز. يُفحص **بعد** الإدارة وقبل الإعداد العام، فهو استثناءٌ منه لا
   * تابعٌ له — الإعداد مفعّل والحساب المُعفى وحده يمرّ.
   */
  private async requiresLoginOtp(user: User): Promise<boolean> {
    if (user.role === ROLES.ADMIN) return false;
    // تطبيق المصادقة عاملٌ ثانٍ أقوى من البريد؛ طلب الاثنين معاً إزعاج بلا
    // أمان مضاف، ويُعيد اعتماد الدخول على مزوّد البريد.
    if (await this.totp.isEnabled(user.id)) return false;
    if (user.loginOtpExemptAt) return false;
    return this.settings.get('auth.requireLoginOtp');
  }

  async login(
    input: LoginInput,
    meta?: { userAgent?: string; ipAddress?: string },
  ): Promise<LoginOutcome> {
    const user = await this.prisma.user.findFirst({
      where: { email: input.email.toLowerCase(), deletedAt: null },
    });
    if (!user) throw new UnauthorizedException('بيانات الدخول غير صحيحة');

    // حساب أُنشئ عبر قوقل لا كلمة مرور له — نوجّهه بدل «بيانات غير صحيحة»
    // التي تجعله يجرّب كلمات مرور لا وجود لها
    if (!user.passwordHash) {
      throw new UnauthorizedException(
        'هذا الحساب يسجّل الدخول عبر قوقل — استخدم زر «استخدام قوقل»',
      );
    }

    const valid = await argon2.verify(user.passwordHash, input.password);
    if (!valid) throw new UnauthorizedException('بيانات الدخول غير صحيحة');

    if (user.status === 'SUSPENDED') {
      throw new UnauthorizedException('الحساب موقوف، تواصل مع الدعم');
    }

    // حساب لم يُفعَّل بعد: كلمة مروره صحيحة لكنه لم يثبت ملكية بريده —
    // نعيد إرسال رمز التسجيل بدل رفضه برسالة تحيّره
    if (user.status === 'PENDING') {
      const { sent } = await this.otp.issue(user, 'REGISTER');
      return {
        requiresOtp: true,
        purpose: 'REGISTER',
        email: user.email,
        emailSent: sent,
      };
    }

    // التحقق بخطوتين عند الدخول — يُفعَّل/يُعطَّل من إعدادات المنصة
    if (await this.requiresLoginOtp(user)) {
      const { sent } = await this.otp.issue(user, 'LOGIN');
      return {
        requiresOtp: true,
        purpose: 'LOGIN',
        email: user.email,
        emailSent: sent,
      };
    }

    const totpChallenge = await this.totpChallengeFor(user);
    if (totpChallenge) return totpChallenge;

    await this.prisma.user.update({
      where: { id: user.id },
      data: { lastLoginAt: new Date() },
    });

    return this.issueSession(user, meta);
  }

  /**
   * دخول/تسجيل عبر قوقل.
   *
   * البريد غير الموثّق مرفوض تماماً: لو قبلناه لأمكن إنشاء حساب قوقل ببريد
   * شخص آخر والاستيلاء على حسابه هنا، ولو أنشأنا حساباً منفصلاً بدل الربط
   * لاصطدمنا بقيد تفرّد البريد. والرفض لا يضرّ أحداً — حسابات قوقل العادية
   * بريدها موثّق دائماً.
   *
   * ثم المطابقة: `googleId` أولاً (الثابت الذي لا يتغيّر بتغيّر البريد)،
   * فالبريد (ربط بحساب قائم بدل تكراره)، فإنشاء حساب جديد.
   *
   * وإعداد `auth.requireLoginOtp` يسري هنا كما يسري على كلمة المرور: نصّه
   * «عند كل تسجيل دخول»، فاستثناء قوقل منه يجعل الإعداد يكذب على مفعّله —
   * ويترك أي حساب مربوط بقوقل (ومنها حسابات الإدارة) خارج البوّابة كلياً.
   */
  async loginWithGoogle(
    profile: GoogleProfile,
    meta?: { userAgent?: string; ipAddress?: string },
  ): Promise<LoginOutcome> {
    if (!profile.emailVerified) {
      throw new UnauthorizedException(
        'بريد حساب قوقل غير موثّق — فعّله لدى قوقل أو سجّل ببريدك وكلمة مرور',
      );
    }

    const byGoogleId = await this.prisma.user.findUnique({
      where: { googleId: profile.googleId },
    });

    let user =
      byGoogleId ??
      (await this.prisma.user.findFirst({
        where: { email: profile.email, deletedAt: null },
      }));

    if (user && user.deletedAt) {
      throw new UnauthorizedException('هذا الحساب محذوف');
    }

    if (user) {
      /*
       * ⚠️ حساب معلّق = لم يُثبت أحدٌ ملكية بريده بعد، فكلمة مروره كتبها طرفٌ
       * مجهول. مهاجمٌ يسجّل ببريد الضحية ثم تدخل الضحية بقوقل: بلا هذا يُربط
       * الحساب وتبقى كلمة مرور المهاجم فيه، فيدخل بها يوم يُفعَّل الحساب
       * (pre-account takeover). قوقل أثبت الملكية الآن، فالحساب لصاحب البريد
       * وحده: تُمحى كلمة المرور ويُفعَّل.
       */
      const unclaimed = user.status === 'PENDING';
      user = await this.prisma.user.update({
        where: { id: user.id },
        data: {
          googleId: profile.googleId,
          emailVerifiedAt: user.emailVerifiedAt ?? new Date(),
          avatarUrl: user.avatarUrl ?? profile.avatarUrl,
          ...(unclaimed ? { passwordHash: null, status: 'ACTIVE' as const } : {}),
        },
      });
      if (unclaimed) {
        // رموز التسجيل المعلّقة صدرت لمن سجّل لا لمن أثبت البريد.
        await this.prisma.emailOtp.updateMany({
          where: { userId: user.id, consumedAt: null },
          data: { consumedAt: new Date() },
        });
      }
      this.logger.log(`Google login: ${user.id}`);
    } else {
      // الفحص في فرع الإنشاء وحده: حسابٌ قائمٌ ببريد جامعي (أُنشئ قبل هذه
      // القاعدة) يجب أن يظلّ قادراً على الدخول. القاعدة تمنع فخّاً جديداً
      // ولا تطرد من وقع فيه.
      await this.assertUsableAsAccountEmail(profile.email);

      user = await this.prisma.user.create({
        data: {
          email: profile.email,
          googleId: profile.googleId,
          fullName: profile.fullName,
          avatarUrl: profile.avatarUrl,
          role: ROLES.STUDENT,
          // بريد قوقل الموثّق يغني عن رسالة التفعيل
          status: 'ACTIVE',
          emailVerifiedAt: new Date(),
          wallet: { create: {} },
        },
      });
      this.logger.log(`New user via Google: ${user.id}`);
      // بريد قوقل موثَّق أصلاً، فالحساب `ACTIVE` من لحظته ولا مرحلة تفعيل
      // لاحقة يُنتظر عندها البثّ.
      await this.emitAccountCreated(user.id);
    }

    if (user.status === 'SUSPENDED') {
      throw new UnauthorizedException('الحساب موقوف، تواصل مع الدعم');
    }

    // نفس بوّابة كلمة المرور. `lastLoginAt` يُكتب بعدها لا قبلها، وإلا سجّلنا
    // دخولاً لم يكتمل — و`verifyOtp` هو من يكتبه عند اجتياز الرمز.
    if (await this.requiresLoginOtp(user)) {
      // التهدئة (429) تعني أن رمزاً صالحاً أُرسل قبل قليل ولم يُستهلك. مسار
      // قوقل إعادة توجيه لا JSON، فرمي الخطأ هنا يحوّله إلى «فشل الدخول»
      // ويحبس المستخدم رغم أن الرمز في بريده — نمرّره لشاشة الرمز بدلاً منه.
      let sent = false;
      try {
        ({ sent } = await this.otp.issue(user, 'LOGIN'));
      } catch (error) {
        const isCooldown =
          error instanceof HttpException &&
          error.getStatus() === HttpStatus.TOO_MANY_REQUESTS;
        if (!isCooldown) throw error;
      }

      return {
        requiresOtp: true,
        purpose: 'LOGIN',
        email: user.email,
        emailSent: sent,
      };
    }

    // قوقل أثبت الهوية، لكن تطبيق المصادقة بوّابة المنصّة نفسها: حساب قوقل
    // مخترَق (أو جلسة قوقل مفتوحة على جهاز مشترك) لا يكفي لدخول اللوحة.
    const totpChallenge = await this.totpChallengeFor(user);
    if (totpChallenge) return totpChallenge;

    await this.prisma.user.update({
      where: { id: user.id },
      data: { lastLoginAt: new Date() },
    });

    return this.issueSession(user, meta);
  }

  /**
   * الخطوة الثانية: رمز التطبيق (أو رمز استرداد) مقابل إثبات الخطوة الأولى.
   *
   * الحساب يُعاد فحصه هنا لا عند إصدار الإثبات وحده: خمس دقائق تكفي ليوقفه
   * أدمن أو لتُبطَل جلساته (`sessionVersion`)، والإثبات القديم لا يتجاوز ذلك.
   */
  async verifyTotp(
    challengeToken: string | undefined,
    code: string,
    meta?: { userAgent?: string; ipAddress?: string },
  ): Promise<AuthResult> {
    const expired = new UnauthorizedException(
      'انتهت مهلة التحقق — سجّل الدخول من جديد',
    );
    const claim = challengeToken
      ? this.tokens.verifyTotpChallenge(challengeToken)
      : null;
    if (!claim) throw expired;

    const user = await this.prisma.user.findFirst({
      where: { id: claim.userId, deletedAt: null },
    });
    if (
      !user ||
      user.status !== 'ACTIVE' ||
      user.sessionVersion !== claim.sessionVersion
    ) {
      throw expired;
    }

    await this.totp.verifyLogin(user.id, code);

    await this.prisma.user.update({
      where: { id: user.id },
      data: { lastLoginAt: new Date() },
    });
    this.logger.log(`TOTP verified: ${user.id}`);
    return this.issueSession(user, meta);
  }

  private async totpChallengeFor(user: User): Promise<TotpChallenge | null> {
    if (!(await this.totp.isEnabled(user.id))) return null;
    return {
      requiresTotp: true,
      challengeToken: this.tokens.signTotpChallenge(
        user.id,
        user.sessionVersion,
      ),
    };
  }

  async refresh(rawToken: string): Promise<AuthResult> {
    const rotated = await this.tokens.rotateRefreshToken(rawToken);
    if (!rotated) throw new UnauthorizedException('جلسة منتهية، سجّل الدخول');

    const user = await this.prisma.user.findUnique({
      where: { id: rotated.userId },
    });
    if (
      !user ||
      user.deletedAt ||
      user.status !== 'ACTIVE' ||
      user.sessionVersion !== rotated.sessionVersion
    ) {
      throw new UnauthorizedException('جلسة غير صالحة');
    }

    return {
      user: this.toAuthUser(user),
      accessToken: this.tokens.signAccessToken(this.toPayload(user)),
      refreshToken: rotated.newRawToken,
    };
  }

  async logout(rawToken: string | undefined): Promise<void> {
    if (rawToken) await this.tokens.revokeRefreshToken(rawToken);
  }

  /** يولّد رابط إعادة تعيين كلمة المرور ويرسله عبر مزود التسليم المكوّن. */
  /**
   * @param deliver يرسل رسالة «إعادة تعيين كلمة المرور» القياسية. يُمرَّر
   * `false` حين يتولّى المستدعي إرسال رسالة بسياقه هو (قبول طلب الإرشاد)،
   * فلا تصل رسالتان إحداهما بلا سياق.
   */
  async requestPasswordReset(
    email: string,
    deliver = true,
    next?: string,
  ): Promise<{ token: string } | null> {
    if (!this.mail.isConfigured) {
      throw new ServiceUnavailableException(
        'خدمة إعادة تعيين كلمة المرور غير مفعّلة حالياً',
      );
    }

    const user = await this.prisma.user.findFirst({
      where: { email: email.toLowerCase(), deletedAt: null },
    });
    // لا نكشف وجود البريد من عدمه (أمان)
    if (!user) return null;

    const raw = randomBytes(32).toString('hex');
    // إصدار رابط جديد يُبطل ما سبقه: بدونه تتعايش عدّة روابط صالحة للمستخدم
    // نفسه، فيكفي تسريب أقدمها (بريد مُعاد توجيهه، جهاز مشترك) لاختطاف الحساب
    // رغم أن صاحبه طلب رابطاً أحدث. المعاملة تضمن ألّا تمرّ لحظة بلا رمز حيّ.
    await this.prisma.$transaction([
      this.prisma.passwordResetToken.updateMany({
        where: { userId: user.id, usedAt: null },
        data: { usedAt: new Date() },
      }),
      this.prisma.passwordResetToken.create({
        data: {
          userId: user.id,
          token: createHash('sha256').update(raw).digest('hex'),
          expiresAt: new Date(Date.now() + RESET_TTL_MS),
        },
      }),
    ]);
    if (deliver) await this.deliverPasswordResetEmail(user.email, raw, next);
    return { token: raw };
  }

  async resetPassword(input: ResetPasswordInput): Promise<void> {
    const tokenHash = createHash('sha256').update(input.token).digest('hex');
    const record = await this.prisma.passwordResetToken.findUnique({
      where: { token: tokenHash },
    });
    if (!record || record.usedAt || record.expiresAt <= new Date()) {
      throw new UnauthorizedException('رابط إعادة التعيين غير صالح أو منتهٍ');
    }

    const passwordHash = await argon2.hash(input.password);
    await this.prisma.$transaction(async (tx) => {
      // Hashing can overlap another reset or token expiry. Claim the live token
      // in the transaction so only its winner can change the password.
      const now = new Date();
      const claimed = await tx.passwordResetToken.updateMany({
        where: { id: record.id, usedAt: null, expiresAt: { gt: now } },
        data: { usedAt: now },
      });
      if (claimed.count !== 1) {
        throw new UnauthorizedException('رابط إعادة التعيين غير صالح أو منتهٍ');
      }
      await tx.user.update({
        where: { id: record.userId },
        data: { passwordHash, sessionVersion: { increment: 1 } },
      });
      // إبطال كل جلسات المستخدم بعد تغيير كلمة المرور
      await tx.refreshToken.updateMany({
        where: { userId: record.userId, revokedAt: null },
        data: { revokedAt: now },
      });
    });
  }

  private async issueSession(
    user: User,
    meta?: { userAgent?: string; ipAddress?: string },
  ): Promise<AuthResult> {
    const accessToken = this.tokens.signAccessToken(this.toPayload(user));
    const refreshToken = await this.tokens.issueRefreshToken(
      user.id,
      meta,
      user.sessionVersion,
    );
    return { user: this.toAuthUser(user), accessToken, refreshToken };
  }

  private toPayload(user: User) {
    return {
      sub: user.id,
      sessionVersion: user.sessionVersion,
      email: user.email,
      role: user.role,
      fullName: user.fullName,
    };
  }

  private toAuthUser(user: User): AuthUser {
    return {
      id: user.id,
      email: user.email,
      role: user.role,
      fullName: user.fullName,
      permissions: ROLE_PERMISSIONS[user.role],
    };
  }

  /**
   * رابط تعيين كلمة المرور من رمز خام. عامّ لأن مسارات أخرى تُصدر الرمز ثم
   * ترسله برسالة سياقها مختلف — قبول طلب الإرشاد مثلاً يرحّب بالمرشد بدل أن
   * يخبره أن أحداً طلب إعادة تعيين.
   */
  passwordResetUrl(token: string, next?: string): string {
    const webOrigin =
      this.config.get<string>('WEB_ORIGIN') ?? 'http://localhost:3000';
    const resetUrl = new URL(
      this.config.get<string>('PASSWORD_RESET_URL') ??
        `${webOrigin}/reset-password`,
    );
    resetUrl.searchParams.set('token', token);
    if (next && /^\/bootcamps\/[a-zA-Z0-9\u0600-\u06ff_-]+$/.test(next) && next.length <= 240) {
      resetUrl.searchParams.set('next', next);
    }
    return resetUrl.toString();
  }

  private async deliverPasswordResetEmail(
    email: string,
    token: string,
    next?: string,
  ): Promise<void> {
    const delivered = await this.mail.send(
      passwordResetEmail(email, this.passwordResetUrl(token, next)),
    );
    if (!delivered) {
      // لا نُبقي المستخدم ينتظر رسالة لن تصل
      throw new ServiceUnavailableException(
        'تعذر إرسال رابط إعادة تعيين كلمة المرور حالياً',
      );
    }
  }
}
