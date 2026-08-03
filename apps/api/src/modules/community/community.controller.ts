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
import { ROLES } from '@etra/constants';
import type { AuthUser } from '@etra/types';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { Roles } from '../../common/decorators/roles.decorator';
import { CommunityService } from './community.service';
import {
  CreateCategoryDto,
  CreateReplyDto,
  CreateThreadDto,
  ModerateThreadDto,
  UpdateCategoryDto,
  UpdateReplyDto,
  UpdateThreadDto,
} from './dto/community.dto';

const MEMBER_ROLES = [
  ROLES.ADMIN,
  ROLES.MENTOR,
  ROLES.STUDENT,
  ROLES.AMBASSADOR,
] as const;

@ApiTags('community')
@ApiBearerAuth()
@Controller('community')
export class CommunityController {
  constructor(private readonly community: CommunityService) {}

  // ───────────────────────────── الفئات ─────────────────────────────

  @Roles(...MEMBER_ROLES)
  @Get('categories')
  listCategories(@CurrentUser() user: AuthUser) {
    return this.community.listCategories(user);
  }

  @Roles(ROLES.ADMIN)
  @Post('categories')
  createCategory(@Body() dto: CreateCategoryDto) {
    return this.community.createCategory(dto);
  }

  @Roles(ROLES.ADMIN)
  @Patch('categories/:id')
  updateCategory(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateCategoryDto,
  ) {
    return this.community.updateCategory(id, dto);
  }

  @Roles(ROLES.ADMIN)
  @Delete('categories/:id')
  deleteCategory(@Param('id', ParseUUIDPipe) id: string) {
    return this.community.deleteCategory(id);
  }

  // ───── الردود: مسارات ثابتة قبل `threads/:id` لتفادي أي تداخل مطابقة ─────

  @Roles(...MEMBER_ROLES)
  @Patch('replies/:id')
  updateReply(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateReplyDto,
  ) {
    return this.community.updateReply(user, id, dto);
  }

  @Roles(...MEMBER_ROLES)
  @Delete('replies/:id')
  deleteReply(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.community.deleteReply(user, id);
  }

  @Roles(...MEMBER_ROLES)
  @Post('replies/:id/accept')
  acceptAnswer(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.community.acceptAnswer(user, id);
  }

  // ──────────────────────────── المواضيع ────────────────────────────

  @Roles(...MEMBER_ROLES)
  @Get('threads')
  listThreads(
    @CurrentUser() user: AuthUser,
    @Query('categoryId') categoryId?: string,
    @Query('search') search?: string,
    @Query('page') page?: string,
    @Query('pageSize') pageSize?: string,
  ) {
    return this.community.listThreads(user, {
      categoryId,
      search,
      page: page ? Number(page) : undefined,
      pageSize: pageSize ? Number(pageSize) : undefined,
    });
  }

  @Roles(...MEMBER_ROLES)
  @Post('threads')
  createThread(@CurrentUser() user: AuthUser, @Body() dto: CreateThreadDto) {
    return this.community.createThread(user, dto);
  }

  @Roles(...MEMBER_ROLES)
  @Get('threads/:id')
  getThread(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.community.getThread(user, id);
  }

  @Roles(...MEMBER_ROLES)
  @Patch('threads/:id')
  updateThread(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateThreadDto,
  ) {
    return this.community.updateThread(user, id, dto);
  }

  @Roles(...MEMBER_ROLES)
  @Delete('threads/:id')
  deleteThread(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.community.deleteThread(user, id);
  }

  @Roles(ROLES.ADMIN)
  @Patch('threads/:id/moderate')
  moderateThread(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: ModerateThreadDto,
  ) {
    return this.community.moderateThread(id, dto);
  }

  @Roles(...MEMBER_ROLES)
  @Post('threads/:id/replies')
  createReply(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: CreateReplyDto,
  ) {
    return this.community.createReply(user, id, dto);
  }
}
