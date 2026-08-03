import {
  ForbiddenException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { ROLES } from '@etra/constants';
import type { AuthUser } from '@etra/types';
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

  async getSessionOrThrow(id: string): Promise<SessionWithRelations> {
    const session = await this.repository.findById(id);
    if (!session) throw new NotFoundException('الجلسة غير موجودة');
    return session;
  }

  /** يملكها المدير أو المرشد صاحبها فقط — كل تعديل يمرّ من هنا. */
  async ensureCanManage(
    user: AuthUser,
    sessionId: string,
  ): Promise<SessionWithRelations> {
    const session = await this.getSessionOrThrow(sessionId);
    if (user.role === ROLES.ADMIN) return session;
    if (user.role === ROLES.MENTOR && session.mentorId === user.id) {
      return session;
    }
    throw new ForbiddenException('ليست لديك صلاحية إدارة هذه الجلسة');
  }

  /** يراها المدير، ومرشدها، وكل مشارك مسجَّل فيها. */
  async ensureCanView(
    user: AuthUser,
    sessionId: string,
  ): Promise<SessionWithRelations> {
    const session = await this.getSessionOrThrow(sessionId);
    if (user.role === ROLES.ADMIN) return session;
    if (session.mentorId === user.id) return session;
    if (session.participants.some((p) => p.studentId === user.id)) {
      return session;
    }
    throw new ForbiddenException('لست مشاركاً في هذه الجلسة');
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
