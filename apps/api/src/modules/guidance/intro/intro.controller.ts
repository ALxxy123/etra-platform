import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Post,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { ZodValidationPipe } from 'nestjs-zod';
import type { AuthUser } from '@etra/types';
import {
  recordGuidanceIntroOutcomeSchema,
  type RecordGuidanceIntroOutcomeInput,
} from '@etra/validators';
import { PERMISSIONS, ROLES } from '@etra/constants';
import { CurrentUser } from '../../../common/decorators/current-user.decorator';
import { Permissions } from '../../../common/decorators/permissions.decorator';
import { Roles } from '../../../common/decorators/roles.decorator';
import { GuidanceFeature } from '../core/guidance-feature.decorator';
import { GuidanceReasonDto } from '../catalog/dto/catalog.dto';
import { BookGuidanceIntroDto, CreateGuidanceIntroSlotsDto } from './dto/intro.dto';
import { GuidanceIntroService } from './intro.service';

/** حجز الطالب للجلسة التعريفية المجانية — حجزه وحده، وحجز غيره 404. */
@GuidanceFeature()
@ApiTags('guidance')
@ApiBearerAuth()
@Roles(ROLES.STUDENT)
@Permissions(PERMISSIONS.GUIDANCE_LEARN)
@Controller('guidance/intro')
export class GuidanceIntroController {
  constructor(private readonly intro: GuidanceIntroService) {}

  /** المواعيد المتاحة وأهليته وحجوزاته ونصّ النطاق. */
  @Get()
  overview(@CurrentUser('id') userId: string) {
    return this.intro.overview(userId);
  }

  @Post('bookings')
  book(@CurrentUser('id') userId: string, @Body() dto: BookGuidanceIntroDto) {
    return this.intro.book(userId, dto);
  }

  @Post('bookings/:id/cancel')
  @HttpCode(HttpStatus.OK)
  cancel(@CurrentUser('id') userId: string, @Param('id', ParseUUIDPipe) id: string) {
    return this.intro.cancel(userId, id);
  }
}

/**
 * المضيف: المرشد لمواعيده، والأدمن لكل المواعيد. النتيجة تُطبَّق بمخططها
 * صراحةً لأن فيها شرطاً بين حقلين (`refine`) لا يصلح صنفاً.
 */
@GuidanceFeature()
@ApiTags('guidance-staff')
@ApiBearerAuth()
@Roles(ROLES.MENTOR, ROLES.ADMIN)
@Permissions(PERMISSIONS.GUIDANCE_MENTOR)
@Controller('guidance/staff/intro')
export class GuidanceIntroStaffController {
  constructor(private readonly intro: GuidanceIntroService) {}

  @Get('slots')
  slots(@CurrentUser() user: AuthUser) {
    return this.intro.staffSlots(user);
  }

  @Post('slots')
  createSlots(@CurrentUser() user: AuthUser, @Body() dto: CreateGuidanceIntroSlotsDto) {
    return this.intro.createSlots(user, dto);
  }

  @Post('slots/:id/cancel')
  @HttpCode(HttpStatus.NO_CONTENT)
  cancelSlot(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: GuidanceReasonDto,
  ) {
    return this.intro.cancelSlot(user, id, dto.reason);
  }

  @Get('bookings/:id')
  booking(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.intro.staffBookingDetail(user, id);
  }

  @Post('bookings/:id/outcome')
  @HttpCode(HttpStatus.OK)
  outcome(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodValidationPipe(recordGuidanceIntroOutcomeSchema)) dto: RecordGuidanceIntroOutcomeInput,
  ) {
    return this.intro.recordOutcome(user, id, dto);
  }
}
