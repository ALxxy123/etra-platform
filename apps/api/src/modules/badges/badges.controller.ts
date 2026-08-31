import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import type { BadgeEvaluationResult } from '@prisma/client';
import { ROLES } from '@etra/constants';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { Roles } from '../../common/decorators/roles.decorator';
import { BadgesService } from './badges.service';
import {
  AwardBadgeDto,
  CreateBadgeDto,
  CreateBadgeRuleDto,
  UpdateBadgeDto,
  UpdateBadgeRuleDto,
} from './dto/badge.dto';

/**
 * مسارات الأوسمة.
 *
 * ### لا يوجد مسار يمنح وساماً للمستخدم نفسه
 *
 * المنح كلّه على الخادم: إمّا من محرّك القواعد عند وقوع حدث حقيقي، أو من
 * الأدمن يدوياً عبر `POST /badges/admin/award`. **الواجهة لا تستطيع منح
 * وسام بأي حال** — ولو أمكنها لصارت الأوسمة بلا قيمة.
 *
 * ### ترتيب التصريح مقصود
 *
 * `admin/*` قبل `:slug` لأن Nest يطابق بالترتيب: لو سبق `:slug` لابتلع
 * `/badges/admin` وردّ «الوسام غير موجود» بدل تنفيذ مسار الإدارة.
 */
@ApiTags('badges')
@Controller('badges')
export class BadgesController {
  constructor(private readonly badges: BadgesService) {}

  // ──────────────────────────────── الإدارة ────────────────────────────────

  @ApiBearerAuth()
  @Roles(ROLES.ADMIN)
  @Get('admin')
  listAll() {
    return this.badges.listAll();
  }

  @ApiBearerAuth()
  @Roles(ROLES.ADMIN)
  @Get('admin/events')
  listEvents(
    @Query('userId') userId?: string,
    @Query('badgeId') badgeId?: string,
    @Query('result') result?: BadgeEvaluationResult,
  ) {
    return this.badges.listEvents({ userId, badgeId, result });
  }

  @ApiBearerAuth()
  @Roles(ROLES.ADMIN)
  @Post('admin')
  create(@Body() dto: CreateBadgeDto) {
    return this.badges.create(dto);
  }

  @ApiBearerAuth()
  @Roles(ROLES.ADMIN)
  @Post('admin/award')
  @HttpCode(HttpStatus.OK)
  awardManually(@Body() dto: AwardBadgeDto) {
    return this.badges.awardManually(dto);
  }

  @ApiBearerAuth()
  @Roles(ROLES.ADMIN)
  @Post('admin/rules')
  createRule(@Body() dto: CreateBadgeRuleDto) {
    return this.badges.createRule(dto);
  }

  @ApiBearerAuth()
  @Roles(ROLES.ADMIN)
  @Patch('admin/rules/:id')
  updateRule(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateBadgeRuleDto,
  ) {
    return this.badges.updateRule(id, dto);
  }

  @ApiBearerAuth()
  @Roles(ROLES.ADMIN)
  @Delete('admin/rules/:id')
  deleteRule(@Param('id', ParseUUIDPipe) id: string) {
    return this.badges.deleteRule(id);
  }

  @ApiBearerAuth()
  @Roles(ROLES.ADMIN)
  @Get('admin/:id/rules')
  listRules(@Param('id', ParseUUIDPipe) id: string) {
    return this.badges.listRules(id);
  }

  @ApiBearerAuth()
  @Roles(ROLES.ADMIN)
  @Patch('admin/:id')
  update(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateBadgeDto,
  ) {
    return this.badges.update(id, dto);
  }

  @ApiBearerAuth()
  @Roles(ROLES.ADMIN)
  @Delete('admin/:id')
  remove(@Param('id', ParseUUIDPipe) id: string) {
    return this.badges.remove(id);
  }

  // ───────────────────────────── مسارات المستخدم ─────────────────────────────

  /** كتالوج الأوسمة الفعّالة — يراه المستخدم ليعرف ما يمكن أن ينال. */
  @ApiBearerAuth()
  @Get()
  listActive() {
    return this.badges.listActive();
  }

  @ApiBearerAuth()
  @Get('mine')
  listMine(@CurrentUser('id') userId: string) {
    return this.badges.listMine(userId);
  }

  @ApiBearerAuth()
  @Get(':slug')
  findBySlug(@Param('slug') slug: string) {
    return this.badges.findBySlug(slug);
  }
}
