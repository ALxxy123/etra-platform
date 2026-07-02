import { Injectable, NotFoundException } from '@nestjs/common';
import type { Lesson, LessonResource, Module } from '@prisma/client';
import { PrismaService } from '../../database/prisma/prisma.service';
import type {
  CreateLessonDto,
  CreateModuleDto,
  CreateResourceDto,
  UpdateLessonDto,
  UpdateModuleDto,
} from './dto/content.dto';

@Injectable()
export class ContentService {
  constructor(private readonly prisma: PrismaService) {}

  // ---- Modules ----
  createModule(dto: CreateModuleDto): Promise<Module> {
    return this.prisma.module.create({ data: dto });
  }

  async updateModule(id: string, dto: UpdateModuleDto): Promise<Module> {
    await this.ensureModule(id);
    return this.prisma.module.update({ where: { id }, data: dto });
  }

  async deleteModule(id: string): Promise<Module> {
    await this.ensureModule(id);
    return this.prisma.module.update({
      where: { id },
      data: { deletedAt: new Date() },
    });
  }

  // ---- Lessons ----
  createLesson(dto: CreateLessonDto): Promise<Lesson> {
    return this.prisma.lesson.create({ data: dto });
  }

  async updateLesson(id: string, dto: UpdateLessonDto): Promise<Lesson> {
    await this.ensureLesson(id);
    return this.prisma.lesson.update({ where: { id }, data: dto });
  }

  async deleteLesson(id: string): Promise<Lesson> {
    await this.ensureLesson(id);
    return this.prisma.lesson.update({
      where: { id },
      data: { deletedAt: new Date() },
    });
  }

  // ---- Resources ----
  createResource(dto: CreateResourceDto): Promise<LessonResource> {
    return this.prisma.lessonResource.create({ data: dto });
  }

  async deleteResource(id: string): Promise<LessonResource> {
    const r = await this.prisma.lessonResource.findUnique({ where: { id } });
    if (!r) throw new NotFoundException('الملف غير موجود');
    return this.prisma.lessonResource.update({
      where: { id },
      data: { deletedAt: new Date() },
    });
  }

  private async ensureModule(id: string): Promise<void> {
    const m = await this.prisma.module.findFirst({
      where: { id, deletedAt: null },
    });
    if (!m) throw new NotFoundException('الوحدة غير موجودة');
  }

  private async ensureLesson(id: string): Promise<void> {
    const l = await this.prisma.lesson.findFirst({
      where: { id, deletedAt: null },
    });
    if (!l) throw new NotFoundException('الدرس غير موجود');
  }
}
