import {
  ForbiddenException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { ROLES } from '@etra/constants';
import type { AuthUser } from '@etra/types';
import type { Prisma } from '@prisma/client';
import {
  SESSIONS_REPOSITORY,
  type ISessionsRepository,
  type SessionWithRelations,
} from './sessions.repository';

/**
 * قرارات الصلاحية وحدها — مفصولة عن `SessionsService` التي تملك منطق العمل
 * (فصل المسؤوليات). هذا يجعل قواعد «من يرى ماذا» في ملف واحد يُراجَع أمنياً
 * بلا خوض في تفاصيل الحجز والإنهاء.
 */
@Injectable()
export class SessionAccessService {
  constructor(
    @Inject(SESSIONS_REPOSITORY)
    private readonly repository: ISessionsRepository,
  ) {}

  async getSessionOrThrow(id: string, tx?: Prisma.TransactionClient): Promise<SessionWithRelations> {
    const session = await (tx ? this.repository.findById(id, tx) : this.repository.findById(id));
    if (!session) throw new NotFoundException('الجلسة غير موجودة');
    return session;
  }

  /** يملكها المدير أو المرشد صاحبها فقط — كل تعديل يمرّ من هنا. */
  async ensureCanManage(
    user: AuthUser,
    sessionId: string,
    tx?: Prisma.TransactionClient,
  ): Promise<SessionWithRelations> {
    const session = await this.getSessionOrThrow(sessionId, tx);
    if (user.role === ROLES.ADMIN) return session;
    if (user.role === ROLES.MENTOR && session.mentorId === user.id) {
      return session;
    }
    throw new ForbiddenException('ليست لديك صلاحية إدارة هذه الجلسة');
  }

  /**
   * يراها المدير، ومرشدها، والمشارك فيها — بشرط أن يملك الآن وصولاً لدورتها
   * إن كانت جلسة دورة (`ensureCurrentAccess`).
   */
  async ensureCanView(
    user: AuthUser,
    sessionId: string,
    now: Date = new Date(),
    tx?: Prisma.TransactionClient,
  ): Promise<SessionWithRelations> {
    const session = await this.getSessionOrThrow(sessionId, tx);
    if (user.role === ROLES.ADMIN) return session;
    if (session.mentorId === user.id) return session;
    if (session.participants.some((p) => p.studentId === user.id)) {
      await this.ensureCurrentAccess(user.id, session, now, tx);
      return session;
    }
    throw new ForbiddenException('لست مشاركاً في هذه الجلسة');
  }

  /**
   * صفّ المشاركة في جلسة الدورة سجلٌّ تاريخي لا إذن.
   *
   * سحب الوصول يُبقي صفوف من حضر وصفوف الجلسات المنتهية (حذفها يزوّر تاريخ
   * الحضور ومقاييس المعسكر)، فلو كفى الصفّ وحده لبقي المسحوب يقرأ الملخّص
   * والتسجيل، ويسجّل حضوره، ويصله التذكير. الجلسة بلا دورة لا يمسّها هذا:
   * وصولها يأتي من الحجز نفسه.
   */
  async ensureCurrentAccess(
    studentId: string,
    session: { courseId: string | null },
    now: Date = new Date(),
    tx?: Prisma.TransactionClient,
  ): Promise<void> {
    if (session.courseId == null) return;
    const active = tx
      ? await this.repository.filterActiveCourseStudents(session.courseId, [studentId], now, tx)
      : await this.repository.filterActiveCourseStudents(session.courseId, [studentId], now);
    if (active.length === 0) {
      throw new ForbiddenException('انتهى وصولك إلى هذا المعسكر');
    }
  }

  /** فتحة التقويم يملكها مرشدها وحده (أو المدير). */
  async ensureCanManageSchedule(user: AuthUser, scheduleId: string) {
    const schedule = await this.repository.findSchedule(scheduleId);
    if (!schedule) throw new NotFoundException('الموعد غير موجود');
    if (user.role === ROLES.ADMIN) return schedule;
    if (user.role === ROLES.MENTOR && schedule.mentorId === user.id) {
      return schedule;
    }
    throw new ForbiddenException('ليست لديك صلاحية إدارة هذا الموعد');
  }
}
