export type DashboardRole =
  "STUDENT" | "MENTOR" | "AMBASSADOR" | "ADMIN" | "FINANCE";

export type DashboardContract = {
  route: string;
  role: DashboardRole;
  source: string;
  reads: string[];
  writes: string[];
};

export const DASHBOARD_CONTRACTS: DashboardContract[] = [
  { route: "/admin/guidance/mentors", role: "ADMIN", source: "apps/web/prototype/pages/guidance/guidanceMentoring.tsx", reads: ["/guidance/admin/mentors", "/guidance/admin/mentor-candidates", "/guidance/admin/tracks"], writes: ["/guidance/admin/mentors", "/guidance/admin/mentors/:id"] },
  { route: "/admin/guidance/matching", role: "ADMIN", source: "apps/web/prototype/pages/guidance/guidanceMentoring.tsx", reads: ["/guidance/admin/matching", "/guidance/admin/enrollments/:id/matches"], writes: ["/guidance/admin/enrollments/:id/assign"] },
  { route: "/mentor/guidance/sessions", role: "MENTOR", source: "apps/web/prototype/pages/guidance/guidanceSessions.tsx", reads: ["/guidance/mentor/slots", "/guidance/mentor/sessions/:id"], writes: ["/guidance/mentor/slots", "/guidance/mentor/slots/:id/cancel", "/guidance/mentor/sessions/:id/outcome"] },
  { route: "/admin/guidance/sessions", role: "ADMIN", source: "apps/web/prototype/pages/guidance/guidanceSessions.tsx", reads: ["/guidance/admin/sessions"], writes: ["/guidance/admin/sessions/:id/mentor-no-show"] },
  { route: "/student/guidance/:enrollmentId", role: "STUDENT", source: "apps/web/prototype/pages/guidance/guidanceSessions.tsx", reads: ["/guidance/enrollments/:id/sessions"], writes: ["/guidance/enrollments/:id/sessions", "/guidance/sessions/:id/cancel", "/guidance/sessions/:id/reschedule"] },
  { route: "/student/guidance/:enrollmentId/plan", role: "STUDENT", source: "apps/web/prototype/pages/guidance/guidanceJourney.tsx", reads: ["/guidance/enrollments/:id/journey"], writes: ["/guidance/enrollments/:id/baseline", "/guidance/plans/:id/approve", "/guidance/plans/:id/request-changes"] },
  { route: "/mentor/guidance/students/:enrollmentId", role: "MENTOR", source: "apps/web/prototype/pages/guidance/guidanceJourney.tsx", reads: ["/guidance/mentor/enrollments/:id/journey"], writes: ["/guidance/mentor/submissions/:id/baseline-review", "/guidance/mentor/enrollments/:id/plans", "/guidance/mentor/plans/:id", "/guidance/mentor/plans/:id/propose"] },
  { route: "/student/guidance/:enrollmentId/milestones", role: "STUDENT", source: "apps/web/prototype/pages/guidance/guidanceProgress.tsx", reads: ["/guidance/enrollments/:id/progress"], writes: [] },
  { route: "/student/guidance/:enrollmentId/milestones/:milestoneId", role: "STUDENT", source: "apps/web/prototype/pages/guidance/guidanceProgress.tsx", reads: ["/guidance/enrollments/:id/milestones/:id"], writes: ["/guidance/enrollments/:id/milestones/:id/start", "/guidance/enrollments/:id/milestones/:id/submissions", "/guidance/reviews/:id/appeal"] },
  { route: "/mentor/guidance/reviews", role: "MENTOR", source: "apps/web/prototype/pages/guidance/guidanceProgress.tsx", reads: ["/guidance/mentor/reviews"], writes: [] },
  { route: "/mentor/guidance/reviews/:submissionId", role: "MENTOR", source: "apps/web/prototype/pages/guidance/guidanceProgress.tsx", reads: ["/guidance/mentor/submissions/:id"], writes: ["/guidance/mentor/submissions/:id/start-review", "/guidance/mentor/submissions/:id/review"] },
  { route: "/admin/guidance/appeals", role: "ADMIN", source: "apps/web/prototype/pages/guidance/guidanceProgress.tsx", reads: ["/guidance/admin/appeals"], writes: ["/guidance/admin/appeals/:id/resolve"] },
  { route: "/student/guidance/:enrollmentId/project", role: "STUDENT", source: "apps/web/prototype/pages/guidance/guidanceProject.tsx", reads: ["/guidance/enrollments/:id/project"], writes: ["/guidance/enrollments/:id/project/design", "/guidance/enrollments/:id/project/submissions", "/guidance/reviews/:id/appeal"] },
  { route: "/mentor/guidance/students/:enrollmentId/project", role: "MENTOR", source: "apps/web/prototype/pages/guidance/guidanceProject.tsx", reads: ["/guidance/mentor/enrollments/:id/project"], writes: ["/guidance/mentor/enrollments/:id/project", "/guidance/mentor/project-submissions/:id/review", "/guidance/mentor/projects/:id/defense"] },
  { route: "/admin/guidance/enrollments/:enrollmentId/project", role: "ADMIN", source: "apps/web/prototype/pages/guidance/guidanceProject.tsx", reads: ["/guidance/mentor/enrollments/:id/project"], writes: ["/guidance/admin/projects/:id/grant-cycle"] },
  { route: "/student/guidance/:enrollmentId/report", role: "STUDENT", source: "apps/web/prototype/pages/guidance/guidanceCompletion.tsx", reads: ["/guidance/enrollments/:id/report"], writes: [] },
  { route: "/mentor/guidance/students/:enrollmentId/completion", role: "MENTOR", source: "apps/web/prototype/pages/guidance/guidanceCompletion.tsx", reads: ["/guidance/mentor/enrollments/:id/report"], writes: ["/guidance/mentor/enrollments/:id/final-assessment"] },
  { route: "/admin/guidance/enrollments/:enrollmentId/report", role: "ADMIN", source: "apps/web/prototype/pages/guidance/guidanceCompletion.tsx", reads: ["/guidance/mentor/enrollments/:id/report"], writes: [] },
  { route: "/admin/guidance/certificates", role: "ADMIN", source: "apps/web/prototype/pages/guidance/guidanceCompletion.tsx", reads: ["/guidance/admin/certificates"], writes: ["/guidance/admin/certificates/:id/revoke"] },
  { route: "/student/guidance/:enrollmentId/inquiries", role: "STUDENT", source: "apps/web/prototype/pages/guidance/guidanceInquiries.tsx", reads: ["/guidance/enrollments/:id/inquiries"], writes: ["/guidance/enrollments/:id/inquiries"] },
  { route: "/student/guidance/:enrollmentId/inquiries/:inquiryId", role: "STUDENT", source: "apps/web/prototype/pages/guidance/guidanceInquiries.tsx", reads: ["/guidance/inquiries/:id"], writes: ["/guidance/inquiries/:id/messages", "/guidance/inquiries/:id/close"] },
  { route: "/mentor/guidance/inquiries", role: "MENTOR", source: "apps/web/prototype/pages/guidance/guidanceInquiries.tsx", reads: ["/guidance/mentor/inquiries"], writes: [] },
  { route: "/mentor/guidance/inquiries/:inquiryId", role: "MENTOR", source: "apps/web/prototype/pages/guidance/guidanceInquiries.tsx", reads: ["/guidance/mentor/inquiries/:id"], writes: ["/guidance/mentor/inquiries/:id/reply", "/guidance/mentor/inquiries/:id/request-info"] },
  { route: "/admin/guidance/inquiries", role: "ADMIN", source: "apps/web/prototype/pages/guidance/guidanceInquiries.tsx", reads: ["/guidance/admin/inquiries"], writes: [] },
  { route: "/admin/guidance/inquiries/:inquiryId", role: "ADMIN", source: "apps/web/prototype/pages/guidance/guidanceInquiries.tsx", reads: ["/guidance/mentor/inquiries/:id"], writes: [] },
  { route: "/mentor/guidance/risk", role: "MENTOR", source: "apps/web/prototype/pages/guidance/guidanceRisk.tsx", reads: ["/guidance/mentor/risk-flags"], writes: ["/guidance/mentor/risk-flags/:id/resolve", "/guidance/mentor/risk-flags/:id/follow-up"] },
  { route: "/admin/guidance/risk", role: "ADMIN", source: "apps/web/prototype/pages/guidance/guidanceRisk.tsx", reads: ["/guidance/admin/risk-flags"], writes: ["/guidance/admin/risk-flags/scan", "/guidance/mentor/risk-flags/:id/resolve", "/guidance/mentor/risk-flags/:id/follow-up"] },
  { route: "/admin/guidance/overview", role: "ADMIN", source: "apps/web/prototype/pages/guidance/guidanceRisk.tsx", reads: ["/guidance/admin/overview"], writes: [] },
  { route: "/mentor/guidance", role: "MENTOR", source: "apps/web/prototype/pages/guidance/guidanceDashboard.tsx", reads: ["/guidance/mentor/dashboard"], writes: [] },
  { route: "/mentor/guidance/students", role: "MENTOR", source: "apps/web/prototype/pages/guidance/guidanceMentoring.tsx", reads: ["/guidance/mentor/students"], writes: [] },
  {
    route: "/student/network-labs",
    role: "STUDENT",
    source: "apps/web/prototype/pages/networkLabs.tsx",
    reads: ["/network-labs/catalog", "/network-labs/attempts"],
    writes: [
      "/network-labs/attempts",
      "/network-labs/attempts/:id/commands",
      "/network-labs/attempts/:id/submit",
    ],
  },
  {
    route: "/student/guidance/labs",
    role: "STUDENT",
    source: "apps/web/prototype/pages/labs/StudentLabs.tsx",
    reads: ["/guidance-labs/catalog", "/guidance-labs/attempts"],
    writes: [
      "/guidance-labs/attempts",
      "/guidance-labs/attempts/:id",
      "/guidance-labs/attempts/:id/submit",
      "/guidance-labs/attempts/:id/archive",
      "/guidance-labs/attempts/:id/revise",
    ],
  },
  {
    route: "/student/guidance/playground",
    role: "STUDENT",
    source: "apps/web/prototype/pages/labs/IntegratedPlayground.tsx",
    reads: [],
    writes: [],
  },
  ...(["mentor", "admin"] as const).flatMap((role) => [
    {
      route: `/${role}/guidance/network-labs`,
      role: role.toUpperCase() as DashboardRole,
      source: "apps/web/prototype/pages/networkLabStudio.tsx",
      reads: [
        "/network-labs/studio/access",
        "/network-labs/studio/templates",
        "/network-labs/studio/tracks/:id/labs",
      ],
      writes: [
        "/network-labs/studio/tracks/:id/labs",
        "/network-labs/studio/labs/:id",
        "/network-labs/studio/labs/:id/publish",
      ],
    },
    {
      route: `/${role}/guidance/labs`,
      role: role.toUpperCase() as DashboardRole,
      source: "apps/web/prototype/pages/labs/MentorLabs.tsx",
      reads: [
        "/guidance-labs/studio/access",
        "/guidance-labs/studio/templates",
        "/guidance-labs/studio/reviews",
      ],
      writes: [
        "/guidance-labs/studio/tracks/:id/labs",
        "/guidance-labs/studio/labs/:id",
        "/guidance-labs/studio/labs/:id/publish",
        "/guidance-labs/studio/reviews/:id",
      ],
    },
  ]),
  {
    route: "/student/wallet",
    role: "STUDENT",
    source: "apps/web/prototype/pages/studentWallet.tsx",
    reads: ["/student-wallet/capabilities", "/student-wallet/me", "/student-wallet/me/transactions"],
    writes: [],
  },
  {
    route: "/admin/wallet",
    role: "ADMIN",
    source: "apps/web/prototype/pages/adminWallet.tsx",
    reads: ["/student-wallet/capabilities", "/student-wallet/admin/wallets", "/student-wallet/admin/wallets/:userId", "/student-wallet/admin/wallets/:userId/transactions", "/student-wallet/admin/adjustments", "/student-wallet/admin/reports", "/student-wallet/admin/policies", "/users"],
    writes: ["/student-wallet/admin/adjustments", "/student-wallet/admin/adjustments/:id/approve", "/student-wallet/admin/policies/preview", "/student-wallet/admin/policies", "/student-wallet/admin/policies/:id/approve"],
  },
  {
    route: "/student",
    role: "STUDENT",
    source: "apps/web/prototype/pages/studentScreens.tsx",
    reads: [
      "/enrollments/my-courses",
      "/assignments/mine",
      "/notifications",
      "/certificates/mine",
    ],
    writes: [],
  },
  {
    route: "/student/courses",
    role: "STUDENT",
    source: "apps/web/prototype/pages/studentScreens.tsx",
    reads: ["/enrollments/my-courses"],
    writes: [],
  },
  /*
   * مساران كان الخادم يوفّرهما ولا تستهلكهما أي واجهة: فمن دفع ثمن معسكر
   * يراه بطاقةَ دورة عادية بحالة «غير مبدوءة» — بلا مواعيد ولا رابط دخول
   * ولا تسجيلات.
   */
  {
    route: "/student/bootcamps",
    role: "STUDENT",
    source: "apps/web/prototype/pages/studentBootcamps.tsx",
    reads: ["/courses/bootcamps/mine/list", "/courses/bootcamps/mine/removed"],
    writes: [],
  },
  {
    route: "/student/bootcamps/:courseId",
    role: "STUDENT",
    source: "apps/web/prototype/pages/studentBootcamps.tsx",
    reads: [
      "/courses/bootcamps/mine/list",
      "/courses/bootcamps/mine/removed",
      "/courses/bootcamps/:courseId/enrolled",
      "/courses/:courseId/structure",
      "/enrollments/:courseId/progress",
      "/assignments",
      "/assignments/mine",
    ],
    writes: ["/assignments/:id/submit", "/sessions/:id/attendance"],
  },
  {
    route: "/student/courses/:courseId",
    role: "STUDENT",
    source: "apps/web/prototype/pages/learnScreens.tsx",
    reads: ["/courses/:courseId/structure", "/enrollments/:courseId/progress"],
    writes: ["/enrollments"],
  },
  {
    route: "/student/courses/:courseId/lessons/:lessonId",
    role: "STUDENT",
    source: "apps/web/prototype/pages/learnScreens.tsx",
    reads: [
      "/courses/:courseId/structure",
      "/enrollments/:courseId/progress",
      "/storage/video/:id/playback",
    ],
    writes: ["/enrollments/progress"],
  },
  {
    route: "/student/quiz/:quizId",
    role: "STUDENT",
    source: "apps/web/prototype/pages/learnScreens.tsx",
    reads: ["/quizzes/:quizId"],
    writes: ["/quizzes/:quizId/attempts"],
  },
  {
    route: "/student/live-sessions",
    role: "STUDENT",
    source: "apps/web/prototype/pages/collaborationScreens.tsx",
    reads: ["/sessions/attending", "/sessions/group-open"],
    writes: ["/sessions/:id/join"],
  },
  {
    route: "/student/progress-map",
    role: "STUDENT",
    source: "apps/web/prototype/pages/studentScreens.tsx",
    reads: ["/enrollments/my-courses"],
    writes: [],
  },
  {
    route: "/student/assignments",
    role: "STUDENT",
    source: "apps/web/prototype/pages/studentScreens.tsx",
    reads: ["/assignments/mine"],
    writes: [],
  },
  {
    route: "/student/assignments/:id",
    role: "STUDENT",
    source: "apps/web/prototype/pages/studentScreens.tsx",
    reads: ["/assignments/mine"],
    writes: ["/assignments/:id/submit"],
  },
  {
    route: "/student/sessions-calendar",
    role: "STUDENT",
    source: "apps/web/prototype/pages/collaborationScreens.tsx",
    reads: ["/sessions/mine", "/sessions/slots"],
    writes: ["/sessions/book"],
  },
  {
    route: "/student/sessions/:id",
    role: "STUDENT",
    source: "apps/web/prototype/pages/collaborationScreens.tsx",
    reads: ["/sessions/:id"],
    writes: ["/sessions/:id/leave"],
  },
  {
    route: "/student/certificates",
    role: "STUDENT",
    source: "apps/web/prototype/pages/studentScreens.tsx",
    reads: ["/certificates/mine"],
    writes: [],
  },
  /*
   * الشروط تنصّ أن الفاتورة «تجدها في حسابك»، و`/invoices/mine` كان بلا
   * مستهلك — فالمنصة تَعِد في وثيقة نظامية بما لا سبيل إليه.
   */
  {
    route: "/student/invoices",
    role: "STUDENT",
    source: "apps/web/prototype/pages/studentInvoices.tsx",
    reads: ["/invoices/mine"],
    writes: [],
  },
  {
    route: "/student/guidance",
    role: "STUDENT",
    source: "apps/web/prototype/pages/guidance/studentGuidance.tsx",
    reads: ["/guidance/enrollments/mine", "/guidance/enrollments/:id/dashboard"],
    writes: ["/guidance/waitlist/:id/cancel"],
  },
  {
    route: "/student/achievements",
    role: "STUDENT",
    source: "apps/web/prototype/pages/studentScreens.tsx",
    reads: [
      "/enrollments/my-courses",
      "/assignments/mine",
      "/badges/mine",
      "/badges",
    ],
    writes: [],
  },
  {
    route: "/student/portfolio",
    role: "STUDENT",
    source: "apps/web/prototype/pages/StudentPortfolio.tsx",
    reads: [
      "/enrollments/my-courses",
      "/assignments/mine",
      "/assignments?courseId=:courseId",
      "/certificates/mine",
    ],
    writes: [],
  },
  {
    route: "/student/verification",
    role: "STUDENT",
    source: "apps/web/prototype/pages/studentVerification.tsx",
    reads: ["/student-verification/me", "/student-verification/universities"],
    writes: [
      "/student-verification/request-otp",
      "/student-verification/verify-otp",
      "/student-verification/proof",
    ],
  },
  {
    route: "/student/community",
    role: "STUDENT",
    source: "apps/web/prototype/pages/collaborationScreens.tsx",
    reads: ["/community/categories", "/community/threads"],
    writes: ["/community/threads"],
  },
  {
    route: "/student/community/:id",
    role: "STUDENT",
    source: "apps/web/prototype/pages/collaborationScreens.tsx",
    reads: ["/community/threads/:id"],
    writes: ["/community/threads/:id/replies", "/community/replies/:id/accept"],
  },
  {
    route: "/student/chat",
    role: "STUDENT",
    source: "apps/web/prototype/pages/collaborationScreens.tsx",
    reads: ["/chat/conversations", "/chat/contacts"],
    writes: ["/chat/conversations", "/chat/conversations/:id/messages"],
  },
  {
    route: "/student/chat/:conversationId",
    role: "STUDENT",
    source: "apps/web/prototype/pages/collaborationScreens.tsx",
    reads: [
      "/chat/conversations",
      "/chat/conversations/:id/messages",
      "/chat/contacts",
    ],
    writes: [
      "/chat/conversations",
      "/chat/conversations/:id/messages",
      "/chat/conversations/:id/read",
    ],
  },
  {
    route: "/student/notifications",
    role: "STUDENT",
    source: "apps/web/prototype/pages/studentScreens.tsx",
    reads: ["/notifications"],
    writes: ["/notifications/:id/read", "/notifications/read-all"],
  },
  {
    route: "/student/profile",
    role: "STUDENT",
    source: "apps/web/prototype/pages/studentScreens.tsx",
    reads: ["/users/me"],
    writes: ["/users/me"],
  },
  {
    route: "/student/support",
    role: "STUDENT",
    source: "apps/web/prototype/pages/studentScreens.tsx",
    reads: ["/support/tickets/mine"],
    writes: ["/support/tickets"],
  },
  /* رسائل البريد الاختيارية؛ رسائل الخدمة والأمان خارجها عمداً. */
  {
    route: "/student/email-preferences",
    role: "STUDENT",
    source: "apps/web/prototype/pages/lifecycleScreens.tsx",
    reads: ["/lifecycle/preferences"],
    writes: ["/lifecycle/preferences"],
  },
  {
    route: "/mentor",
    role: "MENTOR",
    source: "apps/web/prototype/pages/mentorScreens.tsx",
    reads: [
      "/users/mentor/dashboard",
      "/assignments/submissions/pending",
      "/sessions/mine",
    ],
    writes: [],
  },
  {
    route: "/mentor/students",
    role: "MENTOR",
    source: "apps/web/prototype/pages/mentorScreens.tsx",
    reads: ["/users/mentor/students"],
    writes: ["/chat/conversations"],
  },
  {
    route: "/mentor/students/:id",
    role: "MENTOR",
    source: "apps/web/prototype/pages/mentorScreens.tsx",
    reads: ["/users/mentor/students/:id"],
    writes: ["/chat/conversations"],
  },
  {
    route: "/mentor/chat",
    role: "MENTOR",
    source: "apps/web/prototype/pages/collaborationScreens.tsx",
    reads: ["/chat/conversations"],
    writes: [
      "/chat/conversations/:id/messages",
      "/chat/conversations/:id/read",
    ],
  },
  {
    route: "/mentor/chat/:conversationId",
    role: "MENTOR",
    source: "apps/web/prototype/pages/collaborationScreens.tsx",
    reads: ["/chat/conversations", "/chat/conversations/:id/messages"],
    writes: [
      "/chat/conversations/:id/messages",
      "/chat/conversations/:id/read",
    ],
  },
  {
    route: "/mentor/content",
    role: "MENTOR",
    source: "apps/web/prototype/pages/mentorAuthoring.tsx",
    reads: [
      "/courses/admin",
      "/courses/:courseId/structure",
      // رفع المقاطع عبر المنصة — بديل يوتيوب حين يتعذّر، بموافقة الأدمن.
      "/lesson-videos/mine",
      "/lesson-videos/availability",
    ],
    writes: [
      "/courses",
      "/courses/:id",
      "/content/modules",
      "/content/lessons",
      "/content/resources",
      "/lesson-videos/upload",
      "/lesson-videos/:id/complete",
      "/lesson-videos/:id",
    ],
  },
  /*
   * معاينة المحتوى كطالب — للمرشد والأدمن.
   *
   * تقرأ ما تقرأه شاشة الطالب **ناقصاً مسار التقدّم**: `/enrollments/*` كلّه
   * `@Roles(STUDENT)`، والمعاينة لا تقدّم لها ولا يصحّ أن تكتب صفوفه. ولا
   * `writes` لها إطلاقاً — وهذا هو العقد لا تفصيلاً عابراً.
   */
  {
    route: "/mentor/preview/courses/:courseId",
    role: "MENTOR",
    source: "apps/web/prototype/pages/learnScreens.tsx",
    reads: ["/courses/:courseId/structure"],
    writes: [],
  },
  {
    route: "/mentor/preview/courses/:courseId/lessons/:lessonId",
    role: "MENTOR",
    source: "apps/web/prototype/pages/learnScreens.tsx",
    reads: ["/courses/:courseId/structure", "/storage/video/:id/playback"],
    writes: [],
  },
  {
    route: "/mentor/quizzes",
    role: "MENTOR",
    source: "apps/web/prototype/pages/mentorAuthoring.tsx",
    reads: [
      "/courses/admin",
      "/quizzes/course/:courseId",
      "/quizzes/:id/manage",
    ],
    writes: [
      "/quizzes",
      "/quizzes/:id/questions",
      "/quizzes/questions/:questionId",
    ],
  },
  {
    route: "/mentor/bootcamps",
    role: "MENTOR",
    source: "apps/web/prototype/pages/mentorBootcampSchedule.tsx",
    reads: ["/courses/bootcamps/mentor/list", "/sessions/course/:courseId"],
    writes: ["/sessions/course/:courseId/batch", "/sessions/:id"],
  },
  {
    route: "/mentor/sessions",
    role: "MENTOR",
    source: "apps/web/prototype/pages/mentorSessions.tsx",
    reads: [
      "/sessions/mine",
      "/sessions/schedule",
      "/courses/bootcamps/mentor/list",
    ],
    writes: ["/sessions", "/sessions/schedule", "/sessions/:id"],
  },
  /*
   * المحفظة كانت نموذجاً ميّتاً: لا كاتب واحد لها في المنصة. صار الخادم
   * يقيّد حصّة المرشد عند التسوية ويعكسها عند الاسترداد، فصار للشاشة ما تعرضه.
   */
  {
    route: "/mentor/wallet",
    role: "MENTOR",
    source: "apps/web/prototype/pages/mentorWallet.tsx",
    reads: ["/wallet", "/wallet/transactions"],
    writes: [],
  },
  {
    route: "/mentor/session-notes",
    role: "MENTOR",
    source: "apps/web/prototype/pages/mentorSessions.tsx",
    reads: ["/sessions/mine", "/sessions/:id"],
    writes: [
      "/sessions/:id/complete",
      "/sessions/:id/recording",
      "/sessions/:id/action-items",
      "/sessions/action-items/:id",
    ],
  },
  {
    route: "/mentor/assignments",
    role: "MENTOR",
    source: "apps/web/prototype/pages/mentorScreens.tsx",
    reads: [
      "/courses/bootcamps/mentor/list",
      "/assignments",
      "/assignments/submissions/pending",
    ],
    writes: [
      "/assignments",
      "/assignments/:id",
      "/assignments/submissions/:id/review",
    ],
  },
  {
    route: "/mentor/certificates",
    role: "MENTOR",
    source: "apps/web/prototype/pages/mentorScreens.tsx",
    reads: [
      "/courses/bootcamps/mentor/list",
      "/courses/bootcamps/:id/participants",
    ],
    writes: ["/certificates/admin/issue"],
  },
  {
    route: "/mentor/earnings",
    role: "MENTOR",
    source: "apps/web/prototype/pages/mentorScreens.tsx",
    reads: ["/reports/mentor/earnings"],
    writes: [],
  },
  {
    route: "/mentor/profile",
    role: "MENTOR",
    source: "apps/web/prototype/pages/mentorScreens.tsx",
    reads: ["/users/me"],
    writes: ["/users/me"],
  },
  /*
   * برنامج السفراء: شاشة واحدة (`AmbassadorCenter`) لكل الأدوار. السفير بدوره
   * يرى كل قسم في مسار، والطالب والمرشد المقبولان يريانها بتبويبات.
   */
  {
    route: "/ambassador",
    role: "AMBASSADOR",
    source: "apps/web/prototype/pages/ambassadorCenter.tsx",
    reads: ["/ambassadors/me", "/ambassadors/dashboard"],
    writes: ["/ambassadors/payouts"],
  },
  {
    route: "/ambassador/links",
    role: "AMBASSADOR",
    source: "apps/web/prototype/pages/ambassadorCenter.tsx",
    reads: ["/ambassadors/me", "/ambassadors/dashboard", "/courses/bootcamps"],
    writes: [],
  },
  {
    route: "/ambassador/analytics",
    role: "AMBASSADOR",
    source: "apps/web/prototype/AppRoutes.tsx",
    reads: [],
    writes: [],
  },
  {
    route: "/ambassador/earnings",
    role: "AMBASSADOR",
    source: "apps/web/prototype/pages/ambassadorCenter.tsx",
    reads: [
      "/ambassadors/me",
      "/ambassadors/dashboard",
      "/ambassadors/sales",
      "/ambassadors/monthly-earnings",
      "/ambassadors/earnings",
    ],
    writes: ["/ambassadors/payouts"],
  },
  {
    route: "/ambassador/profile",
    role: "AMBASSADOR",
    source: "apps/web/prototype/pages/ambassadorCenter.tsx",
    reads: ["/ambassadors/me", "/ambassadors/dashboard"],
    writes: ["/ambassadors/bank-details"],
  },
  {
    route: "/student/ambassador",
    role: "STUDENT",
    source: "apps/web/prototype/pages/ambassadorCenter.tsx",
    reads: ["/ambassadors/me", "/ambassadors/dashboard"],
    writes: [
      "/ambassadors/applications",
      "/ambassadors/payouts",
      "/ambassadors/bank-details",
    ],
  },
  {
    route: "/mentor/ambassador",
    role: "MENTOR",
    source: "apps/web/prototype/pages/ambassadorCenter.tsx",
    reads: ["/ambassadors/me", "/ambassadors/dashboard"],
    writes: [
      "/ambassadors/applications",
      "/ambassadors/payouts",
      "/ambassadors/bank-details",
    ],
  },
  {
    route: "/admin",
    role: "ADMIN",
    source: "apps/web/prototype/pages/admin/AdminHome.tsx",
    reads: [
      "/payments/admin/summary",
      "/users/admin/summary",
      "/reports/admin/revenue",
      "/reports/admin/top-courses",
    ],
    writes: [],
  },
  {
    route: "/admin/finance/mentors",
    role: "ADMIN",
    source: "apps/web/prototype/pages/admin/MentorPayouts.tsx",
    reads: ["/reports/admin/mentors/payouts"],
    writes: [],
  },
  {
    route: "/admin/transactions",
    role: "ADMIN",
    source: "apps/web/prototype/pages/admin/AdminTransactions.tsx",
    reads: ["/payments/admin/page", "/payments/admin/:id"],
    writes: ["/payments/admin/:id/refund"],
  },
  {
    route: "/admin/payouts",
    role: "ADMIN",
    source: "apps/web/prototype/pages/admin/AdminPayouts.tsx",
    reads: ["/ambassadors/admin/payouts"],
    writes: ["/ambassadors/admin/payouts/:id/:action"],
  },
  {
    route: "/admin/reports",
    role: "ADMIN",
    source: "apps/web/prototype/pages/admin/AdminReports.tsx",
    reads: [
      "/reports/admin/overview",
      "/reports/admin/revenue",
      "/reports/admin/top-courses",
      "/reports/admin/coupons",
      "/reports/admin/learning",
    ],
    writes: [],
  },
  {
    route: "/admin/coupons",
    role: "ADMIN",
    source: "apps/web/prototype/pages/adminCoupons.tsx",
    reads: ["/coupons/admin"],
    writes: ["/coupons/admin", "/coupons/admin/:id"],
  },
  {
    route: "/admin/users",
    role: "ADMIN",
    source: "apps/web/prototype/pages/admin/AdminUsers.tsx",
    reads: ["/users"],
    writes: ["/users/:id/role", "/users/:id/status", "/users/:id"],
  },
  {
    route: "/admin/users/students/:id",
    role: "ADMIN",
    source: "apps/web/prototype/pages/admin/AdminUserDetail.tsx",
    reads: ["/users/:id", "/courses/bootcamps/admin/student/:studentId"],
    writes: ["/users/:id/status"],
  },
  {
    route: "/admin/users/mentors/:id",
    role: "ADMIN",
    source: "apps/web/prototype/pages/admin/AdminUserDetail.tsx",
    reads: ["/users/:id"],
    writes: ["/users/:id/status"],
  },
  {
    route: "/admin/users/ambassadors/:id",
    role: "ADMIN",
    source: "apps/web/prototype/pages/admin/AdminUserDetail.tsx",
    reads: ["/users/:id"],
    writes: ["/users/:id/status"],
  },
  {
    route: "/admin/chat",
    role: "ADMIN",
    source: "apps/web/prototype/pages/adminChat.tsx",
    reads: ["/chat/admin/conversations", "/chat/admin/conversations/:id"],
    writes: [],
  },
  {
    route: "/admin/community",
    role: "ADMIN",
    source: "apps/web/prototype/pages/adminCommunity.tsx",
    reads: ["/community/categories", "/community/threads"],
    writes: [
      "/community/categories",
      "/community/threads/:id/moderate",
      "/community/threads/:id",
    ],
  },
  {
    route: "/admin/word-filters",
    role: "ADMIN",
    source: "apps/web/prototype/pages/adminOperations.tsx",
    reads: ["/moderation/admin/banned-words"],
    writes: ["/moderation/admin/banned-words"],
  },
  {
    route: "/admin/email",
    role: "ADMIN",
    source: "apps/web/prototype/pages/admin/AnnouncementStudio.tsx",
    reads: [
      "/announcements/admin",
      "/announcements/admin/:id",
      "/courses/bootcamps",
    ],
    writes: [
      "/announcements/admin",
      "/announcements/admin/:id",
      "/announcements/admin/audience-preview",
      "/announcements/admin/:id/preview-link",
      "/announcements/admin/:id/test",
      "/announcements/admin/:id/schedule",
      "/announcements/admin/:id/publish",
      "/announcements/admin/:id/duplicate",
      "/announcements/admin/:id/end",
      "/storage/image/upload",
    ],
  },
  {
    route: "/admin/lifecycle",
    role: "ADMIN",
    source: "apps/web/prototype/pages/lifecycleScreens.tsx",
    reads: [
      "/lifecycle/admin/overview",
      "/lifecycle/admin/messages",
      "/lifecycle/admin/preview/:kind",
    ],
    writes: [
      "/lifecycle/admin/rules/:kind",
      "/lifecycle/admin/test",
      "/lifecycle/admin/messages/:id/retry",
    ],
  },
  {
    route: "/admin/announcements",
    role: "ADMIN",
    source: "apps/web/prototype/pages/admin/AnnouncementStudio.tsx",
    reads: [
      "/announcements/admin",
      "/announcements/admin/:id",
      "/courses/bootcamps",
    ],
    writes: [
      "/announcements/admin",
      "/announcements/admin/:id",
      "/announcements/admin/audience-preview",
      "/announcements/admin/:id/preview-link",
      "/announcements/admin/:id/test",
      "/announcements/admin/:id/schedule",
      "/announcements/admin/:id/publish",
      "/announcements/admin/:id/duplicate",
      "/announcements/admin/:id/end",
      "/storage/image/upload",
    ],
  },
  {
    route: "/admin/support",
    role: "ADMIN",
    source: "apps/web/prototype/pages/admin/SupportWorkspace.tsx",
    reads: ["/support/admin/tickets", "/support/admin/summary", "/support/admin/staff", "/support/tickets/:id", "/support/admin/tickets/:id/requester", "/support/admin/tickets/:id/requester/:section"],
    writes: ["/support/tickets/:id/messages", "/support/admin/tickets/:id"],
  },
  {
    route: "/admin/suggestions",
    role: "ADMIN",
    source: "apps/web/prototype/pages/adminSuggestions.tsx",
    reads: ["/suggestions/admin"],
    writes: ["/suggestions/admin/:id"],
  },
  {
    route: "/admin/settings",
    role: "ADMIN",
    source: "apps/web/prototype/pages/admin/AdminPlatformSettings.tsx",
    reads: ["/settings/admin"],
    writes: ["/settings/admin"],
  },
  {
    route: "/admin/tracks",
    role: "ADMIN",
    source: "apps/web/prototype/pages/admin/AdminTracks.tsx",
    reads: ["/courses/admin", "/categories"],
    writes: [
      "/courses",
      "/courses/:id",
      "/partners",
      "/storage/image/upload",
      "/storage/product-image/upload",
    ],
  },
  {
    route: "/admin/bootcamps",
    role: "ADMIN",
    source: "apps/web/prototype/pages/adminBootcamps.tsx",
    reads: ["/courses/bootcamps/admin/list", "/users"],
    writes: ["/courses", "/courses/:id", "/storage/product-image/upload"],
  },
  // الرابط القديم يحوّل إلى المعسكرات؛ لا توجد شاشة مستقلة لإدارة الشركاء.
  {
    route: "/admin/partners",
    role: "ADMIN",
    source: "apps/web/prototype/AppRoutes.tsx",
    reads: [],
    writes: [],
  },
  /* المعاينة نفسها للأدمن — يفحص بها المسودّة قبل أن ينشرها. */
  {
    route: "/admin/preview/courses/:courseId",
    role: "ADMIN",
    source: "apps/web/prototype/pages/learnScreens.tsx",
    reads: ["/courses/:courseId/structure"],
    writes: [],
  },
  {
    route: "/admin/preview/courses/:courseId/lessons/:lessonId",
    role: "ADMIN",
    source: "apps/web/prototype/pages/learnScreens.tsx",
    reads: ["/courses/:courseId/structure", "/storage/video/:id/playback"],
    writes: [],
  },
  {
    route: "/admin/categories",
    role: "ADMIN",
    source: "apps/web/prototype/pages/adminCategories.tsx",
    reads: ["/categories"],
    writes: ["/categories/admin", "/categories/admin/:id"],
  },
  /*
   * «إرشاد إترا» — كتالوج مستقل عن المعسكرات، خلف مفتاح إيقاف في الخادم
   * (المسارات ترد 404 للجميع والمفتاح مطفأ).
   */
  {
    route: "/admin/guidance",
    role: "ADMIN",
    source: "apps/web/prototype/pages/guidance/adminGuidanceCatalog.tsx",
    reads: ["/guidance/admin/tracks", "/guidance/admin/skills"],
    writes: [
      "/guidance/admin/tracks",
      "/guidance/admin/skills",
      "/guidance/admin/skills/:id",
      "/guidance/admin/skills/:id/archive",
    ],
  },
  {
    route: "/admin/guidance/tracks/:trackId",
    role: "ADMIN",
    source: "apps/web/prototype/pages/guidance/adminGuidanceCatalog.tsx",
    reads: ["/guidance/admin/tracks/:id"],
    writes: [
      "/guidance/admin/tracks/:id",
      "/guidance/admin/tracks/:id/versions",
      "/guidance/admin/tracks/:id/archive",
    ],
  },
  {
    route: "/admin/guidance/versions/:versionId",
    role: "ADMIN",
    source: "apps/web/prototype/pages/guidance/adminGuidanceVersionEditor.tsx",
    reads: ["/guidance/admin/versions/:id", "/guidance/admin/skills"],
    writes: [
      "/guidance/admin/versions/:id/content",
      "/guidance/admin/versions/:id/transition",
    ],
  },
  {
    route: "/admin/guidance/questions",
    role: "ADMIN",
    source: "apps/web/prototype/pages/guidance/adminGuidanceQuestions.tsx",
    reads: ["/guidance/admin/questions", "/guidance/admin/skills"],
    writes: [
      "/guidance/admin/questions",
      "/guidance/admin/questions/:id",
      "/guidance/admin/questions/:id/archive",
    ],
  },
  {
    route: "/admin/guidance/packages",
    role: "ADMIN",
    source: "apps/web/prototype/pages/guidance/adminGuidancePackages.tsx",
    reads: [
      "/guidance/admin/packages",
      "/guidance/admin/capacity",
      "/guidance/admin/enrollments",
    ],
    writes: [
      "/guidance/admin/packages",
      "/guidance/admin/packages/:id/versions",
      "/guidance/admin/packages/:id/archive",
      "/guidance/admin/package-versions/:id",
      "/guidance/admin/package-versions/:id/publish",
      "/guidance/admin/tracks/:id/capacity",
      "/guidance/admin/tracks/:id/waitlist/notify",
    ],
  },
  {
    route: "/admin/guidance/intro",
    role: "ADMIN",
    source: "apps/web/prototype/pages/guidance/guidanceIntroStaff.tsx",
    reads: [
      "/guidance/staff/intro/slots",
      "/guidance/staff/intro/bookings/:id",
    ],
    writes: [
      "/guidance/staff/intro/slots",
      "/guidance/staff/intro/slots/:id/cancel",
      "/guidance/staff/intro/bookings/:id/outcome",
    ],
  },
  {
    route: "/mentor/guidance/intro",
    role: "MENTOR",
    source: "apps/web/prototype/pages/guidance/guidanceIntroStaff.tsx",
    reads: [
      "/guidance/staff/intro/slots",
      "/guidance/staff/intro/bookings/:id",
    ],
    writes: [
      "/guidance/staff/intro/slots",
      "/guidance/staff/intro/slots/:id/cancel",
      "/guidance/staff/intro/bookings/:id/outcome",
    ],
  },
  {
    route: "/admin/badges",
    role: "ADMIN",
    source: "apps/web/prototype/pages/adminBadges.tsx",
    reads: ["/badges/admin", "/badges/admin/:id/rules"],
    writes: [
      "/badges/admin",
      "/badges/admin/:id",
      "/badges/admin/rules",
      "/badges/admin/rules/:id",
    ],
  },
  {
    route: "/admin/student-verification",
    role: "ADMIN",
    source: "apps/web/prototype/pages/adminStudentVerification.tsx",
    reads: [
      "/student-verification/admin/requests",
      "/student-verification/admin/universities",
    ],
    writes: [
      "/student-verification/admin/requests/:id",
      "/student-verification/admin/universities",
      "/student-verification/admin/universities/:id",
    ],
  },
  /*
   * طابور مقاطع الدروس المرفوعة عبر المنصة.
   *
   * المقطع لا يُكتب في الدرس إلا من `approve`، فهذه الشاشة هي **السطح الوحيد**
   * الذي يظهر منه مقطعٌ للطلاب. غيابها كان يعني رفعات تنتظر إلى الأبد.
   */
  {
    route: "/admin/lesson-videos",
    role: "ADMIN",
    source: "apps/web/prototype/pages/adminLessonVideos.tsx",
    reads: ["/lesson-videos/admin/pending", "/lesson-videos/admin/:id/preview"],
    writes: [
      "/lesson-videos/admin/:id/approve",
      "/lesson-videos/admin/:id/reject",
    ],
  },
  {
    route: "/admin/mentor-requests",
    role: "ADMIN",
    source: "apps/web/prototype/pages/adminMentorRequests.tsx",
    reads: ["/mentor-applications/admin"],
    writes: ["/mentor-applications/admin/:id"],
  },
  /*
   * المقاعد الممنوحة ولوحة المالية.
   *
   * المنح للأدمن وحده (`access:grant`)، والدفتر مقروء للمالية أيضاً
   * (`finance:read`): وصولٌ لا يفسّره قيدٌ في الدفاتر هو بالضبط ما يجب ألّا
   * يُخفى عن المحاسب.
   */
  {
    route: "/admin/access-grants",
    role: "ADMIN",
    source: "apps/web/prototype/pages/adminAccessGrants.tsx",
    reads: ["/access-grants/admin"],
    writes: ["/access-grants/admin", "/access-grants/admin/:id"],
  },
  {
    route: "/admin/manual-payment",
    role: "ADMIN",
    source: "apps/web/prototype/pages/financeManualPayment.tsx",
    reads: ["/payments/admin/manual/options"],
    writes: ["/payments/admin/manual"],
  },
  {
    route: "/finance/access-grants",
    role: "FINANCE",
    source: "apps/web/prototype/pages/adminAccessGrants.tsx",
    reads: ["/access-grants/admin"],
    writes: [],
  },
  {
    route: "/finance",
    role: "FINANCE",
    source: "apps/web/prototype/pages/financePortal.tsx",
    reads: [
      "/payments/admin/summary",
      "/payments/admin/page",
      "/payments/admin/:id/refund-context",
    ],
    writes: ["/payments/admin/:id/refund"],
  },
  {
    // «نظرة مالية» دُمجت في مستحقات المرشدين؛ المسار القديم تحويل فقط.
    route: "/admin/finance",
    role: "ADMIN",
    source: "apps/web/prototype/AppRoutes.tsx",
    reads: [],
    writes: [],
  },
  {
    route: "/admin/finance/mentors/:mentorId",
    role: "ADMIN",
    source: "apps/web/prototype/pages/admin/MentorPayoutDetail.tsx",
    reads: ["/reports/admin/mentors/:mentorId/sales", "/reports/admin/mentors/:mentorId/monthly"],
    writes: [],
  },
  {
    route: "/finance/mentors/:mentorId",
    role: "FINANCE",
    source: "apps/web/prototype/pages/admin/MentorPayoutDetail.tsx",
    reads: ["/reports/admin/mentors/:mentorId/sales", "/reports/admin/mentors/:mentorId/monthly"],
    writes: [],
  },
  {
    route: "/finance/mentors",
    role: "FINANCE",
    source: "apps/web/prototype/pages/admin/MentorPayouts.tsx",
    reads: ["/reports/admin/mentors/payouts"],
    writes: [],
  },
  {
    route: "/finance/manual-payment",
    role: "FINANCE",
    source: "apps/web/prototype/pages/financeManualPayment.tsx",
    reads: [],
    writes: ["/payments/admin/manual"],
  },
  {
    route: "/admin/certificates",
    role: "ADMIN",
    source: "apps/web/prototype/pages/adminCertificates.tsx",
    reads: ["/certificates/admin"],
    writes: [
      "/certificates/admin/:id/revoke",
      "/certificates/admin/:id/resend",
    ],
  },
  {
    route: "/admin/bootcamps/performance",
    role: "ADMIN",
    source: "apps/web/prototype/pages/adminBootcampPerformance.tsx",
    reads: ["/courses/bootcamps/admin/performance"],
    writes: [],
  },
  {
    route: "/admin/bootcamps/enrollments",
    role: "ADMIN",
    source: "apps/web/prototype/pages/adminBootcampEnrollments.tsx",
    reads: ["/courses/bootcamps/admin/enrollments"],
    writes: [],
  },
  {
    route: "/admin/bootcamps/:courseId",
    role: "ADMIN",
    source: "apps/web/prototype/pages/adminBootcampDetail.tsx",
    reads: [
      "/courses/bootcamps/:id/admin/overview",
      "/courses/bootcamps/:id/participants",
      "/courses/bootcamps/:id/admin/attendance-curve",
      "/courses/bootcamps/:id/admin/audit",
    ],
    writes: [
      "/courses/bootcamps/:id/admin/close",
      "/courses/bootcamps/:id/admin/reopen",
      "/courses/bootcamps/:id/admin/participants/:enrollmentId/revoke",
      "/courses/bootcamps/:id/admin/participants/:enrollmentId/restore",
      "/courses/bootcamps/:id/admin/announce",
      "/certificates/admin/issue",
    ],
  },
  {
    route: "/admin/bootcamps/:courseId/certificate-template",
    role: "ADMIN",
    source: "apps/web/prototype/pages/adminCertificateTemplate.tsx",
    reads: [
      "/certificates/admin/templates/:courseId",
      "/courses/bootcamps/:id/participants",
    ],
    writes: [
      "/certificates/admin/templates/:courseId",
      "/certificates/admin/templates/:courseId/preview",
      "/certificates/admin/issue",
    ],
  },
  {
    route: "/admin/ambassadors",
    role: "ADMIN",
    source: "apps/web/prototype/pages/adminAmbassadors.tsx",
    reads: [
      "/ambassadors/admin/applications",
      "/ambassadors/admin/overview",
      "/ambassadors/admin/sales",
      "/ambassadors/admin/payouts",
    ],
    writes: [
      "/ambassadors/admin/applications/:id",
      "/ambassadors/admin/profiles/:id/active",
      "/ambassadors/admin/payouts/:id/:action",
    ],
  },
  {
    route: "/admin/referrals",
    role: "ADMIN",
    source: "apps/web/prototype/pages/adminReferrals.tsx",
    reads: ["/ambassadors/admin/referrals"],
    writes: [
      "/ambassadors/admin/referrals/:id/approve",
      "/ambassadors/admin/referrals/:id/cancel",
    ],
  },
  {
    route: "/admin/comments",
    role: "ADMIN",
    source: "apps/web/prototype/pages/adminComments.tsx",
    reads: ["/blog/admin/comments"],
    writes: ["/blog/comments/:id/approve"],
  },
  {
    route: "/admin/blog",
    role: "ADMIN",
    source: "apps/web/prototype/pages/admin/AdminBlog.tsx",
    reads: ["/blog/admin/posts", "/blog/categories"],
    writes: [
      "/blog/posts/:id",
      "/blog/admin/posts/:id/featured",
      "/blog/admin/categories",
      "/blog/admin/categories/:id",
    ],
  },
  {
    route: "/admin/blog/new",
    role: "ADMIN",
    source: "apps/web/prototype/pages/admin/AdminBlog.tsx",
    reads: ["/blog/categories"],
    writes: ["/blog/posts"],
  },
  {
    route: "/admin/blog/:id",
    role: "ADMIN",
    source: "apps/web/prototype/pages/admin/AdminBlog.tsx",
    reads: ["/blog/admin/posts/:id", "/blog/categories"],
    writes: ["/blog/posts/:id", "/blog/admin/posts/:id/review"],
  },
  {
    route: "/mentor/blog",
    role: "MENTOR",
    source: "apps/web/prototype/pages/mentorBlog.tsx",
    reads: ["/blog/mine"],
    writes: ["/blog/mine/:id"],
  },
  {
    route: "/mentor/blog/new",
    role: "MENTOR",
    source: "apps/web/prototype/pages/mentorBlog.tsx",
    reads: ["/blog/categories"],
    writes: ["/blog/mine"],
  },
  {
    route: "/mentor/blog/:id",
    role: "MENTOR",
    source: "apps/web/prototype/pages/mentorBlog.tsx",
    reads: ["/blog/mine/:id", "/blog/categories"],
    writes: [
      "/blog/mine/:id",
      "/blog/mine/:id/submit",
      "/blog/mine/:id/withdraw",
      "/blog/mine/:id/revision",
    ],
  },
];
