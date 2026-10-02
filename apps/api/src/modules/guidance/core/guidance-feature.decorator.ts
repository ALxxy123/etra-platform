import { SetMetadata } from '@nestjs/common';

export const GUIDANCE_FEATURE_KEY = 'guidanceFeature';

/**
 * يسم controller أو مساراً بأنه جزء من «إرشاد إترا»، فيخضع لمفتاح الإيقاف
 * العام (`GuidanceKillSwitchGuard`). كل controller في وحدة الإرشاد يحمله —
 * واختبار `guidance-controllers.spec.ts` يثبّت ذلك فلا يُنسى في مسار جديد.
 */
export const GuidanceFeature = () => SetMetadata(GUIDANCE_FEATURE_KEY, true);
