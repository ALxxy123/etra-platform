import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseEnumPipe,
  ParseUUIDPipe,
  Patch,
  Post,
  Put,
  Query,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { GUIDANCE_ENROLLMENT_STATUSES, type GuidanceEnrollmentStatus } from '@etra/validators';
import { PERMISSIONS, ROLES } from '@etra/constants';
import { CurrentUser } from '../../../common/decorators/current-user.decorator';
import { Permissions } from '../../../common/decorators/permissions.decorator';
import { Public } from '../../../common/decorators/public.decorator';
import { Roles } from '../../../common/decorators/roles.decorator';
import { GuidanceFeature } from '../core/guidance-feature.decorator';
import type { GuidanceActor } from '../core/guidance-access.service';
import { GuidanceReasonDto } from '../catalog/dto/catalog.dto';
import {
  CreateGuidancePackageDto,
  GuidanceCheckoutDto,
  GuidancePackageVersionContentDto,
  JoinGuidanceWaitlistDto,
  SetGuidanceTrackCapacityDto,
  UpdateGuidancePackageDto,
} from './dto/packages.dto';
import { GuidanceEnrollmentService } from './enrollment.service';
import { GuidancePackagesService } from './packages.service';

/** صفحة الباقات للزائر: المنشور وحده، بمزاياه المفعّلة وحالة مقاعد المسارات. */
@GuidanceFeature()
@ApiTags('guidance')
@Controller('guidance/plans')
export class GuidancePlansController {
  constructor(private readonly packages: GuidancePackagesService) {}

  @Public()
  @Get()
  plans(@CurrentUser() actor?: GuidanceActor) {
    return this.packages.plans(actor);
  }
}

/** الطالب: بدء الدفع واشتراكاته وقائمة الانتظار — ما يخصّه وحده. */
@GuidanceFeature()
@ApiTags('guidance')
@ApiBearerAuth()
@Roles(ROLES.STUDENT)
@Permissions(PERMISSIONS.GUIDANCE_LEARN)
@Controller('guidance')
export class GuidanceEnrollmentController {
  constructor(private readonly enrollment: GuidanceEnrollmentService) {}

  @Post('enrollments/checkout')
  checkout(@CurrentUser('id') userId: string, @Body() dto: GuidanceCheckoutDto) {
    return this.enrollment.checkout(userId, dto);
  }

  @Get('enrollments/mine')
  mine(@CurrentUser('id') userId: string) {
    return this.enrollment.mine(userId);
  }

  @Post('waitlist')
  joinWaitlist(@CurrentUser('id') userId: string, @Body() dto: JoinGuidanceWaitlistDto) {
    return this.enrollment.joinWaitlist(userId, dto);
  }

  @Post('waitlist/:id/cancel')
  @HttpCode(HttpStatus.NO_CONTENT)
  cancelWaitlist(@CurrentUser('id') userId: string, @Param('id', ParseUUIDPipe) id: string) {
    return this.enrollment.cancelWaitlist(userId, id);
  }
}

/** الأدمن: الباقات وإصداراتها، وسعة المسارات وانتظارها، والاشتراكات. */
@GuidanceFeature()
@ApiTags('guidance-admin')
@ApiBearerAuth()
@Roles(ROLES.ADMIN)
@Permissions(PERMISSIONS.GUIDANCE_MANAGE)
@Controller('guidance/admin')
export class GuidancePackagesAdminController {
  constructor(private readonly packages: GuidancePackagesService) {}

  @Get('packages')
  list() {
    return this.packages.listAdmin();
  }

  @Post('packages')
  create(@CurrentUser('id') actorId: string, @Body() dto: CreateGuidancePackageDto) {
    return this.packages.create(actorId, dto);
  }

  @Get('packages/:id')
  get(@Param('id', ParseUUIDPipe) id: string) {
    return this.packages.getAdmin(id);
  }

  @Patch('packages/:id')
  update(
    @CurrentUser('id') actorId: string,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateGuidancePackageDto,
  ) {
    return this.packages.update(actorId, id, dto);
  }

  @Post('packages/:id/archive')
  @HttpCode(HttpStatus.NO_CONTENT)
  archive(
    @CurrentUser('id') actorId: string,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: GuidanceReasonDto,
  ) {
    return this.packages.archive(actorId, id, dto.reason);
  }

  @Post('packages/:id/versions')
  createDraft(@CurrentUser('id') actorId: string, @Param('id', ParseUUIDPipe) id: string) {
    return this.packages.createDraft(actorId, id);
  }

  @Put('package-versions/:id')
  updateDraft(
    @CurrentUser('id') actorId: string,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: GuidancePackageVersionContentDto,
  ) {
    return this.packages.updateDraft(actorId, id, dto);
  }

  @Post('package-versions/:id/publish')
  @HttpCode(HttpStatus.OK)
  publish(@CurrentUser('id') actorId: string, @Param('id', ParseUUIDPipe) id: string) {
    return this.packages.publish(actorId, id);
  }

  @Get('capacity')
  capacity() {
    return this.packages.capacity();
  }

  @Put('tracks/:id/capacity')
  setCapacity(
    @CurrentUser('id') actorId: string,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: SetGuidanceTrackCapacityDto,
  ) {
    return this.packages.setCapacity(actorId, id, dto.capacity);
  }

  @Post('tracks/:id/waitlist/notify')
  @HttpCode(HttpStatus.OK)
  notifyWaitlist(@CurrentUser('id') actorId: string, @Param('id', ParseUUIDPipe) id: string) {
    return this.packages.notifyWaitlist(actorId, id);
  }

  @Get('enrollments')
  enrollments(
    @Query('status', new ParseEnumPipe(GUIDANCE_ENROLLMENT_STATUSES, { optional: true }))
    status?: GuidanceEnrollmentStatus,
  ) {
    return this.packages.enrollments(status);
  }
}
