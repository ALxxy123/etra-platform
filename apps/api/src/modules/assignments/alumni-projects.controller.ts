import { Body, Controller, DefaultValuePipe, Delete, Get, Param, ParseIntPipe, ParseUUIDPipe, Put, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { ROLES } from '@etra/constants';
import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { Public } from '../../common/decorators/public.decorator';
import { Roles } from '../../common/decorators/roles.decorator';
import { AlumniProjectsService } from './alumni-projects.service';

const httpsUrl = z.string().trim().max(500).refine((value) => {
  try {
    const url = new URL(value);
    return value.startsWith('https://') && url.protocol === 'https:' && !url.username && !url.password;
  } catch {
    return false;
  }
}, { message: 'أدخل رابط مشروع عامًا يبدأ بـ https://' });

class ProjectDto extends createZodDto(z.strictObject({
  title: z.string().trim().min(3).max(100),
  summary: z.string().trim().min(20).max(600),
  publicUrl: httpsUrl,
  credit: z.string().trim().max(60).optional(),
})) {}

class ReviewDto extends createZodDto(z.strictObject({
  approved: z.boolean(), revision: z.iso.datetime(),
})) {}

@ApiTags('alumni-projects')
@ApiBearerAuth()
@Controller('alumni-projects')
export class AlumniProjectsController {
  constructor(private readonly projects: AlumniProjectsService) {}

  @Public()
  @Get()
  publicPage(@Query('page', new DefaultValuePipe(1), ParseIntPipe) page: number) {
    return this.projects.publicPage(Math.max(1, Math.min(page, 1000)));
  }

  @Roles(ROLES.STUDENT)
  @Get('mine')
  mine(@CurrentUser('id') studentId: string) {
    return this.projects.mine(studentId);
  }

  @Roles(ROLES.STUDENT)
  @Put('mine/:id')
  save(@CurrentUser('id') studentId: string, @Param('id', ParseUUIDPipe) id: string, @Body() body: ProjectDto) {
    return this.projects.save(studentId, id, body);
  }

  @Roles(ROLES.STUDENT)
  @Delete('mine/:id')
  remove(@CurrentUser('id') studentId: string, @Param('id', ParseUUIDPipe) id: string) {
    return this.projects.remove(studentId, id);
  }

  @Roles(ROLES.ADMIN)
  @Get('admin')
  reviewQueue() {
    return this.projects.reviewQueue();
  }

  @Roles(ROLES.ADMIN)
  @Put('admin/:id')
  review(@Param('id', ParseUUIDPipe) id: string, @Body() body: ReviewDto) {
    return this.projects.review(id, body.approved, body.revision);
  }
}
