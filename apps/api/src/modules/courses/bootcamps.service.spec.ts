import { describe, expect, it, vi } from 'vitest';
import { BootcampsService } from './bootcamps.service';

const course = {
  id: 'course-1',
  title: 'معسكر المنتجات',
  slug: 'product-bootcamp',
  kind: 'BOOTCAMP',
  status: 'PUBLISHED',
  startsAt: new Date('2026-09-07T15:00:00.000Z'),
  endsAt: new Date('2026-10-05T15:00:00.000Z'),
  enrollmentClosesAt: null,
  seats: 20,
  discordUrl: 'https://discord.gg/private',
  createdById: 'admin-1',
  streampayProductId: 'streampay-product-1',
  mentor: null,
} as const;

function service() {
  const prisma = {
    course: {
      findMany: vi.fn().mockResolvedValue([course]),
      findFirst: vi.fn().mockResolvedValue(course),
    },
    enrollment: {
      groupBy: vi.fn().mockResolvedValue([]),
      findFirst: vi.fn().mockResolvedValue(null),
    },
  };
  return { prisma, bootcamps: new BootcampsService(prisma as never) };
}

describe('BootcampsService public privacy', () => {
  it('does not expose private course fields anywhere in the anonymous list', async () => {
    const { bootcamps } = service();

    const [view] = await bootcamps.listPublished();

    expect(view).not.toHaveProperty('discordUrl');
    expect(view?.course).not.toHaveProperty('discordUrl');
    expect(view?.course).not.toHaveProperty('createdById');
    expect(view?.course).not.toHaveProperty('streampayProductId');
  });

  it('does not expose private course fields to an anonymous detail viewer', async () => {
    const { bootcamps } = service();

    const view = await bootcamps.getBySlug('product-bootcamp');

    expect(view).not.toHaveProperty('discordUrl');
    expect(view.course).not.toHaveProperty('discordUrl');
    expect(view.course).not.toHaveProperty('createdById');
    expect(view.course).not.toHaveProperty('streampayProductId');
  });

  it('keeps private course fields for an enrolled viewer', async () => {
    const { prisma, bootcamps } = service();
    prisma.enrollment.findFirst.mockResolvedValue({ id: 'enrollment-1' });

    const view = await bootcamps.getBySlug('product-bootcamp', 'student-1');

    expect(view.discordUrl).toBe('https://discord.gg/private');
    expect(view.course).toHaveProperty(
      'discordUrl',
      'https://discord.gg/private',
    );
    expect(view.course).toHaveProperty('createdById', 'admin-1');
    expect(view.course).toHaveProperty(
      'streampayProductId',
      'streampay-product-1',
    );
  });

  it('keeps private course fields in mentor and admin views', async () => {
    const { bootcamps } = service();

    const [mentorViews, adminViews] = await Promise.all([
      bootcamps.listForMentor('mentor-1'),
      bootcamps.listForAdmin(),
    ]);

    for (const view of [...mentorViews, ...adminViews]) {
      expect(view.discordUrl).toBe('https://discord.gg/private');
      expect(view.course).toHaveProperty(
        'discordUrl',
        'https://discord.gg/private',
      );
      expect(view.course).toHaveProperty('createdById', 'admin-1');
      expect(view.course).toHaveProperty(
        'streampayProductId',
        'streampay-product-1',
      );
    }
  });
});
