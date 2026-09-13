import { randomBytes } from 'node:crypto';
import {
  BadRequestException,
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
  CertificateDisabledError,
  RequiredWorkOutstandingError,
} from './required-work.error';
import { NotificationsService } from '../notifications/notifications.service';
import { RealtimeGateway } from '../realtime/realtime.gateway';
import { SOCKET_EVENTS } from '@etra/constants';
import { BadgeDispatcher } from '../badges/badge.dispatcher';
import { MailService } from '../mail/mail.service';
import { certificateIssuedEmail } from '../mail/mail.templates';
import { renderTemplateCertificatePdf, sanitizeCertificateText } from './certificate-template-pdf';
import { PDFDocument } from 'pdf-lib';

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
function readPartnersSnapshot(value: Prisma.JsonValue | null | undefined): CertificatePartnerSnapshot[] {
  if (value == null) return [];
  const parsed = certificatePartnersSnapshotSchema.safeParse(value);
  return parsed.success ? parsed.data : [];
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

  async upsertTemplate(courseId: string, raw: CertificateTemplateInput, adminId: string) {
    const input = upsertCertificateTemplateSchema.parse(raw);
    this.assertTemplateImageLocation(input);
    const course = await this.prisma.course.findFirst({ where: { id: courseId, deletedAt: null, kind: 'BOOTCAMP' }, select: { id: true } });
    if (!course) throw new NotFoundException('المعسكر غير موجود');
    return this.prisma.certificateTemplate.upsert({
      where: { courseId },
      create: { courseId, createdById: adminId, ...input, fields: input.fields },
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
    const course = await this.prisma.course.findFirst({ where: { id: courseId, deletedAt: null, kind: 'BOOTCAMP' }, select: { title: true, mentor: { select: { fullName: true } }, partners: PARTNERS_SNAPSHOT_SELECT } });
    if (!course) throw new NotFoundException('المعسكر غير موجود');
    const base = {
      courseTitle: course.title,
      certificateNumber: 'ETRA-PREVIEW', verificationCode: 'PREVIEW', issuedAt: new Date(),
      verifyUrl: 'https://etra.sa/verify/PREVIEW', status: 'ISSUED', mentorName: course.mentor?.fullName,
      partners: toPartnersSnapshot(course.partners),
    } as const;
    const [shortPdf, longPdf] = await Promise.all([
      renderTemplateCertificatePdf({ ...base, studentName: 'محمد علي' }, input, (url) => this.fetchTemplateImage(url)),
      renderTemplateCertificatePdf({ ...base, studentName: 'عبدالرحمن بن محمد العبدالعزيز الطويل جداً' }, input, (url) => this.fetchTemplateImage(url)),
    ]);
    const preview = await PDFDocument.create();
    for (const bytes of [shortPdf, longPdf]) {
      const source = await PDFDocument.load(bytes);
      const [page] = await preview.copyPages(source, [0]);
      preview.addPage(page);
    }
    return preview.save();
  }

  /** يُستدعى من الـ processor عند إتمام الدورة 100% */
  async generate(params: {
    enrollmentId: string;
    studentId: string;
    courseId: string;
  }): Promise<Certificate> {
    const existing = await this.prisma.certificate.findUnique({
      where: { enrollmentId: params.enrollmentId },
    });
    if (existing) return existing; // idempotent — لا نكرّر الشهادة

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

    const student = await this.prisma.user.findUnique({ where: { id: params.studentId }, select: { fullName: true, email: true } });
    const cleanName = student?.fullName?.replace(/\s+/g, ' ').trim();
    if (!cleanName) throw new BadRequestException('أكمل اسم الطالب قبل إصدار الشهادة');
    const templateSnapshot = course.certificateTemplate ? {
      backgroundUrl: course.certificateTemplate.backgroundUrl,
      backgroundKey: course.certificateTemplate.backgroundKey,
      width: course.certificateTemplate.width,
      height: course.certificateTemplate.height,
      fields: course.certificateTemplate.fields,
    } : null;

    const certificate = await this.prisma.certificate.create({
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
        templateSnapshot: templateSnapshot ? (templateSnapshot as Prisma.InputJsonValue) : undefined,
        // يُجمَّد هنا: انتهاء الشراكة لاحقاً لا يعيد كتابة شهادة صدرت.
        partnersSnapshot: toPartnersSnapshot(course.partners) as Prisma.InputJsonValue,
      },
    });

    await this.notifications.create({
      userId: params.studentId,
      type: 'CERTIFICATE',
      title: 'شهادتك جاهزة 🎓',
      // نفس اللفظ الذي تحمله الشهادة نفسها، من مصدره الواحد: الإشعار أول ما
      // يقرأه الطالب، وافتراقه عن المستند يُقرأ تناقضاً.
      message: `تهانينا! حصلت على شهادة إتمام ${CERTIFICATE_SUBJECT_WORD} "${course.title}"`,
      data: { certificateId: certificate.id, certificateNumber },
    });
    this.realtime.emitToUser(params.studentId, SOCKET_EVENTS.CERTIFICATE_READY, {
      certificateId: certificate.id,
      certificateNumber,
      pdfUrl: certificate.pdfUrl,
    });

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

    if (student?.email) await this.deliverEmail({ ...certificate, student: { fullName: cleanName, email: student.email }, course: { title: course.title } }).catch((error) => {
      this.logger.error(`فشل إرسال شهادة ${certificateNumber}: ${String(error)}`);
    });

    this.logger.log(`Certificate ${certificateNumber} issued for ${params.studentId}`);
    return certificate;
  }

  /**
   * إصدار يدوي من الأدمن — الطريق الوحيد لشهادة المعسكر المباشر.
   *
   * الإصدار التلقائي معلَّق على بلوغ التقدّم 100%، والتقدّم يُحسب من الدروس
   * المكتملة وحدها. فمعسكر `deliveryMode = LIVE` — جلسات بثّ بلا دروس مسجّلة —
   * نسبته صفر أبداً مهما حضر صاحبه، ولا شهادة له إطلاقاً. ولوحة الأدمن تعرض
   * `attendanceRate` لكل مشارك (`bootcamps.participants`) لتُقرأ **قبل**
   * الإصدار، وكان ذلك الرقم بلا زرّ ينفّذه.
   *
   * الحالة تُضبط `COMPLETED` هنا لا في `generate`: التسجيل مكتمل فعلاً بقرار
   * الأدمن، ولوحة الطالب تقرأ الحالة لا الشهادة. و`generate` idempotent
   * (`enrollmentId` فريد) فتكرار النداء لا يُصدر شهادة ثانية.
   */
  async issueForEnrollment(enrollmentId: string, actor?: Pick<AuthUser, 'id' | 'role'>) {
    const enrollment = await this.prisma.enrollment.findFirst({
      where: { id: enrollmentId, deletedAt: null },
      select: {
        id: true, studentId: true, courseId: true, status: true,
        course: { select: { mentorId: true, isFree: true, price: true, hasCertificate: true } },
      },
    });
    if (!enrollment) throw new NotFoundException('التسجيل غير موجود');
    // قبل فحص الدفع والواجبات: سبب الرفض الحقيقي هو قرار المعسكر، لا نقصٌ
    // يوهم الأدمن أن إكماله يُصدر الشهادة.
    if (enrollment.course.hasCertificate === false) {
      throw new CertificateDisabledError();
    }
    if (!['ACTIVE', 'COMPLETED'].includes(enrollment.status)) {
      throw new BadRequestException(
        'لا تُصدر شهادة لتسجيل ملغى أو منتهٍ — أعد تفعيله أولاً',
      );
    }
    if (actor?.role === ROLES.MENTOR && enrollment.course.mentorId !== actor.id) {
      throw new ForbiddenException('لا يمكنك تسليم شهادة لمعسكر لا تشرف عليه');
    }

    /*
     * لا شهادة لمن لم يدفع ثمن معسكر مدفوع.
     *
     * `enrollment` وُجد دون دفعة قد يعني: انضمّ قبل أن يُضاف السعر، أو
     * أُضيف يدوياً، أو تسجيل عبر باگ. المال أُخذ لدى المدفوع فالأولى
     * التحقّق منه قبل إصدار وثيقة رسمية.
     *
     * الأدمن مقيَّد هنا مثل المرشد: لا شهادة بلا دفعة إلا للمجاني.
     */
    const courseIsFree =
      enrollment.course.isFree || Number(enrollment.course.price) === 0;
    if (!courseIsFree) {
      const payment = await this.prisma.payment.findFirst({
        where: {
          userId: enrollment.studentId,
          courseId: enrollment.courseId,
          status: 'PAID',
        },
        select: { id: true },
      });
      if (!payment) {
        throw new BadRequestException(
          'لا تُصدر شهادة لطالب لم يُسدَّد ثمن المعسكر — تحقّق من سجلّ المدفوعات',
        );
      }
    }
    const existing = await this.prisma.certificate.findUnique({ where: { enrollmentId } });
    if (existing) {
      if (enrollment.status !== 'COMPLETED') {
        await this.prisma.enrollment.update({
          where: { id: enrollment.id },
          data: { status: 'COMPLETED', completedAt: new Date() },
        });
      }
      return { certificate: existing, alreadyIssued: true, emailed: Boolean(existing.emailedAt) };
    }

    await this.assertRequiredWorkCompleted(
      enrollment.studentId,
      enrollment.courseId,
    );

    const certificate = await this.generate({
      enrollmentId: enrollment.id,
      studentId: enrollment.studentId,
      courseId: enrollment.courseId,
    });

    if (enrollment.status !== 'COMPLETED') {
      await this.prisma.enrollment.update({
        where: { id: enrollment.id },
        data: { status: 'COMPLETED', completedAt: new Date() },
      });
    }

    const fresh = await this.prisma.certificate.findUnique({ where: { id: certificate.id } });
    return { certificate: fresh ?? certificate, alreadyIssued: false, emailed: Boolean(fresh?.emailedAt) };
  }

  private async assertRequiredWorkCompleted(
    studentId: string,
    courseId: string,
  ): Promise<void> {
    const outstanding = await this.prisma.assignment.count({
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
  }

  /**
   * شهادات الطالب الصادرة.
   *
   * `course` مقصورة على العنوان: هو كل ما تعرضه البطاقة (بقيّتها من الشهادة
   * نفسها — الرقم ورمز التحقق والحالة). و`include: { course: true }` كانت
   * تنقل صفّ الدورة كاملاً بأسعاره ووصفه و`discordUrl` معه، لكل شهادة.
   */
  listMine(studentId: string) {
    return this.prisma.certificate.findMany({
      where: { studentId, status: 'ISSUED' },
      orderBy: { issuedAt: 'desc' },
      include: { course: { select: { title: true } } },
    });
  }

  listAllForAdmin() {
    return this.prisma.certificate.findMany({
      orderBy: { issuedAt: 'desc' },
      take: 100,
      include: {
        course: { select: { title: true } },
        student: { select: { fullName: true, email: true } },
      },
    });
  }

  async revoke(id: string): Promise<Certificate> {
    const certificate = await this.prisma.certificate.findUnique({
      where: { id },
    });
    if (!certificate) throw new NotFoundException('الشهادة غير موجودة');
    return this.prisma.certificate.update({
      where: { id },
      data: { status: 'REVOKED', revokedAt: new Date() },
    });
  }

  async verify(code: string) {
    const cert = await this.prisma.certificate.findUnique({
      where: { verificationCode: code },
      include: { course: true, student: { select: { fullName: true } } },
    });
    if (!cert || cert.status !== 'ISSUED') {
      throw new NotFoundException('شهادة غير صالحة');
    }
    return {
      valid: true,
      certificateNumber: cert.certificateNumber,
      studentName: sanitizeCertificateText(cert.student.fullName),
      courseTitle: cert.course.title,
      issuedAt: cert.issuedAt,
      partners: readPartnersSnapshot(cert.partnersSnapshot),
    };
  }

  /**
   * مستند الشهادة القابل للطباعة/الحفظ كـPDF. عام عمداً: رمز التحقق نفسه
   * هو المفتاح (عشوائي 64-بت)، فصاحب العمل يفتح الرابط دون حساب.
   */
  async renderDocument(code: string): Promise<string> {
    const data = await this.documentData(code);
    if (data.templateSnapshot) {
      const pdfUrl = this.pdfUrlFor(data.verificationCode);
      return `<!doctype html><html lang="ar" dir="rtl"><head><meta charset="utf-8"><title>شهادة ${data.certificateNumber}</title><style>html,body,iframe{width:100%;height:100%;margin:0;border:0}body{background:#eef0f6}</style></head><body><iframe title="شهادة ${data.certificateNumber}" src="${pdfUrl}"></iframe></body></html>`;
    }
    return renderCertificateHtml(data);
  }

  /** الشهادة ملفَّ PDF جاهزاً للإرفاق بسيرة ذاتية أو المشاركة على LinkedIn. */
  async renderPdf(code: string): Promise<Uint8Array> {
    const data = await this.documentData(code);
    if (data.templateSnapshot) {
      try {
        return await renderTemplateCertificatePdf(data, data.templateSnapshot, (url) => this.fetchTemplateImage(url));
      } catch (error) {
        this.logger.error(`تعذّر رسم قالب الشهادة ${data.certificateNumber}; استُخدم التصميم الاحتياطي: ${String(error)}`);
      }
    }
    return renderCertificatePdf(data, (url) => this.fetchPartnerLogo(url));
  }

  private async documentData(code: string): Promise<CertificateDocumentData> {
    const cert = await this.prisma.certificate.findUnique({
      where: { verificationCode: code },
      include: { course: { include: { mentor: { select: { fullName: true } } } }, student: { select: { fullName: true } } },
    });
    if (!cert) throw new NotFoundException('شهادة غير موجودة');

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
    const snapshot = cert.templateSnapshot ? upsertCertificateTemplateSchema.safeParse(cert.templateSnapshot) : null;
    return {
      studentName: sanitizeCertificateText(cert.student.fullName),
      courseTitle: cert.course.title,
      certificateNumber: cert.certificateNumber,
      verificationCode: cert.verificationCode,
      issuedAt: cert.issuedAt,
      verifyUrl: `${webOrigin}/verify/${cert.verificationCode}`,
      status: cert.status === 'REVOKED' ? 'REVOKED' : 'ISSUED',
      mentorName: cert.course.mentor?.fullName,
      templateSnapshot: snapshot?.success ? snapshot.data : null,
      partners: readPartnersSnapshot(cert.partnersSnapshot),
    };
  }

  async resendEmail(id: string) {
    const certificate = await this.prisma.certificate.findUnique({
      where: { id }, include: { student: { select: { fullName: true, email: true } }, course: { select: { title: true } } },
    });
    if (!certificate) throw new NotFoundException('الشهادة غير موجودة');
    const emailed = await this.deliverEmail(certificate);
    return { emailed, emailedAt: emailed ? new Date() : certificate.emailedAt };
  }

  private async deliverEmail(certificate: Certificate & { student: { fullName: string; email: string }; course: { title: string } }) {
    if (!this.mail.isConfigured) return false;
    const webOrigin = (this.config.get<string>('WEB_ORIGIN') ?? BRAND.origin).replace(/\/+$/, '');
    const pdf = await this.renderPdf(certificate.verificationCode);
    const sent = await this.mail.send({
      ...certificateIssuedEmail({
        to: certificate.student.email, fullName: certificate.student.fullName,
        courseTitle: certificate.course.title, certificateNumber: certificate.certificateNumber,
        verifyUrl: `${webOrigin}/verify/${certificate.verificationCode}`, pdfUrl: certificate.pdfUrl ?? this.pdfUrlFor(certificate.verificationCode),
      }),
      attachments: [{ filename: `${certificate.certificateNumber}.pdf`, content: pdf, contentType: 'application/pdf' }],
    });
    if (sent) await this.prisma.certificate.update({ where: { id: certificate.id }, data: { emailedAt: new Date() } });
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
    return publicBase?.replace(/\/+$/, '') ?? (endpoint ? `${endpoint}/${bucket}` : undefined);
  }

  private assertTemplateImageLocation(input: Pick<CertificateTemplateInput, 'backgroundUrl' | 'backgroundKey'>): void {
    const storageBase = this.storageBase();
    if (!storageBase) {
      throw new BadRequestException('تعذّر التحقق من رابط القالب لأن التخزين غير مهيأ');
    }

    const expected = new URL(input.backgroundKey.replace(/^\/+/, ''), `${storageBase}/`);
    if (new URL(input.backgroundUrl).href !== expected.href) {
      throw new BadRequestException('رابط صورة القالب لا يطابق الملف المعتمد في التخزين');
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
