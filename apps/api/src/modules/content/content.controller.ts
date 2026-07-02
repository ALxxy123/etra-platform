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
  createModule(@Body() dto: CreateModuleDto) {
    return this.content.createModule(dto);
  }

  @Patch('modules/:id')
  updateModule(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateModuleDto,
  ) {
    return this.content.updateModule(id, dto);
  }

  @Delete('modules/:id')
  deleteModule(@Param('id', ParseUUIDPipe) id: string) {
    return this.content.deleteModule(id);
  }

  @Post('lessons')
  createLesson(@Body() dto: CreateLessonDto) {
    return this.content.createLesson(dto);
  }

  @Patch('lessons/:id')
  updateLesson(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateLessonDto,
  ) {
    return this.content.updateLesson(id, dto);
  }

  @Delete('lessons/:id')
  deleteLesson(@Param('id', ParseUUIDPipe) id: string) {
    return this.content.deleteLesson(id);
  }

  @Post('resources')
  createResource(@Body() dto: CreateResourceDto) {
    return this.content.createResource(dto);
  }

  @Delete('resources/:id')
  deleteResource(@Param('id', ParseUUIDPipe) id: string) {
    return this.content.deleteResource(id);
  }
}
