import {
  Body,
  Controller,
  ForbiddenException,
  Get,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { ROLES } from '@etra/constants';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { Roles } from '../../common/decorators/roles.decorator';
import { AmbassadorAuditService } from './ambassador-audit.service';
import { AmbassadorDiscountService } from './ambassador-discount.service';
import { PersonalDiscountPolicyDto, UpdatePersonalDiscountDto } from './dto/ambassador.dto';

const MEMBER_ROLES = [ROLES.AMBASSADOR, ROLES.STUDENT, ROLES.MENTOR] as const;

/**
 * خصم السفير الشخصي لصاحبه: قراءة فقط. لا مسار يُنشئ به المستخدم كوداً لنفسه
 * ولا يغيّر نسبته — الإصدار عند القبول أو عند فتح اللوحة لعضوية نشطة، والنسبة
 * من سياسة الإدارة.
 */
@ApiTags('ambassador-discount')
@ApiBearerAuth()
@Roles(...MEMBER_ROLES)
@Controller('ambassadors/personal-discount')
export class AmbassadorDiscountController {
  constructor(private readonly discounts: AmbassadorDiscountService) {}

  @Get()
  async mine(@CurrentUser('id') userId: string) {
    const discount = await this.discounts.mine(userId);
    if (!discount) throw new ForbiddenException('لا تملك ملف سفير');
    return discount;
  }
}

@ApiTags('ambassador-discount-admin')
@ApiBearerAuth()
@Roles(ROLES.ADMIN)
@Controller('ambassadors/admin')
export class AmbassadorAdminDiscountController {
  constructor(
    private readonly discounts: AmbassadorDiscountService,
    private readonly audit: AmbassadorAuditService,
  ) {}

  @Get('personal-discounts')
  list(@Query('search') search?: string, @Query('page') page?: string) {
    const parsed = Number(page);
    return this.discounts.adminList({
      search: typeof search === 'string' ? search.trim().slice(0, 100) : undefined,
      page: Number.isSafeInteger(parsed) && parsed > 0 ? parsed : 1,
    });
  }

  /** كود لكل سفير نشط بلا كود — آمنة للإعادة. */
  @Post('personal-discounts/sync')
  sync(@CurrentUser('id') adminId: string) {
    return this.discounts.backfill(adminId);
  }

  @Patch('personal-discounts/policy')
  policy(@CurrentUser('id') adminId: string, @Body() dto: PersonalDiscountPolicyDto) {
    return this.discounts.updatePolicy(dto, adminId);
  }

  @Get('personal-discounts/:id')
  detail(@Param('id', ParseUUIDPipe) id: string) {
    return this.discounts.adminDetail(id);
  }

  @Patch('personal-discounts/:id')
  update(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser('id') adminId: string,
    @Body() dto: UpdatePersonalDiscountDto,
  ) {
    return this.discounts.adminUpdate(id, dto, adminId);
  }

  /** سجل تدقيق البرنامج: الخصومات والعضويات (سجل المحادثات في مساره). */
  @Get('audit')
  auditLog(@Query('scope') scope?: string, @Query('page') page?: string) {
    const allowed = ['chat', 'discount', 'membership'] as const;
    const value = allowed.find((item) => item === scope);
    const parsed = Number(page);
    return this.audit.list({
      scope: value,
      page: Number.isInteger(parsed) && parsed > 0 ? parsed : 1,
    });
  }
}
