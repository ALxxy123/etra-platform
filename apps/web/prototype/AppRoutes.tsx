import { lazy, Suspense, type ReactNode } from 'react'
import { Navigate, Route, Routes, useParams } from 'react-router-dom'
import { DashboardLayout } from './layouts/DashboardLayout'
import { PublicLayout } from './layouts/PublicLayout'
import { lazyNamed, RouteFallback } from './lib/lazyRoute'
import { RoomLayout } from './layouts/RoomLayout'
// في الحزمة الأولى عمداً: الإطاران، والرئيسية (أول ما يراه الزائر — تحميلها
// كسولاً يضيف رحلة شبكة قبل أول رسم لأهمّ صفحة)، وصفحات الخطأ الصغيرة.
import { LandingPage } from './pages/editorial/LandingPage'
import { Error500Page, MaintenancePage, NotFoundPage } from './pages/sharedScreens'
// حارس الإرشاد صغير وفي الحزمة الأولى: يقرّر قبل جلب أي حزمة من حزم الإرشاد.
import { GuidanceGate } from './pages/guidance/GuidanceGate'
import { useStudentWalletCapabilities } from './lib/studentWalletAvailability'
const LiveClassroomPage = lazyNamed(() => import('./pages/live-classroom/LiveClassroomPage'), 'LiveClassroomPage')
const LiveMeetingPage = lazyNamed(() => import('./pages/live-meeting/LiveMeetingPage'), 'LiveMeetingPage')
const MeetingJoinPage = lazyNamed(() => import('./pages/live-meeting/LiveMeetingPage'), 'MeetingJoinPage')
const AdminLiveCenter = lazyNamed(() => import('./pages/admin/live/AdminLiveCenter'), 'AdminLiveCenter')
const AdminLiveRoom = lazyNamed(() => import('./pages/admin/live/AdminLiveRoom'), 'AdminLiveRoom')
const AdminMeetings = lazyNamed(() => import('./pages/admin/live/AdminMeetings'), 'AdminMeetings')
const AdminMeetingDetail = lazyNamed(() => import('./pages/admin/live/AdminMeetingDetail'), 'AdminMeetingDetail')

/*
 * كل ما عداها يُجلب عند فتح مساره (`lazyNamed`): ملف الشاشات قطعةٌ مستقلّة،
 * فالزائر لا يحمّل لوحة الأدمن، والطالب لا يحمّل شاشات المالية. المُحمِّل
 * الواحد لكل ملف يُشارَك بين شاشاته فيُجلب الملف مرّة واحدة.
 */

// ── عامّة ──
const publicScreens = () => import('./pages/publicScreens')
const AboutPage = lazyNamed(publicScreens, 'AboutPage')
const AmbassadorJoinPage = lazyNamed(() => import('./pages/ambassadorJoin'), 'AmbassadorJoinPage')
const CartPage = lazyNamed(publicScreens, 'CartPage')
const CheckoutRecoveryPage = lazyNamed(() => import('./pages/checkoutRecovery'), 'CheckoutRecoveryPage')
const LoginPage = lazyNamed(publicScreens, 'LoginPage')
const MentorJoinPage = lazyNamed(publicScreens, 'MentorJoinPage')
const RegisterPage = lazyNamed(publicScreens, 'RegisterPage')
const ResetPasswordPage = lazyNamed(publicScreens, 'ResetPasswordPage')
const CollaboratePage = lazyNamed(() => import('./pages/collaborate'), 'CollaboratePage')
const legalScreens = () => import('./pages/legalScreens')
const PrivacyPage = lazyNamed(legalScreens, 'PrivacyPage')
const TermsPage = lazyNamed(legalScreens, 'TermsPage')
const RefundPolicyPage = lazyNamed(() => import('./pages/refundScreens'), 'RefundPolicyPage')
const StoreProductsPage = lazyNamed(() => import('./pages/storePublicPages'), 'StoreProductsPage')
const CertificateVerifyPage = lazyNamed(() => import('./pages/certificateVerify'), 'CertificateVerifyPage')
const SearchPage = lazyNamed(() => import('./pages/searchScreen'), 'SearchPage')
const blogScreens = () => import('./pages/blogScreens')
const BlogDetailPage = lazyNamed(blogScreens, 'BlogDetailPage')
const BlogListPage = lazyNamed(blogScreens, 'BlogListPage')
const bootcampScreens = () => import('./pages/bootcampScreens')
const BootcampDetailPage = lazyNamed(bootcampScreens, 'BootcampDetailPage')
const BootcampsPage = lazyNamed(bootcampScreens, 'BootcampsPage')
const partnerScreens = () => import('./pages/partnerScreens')
const PartnerPage = lazyNamed(partnerScreens, 'PartnerPage')
const PartnersPage = lazyNamed(partnerScreens, 'PartnersPage')
const lifecycleScreens = () => import('./pages/lifecycleScreens')
const PublicUnsubscribePage = lazyNamed(lifecycleScreens, 'PublicUnsubscribePage')
const StudentEmailPreferences = lazyNamed(lifecycleScreens, 'StudentEmailPreferences')
const AdminLifecyclePage = lazyNamed(lifecycleScreens, 'AdminLifecyclePage')

// ── السفير ──
const ambassadorScreens = () => import('./pages/ambassadorScreens')
const AmbassadorEarnings = lazyNamed(ambassadorScreens, 'AmbassadorEarnings')
const AmbassadorHome = lazyNamed(ambassadorScreens, 'AmbassadorHome')
const AmbassadorLinks = lazyNamed(ambassadorScreens, 'AmbassadorLinks')
const AmbassadorProfile = lazyNamed(ambassadorScreens, 'AmbassadorProfile')
const AmbassadorDiscount = lazyNamed(ambassadorScreens, 'AmbassadorDiscount')
const AmbassadorCommunityPage = lazyNamed(ambassadorScreens, 'AmbassadorCommunityPage')
const AmbassadorContactPage = lazyNamed(ambassadorScreens, 'AmbassadorContactPage')
const MemberAmbassador = lazyNamed(ambassadorScreens, 'MemberAmbassador')

// ── الأدمن ──
const AdminHome = lazyNamed(() => import('./pages/admin/AdminHome'), 'AdminHome')
const AdminWallet = lazyNamed(() => import('./pages/adminWallet'), 'AdminWallet')
const StudentWallet = lazyNamed(() => import('./pages/studentWallet'), 'StudentWallet')
const MentorPayouts = lazyNamed(() => import('./pages/admin/MentorPayouts'), 'MentorPayouts')
const MentorPayoutDetail = lazyNamed(() => import('./pages/admin/MentorPayoutDetail'), 'MentorPayoutDetail')
const AdminTransactions = lazyNamed(() => import('./pages/admin/AdminTransactions'), 'AdminTransactions')
const AdminPayouts = lazyNamed(() => import('./pages/admin/AdminPayouts'), 'AdminPayouts')
const AdminReports = lazyNamed(() => import('./pages/admin/AdminReports'), 'AdminReports')
const AdminUsers = lazyNamed(() => import('./pages/admin/AdminUsers'), 'AdminUsers')
const adminUserDetail = () => import('./pages/admin/AdminUserDetail')
const AdminStudentDetail = lazyNamed(adminUserDetail, 'AdminStudentDetail')
const AdminMentorDetail = lazyNamed(adminUserDetail, 'AdminMentorDetail')
const AdminAmbassadorDetail = lazyNamed(adminUserDetail, 'AdminAmbassadorDetail')
const AdminPlatformSettings = lazyNamed(() => import('./pages/admin/AdminPlatformSettings'), 'AdminPlatformSettings')
const AdminProfile = lazyNamed(() => import('./pages/admin/AdminProfile'), 'AdminProfile')
const AccountSecurityPage = lazyNamed(() => import('./pages/accountSecurity'), 'AccountSecurityPage')
const AdminTracks = lazyNamed(() => import('./pages/admin/AdminTracks'), 'AdminTracks')
const AdminBlog = lazyNamed(() => import('./pages/admin/AdminBlog'), 'AdminBlog')
const AdminBlogEditor = lazyNamed(() => import('./pages/admin/AdminBlog'), 'AdminBlogEditor')
const adminOperations = () => import('./pages/adminOperations')
const AdminAnnouncements = lazyNamed(adminOperations, 'AdminAnnouncements')
const MailWorkspace = lazyNamed(() => import('./pages/admin/mail/MailWorkspace'), 'MailWorkspace')
const AdminEmailBroadcast = lazyNamed(adminOperations, 'AdminEmailBroadcast')
const AdminSupportTickets = lazyNamed(adminOperations, 'AdminSupportTickets')
const AdminWordFilters = lazyNamed(adminOperations, 'AdminWordFilters')
const AdminBootcamps = lazyNamed(() => import('./pages/adminBootcamps'), 'AdminBootcamps')
const AdminBootcampDetail = lazyNamed(() => import('./pages/adminBootcampDetail'), 'AdminBootcampDetail')
const AdminBootcampVideos = lazyNamed(() => import('./pages/adminBootcampVideos'), 'AdminBootcampVideos')
const AdminBootcampFunnel = lazyNamed(() => import('./pages/AdminBootcampFunnel'), 'AdminBootcampFunnel')
const AdminBootcampEnrollments = lazyNamed(() => import('./pages/adminBootcampEnrollments'), 'AdminBootcampEnrollments')
const AdminBootcampPerformance = lazyNamed(() => import('./pages/adminBootcampPerformance'), 'AdminBootcampPerformance')
const AdminCategories = lazyNamed(() => import('./pages/adminCategories'), 'AdminCategories')
const AdminBadges = lazyNamed(() => import('./pages/adminBadges'), 'AdminBadges')
const AdminLessonVideos = lazyNamed(() => import('./pages/adminLessonVideos'), 'AdminLessonVideos')
const AdminStudentVerification = lazyNamed(() => import('./pages/adminStudentVerification'), 'AdminStudentVerification')
const AdminAccessGrantsPage = lazyNamed(() => import('./pages/adminAccessGrants'), 'AdminAccessGrantsPage')
const AdminMentorRequests = lazyNamed(() => import('./pages/adminMentorRequests'), 'AdminMentorRequests')
const AdminSuggestions = lazyNamed(() => import('./pages/adminSuggestions'), 'AdminSuggestions')
const AdminSendNotification = lazyNamed(() => import('./pages/adminSendNotification'), 'AdminSendNotification')
const AdminCoupons = lazyNamed(() => import('./pages/adminCoupons'), 'AdminCoupons')
const AdminChat = lazyNamed(() => import('./pages/adminChat'), 'AdminChat')
const AdminCommunity = lazyNamed(() => import('./pages/adminCommunity'), 'AdminCommunity')
const AdminCertificates = lazyNamed(() => import('./pages/adminCertificates'), 'AdminCertificates')
const AdminBootcampFeedback = lazyNamed(() => import('./pages/adminBootcampFeedback'), 'AdminBootcampFeedback')
const AdminSubmissions = lazyNamed(() => import('./pages/adminSubmissions'), 'AdminSubmissions')
const AdminCertificateTemplate = lazyNamed(() => import('./pages/adminCertificateTemplate'), 'AdminCertificateTemplate')
const AdminComments = lazyNamed(() => import('./pages/adminComments'), 'AdminComments')
const AdminReferrals = lazyNamed(() => import('./pages/adminReferrals'), 'AdminReferrals')
const AdminAmbassadorProgram = lazyNamed(() => import('./pages/adminAmbassadors'), 'AdminAmbassadorProgram')
// «إرشاد إترا» — منتج مستقل عن المعسكرات، خلف مفتاح إيقاف في الخادم
const adminGuidanceCatalog = () => import('./pages/guidance/adminGuidanceCatalog')
const AdminGuidanceCatalog = lazyNamed(adminGuidanceCatalog, 'AdminGuidanceCatalog')
const MentorGuidanceContent = lazyNamed(adminGuidanceCatalog, 'MentorGuidanceContent')
const AdminGuidanceAccessPage = lazyNamed(() => import('./pages/guidance/adminGuidanceAccess'), 'AdminGuidanceAccessPage')
const AdminGuidanceSubscriptionRequests = lazyNamed(() => import('./pages/guidance/guidanceSubscriptionActions'), 'AdminGuidanceSubscriptionRequests')
const AdminGuidanceTrack = lazyNamed(adminGuidanceCatalog, 'AdminGuidanceTrack')
const AdminGuidanceVersionEditor = lazyNamed(() => import('./pages/guidance/adminGuidanceVersionEditor'), 'AdminGuidanceVersionEditor')
const AdminGuidanceQuestions = lazyNamed(() => import('./pages/guidance/adminGuidanceQuestions'), 'AdminGuidanceQuestions')
const guidancePublic = () => import('./pages/guidance/guidancePublic')
const GuidanceLandingPage = lazyNamed(guidancePublic, 'GuidanceLandingPage')
const GuidanceStartPage = lazyNamed(guidancePublic, 'GuidanceStartPage')
const GuidanceAssessmentPage = lazyNamed(guidancePublic, 'GuidanceAssessmentPage')
const GuidanceResultPage = lazyNamed(guidancePublic, 'GuidanceResultPage')
const GuidanceIntroPage = lazyNamed(guidancePublic, 'GuidanceIntroPage')
const guidanceIntroStaff = () => import('./pages/guidance/guidanceIntroStaff')
const MentorGuidanceIntroPage = lazyNamed(guidanceIntroStaff, 'MentorGuidanceIntroPage')
const MentorNetworkLabStudio = lazyNamed(() => import('./pages/networkLabStudio'), 'MentorNetworkLabStudio')
const MentorCiscoLabs = lazyNamed(() => import('./pages/networkLiveLabs'), 'MentorNetworkLiveLabs')
const MentorGuidanceLabs = lazyNamed(() => import('./pages/labs/MentorLabs'), 'MentorGuidanceLabs')
const AdminGuidanceLabs = lazyNamed(() => import('./pages/labs/MentorLabs'), 'AdminGuidanceLabs')
const StudentGuidanceLabs = lazyNamed(() => import('./pages/labs/StudentLabs'), 'StudentGuidanceLabs')
const IntegratedPlayground = lazyNamed(() => import('./pages/labs/IntegratedPlayground'), 'IntegratedPlayground')
const AdminNetworkLabStudio = lazyNamed(() => import('./pages/networkLabStudio'), 'AdminNetworkLabStudio')
const AdminCiscoLabs = lazyNamed(() => import('./pages/networkLiveLabs'), 'AdminNetworkLiveLabs')
const AdminGuidanceIntroPage = lazyNamed(guidanceIntroStaff, 'AdminGuidanceIntroPage')
const guidancePlans = () => import('./pages/guidance/guidancePlans')
const GuidancePlansPage = lazyNamed(guidancePlans, 'GuidancePlansPage')
const GuidanceCheckoutResultPage = lazyNamed(guidancePlans, 'GuidanceCheckoutResultPage')
const StudentGuidancePage = lazyNamed(() => import('./pages/guidance/studentGuidance'), 'StudentGuidancePage')
const guidanceMentoring = () => import('./pages/guidance/guidanceMentoring')
const AdminGuidanceMentorsPage = lazyNamed(guidanceMentoring, 'AdminGuidanceMentorsPage')
const AdminGuidanceMatchingPage = lazyNamed(guidanceMentoring, 'AdminGuidanceMatchingPage')
const MentorGuidanceStudentsPage = lazyNamed(guidanceMentoring, 'MentorGuidanceStudentsPage')
const guidanceSessions = () => import('./pages/guidance/guidanceSessions')
const StudentGuidanceSessionsPage = lazyNamed(guidanceSessions, 'StudentGuidanceSessionsPage')
const MentorGuidanceSessionsPage = lazyNamed(guidanceSessions, 'MentorGuidanceSessionsPage')
const AdminGuidanceSessionsPage = lazyNamed(guidanceSessions, 'AdminGuidanceSessionsPage')
const guidanceJourney = () => import('./pages/guidance/guidanceJourney')
const StudentGuidancePlanPage = lazyNamed(guidanceJourney, 'StudentGuidancePlanPage')
const StudentGuidanceSubscriptionPage = lazyNamed(guidanceJourney, 'StudentGuidanceSubscriptionPage')
const MentorGuidanceJourneyPage = lazyNamed(guidanceJourney, 'MentorGuidanceJourneyPage')
const guidanceProgress = () => import('./pages/guidance/guidanceProgress')
const StudentGuidanceMilestonesPage = lazyNamed(guidanceProgress, 'StudentGuidanceMilestonesPage')
const StudentGuidanceMilestonePage = lazyNamed(guidanceProgress, 'StudentGuidanceMilestonePage')
const MentorGuidanceReviewsPage = lazyNamed(guidanceProgress, 'MentorGuidanceReviewsPage')
const MentorGuidanceReviewPage = lazyNamed(guidanceProgress, 'MentorGuidanceReviewPage')
const AdminGuidanceAppealsPage = lazyNamed(guidanceProgress, 'AdminGuidanceAppealsPage')
const guidanceProject = () => import('./pages/guidance/guidanceProject')
const StudentGuidanceProjectPage = lazyNamed(guidanceProject, 'StudentGuidanceProjectPage')
const MentorGuidanceProjectPage = lazyNamed(guidanceProject, 'MentorGuidanceProjectPage')
const AdminGuidanceProjectPage = lazyNamed(guidanceProject, 'AdminGuidanceProjectPage')
const guidanceCompletion = () => import('./pages/guidance/guidanceCompletion')
const StudentGuidanceReportPage = lazyNamed(guidanceCompletion, 'StudentGuidanceReportPage')
const MentorGuidanceCompletionPage = lazyNamed(guidanceCompletion, 'MentorGuidanceCompletionPage')
const AdminGuidanceReportPage = lazyNamed(guidanceCompletion, 'AdminGuidanceReportPage')
const AdminGuidanceCertificatesPage = lazyNamed(guidanceCompletion, 'AdminGuidanceCertificatesPage')
const GuidanceCertificateVerifyPage = lazyNamed(guidanceCompletion, 'GuidanceCertificateVerifyPage')
const MentorGuidanceDashboardPage = lazyNamed(() => import('./pages/guidance/guidanceDashboard'), 'MentorGuidanceDashboardPage')
const guidanceInquiries = () => import('./pages/guidance/guidanceInquiries')
const StudentGuidanceInquiriesPage = lazyNamed(guidanceInquiries, 'StudentGuidanceInquiriesPage')
const StudentGuidanceInquiryPage = lazyNamed(guidanceInquiries, 'StudentGuidanceInquiryPage')
const MentorGuidanceInquiriesPage = lazyNamed(guidanceInquiries, 'MentorGuidanceInquiriesPage')
const MentorGuidanceInquiryPage = lazyNamed(guidanceInquiries, 'MentorGuidanceInquiryPage')
const AdminGuidanceInquiriesPage = lazyNamed(guidanceInquiries, 'AdminGuidanceInquiriesPage')
const AdminGuidanceInquiryPage = lazyNamed(guidanceInquiries, 'AdminGuidanceInquiryPage')
const guidanceRisk = () => import('./pages/guidance/guidanceRisk')
const MentorGuidanceRiskPage = lazyNamed(guidanceRisk, 'MentorGuidanceRiskPage')
const AdminGuidanceRiskPage = lazyNamed(guidanceRisk, 'AdminGuidanceRiskPage')
const AdminGuidanceOverviewPage = lazyNamed(guidanceRisk, 'AdminGuidanceOverviewPage')
const AdminGuidancePackagesPage = lazyNamed(() => import('./pages/guidance/adminGuidancePackages'), 'AdminGuidancePackagesPage')

// ── المالية ──
const FinancePortalPage = lazyNamed(() => import('./pages/financePortal'), 'FinancePortalPage')
const FinanceManualPaymentPage = lazyNamed(() => import('./pages/financeManualPayment'), 'FinanceManualPaymentPage')

// ── المرشد ──
const mentorScreens = () => import('./pages/mentorScreens')
const MentorAssignments = lazyNamed(mentorScreens, 'MentorAssignments')
const MentorCertificates = lazyNamed(mentorScreens, 'MentorCertificates')
const MentorEarnings = lazyNamed(mentorScreens, 'MentorEarnings')
const MentorHome = lazyNamed(mentorScreens, 'MentorHome')
const MentorProfile = lazyNamed(mentorScreens, 'MentorProfile')
const MentorStudentDetail = lazyNamed(mentorScreens, 'MentorStudentDetail')
const MentorStudents = lazyNamed(mentorScreens, 'MentorStudents')
const mentorAuthoring = () => import('./pages/mentorAuthoring')
const mentorBlog = () => import('./pages/mentorBlog')
const MentorBlogList = lazyNamed(mentorBlog, 'MentorBlogList')
const MentorBlogEditor = lazyNamed(mentorBlog, 'MentorBlogEditor')
const MentorContentEditor = lazyNamed(mentorAuthoring, 'MentorContentEditor')
const MentorQuizBuilder = lazyNamed(mentorAuthoring, 'MentorQuizBuilder')
const MentorQuizResults = lazyNamed(() => import('./pages/mentorQuizResults'), 'MentorQuizResults')
const mentorSessions = () => import('./pages/mentorSessions')
const MentorSessionNotes = lazyNamed(mentorSessions, 'MentorSessionNotes')
const MentorSessions = lazyNamed(mentorSessions, 'MentorSessions')
const MentorBootcampSchedule = lazyNamed(() => import('./pages/mentorBootcampSchedule'), 'MentorBootcampSchedule')
const MentorWallet = lazyNamed(() => import('./pages/mentorWallet'), 'MentorWallet')
const MentorBootcampMessages = lazyNamed(() => import('./pages/mentorBootcampMessages'), 'MentorBootcampMessages')

// ── الطالب ──
const studentScreens = () => import('./pages/studentScreens')
const StudentAchievements = lazyNamed(studentScreens, 'StudentAchievements')
const StudentAssignmentDetail = lazyNamed(studentScreens, 'StudentAssignmentDetail')
const StudentWorkHub = lazyNamed(() => import('./pages/studentWorkHub'), 'StudentWorkHub')
const StudentCertificates = lazyNamed(studentScreens, 'StudentCertificates')
const StudentHome = lazyNamed(studentScreens, 'StudentHome')
const StudentNetworkLabs = lazyNamed(() => import('./pages/networkLabs'), 'StudentNetworkLabs')
const StudentCiscoLabs = lazyNamed(() => import('./pages/networkLiveLabs'), 'StudentNetworkLiveLabs')
const StudentNotifications = lazyNamed(studentScreens, 'StudentNotifications')
const StudentProfile = lazyNamed(studentScreens, 'StudentProfile')
const StudentProgressMap = lazyNamed(studentScreens, 'StudentProgressMap')
const StudentSupport = lazyNamed(studentScreens, 'StudentSupport')
const studentBootcamps = () => import('./pages/studentBootcamps')
const StudentBootcampDetail = lazyNamed(studentBootcamps, 'StudentBootcampDetail')
const StudentBootcamps = lazyNamed(studentBootcamps, 'StudentBootcamps')
const StudentVerification = lazyNamed(() => import('./pages/studentVerification'), 'StudentVerification')
const StudentInvoices = lazyNamed(() => import('./pages/studentInvoices'), 'StudentInvoices')
const StudentPortfolio = lazyNamed(() => import('./pages/StudentPortfolio'), 'StudentPortfolio')
const LearningActivityPage = lazyNamed(() => import('./pages/LearningActivity'), 'LearningActivityPage')
const alumniProjects = () => import('./pages/AlumniProjects')
const AlumniProjectsPage = lazyNamed(alumniProjects, 'AlumniProjectsPage')
const InstallApp = lazyNamed(() => import('./pages/InstallApp'), 'InstallApp')
const learningCampaign = () => import('./pages/editorial/LearningCampaign')
const BootcampGiftsPage = lazyNamed(learningCampaign, 'BootcampGiftsPage')
const LearningExperiencePage = lazyNamed(learningCampaign, 'LearningExperiencePage')
const bootcampSeatOrders = () => import('./pages/BootcampSeatOrders')
const NewBootcampSeatOrder = lazyNamed(bootcampSeatOrders, 'NewBootcampSeatOrder')
const BootcampSeatOrders = lazyNamed(bootcampSeatOrders, 'BootcampSeatOrders')
const RedeemBootcampSeat = lazyNamed(bootcampSeatOrders, 'RedeemBootcampSeat')
const MyAlumniProjectsPage = lazyNamed(alumniProjects, 'MyAlumniProjectsPage')
const AlumniProjectsAdminPage = lazyNamed(alumniProjects, 'AlumniProjectsAdminPage')
const collaborationScreens = () => import('./pages/collaborationScreens')
const StudentChat = lazyNamed(collaborationScreens, 'StudentChat')
const MentorChat = lazyNamed(collaborationScreens, 'MentorChat')
const StudentCommunity = lazyNamed(collaborationScreens, 'StudentCommunity')
const StudentLiveSessions = lazyNamed(collaborationScreens, 'StudentLiveSessions')
const StudentSessionDetail = lazyNamed(collaborationScreens, 'StudentSessionDetail')
const StudentSessionsCalendar = lazyNamed(collaborationScreens, 'StudentSessionsCalendar')
const StudentThreadDetail = lazyNamed(collaborationScreens, 'StudentThreadDetail')
const LessonPreviewPublicPage = lazyNamed(() => import('./pages/lessonPreview'), 'LessonPreviewPublicPage')
const learnScreens = () => import('./pages/learnScreens')
const CoursePreviewPage = lazyNamed(learnScreens, 'CoursePreviewPage')
const LessonPreviewPage = lazyNamed(learnScreens, 'LessonPreviewPage')
const StudentCoursePage = lazyNamed(learnScreens, 'StudentCoursePage')
const StudentLessonPage = lazyNamed(learnScreens, 'StudentLessonPage')
const StudentQuizPage = lazyNamed(learnScreens, 'StudentQuizPage')

/**
 * شاشتان للتطوير فقط (معرض حالات الواجهة وبوابة أدمن قديمة) — تُحمَّلان
 * بشكل كسول ولا تدخلان حزمة الإنتاج إطلاقاً.
 */
const isDev = process.env.NODE_ENV !== 'production'
const DevUiStatesGallery = isDev
  ? lazy(() => import('./pages/sharedScreens').then((m) => ({ default: m.UiStatesGalleryPage })))
  : null
const DevAdminPortal = isDev
  ? lazy(() => import('./pages/adminPortal').then((m) => ({ default: m.AdminPortalPage })))
  : null

/**
 * `/courses/:slug` القديم إلى `/bootcamps/:slug`.
 *
 * الـslug لم يتغيّر في القاعدة: الهجرة قلبت `kind` وحده، فالمنتج نفسه ينتظر
 * على المسار الجديد. `replace` كي لا يعلق زرّ الرجوع في حلقة إحالة.
 */
function LegacyCourseRedirect() {
  const { slug } = useParams<{ slug: string }>()
  return <Navigate to={slug ? `/bootcamps/${slug}` : '/store/products'} replace />
}

function StudentWalletGate({ children, admin = false }: { children: ReactNode; admin?: boolean }) {
  const capabilities = useStudentWalletCapabilities()
  if (capabilities.status === 'loading') return <p role="status">جارٍ التحميل…</p>
  if (capabilities.status !== 'success') return <div role="alert"><p>{capabilities.error || 'تعذّر التحقق من إتاحة المحفظة.'}</p><button type="button" onClick={capabilities.retry}>إعادة المحاولة</button></div>
  const allowed = admin ? capabilities.data.canReadAdmin === true : capabilities.data.visible
  return allowed ? children : <NotFoundPage />
}

export function AppRoutes() {
  return (
    <Routes>
      {/*
        الغرف المباشرة صفحات كاملة خارج إطار اللوحة: منتج اتصال مستقل بلا
        شريط جانبي، وبحارس الجلسة والدور نفسه (`RoomLayout`).
      */}
      {(['student', 'mentor', 'admin'] as const).map((role) => (
        <Route
          key={role}
          path={`${role}/classroom/:id`}
          element={<RoomLayout role={role}><Suspense fallback={<RouteFallback />}><LiveClassroomPage /></Suspense></RoomLayout>}
        />
      ))}
      <Route path="meet/join/:token" element={<Suspense fallback={<RouteFallback />}><MeetingJoinPage /></Suspense>} />
      <Route path="meet/:id" element={<RoomLayout><Suspense fallback={<RouteFallback />}><LiveMeetingPage /></Suspense></RoomLayout>} />
      <Route element={<PublicLayout />}>
        <Route index element={<LandingPage />} />
        <Route path="about" element={<AboutPage />} />
        <Route path="ambassador-join" element={<AmbassadorJoinPage />} />
        <Route path="mentor-join" element={<MentorJoinPage />} />
        {/*
          تعاون الجهات — مساران يصلان نموذجين خارجيين. منفصل عن
          `/mentor-join`: ذاك انضمام فرد إلى المنصة بحساب ودور، وهذا اقتراح
          برنامج أو شراكة جهة.
        */}
        <Route path="collaborate" element={<CollaboratePage />} />
        {/*
          «بوابة المبدعين» و«بوابة استشارات المشاريع» كانتا صفحتين تمهيديتين
          يعترف نصّهما بأنه مؤقّت، ولا يرتبط بهما رابط من الهيدر ولا الفوتر ولا
          القوائم. حُذف المحتوى، وبقي المساران تحويلاً للرئيسية على نفس مبدأ
          الاشتراكات أسفله: الرابط قد يكون مُشارَكاً، و٤٠٤ خسارة بلا سبب.
        */}
        <Route path="creators-gate" element={<Navigate to="/" replace />} />
        <Route path="project-consulting-gate" element={<Navigate to="/" replace />} />
        {/*
          بيع الاشتراك موقوف حتى يمنح وصولاً فعلياً، وكلتا الصفحتين كانتا
          تبيعانه وحده. تُوجَّهان إلى المتجر ولا تُحذفان: الرابطان كانا في
          خريطة الموقع وقد يكونان مُشارَكَين، و٤٠٤ لزائر قادم من رابط قديم
          خسارة بلا سبب.
        */}
        <Route path="pricing" element={<Navigate to="/store/products" replace />} />
        <Route path="store" element={<Navigate to="/store/products" replace />} />
        <Route path="store/subscriptions" element={<Navigate to="/store/products" replace />} />
        <Route path="store/products" element={<StoreProductsPage />} />
        <Route path="bootcamps" element={<BootcampsPage />} />
        <Route path="gifts" element={<BootcampGiftsPage />} />
        <Route path="experience" element={<LearningExperiencePage />} />
        <Route path="alumni-projects" element={<AlumniProjectsPage />} />
        <Route path="install-app" element={<InstallApp />} />
        <Route path="redeem-seat" element={<RedeemBootcampSeat />} />
        {/* «إرشاد إترا» — والمفتاح مطفأ يرى الزائر صفحة 404 العادية (GuidanceGate). */}
        <Route element={<GuidanceGate />}>
          <Route path="guidance" element={<GuidanceLandingPage />} />
          <Route path="guidance/start" element={<GuidanceStartPage />} />
          <Route path="guidance/assessment/:attemptId" element={<GuidanceAssessmentPage />} />
          <Route path="guidance/result/:attemptId" element={<GuidanceResultPage />} />
          <Route path="guidance/intro" element={<GuidanceIntroPage />} />
          <Route path="guidance/plans" element={<GuidancePlansPage />} />
          <Route path="guidance/verify/:code" element={<GuidanceCertificateVerifyPage />} />
          <Route path="guidance/checkout/result" element={<GuidanceCheckoutResultPage />} />
        </Route>
        <Route path="bootcamps/:slug" element={<BootcampDetailPage />} />
        <Route path="bootcamps/:slug/preview/:lessonId" element={<LessonPreviewPublicPage />} />
        {/* صفحة الجهة الشريكة ومعسكراتها — يشاركها الشريك مع جمهوره. */}
        <Route path="partners" element={<PartnersPage />} />
        <Route path="partners/:slug" element={<PartnerPage />} />
        {/*
          عامّة بلا حساب عمداً: رمز التحقّق نفسه هو المفتاح، وطلب تسجيل دخول
          من صاحب عمل يعني ألّا يتحقّق أحد أبداً.
        */}
        <Route path="verify/:code" element={<CertificateVerifyPage />} />
        <Route path="search" element={<SearchPage />} />
        {/*
          `/courses/:slug` لم تعد صفحةً: الدورات حُذفت وصار كل منتج معسكراً
          بنفس الـslug. إحالةٌ لا صفحة ٤٠٤: الرابط منشورٌ في نتائج البحث
          وفي رسائل من اشترى، وكسره عقوبةٌ على من لا ذنب له.
        */}
        <Route path="courses/:slug" element={<LegacyCourseRedirect />} />
        <Route path="cart" element={<CartPage />} />
        <Route path="payment/resume" element={<CheckoutRecoveryPage />} />
        <Route path="blog" element={<BlogListPage />} />
        <Route path="blog/:slug" element={<BlogDetailPage />} />
        <Route path="register" element={<RegisterPage />} />
        <Route path="login" element={<LoginPage />} />
        <Route path="reset-password" element={<ResetPasswordPage />} />
        <Route path="privacy" element={<PrivacyPage />} />
        <Route path="terms" element={<TermsPage />} />
        {/* صفحة مستقلة لا قسم في الشروط: بوابات الدفع وأنظمة حماية المستهلك
            تطلب رابطاً مباشراً لسياسة الاسترجاع وحدها. */}
        <Route path="refund-policy" element={<RefundPolicyPage />} />
        {/* الإيقاف من رابط البريد بلا دخول؛ والتفضيلات نفسها داخل الحساب. */}
        <Route path="email/unsubscribe" element={<PublicUnsubscribePage />} />
        <Route path="email/preferences" element={<Navigate to="/student/email-preferences" replace />} />
        {DevUiStatesGallery ? (
          <Route
            path="dev/ui-states"
            element={
              <Suspense fallback={null}>
                <DevUiStatesGallery />
              </Suspense>
            }
          />
        ) : null}

        <Route path="student" element={<DashboardLayout />}>
          <Route index element={<StudentHome />} />
          <Route path="network-labs" element={<StudentCiscoLabs />} />
          <Route path="network-labs/simulator" element={<StudentNetworkLabs />} />
          {/* «دوراتي» حُذفت — «معسكراتي» هي قائمة ما اشتراه الطالب كلّه. */}
          <Route path="courses" element={<Navigate to="/student/bootcamps" replace />} />
          <Route path="bootcamps" element={<StudentBootcamps />} />
          <Route path="bootcamps/:courseId" element={<StudentBootcampDetail />} />
          {/*
            مشغّل الوحدات والدروس. بقي على مساره بعد حذف الدورات لأنه **تجربة
            التعلّم** لا نوع المنتج: المعسكر المسجّل محتواه وحدات ودروس تماماً،
            ويصله المشتري من صفحة معسكره. تغيير المسار كان سيكسر روابط محفوظة
            بلا أن يغيّر ما تفتحه.
          */}
          <Route path="courses/:courseId" element={<StudentCoursePage />} />
          <Route path="courses/:courseId/lessons/:lessonId" element={<StudentLessonPage />} />
          <Route path="quiz/:quizId" element={<StudentQuizPage />} />
          <Route path="live-sessions" element={<StudentLiveSessions />} />
          <Route path="progress-map" element={<StudentProgressMap />} />
          <Route path="assignments" element={<StudentWorkHub />} />
          <Route path="assignments/:id" element={<StudentAssignmentDetail />} />
          <Route path="sessions-calendar" element={<StudentSessionsCalendar />} />
          <Route path="sessions/:id" element={<StudentSessionDetail />} />
          <Route path="certificates" element={<StudentCertificates />} />
          {/*
            الشروط تنصّ أن الفاتورة «تجدها في حسابك» — وكان `/invoices/mine`
            بلا مستهلك، فالمنصة تَعِد في وثيقة نظامية بما لا سبيل إليه.
          */}
          <Route path="invoices" element={<StudentInvoices />} />
          <Route path="wallet" element={<StudentWalletGate><StudentWallet /></StudentWalletGate>} />
          <Route element={<GuidanceGate />}>
            <Route path="guidance" element={<StudentGuidancePage />} />
            <Route path="guidance/:enrollmentId" element={<StudentGuidanceSessionsPage />} />
            <Route path="guidance/:enrollmentId/plan" element={<StudentGuidancePlanPage />} />
            <Route path="guidance/:enrollmentId/subscription" element={<StudentGuidanceSubscriptionPage />} />
            <Route path="guidance/:enrollmentId/milestones" element={<StudentGuidanceMilestonesPage />} />
            <Route path="guidance/:enrollmentId/milestones/:milestoneId" element={<StudentGuidanceMilestonePage />} />
            <Route path="guidance/:enrollmentId/project" element={<StudentGuidanceProjectPage />} />
            <Route path="guidance/:enrollmentId/report" element={<StudentGuidanceReportPage />} />
            <Route path="guidance/:enrollmentId/inquiries" element={<StudentGuidanceInquiriesPage />} />
            <Route path="guidance/:enrollmentId/inquiries/:inquiryId" element={<StudentGuidanceInquiryPage />} />
            <Route path="guidance/labs" element={<StudentGuidanceLabs />} />
            <Route path="guidance/playground" element={<IntegratedPlayground />} />
          </Route>
          <Route path="achievements" element={<StudentAchievements />} />
          <Route path="portfolio" element={<StudentPortfolio />} />
          <Route path="learning-activity" element={<LearningActivityPage />} />
          <Route path="alumni-projects" element={<MyAlumniProjectsPage />} />
          <Route path="seat-orders" element={<BootcampSeatOrders />} />
          <Route path="seat-orders/new/:courseId" element={<NewBootcampSeatOrder />} />
          <Route path="verification" element={<StudentVerification />} />
          <Route path="community" element={<StudentCommunity />} />
          <Route path="community/:id" element={<StudentThreadDetail />} />
          <Route path="chat" element={<StudentChat />} />
          <Route path="chat/:conversationId" element={<StudentChat />} />
          <Route path="notifications" element={<StudentNotifications />} />
          <Route path="profile" element={<StudentProfile />} />
          <Route path="email-preferences" element={<StudentEmailPreferences />} />
          <Route path="support" element={<StudentSupport />} />
          <Route path="ambassador" element={<MemberAmbassador />} />
        </Route>

        <Route path="mentor" element={<DashboardLayout />}>
          <Route index element={<MentorHome />} />
          <Route path="students" element={<MentorStudents />} />
          <Route path="students/:id" element={<MentorStudentDetail />} />
          <Route element={<GuidanceGate />}>
            <Route path="guidance" element={<MentorGuidanceDashboardPage />} />
            <Route path="guidance/intro" element={<MentorGuidanceIntroPage />} />
            <Route path="guidance/students" element={<MentorGuidanceStudentsPage />} />
            <Route path="guidance/content" element={<MentorGuidanceContent />} />
            <Route path="guidance/content/versions/:versionId" element={<AdminGuidanceVersionEditor mentor />} />
            <Route path="guidance/students/:enrollmentId" element={<MentorGuidanceJourneyPage />} />
            <Route path="guidance/students/:enrollmentId/project" element={<MentorGuidanceProjectPage />} />
            <Route path="guidance/students/:enrollmentId/completion" element={<MentorGuidanceCompletionPage />} />
            <Route path="guidance/sessions" element={<MentorGuidanceSessionsPage />} />
            <Route path="guidance/risk" element={<MentorGuidanceRiskPage />} />
            <Route path="guidance/inquiries" element={<MentorGuidanceInquiriesPage />} />
            <Route path="guidance/inquiries/:inquiryId" element={<MentorGuidanceInquiryPage />} />
            <Route path="guidance/reviews" element={<MentorGuidanceReviewsPage />} />
            <Route path="guidance/reviews/:submissionId" element={<MentorGuidanceReviewPage />} />
            <Route path="guidance/network-labs" element={<MentorNetworkLabStudio />} />
            <Route path="guidance/labs" element={<MentorGuidanceLabs />} />
          </Route>
          <Route path="network-labs" element={<MentorCiscoLabs />} />
          <Route path="chat" element={<MentorChat />} />
          <Route path="chat/:conversationId" element={<MentorChat />} />
          <Route path="content" element={<MentorContentEditor />} />
          <Route path="blog" element={<MentorBlogList />} />
          <Route path="blog/new" element={<MentorBlogEditor />} />
          <Route path="blog/:id" element={<MentorBlogEditor />} />
          {/*
            معاينة ما رُفع كما يراه الطالب، قبل تسليمه للأدمن لينشره. الشاشة
            نفسها التي يراها المشترك — لا نسخة ثانية تفترق عنها بصمت.
          */}
          <Route
            path="preview/courses/:courseId"
            element={<CoursePreviewPage role="mentor" />}
          />
          <Route
            path="preview/courses/:courseId/lessons/:lessonId"
            element={<LessonPreviewPage role="mentor" />}
          />
          <Route path="quizzes" element={<MentorQuizBuilder />} />
          <Route path="quizzes/:quizId/results" element={<MentorQuizResults />} />
          <Route path="bootcamps" element={<MentorBootcampSchedule />} />
          <Route path="messages" element={<MentorBootcampMessages />} />
          <Route path="sessions" element={<MentorSessions />} />
          <Route path="session-notes" element={<MentorSessionNotes />} />
          <Route path="wallet" element={<MentorWallet />} />
          <Route path="ambassador" element={<MemberAmbassador />} />
          <Route path="notifications" element={<StudentNotifications />} />
          <Route path="assignments" element={<MentorAssignments />} />
          <Route path="certificates" element={<MentorCertificates />} />
          <Route path="earnings" element={<MentorEarnings />} />
          <Route path="profile" element={<MentorProfile />} />
        </Route>

        <Route path="ambassador" element={<DashboardLayout />}>
          <Route index element={<AmbassadorHome />} />
          <Route path="links" element={<AmbassadorLinks />} />
          {/* حُذفت شاشة التحليلات (رسوم بمصفوفة فارغة وقمع تحويل صفر ثابت).
              المسار يُحوَّل للعوائد بدل ٤٠٤ لمن حفظ الرابط. */}
          <Route path="analytics" element={<Navigate to="/ambassador/earnings" replace />} />
          <Route path="earnings" element={<AmbassadorEarnings />} />
          <Route path="discount" element={<AmbassadorDiscount />} />
          <Route path="community" element={<AmbassadorCommunityPage />} />
          <Route path="contact" element={<AmbassadorContactPage />} />
          <Route path="notifications" element={<StudentNotifications />} />
          <Route path="profile" element={<AmbassadorProfile />} />
        </Route>

        <Route path="admin" element={<DashboardLayout />}>
          <Route index element={<AdminHome />} />
          {/* «نظرة مالية» دُمجت في مستحقات المرشدين: الرابط القديم يحوِّل إليها. */}
          <Route path="finance" element={<Navigate to="/admin/finance/mentors" replace />} />
          <Route path="finance/mentors" element={<MentorPayouts />} />
          <Route path="finance/mentors/:mentorId" element={<MentorPayoutDetail />} />
          <Route path="wallet" element={<StudentWalletGate admin><AdminWallet /></StudentWalletGate>} />
          <Route path="transactions" element={<AdminTransactions />} />
          <Route path="payouts" element={<AdminPayouts />} />
          <Route path="reports" element={<AdminReports />} />
          <Route path="coupons" element={<AdminCoupons />} />
          <Route path="users" element={<AdminUsers />} />
          <Route path="users/students/:id" element={<AdminStudentDetail />} />
          <Route path="users/mentors/:id" element={<AdminMentorDetail />} />
          <Route path="users/ambassadors/:id" element={<AdminAmbassadorDetail />} />
          <Route path="community" element={<AdminCommunity />} />
          <Route path="chat" element={<AdminChat />} />
          <Route path="word-filters" element={<AdminWordFilters />} />
          <Route path="email" element={<AdminEmailBroadcast />} />
          <Route path="lifecycle" element={<AdminLifecyclePage />} />
          <Route path="announcements" element={<AdminAnnouncements />} />
          <Route path="send-notification" element={<AdminSendNotification />} />
          <Route path="mail" element={<MailWorkspace />} />
          <Route path="support" element={<AdminSupportTickets />} />
          <Route path="settings" element={<AdminPlatformSettings />} />
          <Route path="profile" element={<AdminProfile />} />
          <Route path="security" element={<AccountSecurityPage />} />
          <Route path="tracks" element={<AdminTracks />} />
          <Route path="bootcamps" element={<AdminBootcamps />} />
          <Route path="live" element={<AdminLiveCenter />} />
          <Route path="live/:kind/:id" element={<AdminLiveRoom />} />
          <Route path="meetings" element={<AdminMeetings />} />
          <Route path="meetings/:id" element={<AdminMeetingDetail />} />
          <Route path="partners" element={<Navigate to="/admin/bootcamps" replace />} />
          {/*
            المسار الحرفي قبل `:courseId` — بعده يقرأ المُوجِّه «performance»
            معرّفَ معسكر فتفتح صفحة التفاصيل على لا شيء.
          */}
          <Route path="bootcamps/performance" element={<AdminBootcampPerformance />} />
          <Route path="bootcamps/enrollments" element={<AdminBootcampEnrollments />} />
          <Route path="bootcamps/:courseId" element={<AdminBootcampDetail />} />
          <Route path="bootcamps/:courseId/funnel" element={<AdminBootcampFunnel />} />
          {/* رفع مقاطع الدروس نيابةً عن المرشد — رفعة الأدمن تُعتمد ذاتياً. */}
          <Route path="bootcamps/:courseId/videos" element={<AdminBootcampVideos />} />
          <Route path="bootcamps/:courseId/certificate-template" element={<AdminCertificateTemplate />} />
          {/*
            فحص المحتوى قبل النشر: الأدمن يفتح المعسكر — ولو مسودّة — بالشاشة
            التي يراها الطالب، فيتأكّد من الفيديو والترتيب والمرفقات قبل أن
            يصير المعسكر منشوراً. `ensureCanManageCourse` يسمح له بالبنية
            والفيديو أصلاً، ولا يُنادى مسار تقدّم.
          */}
          <Route
            path="preview/courses/:courseId"
            element={<CoursePreviewPage role="admin" />}
          />
          <Route
            path="preview/courses/:courseId/lessons/:lessonId"
            element={<LessonPreviewPage role="admin" />}
          />
          <Route path="quizzes/:quizId/results" element={<MentorQuizResults role="admin" />} />
          <Route path="categories" element={<AdminCategories />} />
          <Route path="badges" element={<AdminBadges />} />
          <Route path="lesson-videos" element={<AdminLessonVideos />} />
          <Route
            path="student-verification"
            element={<AdminStudentVerification />}
          />
          <Route path="mentor-requests" element={<AdminMentorRequests />} />
          <Route path="access-grants" element={<AdminAccessGrantsPage />} />
          <Route path="manual-payment" element={<FinanceManualPaymentPage />} />
          <Route path="suggestions" element={<AdminSuggestions />} />
          <Route path="blog" element={<AdminBlog />} />
          <Route path="blog/new" element={<AdminBlogEditor />} />
          <Route path="blog/:id" element={<AdminBlogEditor />} />
          {/*
            ثلاث شاشات لإجراءات كانت **غير قابلة للوصول**: لا واجهة تعرض
            معرّف شهادة أو إحالة أو تعليق منتظر، فبقيت نقاط الاعتماد والسحب
            بلا سبيل لاستدعائها.
          */}
          <Route path="certificates" element={<AdminCertificates />} />
          <Route path="network-labs" element={<AdminCiscoLabs />} />
          <Route path="bootcamp-feedback" element={<AdminBootcampFeedback />} />
          <Route path="submissions" element={<AdminSubmissions />} />
          <Route path="alumni-projects" element={<AlumniProjectsAdminPage />} />
          <Route path="referrals" element={<AdminReferrals />} />
          <Route path="ambassadors" element={<AdminAmbassadorProgram />} />
          <Route path="notifications" element={<StudentNotifications />} />
          <Route path="comments" element={<AdminComments />} />
          <Route element={<GuidanceGate />}>
            <Route path="guidance" element={<AdminGuidanceCatalog />} />
            <Route path="guidance/tracks/:trackId" element={<AdminGuidanceTrack />} />
            <Route path="guidance/versions/:versionId" element={<AdminGuidanceVersionEditor />} />
            <Route path="guidance/questions" element={<AdminGuidanceQuestions />} />
            <Route path="guidance/intro" element={<AdminGuidanceIntroPage />} />
            <Route path="guidance/packages" element={<AdminGuidancePackagesPage />} />
            <Route path="guidance/access" element={<AdminGuidanceAccessPage />} />
            <Route path="guidance/subscription-requests" element={<AdminGuidanceSubscriptionRequests />} />
            <Route path="guidance/mentors" element={<AdminGuidanceMentorsPage />} />
            <Route path="guidance/matching" element={<AdminGuidanceMatchingPage />} />
            <Route path="guidance/sessions" element={<AdminGuidanceSessionsPage />} />
            <Route path="guidance/appeals" element={<AdminGuidanceAppealsPage />} />
            <Route path="guidance/enrollments/:enrollmentId/project" element={<AdminGuidanceProjectPage />} />
            <Route path="guidance/enrollments/:enrollmentId/report" element={<AdminGuidanceReportPage />} />
            <Route path="guidance/certificates" element={<AdminGuidanceCertificatesPage />} />
            <Route path="guidance/overview" element={<AdminGuidanceOverviewPage />} />
            <Route path="guidance/risk" element={<AdminGuidanceRiskPage />} />
            <Route path="guidance/inquiries" element={<AdminGuidanceInquiriesPage />} />
            <Route path="guidance/inquiries/:inquiryId" element={<AdminGuidanceInquiryPage />} />
            <Route path="guidance/network-labs" element={<AdminNetworkLabStudio />} />
            <Route path="guidance/labs" element={<AdminGuidanceLabs />} />
          </Route>
        </Route>

        {/*
          قسم المالية — وجهة دور `FINANCE` بعد الدخول (`HOME_BY_ROLE`). منفصل
          عن `/admin` عمداً: المحاسب لا يملك بقية شاشاته، ووضعُه تحته كان
          سيعرض عليه قائمةً كلّها مسارات يُمنع منها.

          الإخفاء هنا راحةٌ بصرية لا حراسة: الحارس الحقيقي في الباكند
          (`@Permissions`)، وإخفاء زرٍّ لا يمنع نداء مساره.
        */}
        <Route path="finance" element={<DashboardLayout />}>
          <Route index element={<FinancePortalPage />} />
          <Route path="access-grants" element={<AdminAccessGrantsPage readOnly />} />
          <Route path="mentors" element={<MentorPayouts />} />
          <Route path="mentors/:mentorId" element={<MentorPayoutDetail />} />
          <Route path="manual-payment" element={<FinanceManualPaymentPage />} />
          <Route path="security" element={<AccountSecurityPage />} />
        </Route>
      </Route>

      <Route path="maintenance" element={<MaintenancePage />} />
      {DevAdminPortal ? (
        <Route
          path="admin-portal"
          element={
            <Suspense fallback={null}>
              <DevAdminPortal />
            </Suspense>
          }
        />
      ) : null}
      <Route path="500" element={<Error500Page />} />
      <Route path="home" element={<Navigate to="/" replace />} />
      <Route path="*" element={<NotFoundPage />} />
    </Routes>
  )
}
