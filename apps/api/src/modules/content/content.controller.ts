import {
  Body,
  Controller,
  Delete,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { ROLES } from '@etra/constants';
import type { AuthUser } from '@etra/types';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { Roles } from '../../common/decorators/roles.decorator';
import { ContentService } from './content.service';
import {
  CreateLessonDto,
  CreateModuleDto,
  CreateResourceDto,
  UpdateLessonDto,
  UpdateModuleDto,
} from './dto/content.dto';

@ApiTags('content')
@ApiBearerAuth()
@Roles(ROLES.ADMIN, ROLES.MENTOR)
@Controller('content')
export class ContentController {
  constructor(private readonly content: ContentService) {}

  @Post('modules')
  createModule(@Body() dto: CreateModuleDto, @CurrentUser() user: AuthUser) {
    return this.content.createModule(dto, user);
  }

  @Patch('modules/:id')
  updateModule(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateModuleDto,
    @CurrentUser() user: AuthUser,
  ) {
    return this.content.updateModule(id, dto, user);
  }

  @Delete('modules/:id')
  deleteModule(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() user: AuthUser) {
    return this.content.deleteModule(id, user);
  }

  @Post('lessons')
  createLesson(@Body() dto: CreateLessonDto, @CurrentUser() user: AuthUser) {
    return this.content.createLesson(dto, user);
  }

  @Patch('lessons/:id')
  updateLesson(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateLessonDto,
    @CurrentUser() user: AuthUser,
  ) {
    return this.content.updateLesson(id, dto, user);
  }

  @Delete('lessons/:id')
  deleteLesson(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() user: AuthUser) {
    return this.content.deleteLesson(id, user);
  }

  @Post('resources')
  createResource(@Body() dto: CreateResourceDto, @CurrentUser() user: AuthUser) {
    return this.content.createResource(dto, user);
  }

  @Delete('resources/:id')
  deleteResource(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() user: AuthUser) {
    return this.content.deleteResource(id, user);
  }
}
