import { NotFoundException } from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';
import { UsersService } from './users.service';

function setup(count = 1) {
  const tx = {
    user: { findFirst: vi.fn().mockResolvedValue({ id: 'user' }) },
    mentorStudent: { upsert: vi.fn().mockResolvedValue({ id: 'global-link' }) },
    enrollment: { updateMany: vi.fn().mockResolvedValue({ count }) },
  };
  const prisma = { ...tx, $transaction: vi.fn((run) =>
    typeof run === 'function' ? run(tx) : Promise.all(run)) };
  return { tx, service: new UsersService({} as never, prisma as never) };
}

describe('mentor assignment scope', () => {
  it('course assignment changes only that enrollment and creates no global relationship', async () => {
    const { tx, service } = setup();
    const result = await service.assignMentor('student', { mentorId: 'mentor', courseId: 'course-a' });
    expect(tx.mentorStudent.upsert).not.toHaveBeenCalled();
    expect(tx.enrollment.updateMany).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({ studentId: 'student', courseId: 'course-a' }),
      data: { mentorId: 'mentor' },
    }));
    expect(result).toEqual({ assignment: null, linkedEnrollments: 1 });
  });

  it('rejects a missing or inactive course enrollment without granting global access', async () => {
    const { tx, service } = setup(0);
    await expect(service.assignMentor('student', { mentorId: 'mentor', courseId: 'missing' }))
      .rejects.toBeInstanceOf(NotFoundException);
    expect(tx.mentorStudent.upsert).not.toHaveBeenCalled();
  });

  it('keeps explicitly requested global mentoring', async () => {
    const { tx, service } = setup();
    await service.assignMentor('student', { mentorId: 'mentor' });
    expect(tx.mentorStudent.upsert).toHaveBeenCalledOnce();
    expect(tx.enrollment.updateMany.mock.calls[0]?.[0].where).not.toHaveProperty('courseId');
  });
});
