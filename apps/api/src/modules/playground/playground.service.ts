import { Injectable, NotFoundException } from '@nestjs/common';
import type { CodeSnippet } from '@prisma/client';
import { PrismaService } from '../../database/prisma/prisma.service';
import { CourseAccessService } from '../courses/course-access.service';
import type { AuthUser } from '@etra/types';
import type { SaveSnippetDto } from './dto/playground.dto';

/**
 * حفظ واسترجاع محاولات الطالب في محرر الأكواد.
 *
 * لا يوجد هنا تنفيذ للكود ولا يُخطَّط له على الخادم: تشغيل كود يكتبه مستخدم
 * داخل عمليتنا هو تنفيذ عن بُعد بتعريفه، وعزله يحتاج حاويات معزولة وحدود موارد
 * وشبكة مغلقة. التنفيذ يجري في متصفح الطالب عبر WebAssembly، والخادم لا يرى
 * إلا نصّاً يخزّنه.
 */
@Injectable()
export class PlaygroundService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly courseAccess: CourseAccessService,
  ) {}

  /** المحاولة المحفوظة لهذا الدرس، أو null ليبدأ المحرر بالقالب الافتراضي. */
  async find(
    user: AuthUser,
    lessonId: string | undefined,
    language: string,
  ): Promise<CodeSnippet | null> {
    if (lessonId) await this.courseAccess.ensureCanAccessLesson(user, lessonId);
    return this.prisma.codeSnippet.findFirst({
      where: { userId: user.id, lessonId: lessonId ?? null, language },
    });
  }

  listMine(userId: string): Promise<CodeSnippet[]> {
    return this.prisma.codeSnippet.findMany({
      where: { userId },
      orderBy: { updatedAt: 'desc' },
      take: 50,
    });
  }

  /**
   * حفظ فوقيّ: مفتاح `(userId, lessonId, language)` فريد، فالطالب يملك محاولة
   * واحدة جارية لكل درس ولغة بدل تراكم نسخ لا يرجع إليها.
   */
  async save(user: AuthUser, dto: SaveSnippetDto): Promise<CodeSnippet> {
    if (dto.lessonId) {
      await this.courseAccess.ensureCanAccessLesson(user, dto.lessonId);
    }

    const existing = await this.prisma.codeSnippet.findFirst({
      where: {
        userId: user.id,
        lessonId: dto.lessonId ?? null,
        language: dto.language,
      },
      select: { id: true },
    });

    const data = {
      source: dto.source,
      lastOutput: dto.lastOutput ?? null,
    };

    return existing
      ? this.prisma.codeSnippet.update({ where: { id: existing.id }, data })
      : this.prisma.codeSnippet.create({
          data: {
            userId: user.id,
            lessonId: dto.lessonId,
            language: dto.language,
            ...data,
          },
        });
  }

  async remove(userId: string, id: string): Promise<void> {
    const snippet = await this.prisma.codeSnippet.findUnique({ where: { id } });
    if (!snippet || snippet.userId !== userId) {
      throw new NotFoundException('المقتطف غير موجود');
    }
    await this.prisma.codeSnippet.delete({ where: { id } });
  }
}
