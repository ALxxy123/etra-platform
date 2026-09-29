import { Controller, Get } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { Public } from '../../../common/decorators/public.decorator';
import { GuidanceAvailabilityService } from './guidance-availability.service';

/**
 * المسار الوحيد في الإرشاد خارج مفتاح الإيقاف (بلا `@GuidanceFeature`): منه
 * تعرف الواجهة أتعرض روابط الإرشاد أم تخفيها. يعيد منطقية فقط — مصدر الإتاحة
 * (معاينة أو إطلاق) تفصيلٌ داخلي لا شأن للزائر به.
 */
@ApiTags('guidance')
@Controller('guidance-availability')
export class GuidanceAvailabilityController {
  constructor(private readonly availability: GuidanceAvailabilityService) {}

  @Public()
  @Get()
  async get(): Promise<{ available: boolean }> {
    return { available: await this.availability.isAvailable() };
  }
}
