import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { APP_GUARD, APP_PIPE } from '@nestjs/core';
import { schedulerImports } from './config/scheduler';
import { SentryModule } from '@sentry/nestjs/setup';
import { ThrottlerModule } from '@nestjs/throttler';
import { EtraThrottlerGuard } from './common/guards/etra-throttler.guard';
import { ZodValidationPipe } from 'nestjs-zod';
import { AppController } from './app.controller';
import { validateEnv } from './config/env.validation';
import { PrismaModule } from './database/prisma/prisma.module';
import { StartupReportService } from './common/startup-report.service';
import { JwtAuthGuard } from './common/guards/jwt-auth.guard';
import { RolesGuard } from './common/guards/roles.guard';
import { AuthModule } from './modules/auth/auth.module';
import { UsersModule } from './modules/users/users.module';
import { QueuesModule } from './modules/queues/queues.module';
import { RealtimeModule } from './modules/realtime/realtime.module';
import { NotificationsModule } from './modules/notifications/notifications.module';
import { MailModule } from './modules/mail/mail.module';
import { MailWorkspaceModule } from './modules/mail-workspace/mail-workspace.module';
import { LifecycleModule } from './modules/lifecycle/lifecycle.module';
import { SettingsModule } from './modules/settings/settings.module';
import { ModerationModule } from './modules/moderation/moderation.module';
import { InvoicesModule } from './modules/invoices/invoices.module';
import { CategoriesModule } from './modules/categories/categories.module';
import { MentorApplicationsModule } from './modules/mentor-applications/mentor-applications.module';
import { CoursesModule } from './modules/courses/courses.module';
import { PartnersModule } from './modules/partners/partners.module';
import { ContentModule } from './modules/content/content.module';
import { EnrollmentsModule } from './modules/enrollments/enrollments.module';
import { AssignmentsModule } from './modules/assignments/assignments.module';
import { QuizzesModule } from './modules/quizzes/quizzes.module';
import { SubscriptionsModule } from './modules/subscriptions/subscriptions.module';
import { AmbassadorsModule } from './modules/ambassadors/ambassadors.module';
import { CouponsModule } from './modules/coupons/coupons.module';
import { PaymentsModule } from './modules/payments/payments.module';
import { AccessGrantsModule } from './modules/access-grants/access-grants.module';
import { CertificatesModule } from './modules/certificates/certificates.module';
import { BlogModule } from './modules/blog/blog.module';
import { BadgesModule } from './modules/badges/badges.module';
import { StudentVerificationModule } from './modules/student-verification/student-verification.module';
import { WalletModule } from './modules/wallet/wallet.module';
import { StudentWalletModule } from './modules/student-wallet/student-wallet.module';
import { StorageModule } from './modules/storage/storage.module';
import { LessonVideosModule } from './modules/lesson-videos/lesson-videos.module';
import { SearchModule } from './modules/search/search.module';
import { ReportsModule } from './modules/reports/reports.module';
import { SupportModule } from './modules/support/support.module';
import { AiSupportModule } from './modules/ai-support/ai-support.module';
import { KnowledgeModule } from './modules/knowledge/knowledge.module';
import { SuggestionsModule } from './modules/suggestions/suggestions.module';
import { AnnouncementsModule } from './modules/announcements/announcements.module';
import { MentorMessagesModule } from './modules/mentor-messages/mentor-messages.module';
import { MaintenanceModule } from './modules/maintenance/maintenance.module';
import { SessionsModule } from './modules/sessions/sessions.module';
import { LiveClassroomModule } from './modules/live-classroom/live-classroom.module';
import { CommunityModule } from './modules/community/community.module';
import { ChatModule } from './modules/chat/chat.module';
import { SeoModule } from './modules/seo/seo.module';
import { DiscordModule } from './modules/discord/discord.module';
import { GuidanceCoreModule } from './modules/guidance/core/guidance-core.module';
import { GuidanceKillSwitchGuard } from './modules/guidance/core/guidance-kill-switch.guard';
import { GuidanceAccessGuard } from './modules/guidance/core/guidance-access.guard';
import { GuidanceAccessGrantsModule } from './modules/guidance/access-grants/guidance-access-grants.module';
import { GuidanceSubscriptionActionsModule } from './modules/guidance/subscription-actions/subscription-actions.module';
import { GuidanceContentAssetsModule } from './modules/guidance/content-assets/guidance-content-assets.module';
import { GuidanceCatalogModule } from './modules/guidance/catalog/guidance-catalog.module';
import { GuidanceAssessmentModule } from './modules/guidance/assessment/guidance-assessment.module';
import { GuidanceIntroModule } from './modules/guidance/intro/guidance-intro.module';
import { GuidancePackagesModule } from './modules/guidance/packages/guidance-packages.module';
import { GuidanceMentoringModule } from './modules/guidance/mentoring/guidance-mentoring.module';
import { GuidanceSessionsModule } from './modules/guidance/sessions/guidance-sessions.module';
import { GuidanceJourneyModule } from './modules/guidance/journey/guidance-journey.module';
import { GuidanceProgressModule } from './modules/guidance/progress/guidance-progress.module';
import { GuidanceProjectModule } from './modules/guidance/project/guidance-project.module';
import { GuidanceCompletionModule } from './modules/guidance/completion/guidance-completion.module';
import { GuidanceExpiryModule } from './modules/guidance/expiry/guidance-expiry.module';
import { GuidanceDashboardModule } from './modules/guidance/dashboard/guidance-dashboard.module';
import { GuidanceInquiriesModule } from './modules/guidance/inquiries/guidance-inquiries.module';
import { GuidanceRiskModule } from './modules/guidance/risk/guidance-risk.module';
import { GuidanceMailModule } from './modules/guidance/mail/guidance-mail.module';
import { GuidanceEvidenceModule } from './modules/guidance/evidence/guidance-evidence.module';
import { NetworkLabsModule } from './modules/network-labs/network-labs.module';
import { GuidanceLabsModule } from './modules/guidance-labs/guidance-labs.module';

@Module({
  imports: [
    // أولاً: يربط تتبّع Nest بالـSDK. بلا DSN لا يفعل شيئاً (انظر instrument.ts).
    SentryModule.forRoot(),
    ConfigModule.forRoot({
      isGlobal: true,
      cache: true,
      validate: validateEnv,
    }),
    ThrottlerModule.forRoot([{ name: 'default', ttl: 60_000, limit: 120 }]),
    // Jobs run unless SCHEDULER_ENABLED=false (a second instance must not compete).
    ...schedulerImports(),
    // البنية التحتية
    PrismaModule,
    MaintenanceModule,
    QueuesModule.forRoot(),
    RealtimeModule,
    NotificationsModule,
    MailModule,
    MailWorkspaceModule,
    LifecycleModule,
    SettingsModule,
    ModerationModule,
    InvoicesModule,
    SeoModule,
    // الوحدات الوظيفية
    AuthModule,
    UsersModule,
    CoursesModule,
    PartnersModule,
    CategoriesModule,
    MentorApplicationsModule,
    ContentModule,
    EnrollmentsModule,
    AssignmentsModule,
    QuizzesModule,
    SubscriptionsModule,
    AmbassadorsModule,
    CouponsModule,
    PaymentsModule,
    AccessGrantsModule,
    CertificatesModule,
    // عالمية وتُصدِّر المُرسِل وحده — تبثّ إليها خمس وحدات أحداثاً، واستيرادها
    // في كلٍّ منها كان سينتج دورات استيراد.
    BadgesModule,
    StudentVerificationModule,
    BlogModule,
    WalletModule,
    StudentWalletModule,
    StorageModule,
    LessonVideosModule,
    SearchModule,
    ReportsModule,
    SupportModule,
    AiSupportModule,
    KnowledgeModule,
    SuggestionsModule,
    AnnouncementsModule,
    MentorMessagesModule,
    SessionsModule,
    LiveClassroomModule,
    CommunityModule,
    ChatModule,
    // عالمية: تُبلغها التسجيلات والمنح بتغيّر الصلاحية (انظر discord.module.ts)
    DiscordModule,
    // «إرشاد إترا» — منتج مستقل عن المعسكرات، خلف مفتاح إيقاف عام
    GuidanceCoreModule,
    GuidanceAccessGrantsModule,
    GuidanceSubscriptionActionsModule,
    GuidanceContentAssetsModule,
    GuidanceCatalogModule,
    GuidanceAssessmentModule,
    GuidanceIntroModule,
    GuidancePackagesModule,
    GuidanceMentoringModule,
    GuidanceSessionsModule,
    GuidanceJourneyModule,
    GuidanceProgressModule,
    GuidanceProjectModule,
    GuidanceCompletionModule,
    GuidanceExpiryModule,
    GuidanceDashboardModule,
    GuidanceInquiriesModule,
    GuidanceRiskModule,
    GuidanceMailModule,
    GuidanceEvidenceModule,
    NetworkLabsModule,
    GuidanceLabsModule,
  ],
  controllers: [AppController],
  providers: [
    StartupReportService,
    { provide: APP_PIPE, useClass: ZodValidationPipe },
    // Keyed by verified user / meeting guest before the address: behind CranL every
    // visitor shares one req.ip (see etra-throttler.guard.ts).
    { provide: APP_GUARD, useClass: EtraThrottlerGuard },
    // قبل المصادقة: مسار إرشاد مطفأ يردّ 404 للجميع بلا كشف وجوده بـ401/403
    { provide: APP_GUARD, useExisting: GuidanceKillSwitchGuard },
    { provide: APP_GUARD, useClass: JwtAuthGuard },
    { provide: APP_GUARD, useExisting: GuidanceAccessGuard },
    { provide: APP_GUARD, useClass: RolesGuard },
  ],
})
export class AppModule {}
