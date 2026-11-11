import { NotFoundException } from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';
import { CourseAccessService } from './course-access.service';

type ModuleRow = { lessons: Array<Record<string, unknown>> };

function build(lesson: unknown, modules: ModuleRow[] = []) {
  const prisma = {
    lesson: { findFirst: vi.fn().mockResolvedValue(lesson) },
    module: { findMany: vi.fn().mockResolvedValue(modules) },
  };
  // الخدمة لا تلمس بقية تبعياتها في هذا المسار.
  const service = Object.create(CourseAccessService.prototype) as CourseAccessService;
  Object.assign(service, { prisma });
  return { service, prisma };
}

const lessonRow = (
  overrides: {
    id?: string;
    isPreview?: boolean;
    pending?: boolean;
    moduleDeleted?: boolean;
    courseDeleted?: boolean;
    status?: string;
  } = {},
) => ({
  id: overrides.id ?? 'lesson-1',
  isPreview: overrides.isPreview ?? true,
  previewApprovedAt:
    (overrides.isPreview ?? true) && !overrides.pending ? new Date('2026-11-11T10:00:00Z') : null,
  module: {
    courseId: 'course-1',
    deletedAt: overrides.moduleDeleted ? new Date() : null,
    course: {
      slug: 'net',
      title: 'الشبكات',
      status: overrides.status ?? 'PUBLISHED',
      deletedAt: overrides.courseDeleted ? new Date() : null,
    },
  },
});

const video = (id: string) => ({
  id,
  type: 'VIDEO',
  videoUploadId: null,
  bunnyVideoId: `bunny-${id}`,
  videoUrl: null,
});

/** منهج: درس ملفات أولاً، ثم درسا فيديو. */
const curriculum: ModuleRow[] = [
  { lessons: [{ ...video('files'), type: 'FILE', bunnyVideoId: null }, video('first')] },
  { lessons: [video('second')] },
];

describe('CourseAccessService.findPublicPreviewLesson', () => {
  it('يفتح درساً علّمه المرشد ووافق عليه الأدمن دون قراءة المنهج', async () => {
    const { service, prisma } = build(lessonRow());
    await expect(service.findPublicPreviewLesson('lesson-1')).resolves.toMatchObject({ id: 'lesson-1' });
    expect(prisma.lesson.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: 'lesson-1', deletedAt: null } }),
    );
    expect(prisma.module.findMany).not.toHaveBeenCalled();
  });

  it('يفتح تلقائياً أول درس قابل للمشاهدة ولو لم يعلّمه أحد', async () => {
    const { service, prisma } = build(lessonRow({ id: 'first', isPreview: false }), curriculum);
    await expect(service.findPublicPreviewLesson('first')).resolves.toMatchObject({ id: 'first' });
    expect(prisma.module.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { courseId: 'course-1', deletedAt: null } }),
    );
  });

  it('طلبٌ معلَّق على الدرس الأول لا يُغلقه: الأول مجاني تلقائياً', async () => {
    const { service } = build(lessonRow({ id: 'first', pending: true }), curriculum);
    await expect(service.findPublicPreviewLesson('first')).resolves.toMatchObject({ id: 'first' });
  });

  it.each([
    ['درس غير موجود', null],
    ['درس مدفوع ليس أول المنهج', lessonRow({ id: 'second', isPreview: false })],
    ['درس الملفات ولو كان الأول ترتيباً', lessonRow({ id: 'files', isPreview: false })],
    ['درس علّمه المرشد ولم يوافق الأدمن بعد', lessonRow({ id: 'second', pending: true })],
    ['معسكر غير منشور', lessonRow({ status: 'DRAFT' })],
    ['أول درس في معسكر غير منشور', lessonRow({ id: 'first', isPreview: false, status: 'DRAFT' })],
    ['معسكر محذوف', lessonRow({ courseDeleted: true })],
    ['وحدة محذوفة', lessonRow({ moduleDeleted: true })],
  ])('٤٠٤ واحدة لكل حالة رفض: %s', async (_label, lesson) => {
    const { service } = build(lesson, curriculum);
    await expect(service.findPublicPreviewLesson('x')).rejects.toBeInstanceOf(NotFoundException);
  });
});
