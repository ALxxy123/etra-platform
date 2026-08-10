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
import { Public } from '../../common/decorators/public.decorator';
import { Roles } from '../../common/decorators/roles.decorator';
import { CoursesService } from './courses.service';
import { BootcampsService } from './bootcamps.service';
import { CreateCourseDto, UpdateCourseDto } from './dto/course.dto';

@ApiTags('courses')
@Controller('courses')
export class CoursesController {
  constructor(
    private readonly courses: CoursesService,
    private readonly bootcamps: BootcampsService,
  ) {}

  /** قائمة المعسكرات المنشورة — عامة ليفهرسها قوقل ويتصفّحها الزائر. */
  @Public()
  @Get('bootcamps')
  listBootcamps() {
    return this.bootcamps.listPublished();
  }

  /**
   * صفحة المعسكر العامة. رابط الدخول لا يُكشف إلا لمن اشترى، ولذلك يُمرَّر
   * المستخدم حين يوجد — والمسار يبقى عاماً ليعمل للزائر غير المسجَّل.
   */

  /** معسكرات الطالب المشتراة */
  @ApiBearerAuth()
  @Get('bootcamps/mine/list')
  myBootcamps(@CurrentUser('id') userId: string) {
    return this.bootcamps.listMine(userId);
  }

  /** صفحة المعسكر بعد الشراء: الجلسات والتسجيلات ورابط الدخول */
  @ApiBearerAuth()
  @Get('bootcamps/:id/enrolled')
  enrolledBootcamp(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser('id') userId: string,
  ) {
    return this.bootcamps.enrolledDetail(id, userId);
  }

  @ApiBearerAuth()
  @Roles(ROLES.MENTOR, ROLES.ADMIN)
  @Get('bootcamps/mentor/list')
  mentorBootcamps(@CurrentUser() user: AuthUser) {
    return user.role === ROLES.ADMIN
      ? this.bootcamps.listForAdmin()
      : this.bootcamps.listForMentor(user.id);
  }

  @ApiBearerAuth()
  @Roles(ROLES.ADMIN)
  @Get('bootcamps/admin/list')
  adminBootcamps() {
    return this.bootcamps.listForAdmin();
  }

  /** المسجّلون وحضورهم — يقرؤها الأدمن والمرشد المسؤول قبل إصدار الشهادات */
  @ApiBearerAuth()
  @Roles(ROLES.ADMIN, ROLES.MENTOR)
  @Get('bootcamps/:id/participants')
  bootcampParticipants(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: AuthUser,
  ) {
    return this.courses
      .assertManageable(id, user)
      .then(() => this.bootcamps.participants(id));
  }

  @Public()
  @Get('bootcamps/:slug')
  getBootcamp(@Param('slug') slug: string, @CurrentUser() user?: AuthUser) {
    return this.bootcamps.getBySlug(slug, user?.id);
  }

  @Public()
  @Get()
  listPublic(
    @Query('page') page = '1',
    @Query('pageSize') pageSize = '12',
    @Query('categoryId') categoryId?: string,
    @Query('level') level?: string,
    @Query('search') search?: string,
  ) {
    return this.courses.listPublic({
      page: Number(page),
      pageSize: Number(pageSize),
      categoryId,
      level,
      search,
    });
  }

  @ApiBearerAuth()
  @Roles(ROLES.ADMIN, ROLES.MENTOR)
  @Get('admin')
  listAll(
    @CurrentUser() user: AuthUser,
    @Query('page') page = '1',
    @Query('pageSize') pageSize = '20',
    @Query('status') status?: string,
  ) {
    return this.courses.listAll({
      page: Number(page),
      pageSize: Number(pageSize),
      status,
      user,
    });
  }

  @Public()
  @Get('slug/:slug')
  getBySlug(@Param('slug') slug: string) {
    return this.courses.getBySlugOrThrow(slug);
  }

  @ApiBearerAuth()
  @Roles(ROLES.ADMIN, ROLES.MENTOR, ROLES.STUDENT)
  @Get(':id/structure')
  getStructure(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: AuthUser,
  ) {
    return this.courses.getStructureOrThrow(id, user);
  }

  @ApiBearerAuth()
  @Roles(ROLES.ADMIN, ROLES.MENTOR)
  @Post()
  create(@Body() dto: CreateCourseDto, @CurrentUser('id') userId: string) {
    return this.courses.create(dto, userId);
  }

  @ApiBearerAuth()
  @Roles(ROLES.ADMIN, ROLES.MENTOR)
  @Patch(':id')
  update(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateCourseDto,
    @CurrentUser() user: AuthUser,
  ) {
    return this.courses.update(id, dto, user);
  }

  @ApiBearerAuth()
  @Roles(ROLES.ADMIN, ROLES.MENTOR)
  @Delete(':id')
  remove(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() user: AuthUser) {
    return this.courses.remove(id, user);
  }
}
