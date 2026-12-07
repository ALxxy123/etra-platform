import { randomBytes } from 'node:crypto';
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { Prisma, type Certificate } from '@prisma/client';
import { ROLES } from '@etra/constants';
import type { AuthUser } from '@etra/types';
import {
  certificatePartnersSnapshotSchema,
  certificateClaimSchema,
  upsertCertificateTemplateSchema,
  type CertificatePartnerSnapshot,
  type CertificateTemplateInput,
} from '@etra/validators';
import { BRAND } from '@etra/constants';
import { ConfigService } from '@nestjs/config';
import { PrismaService } from '../../database/prisma/prisma.service';
import {
  CERTIFICATE_SUBJECT_WORD,
  renderCertificateHtml,
  type CertificateDocumentData,
} from './certificate-document';
import { renderCertificatePdf } from './certificate-pdf';
import {
  bootcampFeedbackSchema,
  bootcampReviewDecisionSchema,
  bootcampReviewSchema,
  type BootcampReviewStatus,
} from '@etra/validators';
import { summarizeBootcampFeedback } from './bootcamp-feedback';
import {
  CertificateDisabledError,
  RequiredWorkOutstandingError,
} from './required-work.error';
import { NotificationsService } from '../notifications/notifications.service';
import { RealtimeGateway } from '../realtime/realtime.gateway';
import { SOCKET_EVENTS } from '@etra/constants';
import { BadgeDispatcher } from '../badges/badge.dispatcher';
import { MailService } from '../mail/mail.service';
import { certificateIssuedEmail } from '../mail/mail.templates';
import {
  renderTemplateCertificatePdf,
  sanitizeCertificateText,
} from './certificate-template-pdf';
import { PDFDocument } from 'pdf-lib';
import { CertificateEligibilityError } from './certificate-eligibility.error';
import { sanitizeAttachedCertificate } from './certificate-attachment';
import { activeEnrollmentWhere } from '../enrollments/enrollment-active';

/** ما يُجمَّد من شركاء المعسكر في الشهادة. */
const PARTNERS_SNAPSHOT_SELECT = {
  orderBy: { sortOrder: 'asc' },
  select: {
    type: true,
    partner: { select: { name: true, logoUrl: true } },
  },
} as const;

function toPartnersSnapshot(
  links: ReadonlyArray<{
    type: CertificatePartnerSnapshot['type'];
    partner: { name: string; logoUrl: string | null };
  }>,
): CertificatePartnerSnapshot[] {
  return links.map((link) => ({
    name: sanitizeCertificateText(link.partner.name),
    type: link.type,
    logoUrl: link.partner.logoUrl,
  }));
}

/** لقطة تالفة أو غائبة (شهادة أقدم من الحقل) ⇒ بلا شريك، لا خطأ. */
function readPartnersSnapshot(
  value: Prisma.JsonValue | null | undefined,
): CertificatePartnerSnapshot[] {
  if (value == null) return [];
  const parsed = certificatePartnersSnapshotSchema.safeParse(value);
  return parsed.success ? parsed.data : [];
}

function readDocumentSnapshot(value: Prisma.JsonValue | null | undefined) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  if (
    typeof value.studentName !== 'string' ||
    typeof value.courseTitle !== 'string'
  )
    return null;
  const date = (raw: Prisma.JsonValue | undefined) =>
    typeof raw === 'string' && Number.isFinite(Date.parse(raw))
      ? new Date(raw)
      : null;
  return {
    studentName: sanitizeCertificateText(value.studentName),
    courseTitle: sanitizeCertificateText(value.courseTitle, 200),
    startsAt: date(value.startsAt),
    endsAt: date(value.endsAt),
    trainingHours:
      typeof value.trainingHours === 'number' &&
      Number.isFinite(value.trainingHours) &&
      value.trainingHours > 0
        ? value.trainingHours
        : null,
    mentorName:
      typeof value.mentorName === 'string'
        ? sanitizeCertificateText(value.mentorName)
        : null,
    projectCompleted: value.projectCompleted === true,
  };
}

@Injectable()
export class CertificatesService {
  private readonly logger = new Logger(CertificatesService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly notifications: NotificationsService,
    private readonly realtime: RealtimeGateway,
    private readonly config: ConfigService,
    private readonly badges: BadgeDispatcher,
    private readonly mail: MailService,
  ) {}

  getTemplate(courseId: string) {
    return this.prisma.certificateTemplate.findUnique({ where: { courseId } });
  }

  async upsertTemplate(
    courseId: string,
    raw: CertificateTemplateInput,
    adminId: string,
  ) {
    const input = upsertCertificateTemplateSchema.parse(raw);
    this.assertTemplateImageLocation(input);
    const course = await this.prisma.course.findFirst({
      where: { id: courseId, deletedAt: null, kind: 'BOOTCAMP' },
      select: { id: true },
    });
    if (!course) throw new NotFoundException('المعسكر غير موجود');
    return this.prisma.certificateTemplate.upsert({
      where: { courseId },
      create: {
        courseId,
        createdById: adminId,
        ...input,
        fields: input.fields,
      },
      update: { ...input, fields: input.fields },
    });
  }

  async deleteTemplate(courseId: string) {
    await this.prisma.certificateTemplate.deleteMany({ where: { courseId } });
    return { deleted: true };
  }

  async previewTemplate(courseId: string, raw: CertificateTemplateInput) {
    const input = upsertCertificateTemplateSchema.parse(raw);
    this.assertTemplateImageLocation(input);
    const course = await this.prisma.course.findFirst({
      where: { id: courseId, deletedAt: null, kind: 'BOOTCAMP' },
      select: {
        title: true,
        mentor: { select: { fullName: true } },
        partners: PARTNERS_SNAPSHOT_SELECT,
      },
    });
    if (!course) throw new NotFoundException('المعسكر غير موجود');
    const base = {
      courseTitle: course.title,
      certificateNumber: 'ETRA-PREVIEW',
      verificationCode: 'PREVIEW',
      issuedAt: new Date(),
      verifyUrl: 'https://etra.sa/verify/PREVIEW',
      status: 'ISSUED',
      mentorName: course.mentor?.fullName,
      partners: toPartnersSnapshot(course.partners),
    } as const;
    const [shortPdf, longPdf] = await Promise.all([
      renderTemplateCertificatePdf(
        { ...base, studentName: 'محمد علي' },
        input,
        (url) => this.fetchTemplateImage(url),
      ),
      renderTemplateCertificatePdf(
        { ...base, studentName: 'عبدالرحمن بن محمد العبدالعزيز الطويل جداً' },
        input,
        (url) => this.fetchTemplateImage(url),
      ),
    ]);
    const preview = await PDFDocument.create();
    for (const bytes of [shortPdf, longPdf]) {
      const source = await PDFDocument.load(bytes);
      const [page] = await preview.copyPages(source, [0]);
      preview.addPage(page);
    }
    return preview.save();
  }

  async previewDefaultTemplate(courseId: string) {
    const course = await this.prisma.course.findFirst({
      where: { id: courseId, deletedAt: null, kind: 'BOOTCAMP' },
      include: {
        mentor: { select: { fullName: true } },
        partners: PARTNERS_SNAPSHOT_SELECT,
      },
    });
    if (!course) throw new NotFoundException('المعسكر غير موجود');
    const webOrigin = (
      this.config.get<string>('WEB_ORIGIN') ?? BRAND.origin
    ).replace(/\/+$/, '');
    return renderCertificatePdf(
      {
        studentName: 'عبدالرحمن بن محمد العبدالعزيز',
        courseTitle: course.title,
        certificateNumber: 'ETRA-PREVIEW',
        verificationCode: 'PREVIEW',
        issuedAt: new Date(),
        verifyUrl: `${webOrigin}/verify/PREVIEW`,
        status: 'ISSUED',
        mentorName: course.mentor?.fullName,
        partners: toPartnersSnapshot(course.partners),
        startsAt: course.startsAt,
        endsAt: course.endsAt,
        trainingHours:
          course.durationMinutes > 0 ? course.durationMinutes / 60 : null,
        projectCompleted: false,
      },
      (url) => this.fetchPartnerLogo(url),
    );
  }

  /** يُستدعى من الـ processor عند إتمام الدورة 100% */
  async generate(
    params: {
      enrollmentId: string;
      studentId: string;
      courseId: string;
    },
    options: {
      manual?: boolean;
      attachedPdf?: Uint8Array;
      uploadedById?: string;
      retry?: number;
      onCreated?: () => void;
      claim?: { studentName: string; confirmed: true };
    } = {},
  ): Promise<Certificate> {
    const enrollment = await this.validateEnrollment(
      params.enrollmentId,
      params,
    );
    const existing = await this.prisma.certificate.findUnique({
      where: { enrollmentId: params.enrollmentId },
    });
    if (existing) return existing; // idempotent — لا نكرّر الشهادة

    const manual = options.manual || enrollment.certificateManualPending;
    if (!manual) await this.assertAutomaticCompletion(enrollment);

    await this.assertRequiredWorkCompleted(params.studentId, params.courseId);

    const course = await this.prisma.course.findUnique({
      where: { id: params.courseId },
      include: {
        certificateTemplate: true,
        mentor: { select: { fullName: true } },
        partners: PARTNERS_SNAPSHOT_SELECT,
      },
    });
    if (!course) throw new NotFoundException('المعسكر غير موجود');
    // هنا لا في المنادين وحدهم: الإتمام التلقائي والإصدار اليدوي وآخر تسليم
    // مطلوب كلّها تمرّ من هذه الدالة، فحارسٌ واحد يكفيها جميعاً.
    if (course.hasCertificate === false) throw new CertificateDisabledError();

    const certificateNumber = await this.uniqueNumber();
    const verificationCode = randomBytes(8).toString('hex');

    const student = await this.prisma.user.findUnique({
      where: { id: params.studentId },
      select: { fullName: true, email: true },
    });
    const cleanName =
      options.claim?.studentName ?? enrollment.certificateConfirmedName;
    if (!cleanName) {
      await this.notifyReady(enrollment);
      throw new CertificateEligibilityError(
        'أكد الاسم المطبوع قبل إصدار الشهادة',
      );
    }
    let certificate: Certificate;
    let didCreate = false;
    try {
      certificate = await this.prisma.$transaction(
        async (tx) => {
          const current = await this.validateEnrollment(
            params.enrollmentId,
            params,
            tx,
          );
          const prior = await tx.certificate.findUnique({
            where: { enrollmentId: params.enrollmentId },
          });
          if (prior) return prior;
          if (!options.manual && !current.certificateManualPending)
            await this.assertAutomaticCompletion(current, tx);
          await this.assertRequiredWorkCompleted(
            params.studentId,
            params.courseId,
            tx,
          );
          const snapshotCourse = await tx.course.findUnique({
            where: { id: params.courseId },
            include: {
              certificateTemplate: true,
              mentor: { select: { fullName: true } },
              partners: PARTNERS_SNAPSHOT_SELECT,
            },
          });
          const snapshotName =
            current.certificateConfirmedName ?? options.claim?.studentName;
          if (!current.certificateNameConfirmedAt && !options.claim)
            throw new CertificateEligibilityError(
              'أكد الاسم المطبوع قبل إصدار الشهادة',
            );
          if (!snapshotCourse || !snapshotName)
            throw new BadRequestException('تعذر تجميد بيانات الشهادة');
          const projects = await tx.assignment.findMany({
            where: {
              courseId: params.courseId,
              deletedAt: null,
              kind: 'PROJECT',
            },
            select: {
              maxScore: true,
              submissions: {
                where: {
                  studentId: params.studentId,
                  certificatePassed: true,
                  status: 'GRADED',
                },
                select: { certificatePassed: true },
              },
            },
          });

          const templateSnapshot = snapshotCourse.certificateTemplate
            ? {
                backgroundUrl: snapshotCourse.certificateTemplate.backgroundUrl,
                backgroundKey: snapshotCourse.certificateTemplate.backgroundKey,
                width: snapshotCourse.certificateTemplate.width,
                height: snapshotCourse.certificateTemplate.height,
                fields: snapshotCourse.certificateTemplate.fields,
              }
            : null;

          const created = await tx.certificate.create({
            data: {
              enrollmentId: params.enrollmentId,
              studentId: params.studentId,
              courseId: params.courseId,
              certificateNumber,
              verificationCode,
              // رابط تولّد الشهادة عنده عند الطلب. لا نخزّن ملفاً: الشهادة قد
              // تُسحب، وملفٌ محفوظ في التخزين يبقى قابلاً للتنزيل بعد سحبها.
              pdfUrl: this.pdfUrlFor(verificationCode),
              status: 'ISSUED',
              source:
                options.attachedPdf || current.certificatePendingPdf
                  ? 'ATTACHED'
                  : options.manual || current.certificateManualPending
                    ? 'MANUAL'
                    : 'GENERATED',
              attachedPdf:
                options.attachedPdf || current.certificatePendingPdf
                  ? new Uint8Array(
                      options.attachedPdf ?? current.certificatePendingPdf!,
                    )
                  : undefined,
              uploadedById:
                options.uploadedById ?? current.certificatePendingUploadedById,
              documentSnapshot: {
                studentName: sanitizeCertificateText(snapshotName),
                mentorName: snapshotCourse.mentor?.fullName
                  ? sanitizeCertificateText(snapshotCourse.mentor.fullName)
                  : null,
                courseTitle: sanitizeCertificateText(snapshotCourse.title, 200),
                startsAt: snapshotCourse.startsAt?.toISOString() ?? null,
                endsAt: snapshotCourse.endsAt?.toISOString() ?? null,
                trainingHours:
                  snapshotCourse.durationMinutes > 0
                    ? snapshotCourse.durationMinutes / 60
                    : null,
                // Submission alone does not establish a successful reviewed project.
                projectCompleted:
                  projects.length > 0 &&
                  projects.every((project) =>
                    project.submissions.some(
                      (submission) => submission.certificatePassed === true,
                    ),
                  ),
              },
              templateSnapshot: templateSnapshot
                ? (templateSnapshot as Prisma.InputJsonValue)
                : undefined,
              // يُجمَّد هنا: انتهاء الشراكة لاحقاً لا يعيد كتابة شهادة صدرت.
              partnersSnapshot: toPartnersSnapshot(
                snapshotCourse.partners,
              ) as Prisma.InputJsonValue,
            },
          });
          await tx.enrollment.update({
            where: { id: enrollment.id },
            data: {
              status: 'COMPLETED',
              certificateConfirmedName: snapshotName,
              certificateNameConfirmedAt:
                current.certificateNameConfirmedAt ?? new Date(),
              certificateManualPending: false,
              certificatePendingPdf: null,
              certificatePendingUploadedById: null,
              completedAt: enrollment.completedAt ?? new Date(),
            },
          });
          didCreate = true;
          return created;
        },
        { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
      );
    } catch (error) {
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === 'P2002'
      ) {
        const winner = await this.prisma.certificate.findUnique({
          where: { enrollmentId: params.enrollmentId },
        });
        if (winner) return winner;
      }
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === 'P2034' &&
        (options.retry ?? 0) < 2
      ) {
        return this.generate(params, {
          ...options,
          retry: (options.retry ?? 0) + 1,
        });
      }
      throw error;
    }
    if (!didCreate) return certificate;
    options.onCreated?.();
    try {
      await this.notifications.create({
        userId: params.studentId,
        type: 'CERTIFICATE',
        title: 'شهادتك جاهزة 🎓',
        // نفس اللفظ الذي تحمله الشهادة نفسها، من مصدره الواحد: الإشعار أول ما
        // يقرأه الطالب، وافتراقه عن المستند يُقرأ تناقضاً.
        message: `تهانينا! حصلت على شهادة إتمام ${CERTIFICATE_SUBJECT_WORD} "${course.title}"`,
        data: { certificateId: certificate.id, certificateNumber },
      });
    } catch (error) {
      this.logger.error(`Certificate notification failed: ${String(error)}`);
    }
    try {
      await this.realtime.emitToUser(
        params.studentId,
        SOCKET_EVENTS.CERTIFICATE_READY,
        {
          certificateId: certificate.id,
          certificateNumber,
          pdfUrl: certificate.pdfUrl,
        },
      );
    } catch (error) {
      this.logger.error(`Certificate realtime event failed: ${String(error)}`);
    }

    // وسام الشهادة. الشهادة تصدر مرّة لكل تسجيل (`enrollmentId` فريد وفحص
    // `existing` أعلاه)، فالبثّ لا يتكرّر. والفشل لا يُبطل شهادة صدرت.
    await this.badges
      .dispatch({
        userId: params.studentId,
        eventType: 'CERTIFICATE_EARNED',
        sourceEventId: `certificate:${certificate.id}`,
        data: { certificateId: certificate.id, courseId: params.courseId },
      })
      .catch(() => undefined);

    if (student?.email)
      await this.deliverEmail({
        ...certificate,
        student: { fullName: cleanName, email: student.email },
        course: { title: course.title },
      }).catch((error) => {
        this.logger.error(
          `فشل إرسال شهادة ${certificateNumber}: ${String(error)}`,
        );
      });

    this.logger.log(
      `Certificate ${certificateNumber} issued for ${params.studentId}`,
    );
    return certificate;
  }

  /**
   * الإصدار اليدوي قرار إتمام من الإدارة أو المرشد المشرف؛ يسمح باستثناء
   * الحضور والتقدم فقط، مع بقاء شروط التسجيل والدفع والمهام المطلوبة.
   * شهادة سابقة لا تُستبدل أو تُستعاد بعد السحب.
   */
  async issueForEnrollment(
    enrollmentId: string,
    actor?: Pick<AuthUser, 'id' | 'role'>,
    attachedPdf?: Uint8Array,
  ) {
    const enrollment = await this.validateEnrollment(enrollmentId);
    if (
      actor?.role === ROLES.MENTOR &&
      enrollment.course.mentorId !== actor.id
    ) {
      throw new ForbiddenException('لا يمكنك تسليم شهادة لمعسكر لا تشرف عليه');
    }
    const existing = await this.prisma.certificate.findUnique({
      where: { enrollmentId },
    });
    if (existing) {
      if (existing.status === 'ISSUED' && enrollment.status !== 'COMPLETED') {
        // A certificate lookup can overlap a refund, access expiry or another
        // issuance request. Repair only a currently active enrollment; never
        // revive cancelled access or overwrite a concurrent completion time.
        const repaired = await this.prisma.enrollment.updateMany({
          where: {
            id: enrollment.id,
            ...activeEnrollmentWhere(),
            status: 'ACTIVE',
            course: { deletedAt: null, hasCertificate: true },
          },
          data: {
            status: 'COMPLETED',
            completedAt: enrollment.completedAt ?? new Date(),
          },
        });
        if (repaired.count === 0) {
          // Another request completing first remains an idempotent success.
          // Revalidation rejects revocation/deletion/expired active access.
          const current = await this.validateEnrollment(enrollment.id);
          if (current.status !== 'COMPLETED') {
            throw new CertificateEligibilityError(
              'لا تُصدر شهادة لتسجيل ملغى أو منتهٍ — أعد تفعيله أولًا',
            );
          }
        }
      }
      return {
        certificate: this.publicCertificate(existing),
        alreadyIssued: true,
        emailed: Boolean(existing.emailedAt),
      };
    }
    if (!enrollment.certificateNameConfirmedAt) {
      const pendingWinner = await this.serializable(async (tx) => {
        const current = await this.validateEnrollment(
          enrollmentId,
          undefined,
          tx,
        );
        if (
          actor?.role === ROLES.MENTOR &&
          current.course.mentorId !== actor.id
        )
          throw new ForbiddenException(
            'لا يمكنك تسليم شهادة لمعسكر لا تشرف عليه',
          );
        await this.assertRequiredWorkCompleted(
          current.studentId,
          current.courseId,
          tx,
        );
        const winner = await tx.certificate.findUnique({
          where: { enrollmentId },
        });
        if (winner) return winner;
        await tx.enrollment.update({
          where: { id: enrollmentId },
          data: {
            certificateManualPending: true,
            ...(attachedPdf
              ? {
                  certificatePendingPdf: new Uint8Array(attachedPdf),
                  certificatePendingUploadedById: actor?.id,
                }
              : {}),
          },
        });
      });
      if (pendingWinner)
        return {
          certificate: this.publicCertificate(pendingWinner),
          alreadyIssued: true,
          emailed: Boolean(pendingWinner.emailedAt),
        };
      await this.notifyReady(enrollment);
      return {
        certificate: null,
        pendingName: true,
        alreadyIssued: false,
        emailed: false,
      };
    }
    let created = false;
    const certificate = await this.generate(
      {
        enrollmentId,
        studentId: enrollment.studentId,
        courseId: enrollment.courseId,
      },
      {
        manual: true,
        attachedPdf,
        uploadedById: actor?.id,
        onCreated: () => {
          created = true;
        },
      },
    );
    const fresh = await this.prisma.certificate.findUnique({
      where: { id: certificate.id },
    });
    return {
      certificate: this.publicCertificate(fresh ?? certificate),
      alreadyIssued: !created,
      emailed: Boolean(fresh?.emailedAt),
    };
  }

  private async serializable<T>(
    operation: (tx: Prisma.TransactionClient) => Promise<T>,
  ): Promise<T> {
    for (let attempt = 0; ; attempt++) {
      try {
        return await this.prisma.$transaction(operation, {
          isolationLevel: Prisma.TransactionIsolationLevel.Serializable,
        });
      } catch (error) {
        if (!(
          error instanceof Prisma.PrismaClientKnownRequestError &&
          error.code === 'P2034' &&
          attempt < 2
        ))
          throw error;
      }
    }
  }

  async attachForEnrollment(
    enrollmentId: string,
    file: { buffer: Buffer; mimetype: string } | undefined,
    actor: AuthUser,
  ) {
    if (actor.role !== ROLES.ADMIN)
      throw new ForbiddenException('إرفاق الشهادة متاح للإدارة فقط');
    if (!file || file.mimetype !== 'application/pdf')
      throw new BadRequestException('أرفق ملف PDF للشهادة');
    const pdf = await sanitizeAttachedCertificate(file.buffer);
    return this.issueForEnrollment(enrollmentId, actor, pdf);
  }

  private publicCertificate(certificate: Certificate) {
    const { attachedPdf: _bytes, ...publicData } = certificate;
    return publicData;
  }

  private async validateEnrollment(
    enrollmentId: string,
    identity?: { studentId: string; courseId: string },
    db: Prisma.TransactionClient = this.prisma,
  ) {
    const enrollment = await db.enrollment.findFirst({
      where: { id: enrollmentId, deletedAt: null },
      include: { course: true },
      omit: {
        certificatePendingPdf: false,
        certificatePendingUploadedById: false,
      },
    });
    if (
      !enrollment ||
      (identity &&
        (identity.studentId !== enrollment.studentId ||
          identity.courseId !== enrollment.courseId))
    ) {
      throw new NotFoundException(
        'التسجيل غير موجود أو لا يطابق الطالب والمعسكر',
      );
    }
    if (enrollment.course.deletedAt)
      throw new NotFoundException('المعسكر غير موجود');
    if (enrollment.course.hasCertificate === false)
      throw new CertificateDisabledError();
    if (
      !['ACTIVE', 'COMPLETED'].includes(enrollment.status) ||
      (enrollment.status !== 'COMPLETED' &&
        enrollment.expiresAt &&
        enrollment.expiresAt <= new Date())
    ) {
      throw new CertificateEligibilityError(
        'لا تُصدر شهادة لتسجيل ملغى أو منتهٍ — أعد تفعيله أولًا',
      );
    }
    if (!enrollment.course.isFree && Number(enrollment.course.price) > 0) {
      // A paid bootcamp is covered by the student's own PAID payment or by a
      // live access grant (admin gift, prize, redeemed seat invite) — the same
      // funding sources that keep access alive in `revokeAfterRefund`.
      const paid = await db.payment.findFirst({
        where: {
          userId: enrollment.studentId,
          courseId: enrollment.courseId,
          status: 'PAID',
        },
        select: { id: true },
      });
      const granted =
        !paid && enrollment.activeGrantId
          ? await db.accessGrant.findFirst({
              where: {
                id: enrollment.activeGrantId,
                studentId: enrollment.studentId,
                courseId: enrollment.courseId,
                revokedAt: null,
              },
              select: { id: true },
            })
          : null;
      if (!paid && !granted)
        throw new CertificateEligibilityError(
          'لا تُصدر شهادة لطالب لم يُسدَّد ثمن المعسكر ولم يُمنح مقعداً فيه',
        );
    }
    return enrollment;
  }

  private async assertAutomaticCompletion(
    enrollment: Awaited<ReturnType<CertificatesService['validateEnrollment']>>,
    db: Prisma.TransactionClient = this.prisma,
  ) {
    const { course, courseId, studentId } = enrollment;
    const now = new Date();
    // Live and hybrid completion cannot be inferred from a cached lesson percentage.
    if (course.kind === 'BOOTCAMP' && course.deliveryMode !== 'RECORDED') {
      if (!course.endsAt || course.endsAt > now)
        throw new CertificateEligibilityError('لم تنتهِ فترة المعسكر بعد');
      const sessions = await db.liveSession.findMany({
        where: { courseId, deletedAt: null, status: { not: 'CANCELLED' } },
        select: {
          status: true,
          endAt: true,
          participants: { where: { studentId }, select: { attended: true } },
        },
      });
      if (
        !sessions.length ||
        sessions.some(
          (session) =>
            !['SCHEDULED', 'COMPLETED'].includes(session.status) ||
            session.endAt > now ||
            !session.participants.some((participant) => participant.attended),
        )
      ) {
        throw new CertificateEligibilityError(
          'يلزم إتمام جميع أيام المعسكر وتسجيل حضور الطالب في كل جلسة',
        );
      }
      if (course.deliveryMode === 'LIVE') return;
    }
    const lessons = await db.lesson.count({
      where: { deletedAt: null, module: { courseId, deletedAt: null } },
    });
    const completed = await db.lessonProgress.count({
      where: {
        enrollmentId: enrollment.id,
        studentId,
        status: 'COMPLETED',
        lesson: { deletedAt: null, module: { courseId, deletedAt: null } },
      },
    });
    if (!lessons || completed !== lessons)
      throw new CertificateEligibilityError('يلزم إتمام جميع دروس المعسكر');
  }

  async claim(studentId: string, raw: unknown) {
    const input = certificateClaimSchema.parse(raw);
    const enrollment = await this.prisma.enrollment.findFirst({
      where: { id: input.enrollmentId, studentId, deletedAt: null },
    });
    if (!enrollment) throw new NotFoundException('التسجيل غير موجود');
    const existing = await this.prisma.certificate.findUnique({
      where: { enrollmentId: enrollment.id },
    });
    if (existing?.status === 'REVOKED')
      throw new CertificateEligibilityError('الشهادة مسحوبة');
    if (existing) return this.publicCertificate(existing);
    await this.assertFeedbackSubmitted(enrollment.id, enrollment.courseId);
    const certificate = await this.generate(
      { enrollmentId: enrollment.id, studentId, courseId: enrollment.courseId },
      { claim: { studentName: input.studentName, confirmed: true } },
    );
    if (certificate.status !== 'ISSUED')
      throw new CertificateEligibilityError('الشهادة مسحوبة');
    return this.publicCertificate(certificate);
  }

  async eligibility(studentId: string) {
    const enrollments = await this.prisma.enrollment.findMany({
      where: { studentId, deletedAt: null },
      include: {
        course: { select: { title: true, kind: true } },
        certificate: { select: { id: true, status: true } },
        bootcampFeedback: { select: { id: true } },
      },
    });
    return Promise.all(
      enrollments.map(async (row) => {
        const base = {
          enrollmentId: row.id,
          courseId: row.courseId,
          courseTitle: row.course.title,
          confirmedName: row.certificateConfirmedName,
          certificateId: row.certificate?.id,
          // الاستبيان شرطٌ لاستلام شهادة معسكر لم تصدر بعد — لا لما صدر قبله.
          feedbackRequired: row.course.kind === 'BOOTCAMP' && !row.certificate,
          feedbackSubmitted: row.bootcampFeedback !== null,
        };
        if (row.certificate)
          return {
            ...base,
            status: row.certificate.status === 'ISSUED' ? 'ISSUED' : 'REVOKED',
            reasons: [],
          };
        try {
          const current = await this.validateEnrollment(row.id, {
            studentId,
            courseId: row.courseId,
          });
          if (!current.certificateManualPending)
            await this.assertAutomaticCompletion(current);
          await this.assertRequiredWorkCompleted(studentId, row.courseId);
          await this.notifyReady(current);
          return { ...base, status: 'READY', reasons: [] };
        } catch (error) {
          if (!(
            error instanceof CertificateEligibilityError ||
            error instanceof RequiredWorkOutstandingError ||
            error instanceof CertificateDisabledError ||
            error instanceof NotFoundException
          ))
            throw error;
          return {
            ...base,
            status: 'BLOCKED',
            reasons: [
              {
                code:
                  error instanceof RequiredWorkOutstandingError
                    ? 'REQUIRED_WORK'
                    : error instanceof CertificateDisabledError
                      ? 'DISABLED'
                      : 'COMPLETION_REQUIRED',
                message: error.message,
              },
            ],
          };
        }
      }),
    );
  }

  private async notifyReady(enrollment: {
    id: string;
    studentId: string;
    courseId: string;
  }) {
    try {
      const notified = await this.prisma.$transaction(async (tx) => {
        const won = await tx.enrollment.updateMany({
          where: {
            id: enrollment.id,
            certificateReadyNotifiedAt: null,
            certificate: null,
          },
          data: { certificateReadyNotifiedAt: new Date() },
        });
        if (!won.count) return;
        await tx.notification.create({
          data: {
            userId: enrollment.studentId,
            type: 'CERTIFICATE',
            title: 'شهادتك جاهزة للتأكيد',
            message: 'أكد الاسم المطبوع لاستلام شهادة الإتمام',
            data: {
              enrollmentId: enrollment.id,
              courseId: enrollment.courseId,
            },
          },
        });
        return true;
      });
      if (notified)
        await this.realtime.emitToUser(
          enrollment.studentId,
          SOCKET_EVENTS.CERTIFICATE_READY,
          {
            enrollmentId: enrollment.id,
            courseId: enrollment.courseId,
            pendingName: true,
          },
        );
    } catch (error) {
      this.logger.error(
        'Certificate readiness notification failed: ' + String(error),
      );
    }
  }

  async reconcile(studentId?: string, courseId?: string) {
    let cursor: string | undefined;
    // Keyset batches ensure an ineligible enrollment never starves later students.
    do {
      const candidates = await this.prisma.enrollment.findMany({
        where: {
          ...(studentId ? { studentId } : {}),
          ...(courseId ? { courseId } : {}),
          deletedAt: null,
          status: { in: ['ACTIVE', 'COMPLETED'] },
          certificate: null,
          course: { deletedAt: null, hasCertificate: true },
        },
        orderBy: { id: 'asc' },
        take: 100,
        ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
        select: { id: true, studentId: true, courseId: true },
      });
      for (const candidate of candidates) {
        try {
          await this.generate({
            enrollmentId: candidate.id,
            studentId: candidate.studentId,
            courseId: candidate.courseId,
          });
        } catch (error) {
          if (!(
            error instanceof CertificateEligibilityError ||
            error instanceof CertificateDisabledError ||
            error instanceof RequiredWorkOutstandingError
          )) {
            this.logger.error(
              'Certificate reconciliation failed for ' +
                candidate.id +
                ': ' +
                String(error),
            );
          }
        }
      }
      cursor =
        candidates.length === 100
          ? candidates[candidates.length - 1]?.id
          : undefined;
    } while (cursor);
  }

  /**
   * الحرّاس الحقيقية نفسها في وضع «جرّب ولا تُصدر» — بلا كتابة ولا إشعار.
   *
   * يقرؤها تقرير جاهزية الطالب ليقارن تفكيكه المفصّل بحكم الحارس الفعلي:
   * `manual` ما يقوله زرّ «تسليم شهادة»، و`automatic` ما يقوله الإصدار
   * التلقائي. `null` = يمرّ.
   */
  async officialBlockers(
    enrollmentId: string,
  ): Promise<{ manual: string | null; automatic: string | null }> {
    const attempt = async (automatic: boolean) => {
      try {
        const enrollment = await this.validateEnrollment(enrollmentId);
        if (automatic && !enrollment.certificateManualPending)
          await this.assertAutomaticCompletion(enrollment);
        await this.assertRequiredWorkCompleted(
          enrollment.studentId,
          enrollment.courseId,
        );
        return null;
      } catch (error) {
        if (
          error instanceof CertificateEligibilityError ||
          error instanceof RequiredWorkOutstandingError ||
          error instanceof CertificateDisabledError ||
          error instanceof NotFoundException
        )
          return error.message;
        throw error;
      }
    };
    return { manual: await attempt(false), automatic: await attempt(true) };
  }

  private async assertRequiredWorkCompleted(
    studentId: string,
    courseId: string,
    db: Prisma.TransactionClient = this.prisma,
  ): Promise<void> {
    const outstanding = await db.assignment.count({
      where: {
        courseId,
        isRequired: true,
        deletedAt: null,
        submissions: {
          none: {
            studentId,
            status: { in: ['SUBMITTED', 'REVIEWED', 'GRADED'] },
          },
        },
      },
    });
    if (outstanding > 0) throw new RequiredWorkOutstandingError(outstanding);
    const course = await db.course.findUnique({
      where: { id: courseId },
      select: { kind: true, deliveryMode: true },
    });
    const live =
      course?.kind === 'BOOTCAMP' && course.deliveryMode !== 'RECORDED';
    const projects = await db.assignment.findMany({
      where: {
        courseId,
        deletedAt: null,
        kind: 'PROJECT',
        ...(live ? {} : { isRequired: true }),
      },
      select: {
        submissions: {
          where: {
            studentId,
            certificatePassed: true,
            status: 'GRADED',
            reviewedById: { not: null },
          },
          select: { id: true },
        },
      },
    });
    if (live && !projects.length)
      throw new CertificateEligibilityError(
        'يلزم مشروع نهائي معتمد للمعسكر المباشر',
      );
    if (projects.some((project) => !project.submissions.length))
      throw new CertificateEligibilityError(
        'يلزم اعتماد المرشد لاجتياز المشروع النهائي',
      );
  }

  /**
   * شهادات الطالب الصادرة.
   *
   * `course` مقصورة على العنوان: هو كل ما تعرضه البطاقة (بقيّتها من الشهادة
   * نفسها — الرقم ورمز التحقق والحالة). و`include: { course: true }` كانت
   * تنقل صفّ الدورة كاملاً بأسعاره ووصفه و`discordUrl` معه، لكل شهادة.
   */
  async listMine(studentId: string) {
    return this.prisma.certificate.findMany({
      where: { studentId, status: 'ISSUED' },
      omit: { attachedPdf: true },
      orderBy: { issuedAt: 'desc' },
      include: { course: { select: { title: true } } },
    });
  }

  /**
   * استبيان ختام المعسكر: مرة واحدة لكل تسجيل، ولا يُقبل قبل الإتمام.
   *
   * الإرسال المكرّر (نقرتان، أو إعادة بعد انقطاع) يعيد الحالة نفسها ولا
   * يكتب فوق الأول: الفريد على `enrollmentId` هو الحكم لا فحصٌ مسبق يسبقه
   * سباق. وشرط الإتمام نفس شرط الشهادة، فلا يُستطلع رأي من لم يُنهِ المعسكر.
   */
  async submitFeedback(studentId: string, raw: unknown) {
    const input = bootcampFeedbackSchema.parse(raw);
    const enrollment = await this.prisma.enrollment.findFirst({
      where: { id: input.enrollmentId, studentId, deletedAt: null },
      select: {
        id: true,
        courseId: true,
        course: { select: { kind: true } },
        certificate: { select: { id: true } },
        bootcampFeedback: { select: { createdAt: true } },
      },
    });
    if (!enrollment) throw new NotFoundException('التسجيل غير موجود');
    if (enrollment.course.kind !== 'BOOTCAMP')
      throw new BadRequestException('الاستبيان خاص بالمعسكرات');
    if (enrollment.bootcampFeedback)
      return { submitted: true, submittedAt: enrollment.bootcampFeedback.createdAt };
    if (!enrollment.certificate) {
      const current = await this.validateEnrollment(enrollment.id, {
        studentId,
        courseId: enrollment.courseId,
      });
      if (!current.certificateManualPending)
        await this.assertAutomaticCompletion(current);
      await this.assertRequiredWorkCompleted(studentId, enrollment.courseId);
    }
    try {
      const created = await this.prisma.bootcampFeedback.create({
        data: {
          enrollmentId: enrollment.id,
          studentId,
          courseId: enrollment.courseId,
          overallRating: input.overallRating,
          hadIssues: input.hadIssues,
          issuesDetails: input.issuesDetails,
          improvementSuggestions: input.improvementSuggestions,
          skillsImpact: input.skillsImpact,
          etraSuggestions: input.etraSuggestions,
          // الرأي العام اختياري، ولا يُحفظ إلا مع موافقة صريحة (يفرضها المخطط).
          ...(input.publicReview && input.publishConsent
            ? {
                publicReview: input.publicReview,
                publicReviewStatus: 'PENDING' as const,
                publicReviewConsentAt: new Date(),
              }
            : {}),
        },
        select: { createdAt: true },
      });
      return { submitted: true, submittedAt: created.createdAt };
    } catch (error) {
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === 'P2002'
      ) {
        const prior = await this.prisma.bootcampFeedback.findUnique({
          where: { enrollmentId: enrollment.id },
          select: { createdAt: true },
        });
        if (prior) return { submitted: true, submittedAt: prior.createdAt };
      }
      throw error;
    }
  }

  /** حارس الاستلام: شهادة المعسكر لا تُستلم قبل استبيان الختام. */
  private async assertFeedbackSubmitted(enrollmentId: string, courseId: string) {
    const course = await this.prisma.course.findUnique({
      where: { id: courseId },
      select: { kind: true },
    });
    if (course?.kind !== 'BOOTCAMP') return;
    const feedback = await this.prisma.bootcampFeedback.findUnique({
      where: { enrollmentId },
      select: { id: true },
    });
    if (!feedback)
      throw new CertificateEligibilityError(
        'أكمل استبيان ختام المعسكر قبل استلام الشهادة',
      );
  }

  /**
   * ردود الاستبيان للأدمن: أحدث ٢٠٠ مع ملخّص محسوب على كل ردود النطاق.
   *
   * `review` يضيّق القائمة وحدها (لا الملخّص) إلى حالة رأي النشر، فطابور
   * الاعتماد لا يضيع خلف ٢٠٠ ردّ أحدث منه. و`pendingReviews` عدّاد الطابور
   * في النطاق كله.
   */
  async listFeedbackForAdmin(courseId?: string, review?: BootcampReviewStatus) {
    const where = courseId ? { courseId } : {};
    const [responses, all, pendingReviews] = await Promise.all([
      this.prisma.bootcampFeedback.findMany({
        where: review ? { ...where, publicReviewStatus: review } : where,
        orderBy: review
          ? [{ publicReviewConsentAt: 'desc' }, { createdAt: 'desc' }]
          : { createdAt: 'desc' },
        take: 200,
        include: {
          course: { select: { id: true, title: true } },
          student: { select: { fullName: true, email: true } },
        },
      }),
      this.prisma.bootcampFeedback.findMany({
        where,
        select: { overallRating: true, hadIssues: true, skillsImpact: true },
      }),
      this.prisma.bootcampFeedback.count({
        where: { ...where, publicReviewStatus: 'PENDING' },
      }),
    ]);
    return { summary: summarizeBootcampFeedback(all), pendingReviews, responses };
  }

  /**
   * آراء الطالب العامة: صفّ لكل معسكر أجاب عن استبيانه، كتب رأياً أم لا.
   * منه تعرف الواجهة أين تعرض «اكتب رأيك» وأين تعرض حالته.
   */
  async listMyReviews(studentId: string) {
    const rows = await this.prisma.bootcampFeedback.findMany({
      where: { studentId, enrollment: { deletedAt: null } },
      orderBy: { createdAt: 'desc' },
      select: {
        enrollmentId: true,
        overallRating: true,
        publicReview: true,
        publicReviewStatus: true,
        course: { select: { title: true, slug: true } },
      },
    });
    return rows.map((row) => ({
      enrollmentId: row.enrollmentId,
      courseTitle: row.course.title,
      courseSlug: row.course.slug,
      overallRating: row.overallRating,
      text: row.publicReview,
      status: row.publicReviewStatus,
    }));
  }

  /**
   * كتابة الرأي العام أو تعديله. كل تعديل يعيده إلى `PENDING`: ما اعتمده
   * الأدمن نصٌّ بعينه، فلا يُنشر نصّ جديد تحت موافقة قديمة.
   *
   * إعادة إرسال النص نفسه لا تغيّر شيئاً — فلا يسحب نقرٌ مكرّر رأياً منشوراً
   * إلى الطابور.
   */
  async saveMyReview(studentId: string, enrollmentId: string, raw: unknown) {
    const input = bootcampReviewSchema.parse(raw);
    const feedback = await this.prisma.bootcampFeedback.findFirst({
      where: { enrollmentId, studentId, enrollment: { deletedAt: null } },
      select: { id: true, publicReview: true, publicReviewStatus: true },
    });
    if (!feedback)
      throw new NotFoundException('أجب عن استبيان ختام المعسكر أولاً');
    if (feedback.publicReview === input.text && feedback.publicReviewStatus)
      return { text: feedback.publicReview, status: feedback.publicReviewStatus };
    const saved = await this.prisma.bootcampFeedback.update({
      where: { id: feedback.id },
      data: {
        publicReview: input.text,
        publicReviewStatus: 'PENDING',
        publicReviewConsentAt: new Date(),
        publicReviewDecidedAt: null,
        publicReviewDecidedById: null,
      },
      select: { publicReview: true, publicReviewStatus: true },
    });
    return { text: saved.publicReview, status: saved.publicReviewStatus };
  }

  /** سحب الموافقة: يُحذف النص نفسه لا يُخفى، ويختفي من الصفحة العامة فوراً. */
  async withdrawMyReview(studentId: string, enrollmentId: string) {
    const result = await this.prisma.bootcampFeedback.updateMany({
      where: { enrollmentId, studentId },
      data: {
        publicReview: null,
        publicReviewStatus: null,
        publicReviewConsentAt: null,
        publicReviewDecidedAt: null,
        publicReviewDecidedById: null,
      },
    });
    if (result.count === 0) throw new NotFoundException('لا رأي لهذا المعسكر');
    return { text: null, status: null };
  }

  /**
   * قرار الأدمن في رأي معدّ للنشر: اعتماد أو رفض، ويُعكس في أي وقت.
   *
   * الشرط في `where` نفسه لا في فحص سابق: رأيٌ عدّله صاحبه أو سحبه بين فتح
   * الأدمن للصفحة ونقره لا يُعتمد — `reviewedText` هو النص الذي رآه الأدمن.
   */
  async decideReview(feedbackId: string, raw: unknown, adminId: string) {
    const { decision, reviewedText } = bootcampReviewDecisionSchema.parse(raw);
    const result = await this.prisma.bootcampFeedback.updateMany({
      where: { id: feedbackId, publicReview: reviewedText },
      data: {
        publicReviewStatus: decision,
        publicReviewDecidedAt: new Date(),
        publicReviewDecidedById: adminId,
      },
    });
    if (result.count === 0)
      throw new ConflictException(
        'تغيّر الرأي أو سُحب بعد عرضه. حدّث الصفحة وراجعه من جديد.',
      );
    const feedback = await this.prisma.bootcampFeedback.findUnique({
      where: { id: feedbackId },
      select: {
        studentId: true,
        course: { select: { title: true, slug: true } },
      },
    });
    if (decision === 'APPROVED' && feedback) {
      try {
        await this.notifications.create({
          userId: feedback.studentId,
          type: 'SYSTEM',
          title: 'نُشر رأيك في المعسكر',
          message: `شكراً لمشاركتك! رأيك في "${feedback.course.title}" يظهر الآن في صفحة المعسكر.`,
          data: { courseSlug: feedback.course.slug },
        });
      } catch (error) {
        this.logger.error(`Review notification failed: ${String(error)}`);
      }
    }
    return { id: feedbackId, status: decision };
  }

  listAllForAdmin() {
    return this.prisma.certificate.findMany({
      omit: { attachedPdf: true },
      orderBy: { issuedAt: 'desc' },
      take: 100,
      include: {
        course: { select: { title: true } },
        student: { select: { fullName: true, email: true } },
      },
    });
  }

  async revoke(id: string) {
    const certificate = await this.prisma.certificate.findUnique({
      where: { id },
    });
    if (!certificate) throw new NotFoundException('الشهادة غير موجودة');
    const revoked = await this.prisma.certificate.update({
      where: { id },
      data: { status: 'REVOKED', revokedAt: new Date() },
    });
    return this.publicCertificate(revoked);
  }

  async verify(code: string) {
    const cert = await this.prisma.certificate.findUnique({
      where: { verificationCode: code },
      omit: { attachedPdf: true },
      include: { course: true, student: { select: { fullName: true } } },
    });
    if (!cert || cert.status !== 'ISSUED') {
      throw new NotFoundException('شهادة غير صالحة');
    }
    const frozen = readDocumentSnapshot(cert.documentSnapshot);
    return {
      valid: true,
      certificateNumber: cert.certificateNumber,
      studentName:
        frozen?.studentName ?? sanitizeCertificateText(cert.student.fullName),
      courseTitle: frozen?.courseTitle ?? cert.course.title,
      issuedAt: cert.issuedAt,
      partners: readPartnersSnapshot(cert.partnersSnapshot),
    };
  }

  /**
   * مستند الشهادة القابل للطباعة/الحفظ كـPDF. عام عمداً: رمز التحقق نفسه
   * هو المفتاح (عشوائي 64-بت)، فصاحب العمل يفتح الرابط دون حساب.
   */
  async renderDocument(code: string, embedded = false): Promise<string> {
    const data = await this.documentData(code);
    const cert = await this.prisma.certificate.findUnique({
      where: { verificationCode: code },
      select: { source: true },
    });
    if (data.templateSnapshot || cert?.source === 'ATTACHED') {
      const pdfUrl = this.pdfUrlFor(data.verificationCode);
      return `<!doctype html><html lang="ar" dir="rtl"><head><meta charset="utf-8"><title>شهادة ${data.certificateNumber}</title><style>html,body,iframe{width:100%;height:100%;margin:0;border:0}body{background:#eef0f6}</style></head><body><iframe title="شهادة ${data.certificateNumber}" src="${pdfUrl}"></iframe></body></html>`;
    }
    return renderCertificateHtml(data, embedded);
  }

  /** الشهادة ملفَّ PDF جاهزاً للإرفاق بسيرة ذاتية أو المشاركة على LinkedIn. */
  async renderPdf(code: string): Promise<Uint8Array> {
    const data = await this.documentData(code);
    const attached = await this.prisma.certificate.findUnique({
      where: { verificationCode: code },
      select: { attachedPdf: true, status: true },
    });
    if (attached?.status !== 'ISSUED' && attached?.status != null)
      throw new NotFoundException('شهادة غير صالحة');
    if (attached?.attachedPdf) return new Uint8Array(attached.attachedPdf);
    if (data.templateSnapshot) {
      try {
        return await renderTemplateCertificatePdf(
          data,
          data.templateSnapshot,
          (url) => this.fetchTemplateImage(url),
        );
      } catch (error) {
        this.logger.error(
          `تعذّر رسم قالب الشهادة ${data.certificateNumber}; استُخدم التصميم الاحتياطي: ${String(error)}`,
        );
      }
    }
    return renderCertificatePdf(data, (url) => this.fetchPartnerLogo(url));
  }

  private async documentData(code: string): Promise<CertificateDocumentData> {
    const cert = await this.prisma.certificate.findUnique({
      where: { verificationCode: code },
      omit: { attachedPdf: true },
      include: {
        course: { include: { mentor: { select: { fullName: true } } } },
        student: { select: { fullName: true } },
      },
    });
    if (!cert || cert.status !== 'ISSUED')
      throw new NotFoundException('شهادة غير صالحة');

    /*
     * رابط التحقّق يقصد **صفحةً يفتحها إنسان**، لا نقطة JSON.
     *
     * كان يشير إلى `${API_PUBLIC_URL}/certificates/verify/:code` — فمن يفتح
     * الرابط المطبوع على شهادة موظّف يرى `{"valid":true,…}` خاماً. وذلك أسوأ
     * من رابط معطّل: المعطّل يُقرأ خطأً عابراً، وهذا يُقرأ منصّةً غير جادّة —
     * في اللحظة الوحيدة التي تُعرض فيها إترا على جهة توظيف.
     *
     * و`WEB_ORIGIN` هو الأصل نفسه الذي تستعمله `seo.service` للروابط
     * القانونية، فلا يفترق عنوان الموقع بين موضعين.
     */
    const webOrigin = (
      this.config.get<string>('WEB_ORIGIN') ?? BRAND.origin
    ).replace(/\/+$/, '');
    const snapshot = cert.templateSnapshot
      ? upsertCertificateTemplateSchema.safeParse(cert.templateSnapshot)
      : null;
    const frozen = readDocumentSnapshot(cert.documentSnapshot);
    return {
      studentName:
        frozen?.studentName ?? sanitizeCertificateText(cert.student.fullName),
      courseTitle: frozen?.courseTitle ?? cert.course.title,
      startsAt: frozen?.startsAt ?? null,
      endsAt: frozen?.endsAt ?? null,
      trainingHours: frozen?.trainingHours ?? null,
      projectCompleted: frozen?.projectCompleted ?? false,
      certificateNumber: cert.certificateNumber,
      verificationCode: cert.verificationCode,
      issuedAt: cert.issuedAt,
      verifyUrl: `${webOrigin}/verify/${cert.verificationCode}`,
      status: 'ISSUED',
      mentorName: frozen ? frozen.mentorName : cert.course.mentor?.fullName,
      templateSnapshot: snapshot?.success ? snapshot.data : null,
      partners: readPartnersSnapshot(cert.partnersSnapshot),
    };
  }

  async resendEmail(id: string) {
    const certificate = await this.prisma.certificate.findUnique({
      where: { id },
      include: {
        student: { select: { fullName: true, email: true } },
        course: { select: { title: true } },
      },
    });
    if (!certificate) throw new NotFoundException('الشهادة غير موجودة');
    if (certificate.status !== 'ISSUED')
      throw new BadRequestException('لا يمكن إرسال شهادة مسحوبة');
    const emailed = await this.deliverEmail(certificate);
    return { emailed, emailedAt: emailed ? new Date() : certificate.emailedAt };
  }

  private async deliverEmail(
    certificate: Certificate & {
      student: { fullName: string; email: string };
      course: { title: string };
    },
  ) {
    if (!this.mail.isConfigured) return false;
    const webOrigin = (
      this.config.get<string>('WEB_ORIGIN') ?? BRAND.origin
    ).replace(/\/+$/, '');
    const pdf = await this.renderPdf(certificate.verificationCode);
    const sent = await this.mail.send({
      ...certificateIssuedEmail({
        to: certificate.student.email,
        fullName: certificate.student.fullName,
        courseTitle: certificate.course.title,
        certificateNumber: certificate.certificateNumber,
        verifyUrl: `${webOrigin}/verify/${certificate.verificationCode}`,
        pdfUrl:
          certificate.pdfUrl ?? this.pdfUrlFor(certificate.verificationCode),
      }),
      attachments: [
        {
          filename: `${certificate.certificateNumber}.pdf`,
          content: pdf,
          contentType: 'application/pdf',
        },
      ],
    });
    if (sent)
      await this.prisma.certificate.update({
        where: { id: certificate.id },
        data: { emailedAt: new Date() },
      });
    return sent;
  }

  private async fetchTemplateImage(url: string): Promise<Uint8Array> {
    const response = await fetch(url);
    if (!response.ok) throw new Error(`template image HTTP ${response.status}`);
    return new Uint8Array(await response.arrayBuffer());
  }

  /**
   * شعار الشريك للشهادة — **من تخزيننا وحده** وبمهلة قصيرة.
   *
   * `logoUrl` حقلٌ يكتبه الأدمن، والخادم يجلبه عند كل تنزيل شهادة: جلبُ أي
   * رابط يجعل الشهادة العامة بوّابةً لطلبات يصدرها الخادم إلى عنوان يختاره
   * كاتب الحقل (SSRF). ومهلة ٥ ثوانٍ لأن الشعار زينة لا يُنتظر لأجلها.
   */
  private async fetchPartnerLogo(url: string): Promise<Uint8Array> {
    const base = this.storageBase();
    if (!base || !new URL(url).href.startsWith(`${base}/`)) {
      throw new Error('partner logo outside storage');
    }
    const response = await fetch(url, { signal: AbortSignal.timeout(5_000) });
    if (!response.ok) throw new Error(`partner logo HTTP ${response.status}`);
    return new Uint8Array(await response.arrayBuffer());
  }

  private storageBase(): string | undefined {
    const publicBase = (
      this.config.get<string>('R2_PUBLIC_URL') ??
      this.config.get<string>('R2_PUBLIC_BASE_URL')
    )?.trim();
    const endpoint = (
      this.config.get<string>('R2_ENDPOINT') ??
      (this.config.get<string>('R2_ACCOUNT_ID')
        ? `https://${this.config.get<string>('R2_ACCOUNT_ID')}.r2.cloudflarestorage.com`
        : undefined)
    )?.replace(/\/+$/, '');
    const bucket = (
      this.config.get<string>('R2_BUCKET_NAME') ??
      this.config.get<string>('R2_BUCKET') ??
      'etra-files'
    ).replace(/^\/+|\/+$/g, '');
    return (
      publicBase?.replace(/\/+$/, '') ??
      (endpoint ? `${endpoint}/${bucket}` : undefined)
    );
  }

  private assertTemplateImageLocation(
    input: Pick<CertificateTemplateInput, 'backgroundUrl' | 'backgroundKey'>,
  ): void {
    const storageBase = this.storageBase();
    if (!storageBase) {
      throw new BadRequestException(
        'تعذّر التحقق من رابط القالب لأن التخزين غير مهيأ',
      );
    }

    const expected = new URL(
      input.backgroundKey.replace(/^\/+/, ''),
      `${storageBase}/`,
    );
    if (new URL(input.backgroundUrl).href !== expected.href) {
      throw new BadRequestException(
        'رابط صورة القالب لا يطابق الملف المعتمد في التخزين',
      );
    }
  }

  private pdfUrlFor(verificationCode: string): string {
    const publicApi =
      this.config.get<string>('API_PUBLIC_URL') ?? 'http://localhost:4000/api';
    return `${publicApi}/certificates/document/${verificationCode}/pdf`;
  }

  private async uniqueNumber(): Promise<string> {
    const year = new Date().getFullYear();
    for (let i = 0; i < 5; i++) {
      const n = `ETRA-${year}-${randomBytes(4).toString('hex').toUpperCase()}`;
      const exists = await this.prisma.certificate.findUnique({
        where: { certificateNumber: n },
      });
      if (!exists) return n;
    }
    return `ETRA-${year}-${Date.now().toString(36).toUpperCase()}`;
  }
}
