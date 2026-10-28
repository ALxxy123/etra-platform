import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
} from "@nestjs/common";
import { ApiBearerAuth, ApiTags } from "@nestjs/swagger";
import { PERMISSIONS, ROLES } from "@etra/constants";
import { CurrentUser } from "../../../common/decorators/current-user.decorator";
import { Permissions } from "../../../common/decorators/permissions.decorator";
import { Roles } from "../../../common/decorators/roles.decorator";
import { GuidanceFeature } from "../core/guidance-feature.decorator";
import {
  AssignGuidanceMentorDto,
  CreateGuidanceMentorDto,
  UpdateGuidanceMentorDto,
} from "./dto/mentoring.dto";
import { GuidanceMentoringService } from "./mentoring.service";

/** الأدمن: مرشدو الإرشاد، وطابور المطابقة، والتعيين بسبب. */
@GuidanceFeature()
@ApiTags("guidance-admin")
@ApiBearerAuth()
@Roles(ROLES.ADMIN)
@Permissions(PERMISSIONS.GUIDANCE_MANAGE)
@Controller("guidance/admin")
export class GuidanceMentoringAdminController {
  constructor(private readonly mentoring: GuidanceMentoringService) {}

  @Get("mentors")
  mentors() {
    return this.mentoring.listMentors();
  }

  /** حسابات المرشدين غير المنضمّين للإرشاد بعد — للضمّ. */
  @Get("mentor-candidates")
  candidates(@Query("q") q = "") {
    return this.mentoring.candidates(q.slice(0, 100));
  }

  @Post("mentors")
  create(
    @CurrentUser("id") actorId: string,
    @Body() dto: CreateGuidanceMentorDto,
  ) {
    return this.mentoring.createMentor(actorId, dto);
  }

  @Patch("mentors/:id")
  update(
    @CurrentUser("id") actorId: string,
    @Param("id", ParseUUIDPipe) id: string,
    @Body() dto: UpdateGuidanceMentorDto,
  ) {
    return this.mentoring.updateMentor(actorId, id, dto);
  }

  @Get("matching")
  queue() {
    return this.mentoring.queue();
  }

  @Get("enrollments/:id/matches")
  matches(
    @Param("id", ParseUUIDPipe) id: string,
    @Query("language") language?: string,
    @Query("levelKey") levelKey?: string,
  ) {
    return this.mentoring.matches(id, { language, levelKey });
  }

  @Post("enrollments/:id/assign")
  @HttpCode(HttpStatus.OK)
  assign(
    @CurrentUser("id") actorId: string,
    @Param("id", ParseUUIDPipe) id: string,
    @Body() dto: AssignGuidanceMentorDto,
  ) {
    return this.mentoring.assign(actorId, id, dto);
  }
}

/** المرشد: طلابه المعيَّنون وتقاريرهم — طلابه وحدهم. */
@GuidanceFeature()
@ApiTags("guidance-mentor")
@ApiBearerAuth()
@Roles(ROLES.MENTOR)
@Permissions(PERMISSIONS.GUIDANCE_MENTOR)
@Controller("guidance/mentor")
export class GuidanceMentorController {
  constructor(private readonly mentoring: GuidanceMentoringService) {}

  @Get("students")
  students(@CurrentUser("id") userId: string) {
    return this.mentoring.myStudents(userId);
  }
}
