import {
  CanActivate,
  ExecutionContext,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { GUIDANCE_FEATURE_KEY } from './guidance-feature.decorator';
import { GuidanceAvailabilityService } from './guidance-availability.service';

/**
 * مفتاح الإيقاف العام. حارس عام يُسجَّل **قبل** حارس المصادقة في
 * `app.module.ts`، فيردّ 404 قبل أي فحص هوية أو دور: المسار المطفأ لا يُفرَّق
 * بين زائر وأدمن، ولا يكشف وجوده برمز 401/403.
 */
@Injectable()
export class GuidanceKillSwitchGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly availability: GuidanceAvailabilityService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const isGuidance = this.reflector.getAllAndOverride<boolean>(
      GUIDANCE_FEATURE_KEY,
      [context.getHandler(), context.getClass()],
    );
    if (!isGuidance) return true;
    if (await this.availability.isAvailable()) return true;
    throw new NotFoundException();
  }
}
