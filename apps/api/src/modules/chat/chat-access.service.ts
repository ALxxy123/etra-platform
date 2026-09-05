import { activeEnrollmentWhere } from '../enrollments/enrollment-active';
import {
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { ROLES } from '@etra/constants';
import type { AuthUser } from '@etra/types';
import { PrismaService } from '../../database/prisma/prisma.service';

/**
 * من يحقّ له مراسلة من.
 *
 * محادثة مفتوحة للجميع تعني بريداً مزعجاً بين الطلاب وانتحالاً للدعم، فالقاعدة
 * هنا: المراسلة تتبع علاقة قائمة أصلاً (إرشاد أو تسجيل في دورة)، والمدير
 * استثناء لأنه الجهة التي يُشتكى إليها.
 */
@Injectable()
export class ChatAccessService {
  constructor(private readonly prisma: PrismaService) {}

  async ensureCanStartWith(user: AuthUser, targetId: string): Promise<void> {
    if (user.id === targetId) {
      throw new ForbiddenException('لا يمكنك مراسلة نفسك');
    }

    const target = await this.prisma.user.findFirst({
      where: { id: targetId, deletedAt: null, status: { not: 'SUSPENDED' } },
      select: { id: true, role: true },
    });
    if (!target) throw new NotFoundException('المستخدم غير موجود');

    // المدير يراسل الجميع، والجميع يراسلون المدير (قناة الدعم البشري)
    if (user.role === ROLES.ADMIN || target.role === ROLES.ADMIN) return;

    const mentorId = user.role === ROLES.MENTOR ? user.id : target.id;
    const studentId = user.role === ROLES.MENTOR ? target.id : user.id;

    // لا بد أن يكون أحد الطرفين مرشداً للآخر — طالب↔طالب ومرشد↔مرشد مرفوضان
    const isMentorStudentPair =
      (user.role === ROLES.MENTOR && target.role === ROLES.STUDENT) ||
      (user.role === ROLES.STUDENT && target.role === ROLES.MENTOR);
    if (!isMentorStudentPair) {
      throw new ForbiddenException('المراسلة متاحة بينك وبين مرشدك أو الدعم');
    }

    const [assigned, enrolled] = await Promise.all([
      this.prisma.mentorStudent.findFirst({
        where: { mentorId, studentId, deletedAt: null },
        select: { id: true },
      }),
      this.prisma.enrollment.findFirst({
        where: { mentorId, studentId, ...activeEnrollmentWhere() },
        select: { id: true },
      }),
    ]);
    if (!assigned && !enrolled) {
      throw new ForbiddenException('لا توجد علاقة إرشاد تتيح المراسلة');
    }
  }
}
