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
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { Roles } from '../../common/decorators/roles.decorator';
import { userListWhere } from './user-list-filter';
import { UsersService } from './users.service';
import {
  AssignMentorDto,
  UpdateLoginOtpExemptDto,
  UpdateProfileDto,
  UpdateUserRoleDto,
  UpdateUserStatusDto,
} from './dto/update-profile.dto';

@ApiTags('users')
@ApiBearerAuth()
@Controller('users')
export class UsersController {
  constructor(private readonly usersService: UsersService) {}

  /** المستخدم الحالي */
  @Get('me')
  me(@CurrentUser('id') userId: string) {
    return this.usersService.findByIdOrThrow(userId);
  }

  @Patch('me')
  updateMe(
    @CurrentUser('id') userId: string,
    @Body() dto: UpdateProfileDto,
  ) {
    return this.usersService.updateProfile(userId, dto);
  }

  @Roles(ROLES.ADMIN)
  @Get()
  list(
    @Query('page') page = '1',
    @Query('pageSize') pageSize = '20',
    @Query('role') role?: string,
    @Query('q') q?: string,
  ) {
    return this.usersService.list({
      page: Number(page) || 1,
      pageSize: Number(pageSize) || 20,
      where: userListWhere({ role, q }),
    });
  }

  @Roles(ROLES.ADMIN)
  @Get('admin/summary')
  adminSummary() {
    return this.usersService.adminSummary();
  }

  @Roles(ROLES.MENTOR, ROLES.ADMIN)
  @Get('mentor/dashboard')
  mentorDashboard(@CurrentUser('id') mentorId: string) {
    return this.usersService.mentorDashboard(mentorId);
  }

  @Roles(ROLES.MENTOR, ROLES.ADMIN)
  @Get('mentor/students')
  mentorStudents(@CurrentUser('id') mentorId: string) {
    return this.usersService.listStudentsForMentor(mentorId);
  }

  @Roles(ROLES.MENTOR)
  @Get('mentor/students/:id')
  mentorStudentDetail(
    @CurrentUser('id') mentorId: string,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.usersService.mentorStudentDetail(mentorId, id);
  }

  @Roles(ROLES.ADMIN)
  @Get(':id')
  getOne(@Param('id', ParseUUIDPipe) id: string) {
    return this.usersService.findByIdOrThrow(id);
  }

  @Roles(ROLES.ADMIN)
  @Patch(':id/role')
  updateRole(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateUserRoleDto,
  ) {
    return this.usersService.updateRole(id, dto.role);
  }

  @Roles(ROLES.ADMIN)
  @Patch(':id/status')
  updateStatus(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateUserStatusDto,
  ) {
    return this.usersService.updateStatus(id, dto.status);
  }

  /**
   * إعفاء حساب بعينه من رمز الدخول — **للأدمن وحده**، وهو من يُسجَّل مانحاً.
   * مسار مستقل عن `:id/status`: تخفيفُ بوّابة الدخول قرار من نوع آخر، ودمجه
   * في نداء تعديل عام يجعله يمرّ ضمناً مع تغييرٍ آخر.
   */
  @Roles(ROLES.ADMIN)
  @Patch(':id/login-otp-exempt')
  updateLoginOtpExempt(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateLoginOtpExemptDto,
    @CurrentUser('id') actorId: string,
  ) {
    return this.usersService.setLoginOtpExempt(id, dto.exempt, actorId);
  }

  @Roles(ROLES.ADMIN)
  @Post(':id/assign-mentor')
  assignMentor(
    @Param('id', ParseUUIDPipe) studentId: string,
    @Body() dto: AssignMentorDto,
  ) {
    return this.usersService.assignMentor(studentId, dto);
  }

  @Roles(ROLES.ADMIN)
  @Delete(':id')
  remove(@Param('id', ParseUUIDPipe) id: string) {
    return this.usersService.softDelete(id);
  }
}
