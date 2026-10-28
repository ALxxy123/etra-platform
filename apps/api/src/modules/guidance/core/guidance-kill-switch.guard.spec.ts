import { NotFoundException, type ExecutionContext } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { describe, expect, it } from 'vitest';
import { GuidanceFeature } from './guidance-feature.decorator';
import { GuidanceKillSwitchGuard } from './guidance-kill-switch.guard';
import type { GuidanceAvailabilityService } from './guidance-availability.service';

@GuidanceFeature()
class GuidanceController {
  handler() {}
}

class OtherController {
  handler() {}
}

function contextFor(cls: new () => { handler(): void }, url = '/guidance/tracks'): ExecutionContext {
  return {
    getClass: () => cls,
    getHandler: () => cls.prototype.handler,
    switchToHttp: () => ({ getRequest: () => ({ url }) }),
  } as unknown as ExecutionContext;
}

function guard(available: boolean) {
  const availability = {
    isAvailable: async () => available,
  } as unknown as GuidanceAvailabilityService;
  return new GuidanceKillSwitchGuard(new Reflector(), availability);
}

describe('GuidanceKillSwitchGuard', () => {
  it('المفتاح مطفأ ⇒ 404 لمسار الإرشاد (قبل أي فحص هوية أو دور)', async () => {
    await expect(
      guard(false).canActivate(contextFor(GuidanceController)),
    ).rejects.toBeInstanceOf(NotFoundException);
  });

  it('المفتاح مطفأ لا يمسّ بقية المنصة', async () => {
    await expect(guard(false).canActivate(contextFor(OtherController))).resolves.toBe(true);
  });

  it('المفتاح مطفأ: مسارات استعادة الأدمن وحدها تمرّ لحراس الدور والصلاحية', async () => {
    for (const url of ['/api/guidance/admin/setup', '/api/guidance/admin/access-grants', '/api/guidance/admin/tracks/00000000-0000-4000-8000-000000000001/launch']) {
      await expect(guard(false).canActivate(contextFor(GuidanceController, url))).resolves.toBe(true);
    }
    for (const url of ['/api/guidance/admin/setup-extra', '/api/guidance/admin/overview', '/api/guidance/admin/tracks']) {
      await expect(guard(false).canActivate(contextFor(GuidanceController, url))).rejects.toBeInstanceOf(NotFoundException);
    }
  });

  it('المفتاح مفعّل ⇒ يمرّ للحراس التالية', async () => {
    await expect(guard(true).canActivate(contextFor(GuidanceController))).resolves.toBe(true);
  });
});
