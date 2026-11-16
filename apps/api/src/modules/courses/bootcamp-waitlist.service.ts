import { ConflictException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import type { Prisma } from '@prisma/client';
import { SOCKET_EVENTS } from '@etra/constants';
import { PrismaService } from '../../database/prisma/prisma.service';
import { activeEnrollmentWhere } from '../enrollments/enrollment-active';
import { assertScheduleFitsAccess } from '../enrollments/enrollment-access-policy';
import { RealtimeGateway } from '../realtime/realtime.gateway';
import { evaluateBootcamp } from './bootcamp-status';

const PUBLISHED = { kind: 'BOOTCAMP', status: 'PUBLISHED', deletedAt: null } as const;
const BATCH = 100;
const courseSelect = {
  id: true, slug: true, title: true, startsAt: true, endsAt: true, enrollmentClosesAt: true,
  seats: true, deliveryMode: true,
} as const;

@Injectable()
export class BootcampWaitlistService {
  private readonly logger = new Logger(BootcampWaitlistService.name);

  constructor(private readonly prisma: PrismaService, private readonly realtime: RealtimeGateway) {}

  private course(db: Prisma.TransactionClient, courseId: string) {
    return db.course.findFirst({ where: { id: courseId, ...PUBLISHED }, select: courseSelect });
  }

  async status(studentId: string, courseId: string) {
    const row = await this.prisma.bootcampWaitlistEntry.findUnique({
      where: { studentId_courseId: { studentId, courseId } },
      select: { notifiedAt: true },
    });
    return { status: !row ? 'off' : row.notifiedAt ? 'notified' : 'waiting' } as const;
  }

  async subscribe(studentId: string, courseId: string, now = new Date()) {
    const course = await this.course(this.prisma, courseId);
    if (!course) throw new NotFoundException('المعسكر غير متاح.');
    const enrolled = activeEnrollmentWhere(now);
    const [taken, mine] = await Promise.all([
      this.prisma.enrollment.count({ where: { courseId, ...enrolled } }),
      this.prisma.enrollment.findFirst({ where: { courseId, studentId, ...enrolled }, select: { id: true } }),
    ]);
    if (mine) throw new ConflictException('لديك تسجيل نشط في هذا المعسكر.');
    if (evaluateBootcamp(course, taken, now).enrollmentOpen) {
      throw new ConflictException('التسجيل متاح الآن. حدّث الصفحة للتسجيل.');
    }
    await this.prisma.bootcampWaitlistEntry.upsert({
      where: { studentId_courseId: { studentId, courseId } },
      create: { studentId, courseId, joinedAt: now },
      update: { notifiedAt: null },
    });
    return { status: 'waiting' } as const;
  }

  async unsubscribe(studentId: string, courseId: string) {
    await this.prisma.bootcampWaitlistEntry.deleteMany({ where: { studentId, courseId } });
    return { status: 'off' } as const;
  }

  @Cron('41 * * * * *', { name: 'bootcamp-waitlist', waitForCompletion: true })
  async dispatch(now = new Date()) {
    const active = activeEnrollmentWhere(now);
    const courses = await this.prisma.course.findMany({
      where: {
        ...PUBLISHED,
        OR: [{ enrollmentClosesAt: null }, { enrollmentClosesAt: { gt: now } }],
        waitlist: { some: { notifiedAt: null } },
      },
      select: courseSelect,
    });
    if (!courses.length) return;
    const counts = await this.prisma.enrollment.groupBy({
      by: ['courseId'], where: { courseId: { in: courses.map(({ id }) => id) }, ...active }, _count: { _all: true },
    });
    const taken = new Map(counts.map((row) => [row.courseId, row._count._all]));
    for (const course of courses) {
      if (!evaluateBootcamp(course, taken.get(course.id) ?? 0, now).enrollmentOpen) continue;
      try {
        const notifications = await this.prisma.$transaction(async (tx) => {
          const key = `etra:bootcamp-waitlist:${course.id}`;
          const [lock] = await tx.$queryRaw<{ locked: boolean }[]>`SELECT pg_try_advisory_xact_lock(hashtextextended(${key}, 0)) AS locked`;
          if (!lock?.locked) return [];
          const current = await this.course(tx, course.id);
          if (!current) return [];
          const count = await tx.enrollment.count({ where: { courseId: current.id, ...active } });
          if (!evaluateBootcamp(current, count, now).enrollmentOpen) return [];
          assertScheduleFitsAccess(current, now);
          const queue = await tx.bootcampWaitlistEntry.findMany({
            where: {
              courseId: current.id, notifiedAt: null,
              student: { role: 'STUDENT', status: 'ACTIVE', deletedAt: null, enrollments: {
                none: { courseId: current.id, ...active },
              } },
            },
            orderBy: [{ joinedAt: 'asc' }, { studentId: 'asc' }],
            take: BATCH,
            select: { studentId: true },
          });
          if (!queue.length) return [];
          const claimed = await tx.bootcampWaitlistEntry.updateManyAndReturn({
            where: { courseId: current.id, notifiedAt: null, studentId: { in: queue.map(({ studentId }) => studentId) } },
            data: { notifiedAt: now },
            select: { studentId: true },
          });
          return tx.notification.createManyAndReturn({
            data: claimed.map(({ studentId }) => ({
              userId: studentId,
              type: 'SYSTEM',
              title: 'التسجيل متاح الآن',
              browserPushDueAt: now,
              message: `أُتيح التسجيل في «${current.title}». افتح صفحة المعسكر للاطلاع على المقاعد المتاحة.`,
              data: { kind: 'bootcamp_waitlist', slug: current.slug },
            })),
          });
        });
        for (const notification of notifications) {
          void this.realtime.emitToUser(notification.userId, SOCKET_EVENTS.NOTIFICATION_NEW, notification).catch(() => undefined);
        }
      } catch (error) {
        this.logger.error(`تعذّر إرسال تنبيهات قائمة انتظار المعسكر ${course.id}`, error);
      }
    }
  }
}
