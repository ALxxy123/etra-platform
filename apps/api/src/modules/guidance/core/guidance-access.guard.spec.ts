import { describe, expect, it, vi } from 'vitest';
import { NotFoundException, type ExecutionContext } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { PrismaService } from '../../../database/prisma/prisma.service';
import { GuidanceAccessGuard } from './guidance-access.guard';
import { GuidanceAccessService } from './guidance-access.service';
import { GuidanceFeature } from './guidance-feature.decorator';

@GuidanceFeature()
class TestController { handler() {} }
const objectId = '6ecb6411-ce50-4ec5-9435-6534d3fec28d';
function context(path: string, method = 'GET'): ExecutionContext {
  return { getClass: () => TestController, getHandler: () => TestController.prototype.handler,
    switchToHttp: () => ({ getRequest: () => ({ user: { id: 'student', role: 'STUDENT' }, method, originalUrl: path }) }) } as unknown as ExecutionContext;
}
function setup(visible = true) {
  const access = { isVisible: vi.fn(async () => visible), assertEnrollment: vi.fn(async () => {}), assertTrack: vi.fn(async () => {}) };
  const prisma = { guidanceEvidenceFile: { findUnique: vi.fn(async () => ({ enrollmentId: 'bound-enrollment' })) }, guidanceLabAttempt: { findUnique: vi.fn(async () => null) } };
  const guard = new GuidanceAccessGuard(new Reflector(), access as unknown as GuidanceAccessService, prisma as unknown as PrismaService);
  return { guard, access };
}
describe('post-auth Guidance object gate', () => {
  it('blocks direct routes for an ungranted account', async () => {
    await expect(setup(false).guard.canActivate(context('/api/v1/guidance/enrollments/mine'))).rejects.toBeInstanceOf(NotFoundException);
  });
  it('resolves file ownership to the actual bound enrollment before returning bytes', async () => {
    const { guard, access } = setup();
    await expect(guard.canActivate(context(`/api/guidance/evidence-files/${objectId}`))).resolves.toBe(true);
    expect(access.assertEnrollment).toHaveBeenCalledWith({ id: 'student', role: 'STUDENT' }, 'bound-enrollment', false);
  });
  it.each([`/api/guidance/evidence-files/%36${objectId.slice(1)}`, `/API/Guidance/Evidence-Files/${objectId.toUpperCase()}`])('normalizes Express route encoding and case before object authorization: %s', async path => {
    const { guard, access } = setup();
    await guard.canActivate(context(path));
    expect(access.assertEnrollment).toHaveBeenCalledWith({ id: 'student', role: 'STUDENT' }, 'bound-enrollment', false);
  });
  it('treats new services as writes on the exact enrollment', async () => {
    const { guard, access } = setup();
    await guard.canActivate(context(`/guidance/enrollments/${objectId}/inquiries`, 'POST'));
    expect(access.assertEnrollment).toHaveBeenCalledWith({ id: 'student', role: 'STUDENT' }, objectId, true);
  });
  it('fails closed for unbound legacy lab attempts', async () => {
    await expect(setup().guard.canActivate(context(`/guidance-labs/attempts/${objectId}`))).rejects.toBeInstanceOf(NotFoundException);
  });
  it('allows ownership checked renewal management even when content visibility has expired', async () => {
    const { guard, access } = setup(false);
    await guard.canActivate(context(`/guidance/enrollments/${objectId}/subscription-requests`, 'POST'));
    expect(access.assertEnrollment).toHaveBeenCalledWith({ id: 'student', role: 'STUDENT' }, objectId, true, expect.any(Date), true);
    expect(access.isVisible).not.toHaveBeenCalled();
  });
});
