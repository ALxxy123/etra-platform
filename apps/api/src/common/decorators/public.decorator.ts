import { SetMetadata } from '@nestjs/common';

export const IS_PUBLIC_KEY = 'isPublic';

/** يستثني الـ endpoint من الـ JwtAuthGuard العام */
export const Public = () => SetMetadata(IS_PUBLIC_KEY, true);
