import { SetMetadata } from '@nestjs/common';
import type { Role } from '@etra/constants';

export const ROLES_KEY = 'roles';

/** يقيّد الـ endpoint بأدوار محددة — يُستخدم مع RolesGuard */
export const Roles = (...roles: Role[]) => SetMetadata(ROLES_KEY, roles);
