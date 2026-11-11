import { NotFoundException } from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';
import { CourseAccessService } from './course-access.service';

function build(lesson: unknown) {
  const prisma = { lesson: { findFirst: vi.fn().mockResolvedValue(lesson) } };
  // الخدمة لا تلمس بقية تبعياتها في هذا المسار.
  const service = Object.create(CourseAccessService.prototype) as CourseAccessService;
  Object.assign(service, { prisma });
  return { service, prisma };
}

const preview = (overrides: { moduleDeleted?: boolean; courseDeleted?: boolean; status?: string } = {}) => ({
  id: 'lesson-1',
  isPreview: true,
  module: {
    deletedAt: overrides.moduleDeleted ? new Date() : null,
    course: {
      slug: 'net',
      title: 'الشبكات',
      status: overrides.status ?? 'PUBLISHED',
      deletedAt: overrides.courseDeleted ? new Date() : null,
    },
  },
});

describe('CourseAccessService.findPublicPreviewLesson', () => {
  it('يبحث عن درس معلَّم معاينةً وغير محذوف فقط', async () => {
    const { service, prisma } = build(preview());
    await expect(service.findPublicPreviewLesson('lesson-1')).resolves.toMatchObject({ id: 'lesson-1' });
    expect(prisma.lesson.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: 'lesson-1', deletedAt: null, isPreview: true } }),
    );
  });

  it.each([
    ['درس غير موجود أو غير معلَّم', null],
    ['معسكر غير منشور', preview({ status: 'DRAFT' })],
    ['معسكر محذوف', preview({ courseDeleted: true })],
    ['وحدة محذوفة', preview({ moduleDeleted: true })],
  ])('٤٠٤ واحدة لكل حالة رفض: %s', async (_label, lesson) => {
    const { service } = build(lesson);
    await expect(service.findPublicPreviewLesson('lesson-1')).rejects.toBeInstanceOf(NotFoundException);
  });
});
