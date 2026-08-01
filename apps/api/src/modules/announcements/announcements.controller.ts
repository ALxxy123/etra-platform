import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { ROLES } from '@etra/constants';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { Roles } from '../../common/decorators/roles.decorator';
import { AnnouncementsService } from './announcements.service';
import {
  CreateAnnouncementDto,
  PublishAnnouncementDto,
  UpdateAnnouncementDto,
} from './dto/announcement.dto';

@ApiTags('announcements')
@ApiBearerAuth()
@Controller('announcements')
export class AnnouncementsController {
  constructor(private readonly announcements: AnnouncementsService) {}

  /** إعلانات المستخدم الحالي حسب دوره — تعرضها لوحته. */
  @Get('active')
  active(@CurrentUser('role') role: string) {
    return this.announcements.activeFor(role);
  }

  @Roles(ROLES.ADMIN)
  @Get('admin')
  list() {
    return this.announcements.listForAdmin();
  }

  @Roles(ROLES.ADMIN)
  @Post('admin')
  create(
    @CurrentUser('id') adminId: string,
    @Body() dto: CreateAnnouncementDto,
  ) {
    return this.announcements.create(dto, adminId);
  }

  @Roles(ROLES.ADMIN)
  @Patch('admin/:id')
  update(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateAnnouncementDto,
  ) {
    return this.announcements.update(id, dto);
  }

  @Roles(ROLES.ADMIN)
  @Post('admin/:id/publish')
  publish(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: PublishAnnouncementDto,
  ) {
    return this.announcements.publish(id, dto);
  }

  @Roles(ROLES.ADMIN)
  @Delete('admin/:id')
  remove(@Param('id', ParseUUIDPipe) id: string) {
    return this.announcements.remove(id);
  }
}
