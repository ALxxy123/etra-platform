import {
  BadRequestException,
  Res,
  UploadedFile,
  UseInterceptors,
  Body,
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
} from "@nestjs/common";
import { FileInterceptor } from "@nestjs/platform-express";
import type { Response } from "express";
import { MENTOR_CV_MAX_BYTES, type MentorCvFile } from "./mentor-cv";
import { MentorSearchDto, MentorTriageDto } from "./dto/mentor-application.dto";
import { ApiBearerAuth, ApiTags } from "@nestjs/swagger";
import { Throttle } from "@nestjs/throttler";
import { ROLES } from "@etra/constants";
import { CurrentUser } from "../../common/decorators/current-user.decorator";
import { Public } from "../../common/decorators/public.decorator";
import { Roles } from "../../common/decorators/roles.decorator";
import {
  CreateMentorApplicationDto,
  ReviewMentorApplicationDto,
} from "./dto/mentor-application.dto";
import { MentorApplicationsService } from "./mentor-applications.service";

@ApiTags("mentor-applications")
@ApiBearerAuth()
@Controller("mentor-applications")
export class MentorApplicationsController {
  constructor(private readonly applications: MentorApplicationsService) {}

  /**
   * عام: يملؤه زائر بلا حساب — فالمرشد لا يسجّل نفسه في إترا.
   *
   * ومُقيَّد بشدّة: مسار كتابة عام بلا مصادقة، فبلا حدّ يُغرق جدول الطلبات
   * ويُغرق الأدمن بإشعارات. والحدّ على غرار بقية المسارات الحسّاسة في المشروع.
   */
  @Public()
  @Throttle({ default: { ttl: 300_000, limit: 5 } })
  @Post()
  apply(@Body() dto: CreateMentorApplicationDto) {
    return this.applications.apply(dto);
  }

  @Public()
  @Throttle({ default: { ttl: 300_000, limit: 5 } })
  @Post("submit")
  @UseInterceptors(
    FileInterceptor("cv", {
      limits: {
        fileSize: MENTOR_CV_MAX_BYTES,
        files: 1,
        fields: 16,
        fieldSize: 10000,
      },
    }),
  )
  submit(
    @Body() dto: CreateMentorApplicationDto,
    @UploadedFile() file?: MentorCvFile,
  ) {
    if (!file) throw new BadRequestException("أرفق السيرة الذاتية بصيغة PDF");
    return this.applications.apply(dto, file);
  }

  @Roles(ROLES.ADMIN)
  @Get("admin/search")
  search(@Query() query: MentorSearchDto) {
    return this.applications.search(query);
  }

  @Roles(ROLES.ADMIN)
  @Get("admin/:id/cv")
  async cv(@Param("id", ParseUUIDPipe) id: string, @Res() res: Response) {
    const data = await this.applications.cv(id);
    res.setHeader("Cache-Control", "private, no-store");
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("Content-Disposition", 'attachment; filename="CV.pdf"');
    res.type("application/pdf").send(data);
  }

  @Roles(ROLES.ADMIN)
  @Patch("admin/:id/triage")
  triage(
    @Param("id", ParseUUIDPipe) id: string,
    @Body() dto: MentorTriageDto,
    @CurrentUser("id") adminId: string,
  ) {
    return this.applications.triage(id, dto, adminId);
  }

  @Roles(ROLES.ADMIN)
  @Get("admin")
  list(@Query("status") status?: string) {
    return this.applications.list(status);
  }

  @Roles(ROLES.ADMIN)
  @Get("admin/:id")
  detail(@Param("id", ParseUUIDPipe) id: string) {
    return this.applications.getOrThrow(id);
  }

  @Roles(ROLES.ADMIN)
  @Patch("admin/:id")
  review(
    @Param("id", ParseUUIDPipe) id: string,
    @Body() dto: ReviewMentorApplicationDto,
    @CurrentUser("id") adminId: string,
  ) {
    return this.applications.review(id, dto, adminId);
  }
}
