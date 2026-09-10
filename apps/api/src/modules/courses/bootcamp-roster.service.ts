import { Injectable, Logger } from '@nestjs/common';
import { PrismaService } from '../../database/prisma/prisma.service';
import { activeEnrollmentWhere } from '../enrollments/enrollment-active';

/**
 * سجلّ مشاركي المعسكر.
 *
 * **لماذا تُجسَّد الصفوف بدل تخفيف الحرّاس:** شراء المعسكر يُنشئ `Enrollment`
 * لا `SessionParticipant`، بينما جلسات الطالب تُقرأ من `participants`. فالمشتري
 * لا يرى جلسات معسكره، و`GET /sessions/:id` يردّ ٤٠٣، ولا يمكن رصد حضوره
 * فيبقى تقرير الحضور صفراً للجميع.
 *
 * والتجسيد يُحيي كذلك `session-reminders.service` المكتوب أصلاً لجلسات المعسكر
 * («تذكير المشاركين بجلسات المعسكر») والذي لا يرسل اليوم شيئاً لأي معسكر، لأن
 * حلقته تدور على `session.participants` وهي فارغة دائماً.
 *
 * كل الكتابات عديمة الأثر بالتكرار: `createMany({ skipDuplicates: true })` فوق
 * `@@unique([sessionId, studentId])` — فلا معالجة P2002 في أي موضع.
 */
@Injectable()
export class BootcampRosterService {
  private readonly logger = new Logger(BootcampRosterService.name);

  constructor(private readonly prisma: PrismaService) {}

  /** يُدرج الطالب في كل جلسات المعسكر القائمة — يُنادى عند التسجيل. */
  async addStudentToCourseSessions(
    courseId: string,
    studentId: string,
  ): Promise<number> {
    const sessions = await this.prisma.liveSession.findMany({
      where: { courseId, deletedAt: null },
      select: { id: true },
    });
    if (sessions.length === 0) return 0;

    const { count } = await this.prisma.sessionParticipant.createMany({
      data: sessions.map((session) => ({
        sessionId: session.id,
        studentId,
      })),
      skipDuplicates: true,
    });
    return count;
  }

  /** يُدرج كل مسجّلي المعسكر في جلسة جديدة — يُنادى عند إنشاء الجلسة. */
  async addEnrolledToSession(
    sessionId: string,
    courseId: string,
  ): Promise<number> {
    const enrollments = await this.prisma.enrollment.findMany({
      // تعريف «النشط» الواحد — يشمل انتهاء الصلاحية لا الحالة وحدها.
      where: { courseId, ...activeEnrollmentWhere() },
      select: { studentId: true },
    });
    if (enrollments.length === 0) return 0;

    const { count } = await this.prisma.sessionParticipant.createMany({
      data: enrollments.map((enrollment) => ({
        sessionId,
        studentId: enrollment.studentId,
      })),
      skipDuplicates: true,
    });
    return count;
  }

  /**
   * يسحب الوصول المستقبلي عند الاسترداد.
   *
   * **الجلسات المجدولة وحدها، ولا يُحذف صفّ حضر صاحبه.** حذف حضور وقع فعلاً
   * يزوّر التاريخ ويُفسد شاشة مشاركي المرشد إن أعاد الطالب الشراء. الوصول
   * لما هو آتٍ يُسحب، والماضي يبقى كما كان.
   */
  async removeStudentFromCourseSessions(
    courseId: string,
    studentId: string,
  ): Promise<number> {
    const { count } = await this.prisma.sessionParticipant.deleteMany({
      where: {
        studentId,
        attended: false,
        session: { courseId, status: 'SCHEDULED', deletedAt: null },
      },
    });
    return count;
  }

  /**
   * مزامنة لا تُفشل المسار الذي استدعاها.
   *
   * التسجيل والاسترداد يقعان بعد أخذ المال أو ردّه؛ فشل مزامنة السجلّ يُسجَّل
   * ولا يُسقط العملية — الوصول للمعسكر نفسه قائم بالتسجيل، والسجلّ يُصلَح
   * بإعادة المزامنة.
   */
  async syncQuietly(
    label: string,
    run: () => Promise<number>,
  ): Promise<void> {
    try {
      await run();
    } catch (error) {
      this.logger.error(`تعذّرت مزامنة سجلّ المعسكر (${label}): ${String(error)}`);
    }
  }
}
