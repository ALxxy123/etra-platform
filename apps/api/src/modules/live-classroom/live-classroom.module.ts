import { Module } from "@nestjs/common";
import { SessionsModule } from "../sessions/sessions.module";
import { LivekitService } from "./livekit.service";
import { LiveClassroomService } from "./live-classroom.service";
import { LiveClassroomController } from "./live-classroom.controller";
import { LiveHealthService } from "./live-health.service";
import { LiveRoomActivityService } from "./live-room-activity.service";
import { LiveMeetingService } from "./live-meeting.service";
import { LiveMeetingController, LiveMeetingGuestController } from "./live-meeting.controller";
import { LiveReconcilerService } from "./live-reconciler.service";
import { LiveAdminService } from "./live-admin.service";
import { LiveAdminController } from "./live-admin.controller";
import { LiveRecordingService } from "./live-recording.service";

@Module({
  imports: [SessionsModule],
  controllers: [LiveClassroomController, LiveMeetingGuestController, LiveMeetingController, LiveAdminController],
  providers: [
    LivekitService,
    LiveHealthService,
    LiveRoomActivityService,
    LiveClassroomService,
    LiveMeetingService,
    LiveReconcilerService,
    LiveAdminService,
    LiveRecordingService,
  ],
})
export class LiveClassroomModule {}
