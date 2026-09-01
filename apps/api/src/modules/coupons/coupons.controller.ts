import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { ROLES } from '@etra/constants';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { Roles } from '../../common/decorators/roles.decorator';
import { CouponsService } from './coupons.service';
import {
  CreateCouponDto,
  ListCouponsQueryDto,
  PreviewCouponDto,
  PreviewDraftCouponDto,
  UpdateCouponDto,
} from './dto/coupon.dto';

@ApiTags('coupons')
@ApiBearerAuth()
@Controller('coupons')
export class CouponsController {
  constructor(private readonly coupons: CouponsService) {}

  /**
   * معاينة الخصم قبل الدفع. مقيَّد بمعدّل منخفض: بلا ذلك يصير تخمين
   * رموز الكوبونات بالتجربة ممكناً.
   */
  @Throttle({ default: { ttl: 60_000, limit: 10 } })
  @Post('preview')
  preview(@CurrentUser('id') userId: string, @Body() dto: PreviewCouponDto) {
    return this.coupons.preview(userId, dto);
  }

  @Roles(ROLES.ADMIN)
  @Get('admin')
  list(@Query() query: ListCouponsQueryDto) {
    return this.coupons.listForAdmin(query);
  }

  /**
   * معاينة الخصم على مسودة كوبون **قبل حفظه** — يرى الأدمن أثر ما يكتبه
   * على مبالغ عيّنة قبل أن يصير الكوبون حقيقياً.
   */
  @Roles(ROLES.ADMIN)
  @Post('admin/preview-draft')
  previewDraft(@Body() dto: PreviewDraftCouponDto) {
    return this.coupons.previewDraft(dto);
  }

  @Roles(ROLES.ADMIN)
  @Get('admin/:id')
  get(@Param('id', ParseUUIDPipe) id: string) {
    return this.coupons.getForAdmin(id);
  }

  @Roles(ROLES.ADMIN)
  @Post('admin')
  create(@CurrentUser('id') adminId: string, @Body() dto: CreateCouponDto) {
    return this.coupons.create(dto, adminId);
  }

  @Roles(ROLES.ADMIN)
  @Patch('admin/:id')
  update(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateCouponDto,
  ) {
    return this.coupons.update(id, dto);
  }

  @Roles(ROLES.ADMIN)
  @Delete('admin/:id')
  remove(@Param('id', ParseUUIDPipe) id: string) {
    return this.coupons.remove(id);
  }
}
