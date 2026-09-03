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
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { ROLES } from '@etra/constants';
import type { AuthUser } from '@etra/types';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { Public } from '../../common/decorators/public.decorator';
import { OptionalJwtAuthGuard } from '../../common/guards/optional-jwt-auth.guard';
import { Roles } from '../../common/decorators/roles.decorator';
import {
  CATALOG_DURATION_BANDS,
  CATALOG_PRICE_BANDS,
  CATALOG_SORTS,
  CoursesService,
} from './courses.service';
import { BootcampsService } from './bootcamps.service';
import { CreateCourseDto, UpdateCourseDto } from './dto/course.dto';

/**
 * يقبل المفتاح إن كان من مفاتيح الجدول وحدها.
 *
 * `Object.prototype.hasOwnProperty` لا `key in table`: الأخير يُصدّق
 * `constructor` و`__proto__` فيمرّ مفتاحٌ ليس مرشّحاً أصلاً.
 */
function pick<T extends object>(
  value: string | undefined,
  table: T,
): keyof T | undefined {
  return value && Object.prototype.hasOwnProperty.call(table, value)
    ? (value as keyof T)
    : undefined;
}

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

  /**
   * صفحة المعسكر العامة. رابط الدخول لا يُكشف إلا لمن اشترى، ولذلك يُمرَّر
   * المستخدم حين يوجد — والمسار يبقى عاماً ليعمل للزائر غير المسجَّل.
   *
   * `@Public` وحده لا يكفي: يجعل `JwtAuthGuard` يعود مبكراً فلا يعمل passport
   * ويبقى `user` فارغاً حتى لمن أرسل رمزاً صالحاً — فكان المشتري لا يرى رابط
   * ديسكورد أبداً. `OptionalJwtAuthGuard` يملأ المستخدم حين يوجد ويمرّر
   * الزائر، و`@Public` يبقى ليتخطّاه الحارس العام.
   */
  @Public()
  @UseGuards(OptionalJwtAuthGuard)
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
    @Query('price') price?: string,
    @Query('duration') duration?: string,
    @Query('sort') sort?: string,
  ) {
    return this.courses.listPublic({
      page: Number(page),
      pageSize: Number(pageSize),
      categoryId,
      level,
      search,
      // مفتاح مجهول = «بلا مرشّح»، لا فهرسٌ في كائن بمفتاح يتحكّم به الزائر.
      priceBand: pick(price, CATALOG_PRICE_BANDS),
      durationBand: pick(duration, CATALOG_DURATION_BANDS),
      sort: pick(sort, CATALOG_SORTS),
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

  /*
   * `GET /courses/slug/:slug` حُذف مع حذف الدورات.
   *
   * كان يخدم صفحة الدورة العامة ويرفض المعسكرات صراحةً (لها
   * `/courses/bootcamps/:slug` بحالتها ومقاعدها وجلساتها). وبما أن كل صفّ صار
   * معسكراً، فإبقاؤه يعني مساراً عامّاً يردّ ٤٠٤ على كل مدخل ممكن — وذلك أسوأ
   * من غيابه: يقرؤه القارئ عقداً قائماً ويبني عليه.
   */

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
  create(@Body() dto: CreateCourseDto, @CurrentUser() user: AuthUser) {
    return this.courses.create(dto, user);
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
