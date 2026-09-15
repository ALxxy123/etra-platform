import { Injectable } from '@nestjs/common';
import { Prisma, type DiscordSyncStatus } from '@prisma/client';
import { PrismaService } from '../../database/prisma/prisma.service';
import { studentCourseEntitlementWhere } from '../courses/course-access.service';
import {
  DiscordAccountTakenError,
  type BootcampDiscordConfigInput,
  type DiscordProfileInput,
  type IDiscordRepository,
  type RoleGrantWrite,
} from './discord.repository';

/**
 * دور المجتمع يتبع **حساباً يستطيع دخول المنصة**: غير محذوف وحالته `ACTIVE`.
 * الموقوف (`SUSPENDED`) والمعطَّل (`INACTIVE`) يُرفضان عند الدخول
 * (`AuthService`) وتُسحب جلساتهما — فلا يبقى لهما وصول إلى قنوات المعسكر
 * عبر Discord. و`PENDING` لم يثبت بريده بعد فلا يستطيع الدخول أصلاً.
 */
const ACTIVE_STUDENT = { student: { deletedAt: null, status: 'ACTIVE' as const } };

@Injectable()
export class PrismaDiscordRepository implements IDiscordRepository {
  constructor(private readonly prisma: PrismaService) {}

  findAccountByUserId(userId: string) {
    return this.prisma.discordAccount.findUnique({ where: { userId } });
  }

  findAccountByDiscordId(discordUserId: string) {
    return this.prisma.discordAccount.findUnique({ where: { discordUserId } });
  }

  async saveAccount(userId: string, profile: DiscordProfileInput) {
    try {
      return await this.prisma.discordAccount.upsert({
        where: { userId },
        create: { userId, ...profile },
        update: { ...profile, connectedAt: new Date() },
      });
    } catch (error) {
      // فحصٌ ثم كتابة ليس ذرّياً: القيد الفريد هو الحارس الأخير.
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === 'P2002'
      ) {
        throw new DiscordAccountTakenError();
      }
      throw error;
    }
  }

  async deleteAccount(userId: string) {
    await this.prisma.discordAccount.deleteMany({ where: { userId } });
  }

  async listSyncCandidates(afterUserId: string | null, limit: number) {
    const rows = await this.prisma.user.findMany({
      where: {
        ...(afterUserId ? { id: { gt: afterUserId } } : {}),
        OR: [
          { discordAccount: { isNot: null } },
          { discordRoleGrants: { some: { NOT: { action: 'REVOKE', status: 'SYNCED' } } } },
        ],
      },
      orderBy: { id: 'asc' },
      take: limit,
      select: { id: true },
    });
    return rows.map((row) => row.id);
  }

  async createOAuthState(input: {
    stateHash: string;
    userId: string;
    courseId: string | null;
    expiresAt: Date;
  }) {
    await this.prisma.discordOAuthState.create({ data: input });
  }

  async consumeOAuthState(stateHash: string, now: Date) {
    const claimed = await this.prisma.discordOAuthState.updateMany({
      where: { stateHash, consumedAt: null, expiresAt: { gt: now } },
      data: { consumedAt: now },
    });
    if (claimed.count !== 1) return null;
    return this.prisma.discordOAuthState.findUnique({ where: { stateHash } });
  }

  async deleteOAuthStatesBefore(cutoff: Date) {
    const result = await this.prisma.discordOAuthState.deleteMany({
      where: { expiresAt: { lt: cutoff } },
    });
    return result.count;
  }

  findConfig(courseId: string) {
    return this.prisma.bootcampDiscordConfig.findUnique({ where: { courseId } });
  }

  listEnabledConfigs() {
    return this.prisma.bootcampDiscordConfig.findMany({
      where: { enabled: true, course: { deletedAt: null } },
    });
  }

  saveConfig(courseId: string, input: BootcampDiscordConfigInput, actorId: string) {
    return this.prisma.bootcampDiscordConfig.upsert({
      where: { courseId },
      create: { courseId, ...input, updatedById: actorId },
      update: { ...input, updatedById: actorId },
    });
  }

  findBootcamp(courseId: string) {
    return this.prisma.course.findFirst({
      where: { id: courseId, deletedAt: null },
      select: { id: true, title: true },
    });
  }

  async entitledCourseIds(userId: string, courseIds: string[], now: Date) {
    if (!courseIds.length) return new Set<string>();
    const rows = await this.prisma.enrollment.findMany({
      where: {
        studentId: userId,
        courseId: { in: courseIds },
        ...studentCourseEntitlementWhere(now),
        ...ACTIVE_STUDENT,
      },
      select: { courseId: true },
    });
    return new Set(rows.map((row) => row.courseId));
  }

  async linkedEntitledUserIds(courseId: string, now: Date) {
    const rows = await this.prisma.enrollment.findMany({
      where: {
        courseId,
        ...studentCourseEntitlementWhere(now),
        student: { ...ACTIVE_STUDENT.student, discordAccount: { isNot: null } },
      },
      select: { studentId: true },
    });
    return rows.map((row) => row.studentId);
  }

  listRoleGrants(userId: string) {
    return this.prisma.discordRoleGrant.findMany({ where: { userId } });
  }

  saveRoleGrant(userId: string, courseId: string, data: RoleGrantWrite) {
    return this.prisma.discordRoleGrant.upsert({
      where: { userId_courseId: { userId, courseId } },
      create: { userId, courseId, ...data },
      update: data,
    });
  }

  listRoleGrantFailures(courseId: string | null, limit: number) {
    return this.prisma.discordRoleGrant.findMany({
      where: { status: 'FAILED', ...(courseId ? { courseId } : {}) },
      orderBy: { lastErrorAt: 'desc' },
      take: limit,
      include: {
        user: { select: { fullName: true, email: true } },
        course: { select: { title: true } },
      },
    });
  }

  async countRoleGrants(courseId: string) {
    const groups = await this.prisma.discordRoleGrant.groupBy({
      by: ['status'],
      where: { courseId, action: 'GRANT' },
      _count: { _all: true },
    });
    const counts: Record<DiscordSyncStatus, number> = { PENDING: 0, SYNCED: 0, FAILED: 0 };
    for (const group of groups) counts[group.status] = group._count._all;
    return counts;
  }

  async makeFailuresDue(courseId: string | null, now: Date) {
    const where = { status: 'FAILED' as const, ...(courseId ? { courseId } : {}) };
    const rows = await this.prisma.discordRoleGrant.findMany({
      where,
      select: { userId: true },
      distinct: ['userId'],
    });
    await this.prisma.discordRoleGrant.updateMany({ where, data: { nextAttemptAt: now } });
    return rows.map((row) => row.userId);
  }
}
