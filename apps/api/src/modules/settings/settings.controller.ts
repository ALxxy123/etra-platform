import { Body, Controller, Get, Headers, Patch } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { ROLES, type Role } from '@etra/constants';
import { Public } from '../../common/decorators/public.decorator';
import { Roles } from '../../common/decorators/roles.decorator';
import { SettingsService } from './settings.service';
import { PricingService } from './pricing.service';
import { UpdateSettingsDto } from './dto/settings.dto';
import { CurrentUser } from '../../common/decorators/current-user.decorator';

@ApiTags('settings')
@Controller('settings')
export class SettingsController {
  constructor(
    private readonly settings: SettingsService,
    private readonly pricing: PricingService,
  ) {}

  /** إعدادات العرض العامة — تحتاجها صفحة الأسعار قبل تسجيل الدخول. */
  @Public()
  @Get('public')
  publicSettings() {
    return this.settings.getPublic();
  }

  /** خطط الاشتراك بأسعارها الحالية — تستهلكها بطاقات المتجر. */
  @Public()
  @Get('plans')
  plans() {
    return this.pricing.listPlans();
  }

  @ApiBearerAuth()
  @Roles(ROLES.ADMIN)
  @Get('admin')
  adminSettings() {
    return this.settings.describeForAdmin();
  }

  @ApiBearerAuth()
  @Roles(ROLES.ADMIN)
  @Patch('admin')
  update(
    @Body() dto: UpdateSettingsDto,
    @CurrentUser('id') actorId: string,
    @CurrentUser('role') role: Role,
    @Headers('x-request-id') requestId?: string,
  ) {
    // الدور يصل الخدمة لتفحص صلاحية الإعدادات المالية بنفسها (دفاع في العمق).
    return this.settings.update(dto, actorId, { role, requestId });
  }
}
