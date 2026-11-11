import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type { Lesson, LessonResource, Module } from '@prisma/client';
import type { AuthUser } from '@etra/types';
import { lessonVideoSource } from '@etra/validators';
import { PrismaService } from '../../database/prisma/prisma.service';
import { ROLES } from '@etra/constants';
import { CourseAccessService } from '../courses/course-access.service';
import { nextPreviewApproval } from '../courses/preview-lesson';
import { LessonVideosService } from '../lesson-videos/lesson-videos.service';
import type {
  CreateLessonDto,
  CreateModuleDto,
  CreateResourceDto,
  UpdateLessonDto,
  UpdateModuleDto,
} from './dto/content.dto';
import { youtubeEmbedProblem } from './youtube-embed.check';

@Injectable()
export class ContentService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly access: CourseAccessService,
    private readonly videos: LessonVideosService,
  ) {}

  // ---- Modules ----
  async createModule(dto: CreateModuleDto, user: AuthUser): Promise<Module> {
    await this.access.ensureCanManageCourse(user, dto.courseId);
    return this.prisma.module.create({ data: dto });
  }

  async updateModule(
    id: string,
    dto: UpdateModuleDto,
    user: AuthUser,
  ): Promise<Module> {
    const module = await this.ensureModule(id);
    await this.access.ensureCanManageCourse(user, module.courseId);
    return this.prisma.module.update({ where: { id }, data: dto });
  }

  async deleteModule(id: string, user: AuthUser): Promise<Module> {
    const module = await this.ensureModule(id);
    await this.access.ensureCanManageCourse(user, module.courseId);
    return this.prisma.module.update({
      where: { id },
      data: { deletedAt: new Date() },
    });
  }

  // ---- Lessons ----
  async createLesson(dto: CreateLessonDto, user: AuthUser): Promise<Lesson> {
    const module = await this.ensureModule(dto.moduleId);
    await this.access.ensureCanManageCourse(user, module.courseId);
    await this.ensurePlayableVideo(dto.videoUrl);
    const previewApprovedAt = nextPreviewApproval({
      requested: dto.isPreview,
      isAdmin: user.role === ROLES.ADMIN,
    });
    return this.prisma.lesson.create({
      data: { ...dto, previewApprovedAt: previewApprovedAt ?? null },
    });
  }

  async updateLesson(
    id: string,
    dto: UpdateLessonDto,
    user: AuthUser,
  ): Promise<Lesson> {
    const lesson = await this.ensureLesson(id);
    await this.access.ensureCanManageCourse(user, lesson.module.courseId);
    // الرابط المحفوظ سابقاً لا يُعاد فحصه: تعديل عنوان درسٍ لا يتوقّف على YouTube.
    if (dto.videoUrl !== lesson.videoUrl) {
      await this.ensurePlayableVideo(dto.videoUrl);
    }
    // علامة «درس مجاني» من المرشد طلبٌ ينتظر الأدمن، لا فتحٌ فوري.
    const previewApprovedAt = nextPreviewApproval({
      requested: dto.isPreview,
      isAdmin: user.role === ROLES.ADMIN,
      current: lesson,
    });
    return this.prisma.lesson.update({
      where: { id },
      data: {
        ...dto,
        ...(previewApprovedAt === undefined ? {} : { previewApprovedAt }),
      },
    });
  }

  // ---- طلبات المعاينة المجانية (الأدمن) ----

  /** دروس علّمها مرشد «مجانية» ولم يبتّ فيها الأدمن — الأقدم أولاً. */
  listPreviewRequests() {
    return this.prisma.lesson.findMany({
      where: {
        isPreview: true,
        previewApprovedAt: null,
        deletedAt: null,
        module: { deletedAt: null, course: { deletedAt: null } },
      },
      orderBy: { updatedAt: 'asc' },
      select: {
        id: true,
        title: true,
        type: true,
        durationSeconds: true,
        updatedAt: true,
        module: {
          select: {
            title: true,
            course: {
              select: {
                id: true,
                title: true,
                slug: true,
                status: true,
                mentor: { select: { fullName: true } },
              },
            },
          },
        },
      },
    });
  }

  /** الموافقة تفتح الدرس للزائر فوراً (إن كان معسكره منشوراً). */
  approvePreview(id: string): Promise<{ id: string }> {
    return this.decidePreview(id, { previewApprovedAt: new Date() });
  }

  /** الرفض يُزيل العلامة: الدرس يعود مدفوعاً، وللمرشد أن يطلب من جديد. */
  rejectPreview(id: string): Promise<{ id: string }> {
    return this.decidePreview(id, { isPreview: false, previewApprovedAt: null });
  }

  private async decidePreview(
    id: string,
    data: { isPreview?: boolean; previewApprovedAt: Date | null },
  ): Promise<{ id: string }> {
    // الشرط في الاستعلام نفسه: طلبٌ سُحب أو بُتّ فيه لا يُعاد البتّ فيه.
    const { count } = await this.prisma.lesson.updateMany({
      where: { id, isPreview: true, previewApprovedAt: null, deletedAt: null },
      data,
    });
    if (count === 0) throw new NotFoundException('لا طلب معاينة معلَّق لهذا الدرس');
    return { id };
  }

  /**
   * شكل الرابط يحكم عليه مخطّط الـDTO؛ وهنا ما لا يظهر في الشكل: فيديو YouTube
   * خاص أو ممنوع التضمين يبدو رابطاً سليماً ولا يعمل عند الطالب.
   */
  private async ensurePlayableVideo(videoUrl?: string | null): Promise<void> {
    const source = lessonVideoSource(videoUrl);
    if (source?.kind !== 'youtube') return;
    const problem = await youtubeEmbedProblem(source.videoId);
    if (problem) throw new BadRequestException(problem);
  }

  async deleteLesson(id: string, user: AuthUser): Promise<Lesson> {
    const lesson = await this.ensureLesson(id);
    await this.access.ensureCanManageCourse(user, lesson.module.courseId);
    const deleted = await this.prisma.lesson.update({
      where: { id },
      data: { deletedAt: new Date() },
    });
    /*
     * الحذف عندنا ناعم، فلا يُشغّل حذف Prisma المتتالي — ولولا هذا السطر لبقي
     * كل مقطع رُفع عبر المنصة في درسٍ محذوف يُدفَع عنه في Bunny إلى الأبد.
     */
    await this.videos.purgeLessonVideos(id);
    return deleted;
  }

  // ---- Resources ----
  async createResource(
    dto: CreateResourceDto,
    user: AuthUser,
  ): Promise<LessonResource> {
    const lesson = await this.ensureLesson(dto.lessonId);
    await this.access.ensureCanManageCourse(user, lesson.module.courseId);
    return this.prisma.lessonResource.create({ data: dto });
  }

  async deleteResource(id: string, user: AuthUser): Promise<LessonResource> {
    const r = await this.prisma.lessonResource.findUnique({
      where: { id },
      include: { lesson: { include: { module: true } } },
    });
    if (!r) throw new NotFoundException('الملف غير موجود');
    await this.access.ensureCanManageCourse(user, r.lesson.module.courseId);
    return this.prisma.lessonResource.update({
      where: { id },
      data: { deletedAt: new Date() },
    });
  }

  private async ensureModule(id: string): Promise<Module> {
    const m = await this.prisma.module.findFirst({
      where: { id, deletedAt: null },
    });
    if (!m) throw new NotFoundException('الوحدة غير موجودة');
    return m;
  }

  private async ensureLesson(id: string) {
    const l = await this.prisma.lesson.findFirst({
      where: { id, deletedAt: null },
      include: { module: true },
    });
    if (!l) throw new NotFoundException('الدرس غير موجود');
    return l;
  }
}
