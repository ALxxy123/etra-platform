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
  Res,
} from "@nestjs/common";
import { ApiBearerAuth, ApiTags } from "@nestjs/swagger";
import { Throttle } from "@nestjs/throttler";
import type { Response } from "express";
import { ROLES } from "@etra/constants";
import type { AuthUser } from "@etra/types";
import { CurrentUser } from "../../common/decorators/current-user.decorator";
import { Public } from "../../common/decorators/public.decorator";
import { Roles } from "../../common/decorators/roles.decorator";
import { resolveCspHosts } from "../../config/security-headers";
import { AnnouncementsService } from "./announcements.service";
import { announcementPreviewCsp } from "./announcement-preview";
import {
  AnnouncementAudiencePreviewDto,
  AnnouncementDeliveriesQueryDto,
  CreateAnnouncementDto,
  PublishAnnouncementDto,
  RetryAnnouncementDeliveriesDto,
  ScheduleAnnouncementDto,
  TestAnnouncementDto,
  UpdateAnnouncementDto,
} from "./dto/announcement.dto";

@ApiTags("announcements")
@ApiBearerAuth()
@Controller("announcements")
export class AnnouncementsController {
  constructor(private readonly announcements: AnnouncementsService) {}

  @Public()
  @Throttle({ default: { ttl: 60_000, limit: 20 } })
  @Get("external-unsubscribe")
  checkExternalUnsubscribe(@Query("token") token: string) {
    this.announcements.checkExternalUnsubscribe(token);
    return { valid: true, key: "news" };
  }

  @Public()
  @Throttle({ default: { ttl: 60_000, limit: 20 } })
  @Post("external-unsubscribe")
  unsubscribeExternal(@Body() body: { token?: unknown }) {
    return this.announcements.unsubscribeExternal(
      typeof body?.token === "string" ? body.token : "",
    );
  }

  /** إعلانات المستخدم الحالي حسب دوره — تعرضها لوحته. */
  @Get("active")
  active(@CurrentUser("role") role: string) {
    return this.announcements.activeFor(role);
  }

  /**
   * معاينة البريد داخل إطار المحرّر.
   *
   * عامّ بتوكن موقّع قصير العمر: الإطار لا يرسل ترويسة المصادقة. وسياسته
   * خاصة لأن سياسة الموقع (`style-src 'self'`) تحجب أنماط البريد السطرية —
   * وهي هنا بلا سكربت إطلاقاً، ولا يُضمَّن إلا في أصل الموقع.
   */
  @Public()
  @Throttle({ default: { ttl: 60_000, limit: 60 } })
  @Get("preview/:token")
  async preview(@Param("token") token: string, @Res() res: Response) {
    const html = await this.announcements.renderPreview(token);
    res.setHeader(
      "Content-Security-Policy",
      announcementPreviewCsp(
        resolveCspHosts(process.env).img,
        process.env.WEB_ORIGIN,
      ),
    );
    res.setHeader("X-Frame-Options", "SAMEORIGIN");
    res.setHeader("Cache-Control", "no-store");
    res.setHeader("Referrer-Policy", "no-referrer");
    res.type("html").send(html);
  }

  @Roles(ROLES.ADMIN)
  @Get("admin")
  list() {
    return this.announcements.listForAdmin();
  }

  @Roles(ROLES.ADMIN)
  @Post("admin/audience-preview")
  audiencePreview(@Body() dto: AnnouncementAudiencePreviewDto) {
    return this.announcements.audiencePreview(dto);
  }

  @Roles(ROLES.ADMIN)
  @Get("admin/:id")
  get(@Param("id", ParseUUIDPipe) id: string) {
    return this.announcements.getForAdmin(id);
  }

  @Roles(ROLES.ADMIN)
  @Get("admin/:id/deliveries")
  deliveries(
    @Param("id", ParseUUIDPipe) id: string,
    @Query() query: AnnouncementDeliveriesQueryDto,
  ) {
    return this.announcements.deliveriesForAdmin(id, query);
  }

  @Roles(ROLES.ADMIN)
  @Throttle({ default: { ttl: 60_000, limit: 5 } })
  @Post("admin/:id/retry-deliveries")
  retryDeliveries(
    @Param("id", ParseUUIDPipe) id: string,
    @Body() dto: RetryAnnouncementDeliveriesDto,
  ) {
    return this.announcements.retryDeliveries(id, dto);
  }

  @Roles(ROLES.ADMIN)
  @Post("admin")
  create(
    @CurrentUser("id") adminId: string,
    @Body() dto: CreateAnnouncementDto,
  ) {
    return this.announcements.create(dto, adminId);
  }

  @Roles(ROLES.ADMIN)
  @Patch("admin/:id")
  update(
    @Param("id", ParseUUIDPipe) id: string,
    @Body() dto: UpdateAnnouncementDto,
  ) {
    return this.announcements.update(id, dto);
  }

  @Roles(ROLES.ADMIN)
  @Post("admin/:id/publish")
  publish(
    @Param("id", ParseUUIDPipe) id: string,
    @Body() dto: PublishAnnouncementDto,
  ) {
    return this.announcements.publish(id, dto);
  }

  /** إرسال تجربة إلى بريد الأدمن أو عناوين محدّدة — مقيّد لئلا يصير بثّاً. */
  @Roles(ROLES.ADMIN)
  @Throttle({ default: { ttl: 60_000, limit: 10 } })
  @Post("admin/:id/test")
  test(
    @Param("id", ParseUUIDPipe) id: string,
    @CurrentUser() admin: AuthUser,
    @Body() dto: TestAnnouncementDto,
  ) {
    return this.announcements.sendTest(id, admin, dto.emails);
  }

  @Roles(ROLES.ADMIN)
  @Post("admin/:id/schedule")
  schedule(
    @Param("id", ParseUUIDPipe) id: string,
    @Body() dto: ScheduleAnnouncementDto,
  ) {
    return this.announcements.schedule(id, dto.scheduledAt);
  }

  @Roles(ROLES.ADMIN)
  @Delete("admin/:id/schedule")
  unschedule(@Param("id", ParseUUIDPipe) id: string) {
    return this.announcements.unschedule(id);
  }

  @Roles(ROLES.ADMIN)
  @Post("admin/:id/preview-link")
  previewLink(
    @Param("id", ParseUUIDPipe) id: string,
    @CurrentUser("id") adminId: string,
  ) {
    return this.announcements.previewToken(id, adminId);
  }

  @Roles(ROLES.ADMIN)
  @Post("admin/:id/duplicate")
  duplicate(
    @Param("id", ParseUUIDPipe) id: string,
    @CurrentUser("id") adminId: string,
  ) {
    return this.announcements.duplicate(id, adminId);
  }

  @Roles(ROLES.ADMIN)
  @Post("admin/:id/end")
  endDisplay(@Param("id", ParseUUIDPipe) id: string) {
    return this.announcements.endDisplay(id);
  }

  @Roles(ROLES.ADMIN)
  @Delete("admin/:id")
  remove(@Param("id", ParseUUIDPipe) id: string) {
    return this.announcements.remove(id);
  }
}
