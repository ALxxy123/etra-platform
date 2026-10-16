import type { VerifiedStudentsQueryDto } from './dto/student-verification.dto';
import { randomInt } from 'node:crypto';
import {
  BadRequestException,
  HttpException,
  HttpStatus,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import * as argon2 from 'argon2';
import type { Prisma, StudentVerificationAction } from '@prisma/client';
import { PrismaService } from '../../database/prisma/prisma.service';
import { MailService } from '../mail/mail.service';
import { studentVerificationOtpEmail } from '../mail/mail.templates';
import { NotificationsService } from '../notifications/notifications.service';
import { SettingsService } from '../settings/settings.service';
import { expiryFrom, isStudentActive } from './student-status';
import {
  validateStudentProof,
  type StudentProofUpload,
} from './student-proof-file';
import {
  findUniversity,
  normalizeDomains,
  normalizeEmail,
} from './university-domain';

/**
 * التوثيق الطلابي الجامعي.
 *
 * الثوابت والسلوك منسوخة عمداً من `auth/otp.service.ts` — نفس المهلة ونفس
 * حدّ المحاولات ونفس التهدئة ونفس **الرسالة الواحدة لكل حالات الفشل**. أي
 * تباعد بينهما يعني تجربتين مختلفتين لنفس الفعل في نفس المنصة.
 */

/** عمر الرمز — قصير كفاية ليقلّ خطر التقاطه، وطويل كفاية لبريد جامعي بطيء. */
const OTP_TTL_MS = 10 * 60 * 1000;
/** أقصى محاولات خاطئة قبل إبطال الرمز — يمنع تخمين مليون احتمال. */
const MAX_ATTEMPTS = 5;
/**
 * أقل فاصل بين طلبَي إرسال. أي تغيير هنا يجب أن يقابله تغيير
 * `RESEND_COOLDOWN_SECONDS` في واجهة إدخال الرمز.
 */
const RESEND_COOLDOWN_MS = 2 * 60 * 1000;

/**
 * رسالة واحدة لكل حالات الفشل.
 *
 * التمييز بينها يحوّل المسار إلى أداة استكشاف: «هذا البريد مستخدم» تكشف من
 * سجّل في المنصة، و«لا رمز معلّق» تكشف من طلب توثيقاً. السبب الحقيقي يُكتب
 * في سجلّ التدقيق للأدمن ولا يُعاد للمستخدم أبداً.
 */
const INVALID = 'الرمز غير صحيح أو منتهي الصلاحية';

type VerificationGrant = {
  userId: string;
  universityId?: string;
  studentEmail?: string;
  method: 'UNIVERSITY_EMAIL' | 'MANUAL_PROOF';
  action: StudentVerificationAction;
};

@Injectable()
export class StudentVerificationService {
  private readonly logger = new Logger(StudentVerificationService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly mail: MailService,
    private readonly notifications: NotificationsService,
    private readonly settings: SettingsService,
  ) {}

  // ───────────────────────────── قراءات المستخدم ─────────────────────────────

  /** الجامعات المدعومة — **بلا نطاقاتها**: تلك سطح استكشاف لا داعي لكشفه. */
  listUniversities() {
    return this.prisma.university.findMany({
      where: { active: true, deletedAt: null },
      select: { id: true, name: true, slug: true },
      orderBy: { name: 'asc' },
    });
  }

  /**
   * تفاصيل برنامج خصم الطالب — **للعرض فقط**.
   *
   * `myStatus` يكتم النسبة عن غير الموثَّق عمداً (لا نُشهر ما لا يستحقّه بعد)،
   * فبقي الطالب لا يعرف ما يكسبه قبل أن يوثّق، ولا يعرف مشتري المعسكر أن له
   * خصماً أصلاً. هذا المسار يجيب عن «ما هذا البرنامج؟» لا عن «ما حالتي؟».
   *
   * ⚠️ **لا يمنح خصماً ولا يُحسب منه سعر.** المبلغ المستحقّ كلّه من
   * `PricingService` على الخادم عند كل شراء؛ وهذه أرقام تُعرض نصّاً.
   * ولذلك يبقى `finance.studentDiscountPct` بـ`publicRead: false` في كتالوج
   * الإعدادات: كشفه هناك يغري بحساب السعر في المتصفّح فيفترق الرقمان.
   */
  async programDetails() {
    const [discountPct, verificationMonths, universities] = await Promise.all([
      this.settings.get('finance.studentDiscountPct'),
      this.settings.get('student.verificationMonths'),
      this.prisma.university.findMany({
        where: { active: true, deletedAt: null },
        // بلا `slug` ولا نطاقات: تلك سطح استكشاف لا داعي لكشفه للعرض.
        select: { id: true, name: true },
        orderBy: { name: 'asc' },
      }),
    ]);

    return { discountPct, verificationMonths, universities };
  }

  /** حالة التوثيق الحالية لهذا المستخدم. */
  async myStatus(userId: string) {
    const user = await this.prisma.user.findFirst({
      where: { id: userId, deletedAt: null },
      select: {
        studentEmail: true,
        studentVerifiedAt: true,
        studentVerifiedUntil: true,
        studentVerificationMethod: true,
        studentUniversity: { select: { id: true, name: true } },
      },
    });
    if (!user) throw new NotFoundException('المستخدم غير موجود');

    const pendingProof = await this.prisma.studentProofRequest.findFirst({
      where: { userId, status: 'PENDING' },
      orderBy: { createdAt: 'desc' },
      select: { id: true, createdAt: true, universityNameRaw: true },
    });

    return {
      verified: isStudentActive(user),
      studentEmail: user.studentEmail,
      verifiedAt: user.studentVerifiedAt,
      verifiedUntil: user.studentVerifiedUntil,
      method: user.studentVerificationMethod,
      university: user.studentUniversity,
      // نسبة الخصم تُعرض للموثَّق فقط — لا نُشهر رقماً تجارياً لغير المستحق.
      discountPct: isStudentActive(user)
        ? await this.settings.get('finance.studentDiscountPct')
        : 0,
      pendingProof,
    };
  }

  // ─────────────────────────────── مسار الرمز ───────────────────────────────

  /**
   * يطلب رمزاً للبريد الجامعي.
   *
   * ⚠️ النطاق غير المدعوم **ليس خطأ**: يُردّ `supported: false` بحالة ٢٠٠،
   * لأنه فرعُ «ارفع إثباتاً» لا فشلٌ. رميه استثناءً كان سيجعل الواجهة تعرض
   * رسالة حمراء لمن جامعته غير مسجّلة بعد — وهو ليس ذنبه.
   */
  async requestOtp(
    userId: string,
    rawEmail: string,
  ): Promise<{ supported: boolean; sent: boolean; universityName?: string }> {
    const email = normalizeEmail(rawEmail);

    const user = await this.prisma.user.findFirst({
      where: { id: userId, deletedAt: null },
      select: {
        id: true,
        email: true,
        fullName: true,
        studentVerifiedAt: true,
        studentVerifiedUntil: true,
      },
    });
    if (!user) throw new NotFoundException('المستخدم غير موجود');

    if (isStudentActive(user)) {
      throw new BadRequestException('حسابك موثَّق كطالب بالفعل');
    }

    const universities = await this.prisma.university.findMany({
      where: { active: true, deletedAt: null },
      select: { id: true, name: true, acceptedDomains: true },
    });
    const university = findUniversity(email, universities);

    if (!university) {
      await this.audit({
        userId,
        action: 'DOMAIN_CHECKED',
        universityEmail: email,
        success: false,
        detail: 'unsupported_domain',
      });
      return { supported: false, sent: false };
    }

    /*
     * بريد جامعي واحد لكل حساب.
     *
     * الردّ عند كونه مأخوذاً هو **نفس ردّ النجاح شكلاً** ولا يذكر السبب:
     * «هذا البريد مستخدم» تحوّل المسار إلى أداة تكشف من سجّل في المنصة.
     * والسبب الحقيقي في سجلّ التدقيق للأدمن.
     */
    const taken = await this.prisma.user.findFirst({
      where: { studentEmail: email, id: { not: userId } },
      select: { id: true },
    });
    if (taken) {
      await this.audit({
        userId,
        action: 'OTP_REQUESTED',
        universityEmail: email,
        universityId: university.id,
        success: false,
        detail: 'email_taken',
      });
      this.logger.warn(
        `محاولة توثيق ببريد جامعي مأخوذ: ${email} من المستخدم ${userId}`,
      );
      return { supported: true, sent: true, universityName: university.name };
    }

    // تهدئة: كل نداء يرسل بريداً حقيقياً، وبدونها تصير المنصة أداة إزعاج.
    const recent = await this.prisma.studentEmailOtp.findFirst({
      where: { userId, consumedAt: null },
      orderBy: { createdAt: 'desc' },
    });
    if (
      recent &&
      Date.now() - recent.createdAt.getTime() < RESEND_COOLDOWN_MS
    ) {
      const wait = Math.ceil(
        (RESEND_COOLDOWN_MS - (Date.now() - recent.createdAt.getTime())) / 1000,
      );
      throw new HttpException(
        `انتظر ${wait} ثانية قبل طلب رمز جديد`,
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }

    // رقم عشوائي آمن تشفيرياً — Math.random قابل للتنبؤ ولا يُستخدم لأسرار
    const code = String(randomInt(0, 1_000_000)).padStart(6, '0');

    await this.prisma.$transaction([
      // استهلاك ما سبق: لا يبقى رمزان صالحان في وقت واحد.
      this.prisma.studentEmailOtp.updateMany({
        where: { userId, consumedAt: null },
        data: { consumedAt: new Date() },
      }),
      this.prisma.studentEmailOtp.create({
        data: {
          userId,
          universityId: university.id,
          universityEmail: email,
          codeHash: await argon2.hash(code),
          expiresAt: new Date(Date.now() + OTP_TTL_MS),
        },
      }),
    ]);

    const sent = await this.mail.send(
      studentVerificationOtpEmail({
        to: email,
        fullName: user.fullName,
        code,
        universityName: university.name,
        minutes: OTP_TTL_MS / 60_000,
        resendMinutes: RESEND_COOLDOWN_MS / 60_000,
      }),
    );
    if (!sent) {
      this.logger.error(
        `تعذّر إرسال رمز التوثيق الطلابي إلى ${email} — مزوّد البريد غير مهيّأ أو رفض الرسالة`,
      );
    }

    await this.audit({
      userId,
      action: 'OTP_REQUESTED',
      universityEmail: email,
      universityId: university.id,
      success: sent,
    });

    return { supported: true, sent, universityName: university.name };
  }

  /** يتحقّق من الرمز ويُفعّل التوثيق. */
  async verifyOtp(
    userId: string,
    code: string,
  ): Promise<{ verifiedUntil: Date }> {
    const otp = await this.prisma.studentEmailOtp.findFirst({
      where: { userId, consumedAt: null },
      orderBy: { createdAt: 'desc' },
    });

    const invalid = new BadRequestException(INVALID);
    if (!otp) {
      await this.audit({
        userId,
        action: 'OTP_FAILED',
        success: false,
        detail: 'no_pending_otp',
      });
      throw invalid;
    }

    if (otp.expiresAt < new Date()) {
      await this.consume(otp.id);
      await this.audit({
        userId,
        action: 'OTP_FAILED',
        universityEmail: otp.universityEmail,
        success: false,
        detail: 'expired',
      });
      throw invalid;
    }

    if (otp.attempts >= MAX_ATTEMPTS) {
      await this.consume(otp.id);
      await this.audit({
        userId,
        action: 'OTP_FAILED',
        universityEmail: otp.universityEmail,
        success: false,
        detail: 'max_attempts',
      });
      throw new BadRequestException('تجاوزت عدد المحاولات — اطلب رمزاً جديداً');
    }

    if (!(await argon2.verify(otp.codeHash, code.trim()))) {
      await this.prisma.studentEmailOtp.update({
        where: { id: otp.id },
        data: { attempts: { increment: 1 } },
      });
      await this.audit({
        userId,
        action: 'OTP_FAILED',
        universityEmail: otp.universityEmail,
        success: false,
        detail: 'wrong_code',
      });
      throw invalid;
    }

    await this.consume(otp.id);

    return this.grant({
      userId,
      universityId: otp.universityId,
      studentEmail: otp.universityEmail,
      method: 'UNIVERSITY_EMAIL',
      action: 'OTP_VERIFIED',
    });
  }

  // ───────────────────────── مسار الإثبات اليدوي ─────────────────────────

  /**
   * رفع إثبات لجامعة غير مدعومة أو تعذّر توثيق بريدها.
   *
   * طلب معلّق واحد لكل مستخدم: طلبان يعنيان مراجعتين لنفس الشخص، وأدمن يبتّ
   * في أحدهما ولا يدري بالآخر.
   *
   * ⚠️ الوثيقة تُحفظ **خاصّةً في القاعدة** مع الطلب. كانت تُرفع إلى الحاوية
   * العامة فيفتحها كل من وصله رابطها بلا انتهاء — وهي بطاقة هوية جامعية،
   * والواجهة تَعِد صاحبها بأنها «لا تُنشر».
   */
  async submitProof(
    userId: string,
    input: {
      universityName?: string;
      universityEmail?: string;
    },
    file: StudentProofUpload | undefined,
  ) {
    const proof = validateStudentProof(file);

    const pending = await this.prisma.studentProofRequest.findFirst({
      where: { userId, status: 'PENDING' },
      select: { id: true },
    });
    if (pending) {
      throw new BadRequestException('لديك طلب قيد المراجعة بالفعل');
    }

    const request = await this.prisma.studentProofRequest.create({
      data: {
        userId,
        universityNameRaw: input.universityName?.trim() || null,
        universityEmail: input.universityEmail
          ? normalizeEmail(input.universityEmail)
          : null,
        // الطلب وملفه في كتابة واحدة: لا طلب بلا وثيقة ولا وثيقة يتيمة.
        file: { create: proof },
      },
      // الردّ للطالب بلا بايتات الوثيقة (العلاقة لا تُحمَّل افتراضياً).
    });

    await this.audit({
      userId,
      action: 'PROOF_SUBMITTED',
      universityEmail: request.universityEmail ?? undefined,
      success: true,
    });

    // الأدمن لا يفتح طابور المراجعة إلا إن علم أن فيه شيئاً.
    await this.notifications
      .notifyAdmins({
        type: 'SYSTEM',
        title: 'طلب توثيق طلابي جديد',
        message: request.universityNameRaw ?? 'طلب بإثبات مرفوع',
        data: { requestId: request.id },
      })
      .catch(() => undefined);

    return request;
  }

  // ──────────────────────────────── الإدارة ────────────────────────────────

  listProofRequests(status?: 'PENDING' | 'APPROVED' | 'REJECTED') {
    return this.prisma.studentProofRequest.findMany({
      where: { status },
      include: {
        user: { select: { id: true, fullName: true, email: true } },
        university: { select: { name: true } },
        // نوع الوثيقة وحده لا بايتاتها — تُجلب منفردة عبر `proofFile`.
        file: { select: { contentType: true } },
      },
      orderBy: { createdAt: 'desc' },
      take: 200,
    });
  }

  /** وثيقة إثبات طلبٍ بعينه — للأدمن وحده، عبر مسارٍ لا يُخزَّن مؤقتاً. */
  async proofFile(
    requestId: string,
  ): Promise<{ contentType: string; data: Buffer }> {
    const file = await this.prisma.studentProofFile.findUnique({
      where: { requestId },
    });
    if (!file) throw new NotFoundException('لا وثيقة محفوظة لهذا الطلب');
    return { contentType: file.contentType, data: Buffer.from(file.data) };
  }

  /**
   * البتّ في طلب إثبات.
   *
   * القبول وكتابة صفة الطالب في معاملة واحدة. مسار الرمز والإثبات يشتركان
   * في `writeVerification` و`completeGrant` لتوحيد المنح والإشعارات،
   * ولا يُرسل إشعار القبول إلا بعد نجاح المعاملة.
   */
  async reviewProof(
    adminId: string,
    requestId: string,
    input: { approve: boolean; note?: string },
  ) {
    const request = await this.prisma.studentProofRequest.findUnique({
      where: { id: requestId },
    });
    if (!request) throw new NotFoundException('الطلب غير موجود');
    if (request.status !== 'PENDING') {
      throw new BadRequestException('بُتّ في هذا الطلب مسبقاً');
    }

    const params: VerificationGrant = {
      userId: request.userId,
      universityId: request.universityId ?? undefined,
      studentEmail: request.universityEmail ?? undefined,
      method: 'MANUAL_PROOF',
      action: 'PROOF_APPROVED',
    };
    const now = new Date();
    const verifiedUntil = input.approve
      ? expiryFrom(now, await this.settings.get('student.verificationMonths'))
      : now;
    let verifiedName: string | null | undefined;
    try {
      verifiedName = await this.prisma.$transaction(async (tx) => {
        // The status predicate is checked again after a concurrent reviewer
        // releases the row lock. Only one reviewer may claim the request.
        const claimed = await tx.studentProofRequest.updateMany({
          where: { id: requestId, status: 'PENDING' },
          data: {
            status: input.approve ? 'APPROVED' : 'REJECTED',
            reviewedAt: now,
            reviewedById: adminId,
            reviewNote: input.note?.trim() || null,
          },
        });
        if (claimed.count !== 1) {
          throw new BadRequestException('بُتّ في هذا الطلب مسبقاً');
        }
        if (input.approve) {
          const user = await this.writeVerification(
            tx,
            params,
            now,
            verifiedUntil,
          );
          return user.fullName;
        }
        return undefined;
      });
    } catch (error) {
      // Let the failed user write roll back the claim before mapping the error.
      if (isUniqueViolation(error)) {
        throw new BadRequestException(
          'البريد الجامعي مستخدم في حساب آخر. ما زال الطلب قيد المراجعة.',
        );
      }
      throw error;
    }

    if (!input.approve) {
      await this.audit({
        userId: request.userId,
        action: 'PROOF_REJECTED',
        success: true,
        detail: input.note,
      });
      await this.notifications
        .create({
          userId: request.userId,
          type: 'SYSTEM',
          title: 'لم يُقبل طلب التوثيق الطلابي',
          message: input.note?.trim() || 'راجع الإثبات المرفوع وأعد المحاولة.',
        })
        .catch(() => undefined);
      return { approved: false };
    }

    await this.completeGrant(params, now, verifiedUntil, verifiedName);

    return { approved: true };
  }

  /**
   * سحب التوثيق. يُفرّغ `studentEmail` كذلك — وهذا هو **مخرج الطوارئ** لمن
   * وثّق ببريد صحيح لكنه خاطئ: بدونه يبقى العنوان محجوزاً إلى الأبد بقيد
   * التفرّد ولا يستطيع صاحبه الحقيقي استعماله.
   */
  async revoke(adminId: string, userId: string, reason?: string) {
    await this.prisma.user.update({
      where: { id: userId },
      data: {
        studentEmail: null,
        studentUniversityId: null,
        studentVerifiedAt: null,
        studentVerifiedUntil: null,
        studentVerificationMethod: null,
      },
    });
    await this.audit({
      userId,
      action: 'REVOKED',
      success: true,
      detail: `by:${adminId}${reason ? ` — ${reason}` : ''}`,
    });
  }

  listAudits(userId?: string) {
    return this.prisma.studentVerificationAudit.findMany({
      where: { userId },
      include: { user: { select: { fullName: true, email: true } } },
      orderBy: { createdAt: 'desc' },
      take: 200,
    });
  }

  // ─── جامعات ───

  listUniversitiesForAdmin() {
    return this.prisma.university.findMany({
      where: { deletedAt: null },
      orderBy: { name: 'asc' },
    });
  }

  createUniversity(data: {
    name: string;
    slug: string;
    acceptedDomains: string[];
    active?: boolean;
  }) {
    return this.prisma.university.create({
      data: {
        ...data,
        acceptedDomains: normalizeDomains(data.acceptedDomains),
      },
    });
  }

  async updateUniversity(
    id: string,
    data: Partial<{
      name: string;
      slug: string;
      acceptedDomains: string[];
      active: boolean;
    }>,
  ) {
    return this.prisma.university.update({
      where: { id },
      data: {
        ...data,
        ...(data.acceptedDomains
          ? { acceptedDomains: normalizeDomains(data.acceptedDomains) }
          : {}),
      },
    });
  }

  /** حذف ناعم: مستخدمون موثَّقون يشيرون إلى الجامعة، وحذفها يفقدهم انتماءهم. */
  async removeUniversity(id: string) {
    await this.prisma.university.update({
      where: { id },
      data: { deletedAt: new Date(), active: false },
    });
  }

  /** حذف الرموز المنتهية — يُستدعى من مهمة الصيانة الدورية. */
  async purgeExpired(): Promise<number> {
    const { count } = await this.prisma.studentEmailOtp.deleteMany({
      where: { expiresAt: { lt: new Date() } },
    });
    return count;
  }

  // ──────────────────────────────── داخلي ────────────────────────────────

  /**
   * الموضع **الوحيد** الذي يمنح صفة الطالب — يمرّ به مسار الرمز ومسار
   * الإثبات معاً، فمدة الصلاحية والإشعار واحدة مهما كان طريق الحصول.
   */
  async listVerifiedStudents(query: VerifiedStudentsQueryDto) {
    const now = new Date();
    const where: Prisma.UserWhereInput = {
      deletedAt: null,
      studentVerifiedAt: { not: null },
      studentVerifiedUntil:
        query.status === 'active'
          ? { gt: now }
          : query.status === 'expired'
            ? { lte: now }
            : { not: null },
      ...(query.method !== 'all'
        ? { studentVerificationMethod: query.method }
        : {}),
      ...(query.q
        ? {
            OR: [
              { fullName: { contains: query.q, mode: 'insensitive' as const } },
              { email: { contains: query.q, mode: 'insensitive' as const } },
              {
                studentEmail: {
                  contains: query.q,
                  mode: 'insensitive' as const,
                },
              },
            ],
          }
        : {}),
    };
    const [items, total] = await this.prisma.$transaction([
      this.prisma.user.findMany({
        where,
        skip: (query.page - 1) * query.pageSize,
        take: query.pageSize,
        orderBy: [{ studentVerifiedAt: 'desc' }, { id: 'asc' }],
        select: {
          id: true,
          fullName: true,
          email: true,
          studentEmail: true,
          studentVerifiedAt: true,
          studentVerifiedUntil: true,
          studentVerificationMethod: true,
          studentUniversity: { select: { id: true, name: true } },
        },
      }),
      this.prisma.user.count({ where }),
    ]);
    return {
      items: items.map((user) => ({
        ...user,
        verified: isStudentActive(user, now),
      })),
      total,
      page: query.page,
      pageSize: query.pageSize,
      totalPages: Math.ceil(total / query.pageSize),
    };
  }

  private async grant(
    params: VerificationGrant,
  ): Promise<{ verifiedUntil: Date }> {
    const months = await this.settings.get('student.verificationMonths');
    const now = new Date();
    const verifiedUntil = expiryFrom(now, months);

    let verifiedName = params.studentEmail ?? 'مستخدم';
    try {
      const updated = await this.writeVerification(
        this.prisma,
        params,
        now,
        verifiedUntil,
      );
      verifiedName = updated.fullName || verifiedName;
    } catch (error) {
      // سباق: بريد سُجّل لحساب آخر بين الفحص والكتابة. القيد الفريد يمسكه.
      if (isUniqueViolation(error)) {
        await this.audit({
          userId: params.userId,
          action: 'OTP_FAILED',
          universityEmail: params.studentEmail,
          success: false,
          detail: 'email_taken_race',
        });
        throw new BadRequestException(INVALID);
      }
      throw error;
    }

    return this.completeGrant(params, now, verifiedUntil, verifiedName);
  }

  /** Shared grant write; manual reviews supply their transaction client. */
  private writeVerification(
    db: Pick<Prisma.TransactionClient, 'user'>,
    params: VerificationGrant,
    now: Date,
    verifiedUntil: Date,
  ) {
    return db.user.update({
      where: { id: params.userId },
      data: {
        studentEmail: params.studentEmail,
        studentUniversityId: params.universityId,
        studentVerifiedAt: now,
        studentVerifiedUntil: verifiedUntil,
        studentVerificationMethod: params.method,
      },
    });
  }

  /** Audit and notifications run only after the verification write commits. */
  private async completeGrant(
    params: VerificationGrant,
    now: Date,
    verifiedUntil: Date,
    fullName?: string | null,
  ): Promise<{ verifiedUntil: Date }> {
    const verifiedName = fullName || params.studentEmail || 'مستخدم';
    await this.audit({
      userId: params.userId,
      action: params.action,
      universityEmail: params.studentEmail,
      universityId: params.universityId,
      success: true,
    });

    const pct = await this.settings.get('finance.studentDiscountPct');
    await this.notifications
      .create({
        userId: params.userId,
        type: 'SYSTEM',
        title: '🎓 تم توثيق حسابك كطالب',
        message: `خصم ${pct}٪ صار مفعّلاً على مشترياتك حتى ${verifiedUntil.toISOString().slice(0, 10)}.`,
        data: { verifiedUntil: verifiedUntil.toISOString() },
      })
      .catch(() => undefined);

    await this.notifications.notifyAdmins({
      type: 'SYSTEM',
      title: '🎓 تفعيل حساب طالب جامعي',
      message: `فعّل ${verifiedName} التوثيق الجامعي${params.studentEmail ? ` بالبريد ${params.studentEmail}` : ' بالإثبات اليدوي'}.`,
      data: { userId: params.userId, path: '/admin/student-verification' },
      dedupeKey: `student-verified:${params.userId}:${now.toISOString()}`,
    });
    return { verifiedUntil };
  }

  private async consume(id: string): Promise<void> {
    await this.prisma.studentEmailOtp.update({
      where: { id },
      data: { consumedAt: new Date() },
    });
  }

  /**
   * سطر في سجلّ التدقيق. **لا يرمي أبداً**: فشل التسجيل يجب ألّا يمنع توثيقاً
   * صحيحاً ولا يُحوّل رفضاً إلى خطأ خادم.
   */
  private async audit(input: {
    userId: string;
    action: StudentVerificationAction;
    universityEmail?: string;
    universityId?: string;
    success: boolean;
    detail?: string;
  }): Promise<void> {
    try {
      await this.prisma.studentVerificationAudit.create({
        data: {
          userId: input.userId,
          action: input.action,
          universityEmail: input.universityEmail,
          universityId: input.universityId,
          success: input.success,
          detail: input.detail?.slice(0, 500),
        } satisfies Prisma.StudentVerificationAuditUncheckedCreateInput,
      });
    } catch (error) {
      this.logger.error(
        `تعذّر تسجيل تدقيق التوثيق الطلابي للمستخدم ${input.userId}: ${String(error)}`,
      );
    }
  }
}

/** كشف خرق قيد التفرّد بشكل الخطأ لا بنوعه — كما في `wallet.service.ts`. */
function isUniqueViolation(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    (error as { code?: string }).code === 'P2002'
  );
}
