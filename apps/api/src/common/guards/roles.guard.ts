import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { AuthUser } from '@etra/types';
import { ROLE_PERMISSIONS, type Permission, type Role } from '@etra/constants';
import { PERMISSIONS_KEY } from '../decorators/permissions.decorator';
import { ROLES_KEY } from '../decorators/roles.decorator';

@Injectable()
export class RolesGuard implements CanActivate {
  constructor(private readonly reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    const required = this.reflector.getAllAndOverride<Role[]>(ROLES_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    const requiredPermissions = this.reflector.getAllAndOverride<Permission[]>(
      PERMISSIONS_KEY,
      [context.getHandler(), context.getClass()],
    );
    if (
      (!required || required.length === 0) &&
      (!requiredPermissions || requiredPermissions.length === 0)
    ) {
      return true;
    }

    const { user } = context
      .switchToHttp()
      .getRequest<{ user?: AuthUser }>();
    if (!user) {
      throw new ForbiddenException('ليس لديك صلاحية الوصول لهذا المورد');
    }

    if (required && required.length > 0 && !required.includes(user.role)) {
      throw new ForbiddenException('ليس لديك صلاحية الوصول لهذا المورد');
    }

    const granted = ROLE_PERMISSIONS[user.role] ?? [];
    if (
      requiredPermissions &&
      requiredPermissions.length > 0 &&
      !requiredPermissions.every((permission) => granted.includes(permission))
    ) {
      throw new ForbiddenException('ليس لديك صلاحية الوصول لهذا المورد');
    }

    return true;
  }
}
