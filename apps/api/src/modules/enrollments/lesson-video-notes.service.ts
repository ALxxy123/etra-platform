import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import { PrismaService } from '../../database/prisma/prisma.service';
import { activeEnrollmentWhere } from './enrollment-active';

const MAX_NOTES = 100;
const noteSelect = { id: true, atSecond: true, body: true } as const;

@Injectable()
export class LessonVideoNotesService {
  constructor(private readonly prisma: PrismaService) {}

  private async accessibleVideo(db: Prisma.TransactionClient, studentId: string, lessonId: string) {
    const lesson = await db.lesson.findFirst({
      where: {
        id: lessonId, type: 'VIDEO', deletedAt: null,
        module: { deletedAt: null, course: {
          status: 'PUBLISHED', deletedAt: null,
          enrollments: { some: { studentId, ...activeEnrollmentWhere() } },
        } },
      },
      select: { id: true },
    });
    if (!lesson) throw new NotFoundException('درس الفيديو غير متاح لك.');
  }

  async list(studentId: string, lessonId: string) {
    await this.accessibleVideo(this.prisma, studentId, lessonId);
    return this.prisma.lessonVideoNote.findMany({
      where: { studentId, lessonId },
      orderBy: { atSecond: 'asc' },
      select: noteSelect,
      take: MAX_NOTES,
    });
  }

  save(studentId: string, lessonId: string, input: { atSecond: number; body: string }) {
    return this.prisma.$transaction(async (tx) => {
      const key = `etra:video-notes:${studentId}:${lessonId}`;
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${key}, 0))`;
      await this.accessibleVideo(tx, studentId, lessonId);
      const where = { studentId_lessonId_atSecond: { studentId, lessonId, atSecond: input.atSecond } };
      const existing = await tx.lessonVideoNote.findUnique({ where, select: { id: true } });
      if (!existing && await tx.lessonVideoNote.count({ where: { studentId, lessonId } }) >= MAX_NOTES) {
        throw new BadRequestException('وصلت إلى الحد الأقصى لعلامات هذا الدرس (١٠٠).');
      }
      return tx.lessonVideoNote.upsert({
        where,
        create: { studentId, lessonId, ...input },
        update: { body: input.body },
        select: noteSelect,
      });
    });
  }

  async remove(studentId: string, lessonId: string, noteId: string) {
    await this.prisma.lessonVideoNote.deleteMany({ where: { id: noteId, studentId, lessonId } });
    return { success: true };
  }
}
