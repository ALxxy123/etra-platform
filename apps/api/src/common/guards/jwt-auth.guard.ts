import { ExecutionContext, Injectable } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { AuthGuard } from '@nestjs/passport';
import { IS_PUBLIC_KEY } from '../decorators/public.decorator';
import { GUIDANCE_FEATURE_KEY } from '../../modules/guidance/core/guidance-feature.decorator';

/** حارس عام: كل المسارات محمية افتراضياً إلا الموسومة بـ @Public */
@Injectable()
export class JwtAuthGuard extends AuthGuard('jwt') {
  constructor(private readonly reflector: Reflector) {
    super();
  }

  override canActivate(context: ExecutionContext) {
    const isPublic = this.reflector.getAllAndOverride<boolean>(IS_PUBLIC_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (isPublic) {
      const request = context.switchToHttp().getRequest<{ headers?: { authorization?: string }; originalUrl?: string; url?: string }>();
      const guidance = this.reflector.getAllAndOverride<boolean>(GUIDANCE_FEATURE_KEY, [context.getHandler(), context.getClass()])
        || /\/guidance-availability(?:\?|$)/.test(request.originalUrl ?? request.url ?? '');
      // Public Guidance catalog accepts an optional bearer, but never trusts its contents without verification.
      if (!guidance || !request.headers?.authorization) return true;
    }
    return super.canActivate(context);
  }
}
