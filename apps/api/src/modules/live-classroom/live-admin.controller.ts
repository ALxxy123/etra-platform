import { Controller, Delete, Get, Header, Param, ParseUUIDPipe } from "@nestjs/common";
import type { AuthUser } from "@etra/types";
import { Roles } from "../../common/decorators/roles.decorator";
import { CurrentUser } from "../../common/decorators/current-user.decorator";
import { LiveAdminService } from "./live-admin.service";
import { LiveClassroomService } from "./live-classroom.service";

/** Metadata-only monitoring. Joining a room is a separate, visible, audited action. */
@Controller("live-admin")
@Roles("ADMIN")
export class LiveAdminController {
  constructor(
    private readonly admin: LiveAdminService,
    private readonly classrooms: LiveClassroomService,
  ) {}

  @Get("overview")
  @Header("Cache-Control", "no-store")
  overview(@CurrentUser() user: AuthUser) {
    return this.admin.overview(user);
  }

  @Get("rooms/classroom/:id")
  @Header("Cache-Control", "no-store")
  classroom(@CurrentUser() user: AuthUser, @Param("id", ParseUUIDPipe) id: string) {
    return this.admin.room(user, "CLASSROOM", id);
  }

  /** Students blocked from this bootcamp's live classrooms, across all its sessions. */
  @Get("bootcamps/:courseId/blocks")
  @Header("Cache-Control", "no-store")
  courseBlocks(@CurrentUser() user: AuthUser, @Param("courseId", ParseUUIDPipe) courseId: string) {
    return this.classrooms.courseBlocks(user, courseId);
  }

  @Delete("bootcamps/:courseId/blocks/:userId")
  unblockInCourse(
    @CurrentUser() user: AuthUser,
    @Param("courseId", ParseUUIDPipe) courseId: string,
    @Param("userId", ParseUUIDPipe) userId: string,
  ) {
    return this.classrooms.adminUnblockInCourse(user, courseId, userId);
  }

  @Get("rooms/meeting/:id")
  @Header("Cache-Control", "no-store")
  meeting(@CurrentUser() user: AuthUser, @Param("id", ParseUUIDPipe) id: string) {
    return this.admin.room(user, "MEETING", id);
  }
}
