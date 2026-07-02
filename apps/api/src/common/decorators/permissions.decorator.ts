import { SetMetadata } from '@nestjs/common';
import type { Permission } from '@etra/constants';

export const PERMISSIONS_KEY = 'permissions';

export const Permissions = (...permissions: Permission[]) =>
  SetMetadata(PERMISSIONS_KEY, permissions);
