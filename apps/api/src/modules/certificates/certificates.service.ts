import { randomBytes } from 'node:crypto';
import {
  BadRequestException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import type { Certificate } from '@prisma/client';
import { BRAND } from '@etra/constants';
import { ConfigService } from '@nestjs/config';
import { PrismaService } from '../../database/prisma/prisma.service';
import {
  CERTIFICATE_SUBJECT_WORD,
  renderCertificateHtml,
  type CertificateDocumentData,
} from './certificate-document';
import { renderCertificatePdf } from './certificate-pdf';
import { NotificationsService } from '../notifications/notifications.service';
import { RealtimeGateway } from '../realtime/realtime.gateway';
import { SOCKET_EVENTS } from '@etra/constants';
import { BadgeDispatcher } from '../badges/badge.dispatcher';

@Injectable()
export class CertificatesService {
  private readonly logger = new Logger(CertificatesService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly notifications: NotificationsService,
    private readonly realtime: RealtimeGateway,
    private readonly config: ConfigService,
    private readonly badges: BadgeDispatcher,
  ) {}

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

    const course = await this.prisma.course.findUnique({
      where: { id: params.courseId },
    });
    if (!course) throw new NotFoundException('المعسكر غير موجود');

    const certificateNumber = await this.uniqueNumber();
    const verificationCode = randomBytes(8).toString('hex');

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
  async issueForEnrollment(enrollmentId: string): Promise<Certificate> {
    const enrollment = await this.prisma.enrollment.findFirst({
      where: { id: enrollmentId, deletedAt: null },
      select: { id: true, studentId: true, courseId: true, status: true },
    });
    if (!enrollment) throw new NotFoundException('التسجيل غير موجود');
    if (!['ACTIVE', 'COMPLETED'].includes(enrollment.status)) {
      throw new BadRequestException(
        'لا تُصدر شهادة لتسجيل ملغى أو منتهٍ — أعد تفعيله أولاً',
      );
    }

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

    return certificate;
  }

  listMine(studentId: string) {
    return this.prisma.certificate.findMany({
      where: { studentId, status: 'ISSUED' },
      orderBy: { issuedAt: 'desc' },
      include: { course: true },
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
      studentName: cert.student.fullName,
      courseTitle: cert.course.title,
      issuedAt: cert.issuedAt,
    };
  }

  /**
   * مستند الشهادة القابل للطباعة/الحفظ كـPDF. عام عمداً: رمز التحقق نفسه
   * هو المفتاح (عشوائي 64-بت)، فصاحب العمل يفتح الرابط دون حساب.
   */
  async renderDocument(code: string): Promise<string> {
    return renderCertificateHtml(await this.documentData(code));
  }

  /** الشهادة ملفَّ PDF جاهزاً للإرفاق بسيرة ذاتية أو المشاركة على LinkedIn. */
  async renderPdf(code: string): Promise<Uint8Array> {
    return renderCertificatePdf(await this.documentData(code));
  }

  private async documentData(code: string): Promise<CertificateDocumentData> {
    const cert = await this.prisma.certificate.findUnique({
      where: { verificationCode: code },
      include: { course: true, student: { select: { fullName: true } } },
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
    return {
      studentName: cert.student.fullName,
      courseTitle: cert.course.title,
      certificateNumber: cert.certificateNumber,
      verificationCode: cert.verificationCode,
      issuedAt: cert.issuedAt,
      verifyUrl: `${webOrigin}/verify/${cert.verificationCode}`,
      status: cert.status === 'REVOKED' ? 'REVOKED' : 'ISSUED',
    };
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
