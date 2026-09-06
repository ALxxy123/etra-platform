import { Injectable, NotFoundException } from '@nestjs/common';
import type { Lesson, LessonResource, Module } from '@prisma/client';
import type { AuthUser } from '@etra/types';
import { PrismaService } from '../../database/prisma/prisma.service';
import { CourseAccessService } from '../courses/course-access.service';
import { LessonVideosService } from '../lesson-videos/lesson-videos.service';
import type {
  CreateLessonDto,
  CreateModuleDto,
  CreateResourceDto,
  UpdateLessonDto,
  UpdateModuleDto,
} from './dto/content.dto';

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
    return this.prisma.lesson.create({ data: dto });
  }

  async updateLesson(
    id: string,
    dto: UpdateLessonDto,
    user: AuthUser,
  ): Promise<Lesson> {
    const lesson = await this.ensureLesson(id);
    await this.access.ensureCanManageCourse(user, lesson.module.courseId);
    return this.prisma.lesson.update({ where: { id }, data: dto });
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
