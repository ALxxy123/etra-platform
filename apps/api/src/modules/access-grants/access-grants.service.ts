import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type { AccessGrant } from '@prisma/client';
import { PrismaService } from '../../database/prisma/prisma.service';
import { EnrollmentsService } from '../enrollments/enrollments.service';
import { BootcampsService } from '../courses/bootcamps.service';
import { NotificationsService } from '../notifications/notifications.service';

export interface GrantAccessInput {
  studentId: string;
  courseId: string;
  reason: string;
  note?: string;
}

/** الحدّ الأعلى لحجم الصفحة — طلبٌ واحد لا يسحب الدفتر كلّه. */
const MAX_PAGE_SIZE = 200;

/**
 * منح مقعد في معسكر مدفوع بقرار إداري (فائز مسابقة مثلاً).
 *
 * **ما لا يحدث هنا عمداً:** لا `Payment`، ولا حصة مرشد، ولا أوسمة شراء
 * (`FIRST_PURCHASE` / `PURCHASE_COUNT`)، ولا فاتورة. لم يكن شراءً، وإطلاق
 * أوسمة الشراء عليه كذبٌ على الطالب وعلى الدفتر معاً.
 *
 * ولذلك لا تظهر المنحة في تقارير الإيرادات: التقارير تفلتر `status='PAID'`
 * وما من دفعة أصلاً — بلا سطر تصفية واحد في وحدة التقارير.
 */
@Injectable()
export class AccessGrantsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly enrollments: EnrollmentsService,
    private readonly bootcamps: BootcampsService,
    private readonly notifications: NotificationsService,
  ) {}

  async grant(input: GrantAccessInput, actorId: string): Promise<AccessGrant> {
    // مانحٌ يمنح نفسه لا يُراجَع: القرار والمستفيد شخص واحد.
    if (input.studentId === actorId) {
      throw new BadRequestException('لا يجوز منح مقعد لنفسك');
    }

    const student = await this.prisma.user.findFirst({
      where: { id: input.studentId, deletedAt: null },
    });
    if (!student) throw new NotFoundException('الطالب غير موجود');

    const course = await this.prisma.course.findFirst({
      where: { id: input.courseId, deletedAt: null },
    });
    if (!course) throw new NotFoundException('المعسكر غير موجود');

    if (await this.enrollments.hasLiveEnrollment(input.studentId, course.id)) {
      throw new BadRequestException('الطالب مسجّل في هذا المعسكر بالفعل');
    }

    const enrollment = await this.enrollments.enrollAfterPayment(
      input.studentId,
      course.id,
    );

    // `noteOversellAtSettlement` لا `ensurePurchasable`: منحُ فائزٍ مقعداً في
    // معسكر ممتلئ قرارٌ إداري يجب أن ينجح ويُسجَّل التجاوز، لا أن يُرفض. وهو
    // نفس ما يفعله خطّ التسوية للشراء المدفوع.
    await this.bootcamps.noteOversellAtSettlement(course.id, input.studentId);

    const grant = await this.prisma.accessGrant.create({
      data: {
        studentId: input.studentId,
        courseId: course.id,
        grantedById: actorId,
        reason: input.reason,
        note: input.note,
        listPriceSnapshot: course.price,
        enrollmentId: enrollment.id,
      },
    });

    // `ENROLLMENT` لا `PAYMENT`: الطالب سُجِّل ولم يدفع، وإشعار دفعٍ لم تقع
    // يربكه ويُفسد تصنيف إشعاراته.
    await this.notifications.create({
      userId: input.studentId,
      type: 'ENROLLMENT',
      title: 'فُتح لك معسكر',
      message: `تم فتح «${course.title}» لك. بالتوفيق!`,
      dedupeKey: `access-grant:${grant.id}`,
    });

    return grant;
  }

  /** سحب المنحة. الدفتر إلحاقي: يُختم السطر ولا يُحذف. */
  async revoke(grantId: string, actorId: string): Promise<AccessGrant> {
    const grant = await this.prisma.accessGrant.findUnique({
      where: { id: grantId },
    });
    if (!grant) throw new NotFoundException('المنحة غير موجودة');
    if (grant.revokedAt) throw new BadRequestException('المنحة مسحوبة مسبقاً');

    await this.enrollments.revokeAccess(
      grant.studentId,
      grant.courseId,
      'سحب منحة',
    );

    return this.prisma.accessGrant.update({
      where: { id: grantId },
      data: { revokedAt: new Date(), revokedById: actorId },
    });
  }

  /**
   * دفتر المنح مع **مجموع القيمة التقديرية** — جواب سؤال المالية «كم مقعد
   * وهبناه وكم يساوي؟». المجموع على الدفتر كلّه لا على الصفحة المعروضة: مجموعٌ
   * يتغيّر بتقليب الصفحات لا يُبنى عليه قرار.
   */
  async list(options: { page?: number; pageSize?: number } = {}) {
    const page = Math.max(1, options.page ?? 1);
    const pageSize = Math.min(
      MAX_PAGE_SIZE,
      Math.max(1, options.pageSize ?? 50),
    );

    const [items, total, sum] = await Promise.all([
      this.prisma.accessGrant.findMany({
        orderBy: { createdAt: 'desc' },
        skip: (page - 1) * pageSize,
        take: pageSize,
        include: {
          student: { select: { id: true, fullName: true, email: true } },
          course: { select: { id: true, title: true } },
          grantedBy: { select: { id: true, fullName: true } },
        },
      }),
      this.prisma.accessGrant.count(),
      this.prisma.accessGrant.aggregate({
        _sum: { listPriceSnapshot: true },
      }),
    ]);

    return {
      items,
      total,
      page,
      pageSize,
      totalValue: Number(sum._sum.listPriceSnapshot ?? 0),
    };
  }
}
