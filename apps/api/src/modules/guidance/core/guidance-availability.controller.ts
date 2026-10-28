import { Controller, Get } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { Public } from '../../../common/decorators/public.decorator';
import { GuidanceAvailabilityService } from './guidance-availability.service';
import { CurrentUser } from '../../../common/decorators/current-user.decorator';
import { GuidanceAccessService, type GuidanceActor } from './guidance-access.service';

/**
 * المسار الوحيد في الإرشاد خارج مفتاح الإيقاف (بلا `@GuidanceFeature`): منه
 * تعرف الواجهة أتعرض روابط الإرشاد أم تخفيها. يعيد منطقية فقط — مصدر الإتاحة
 * (معاينة أو إطلاق) تفصيلٌ داخلي لا شأن للزائر به.
 */
@ApiTags('guidance')
@Controller('guidance-availability')
export class GuidanceAvailabilityController {
  constructor(private readonly availability: GuidanceAvailabilityService, private readonly access: GuidanceAccessService) {}

  @Public()
  @Get()
  async get(@CurrentUser() user?: GuidanceActor): Promise<{ available: boolean }> {
    return { available: user?.role === 'ADMIN' || ((await this.availability.isAvailable()) && (await this.access.isVisible(user))) };
  }
}
