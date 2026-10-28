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
    const request = context.switchToHttp().getRequest<{ originalUrl?: string; url?: string }>();
    const path = (request.originalUrl ?? request.url ?? '').split('?')[0]!;
    // Recovery endpoints still pass through JWT, ADMIN role and guidance:manage guards.
    if (/\/(?:guidance\/admin\/access-grants(?:\/|$)|guidance\/admin\/tracks\/[0-9a-f-]{36}\/launch$|guidance\/admin\/setup$)/i.test(path)) return true;
    if (await this.availability.isAvailable()) return true;
    throw new NotFoundException();
  }
}
