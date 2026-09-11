import type { INestApplication } from '@nestjs/common';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { applyTestEnv, createTestApp, hasTestDatabase, resetTestSchema } from './e2e-setup';
import type { PrismaService } from '../src/database/prisma/prisma.service';
import { EnrollmentsService } from '../src/modules/enrollments/enrollments.service';
import { CourseAccessService } from '../src/modules/courses/course-access.service';

const suite = hasTestDatabase ? describe : describe.skip;
suite('persisted enrollment expiry access boundary', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let enrollments: EnrollmentsService;
  let access: CourseAccessService;
  beforeAll(async () => {
    applyTestEnv();
    resetTestSchema();
    ({ app, prisma } = await createTestApp());
    enrollments = app.get(EnrollmentsService);
    access = app.get(CourseAccessService);
  }, 180_000);
  afterAll(async () => { await app?.close(); });
  it('records two months, preserves expired history, blocks direct content, and never resets on settlement', async () => {
    const student = await prisma.user.create({ data: { email: 'expiry@etra.test', passwordHash: 'x', fullName: 'Expiry', role: 'STUDENT' } });
    const course = await prisma.course.create({ data: { title: 'Recorded', slug: 'expiry-recorded', kind: 'BOOTCAMP', deliveryMode: 'RECORDED', isFree: true, price: 0, status: 'PUBLISHED' } });
    const activated = await enrollments.enroll(student.id, course.id);
    expect(activated.accessPolicyVersion).toBe('bootcamp-two-calendar-months-v1');
    expect(activated.expiresAt!.getTime()).toBeGreaterThan(activated.accessStartsAt!.getTime());
    await expect(access.ensureStudentCourseEnrollment(student.id, course.id)).resolves.toBeDefined();
    const expiry = new Date(Date.now() - 1);
    await prisma.enrollment.update({ where: { id: activated.id }, data: { expiresAt: expiry, status: 'COMPLETED' } });
    await expect(access.ensureStudentCourseEnrollment(student.id, course.id)).rejects.toThrow();
    const rows = await enrollments.listMine(student.id);
    expect(rows[0]).toMatchObject({ id: activated.id, hasAccess: false, accessExpired: true, expiresAt: expiry });
    const retry = await enrollments.enrollAfterPayment(student.id, course.id);
    expect(retry.expiresAt).toEqual(expiry);
    expect(retry.accessStartsAt).toEqual(activated.accessStartsAt);
    await expect(access.ensureStudentCourseEnrollment(student.id, course.id)).rejects.toThrow();
  });
});
