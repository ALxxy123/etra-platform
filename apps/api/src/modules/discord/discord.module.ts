import { Global, Module } from '@nestjs/common';
import { DiscordAccessService } from './discord-access.service';
import { DiscordAdminController } from './discord-admin.controller';
import { DiscordAdminService } from './discord-admin.service';
import { DiscordApiClient } from './discord-api.client';
import { DiscordDiagnosticsService } from './discord-diagnostics.service';
import { DiscordOAuthService } from './discord-oauth.service';
import { DiscordSyncScheduler } from './discord-sync.scheduler';
import { DiscordController } from './discord.controller';
import { PrismaDiscordRepository } from './discord.prisma.repository';
import { DISCORD_REPOSITORY } from './discord.repository';

/**
 * تكامل Discord — **عالمية** وتُصدِّر `DiscordAccessService` وحدها.
 *
 * سبب العالمية كسبب `BadgesModule`: التسجيلات والمنح تُبلغها بتغيّر الصلاحية،
 * وهي تقرأ جداول تلك الوحدات — فالاستيراد المتبادل يصنع دورة. ولا تعتمد على
 * أي وحدة وظيفية: Prisma والإعدادات وحدهما.
 *
 * بلا متغيّرات Discord على الخادم تبقى خاملة تماماً: لا نداء ولا مهمة تعمل،
 * ومسارات الطالب تردّ «غير متاح» بلطف — والدفع والتسجيل لا يتأثران.
 */
@Global()
@Module({
  controllers: [DiscordController, DiscordAdminController],
  providers: [
    DiscordApiClient,
    DiscordAccessService,
    DiscordOAuthService,
    DiscordDiagnosticsService,
    DiscordAdminService,
    DiscordSyncScheduler,
    { provide: DISCORD_REPOSITORY, useClass: PrismaDiscordRepository },
  ],
  exports: [DiscordAccessService],
})
export class DiscordModule {}
