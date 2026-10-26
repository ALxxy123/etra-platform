-- CreateSchema
CREATE SCHEMA IF NOT EXISTS "public";

-- CreateEnum
CREATE TYPE "Role" AS ENUM ('ADMIN', 'MENTOR', 'STUDENT', 'AMBASSADOR', 'FINANCE');

-- CreateEnum
CREATE TYPE "UserStatus" AS ENUM ('PENDING', 'ACTIVE', 'INACTIVE', 'SUSPENDED');

-- CreateEnum
CREATE TYPE "CourseStatus" AS ENUM ('DRAFT', 'PUBLISHED', 'ARCHIVED');

-- CreateEnum
CREATE TYPE "CourseKind" AS ENUM ('BOOTCAMP');

-- CreateEnum
CREATE TYPE "BootcampDelivery" AS ENUM ('LIVE', 'RECORDED');

-- CreateEnum
CREATE TYPE "CourseLevel" AS ENUM ('BEGINNER', 'INTERMEDIATE', 'ADVANCED');

-- CreateEnum
CREATE TYPE "LessonType" AS ENUM ('VIDEO', 'PDF', 'FILE', 'TEXT');

-- CreateEnum
CREATE TYPE "EnrollmentStatus" AS ENUM ('ACTIVE', 'COMPLETED', 'CANCELLED', 'EXPIRED');

-- CreateEnum
CREATE TYPE "ProgressStatus" AS ENUM ('NOT_STARTED', 'IN_PROGRESS', 'COMPLETED');

-- CreateEnum
CREATE TYPE "PaymentType" AS ENUM ('ONE_TIME', 'SUBSCRIPTION');

-- CreateEnum
CREATE TYPE "PaymentStatus" AS ENUM ('PENDING', 'PAID', 'FAILED', 'REFUNDED');

-- CreateEnum
CREATE TYPE "PaymentProvider" AS ENUM ('MOYASAR', 'MOCK', 'STREAMPAY', 'OFFLINE', 'WALLET', 'TABBY');

-- CreateEnum
CREATE TYPE "SubscriptionPlan" AS ENUM ('MONTHLY', 'YEARLY');

-- CreateEnum
CREATE TYPE "SubscriptionStatus" AS ENUM ('PENDING', 'ACTIVE', 'CANCELLED', 'EXPIRED');

-- CreateEnum
CREATE TYPE "CommissionStatus" AS ENUM ('PENDING', 'APPROVED', 'PAID', 'CANCELLED');

-- CreateEnum
CREATE TYPE "PayoutStatus" AS ENUM ('PENDING', 'PROCESSING', 'PAID', 'FAILED');

-- CreateEnum
CREATE TYPE "SubmissionStatus" AS ENUM ('PENDING', 'SUBMITTED', 'REVIEWED', 'GRADED', 'RETURNED');

-- CreateEnum
CREATE TYPE "AssignmentKind" AS ENUM ('HOMEWORK', 'PROJECT');

-- CreateEnum
CREATE TYPE "QuizAttemptStatus" AS ENUM ('IN_PROGRESS', 'SUBMITTED', 'GRADED');

-- CreateEnum
CREATE TYPE "QuestionType" AS ENUM ('MCQ', 'MULTI_SELECT', 'TRUE_FALSE', 'SHORT_ANSWER', 'ESSAY');

-- CreateEnum
CREATE TYPE "CertificateStatus" AS ENUM ('ISSUED', 'REVOKED');

-- CreateEnum
CREATE TYPE "PostStatus" AS ENUM ('DRAFT', 'PENDING_REVIEW', 'CHANGES_REQUESTED', 'PUBLISHED', 'ARCHIVED');

-- CreateEnum
CREATE TYPE "NotificationType" AS ENUM ('SYSTEM', 'ENROLLMENT', 'PAYMENT', 'SUBSCRIPTION', 'ASSIGNMENT', 'QUIZ', 'CERTIFICATE', 'COMMISSION', 'COURSE_UPDATE', 'BADGE');

-- CreateEnum
CREATE TYPE "WalletTxnType" AS ENUM ('CREDIT', 'DEBIT');

-- CreateEnum
CREATE TYPE "PartnershipType" AS ENUM ('PARTNERSHIP', 'COLLABORATION', 'SPONSORSHIP', 'ACCREDITATION');

-- CreateEnum
CREATE TYPE "LessonVideoStatus" AS ENUM ('PENDING', 'APPROVED', 'REJECTED', 'REPLACED');

-- CreateEnum
CREATE TYPE "CouponType" AS ENUM ('PERCENTAGE', 'FIXED');

-- CreateEnum
CREATE TYPE "CouponScope" AS ENUM ('ALL', 'COURSES', 'SUBSCRIPTIONS', 'SPECIFIC_COURSES');

-- CreateEnum
CREATE TYPE "AmbassadorApplicationStatus" AS ENUM ('PENDING', 'APPROVED', 'REJECTED');

-- CreateEnum
CREATE TYPE "AmbassadorSaleStatus" AS ENUM ('ACTIVE', 'VOIDED');

-- CreateEnum
CREATE TYPE "OtpPurpose" AS ENUM ('REGISTER', 'LOGIN');

-- CreateEnum
CREATE TYPE "SupportCategory" AS ENUM ('TECHNICAL', 'BILLING', 'CONTENT', 'OTHER');

-- CreateEnum
CREATE TYPE "SupportPriority" AS ENUM ('LOW', 'MEDIUM', 'HIGH');

-- CreateEnum
CREATE TYPE "SupportStatus" AS ENUM ('OPEN', 'PENDING', 'RESOLVED', 'CLOSED');

-- CreateEnum
CREATE TYPE "SuggestionStatus" AS ENUM ('NEW', 'REVIEWING', 'ACCEPTED', 'DECLINED');

-- CreateEnum
CREATE TYPE "AnnouncementAudience" AS ENUM ('ALL', 'STUDENTS', 'MENTORS', 'AMBASSADORS');

-- CreateEnum
CREATE TYPE "AnnouncementDeliveryStatus" AS ENUM ('PENDING', 'SENDING', 'SENT', 'FAILED', 'SKIPPED');

-- CreateEnum
CREATE TYPE "SessionKind" AS ENUM ('ONE_ON_ONE', 'GROUP');

-- CreateEnum
CREATE TYPE "SessionStatus" AS ENUM ('SCHEDULED', 'COMPLETED', 'CANCELLED', 'NO_SHOW');

-- CreateEnum
CREATE TYPE "ThreadStatus" AS ENUM ('OPEN', 'LOCKED', 'HIDDEN');

-- CreateEnum
CREATE TYPE "MentorApplicationStatus" AS ENUM ('PENDING', 'APPROVED', 'REJECTED');

-- CreateEnum
CREATE TYPE "BadgeRarity" AS ENUM ('COMMON', 'RARE', 'EPIC', 'LEGENDARY', 'FOUNDERS');

-- CreateEnum
CREATE TYPE "BadgeEventType" AS ENUM ('ACCOUNT_CREATED', 'COURSE_COMPLETED', 'MULTIPLE_COURSES', 'BOOTCAMP_COMPLETED', 'PROJECT_COMPLETED', 'CERTIFICATE_EARNED', 'FIRST_PURCHASE', 'PURCHASE_COUNT', 'EARLY_REGISTRATION', 'ADMIN_CUSTOM');

-- CreateEnum
CREATE TYPE "BadgeConditionType" AS ENUM ('ALWAYS', 'COMPLETED_BOOTCAMPS_COUNT', 'CERTIFICATES_COUNT', 'APPROVED_SUBMISSIONS_COUNT', 'PAID_PAYMENTS_COUNT', 'TOTAL_SPEND_SAR', 'REGISTRATION_ORDER');

-- CreateEnum
CREATE TYPE "BadgeOperator" AS ENUM ('EQ', 'NEQ', 'GT', 'GTE', 'LT', 'LTE', 'IN');

-- CreateEnum
CREATE TYPE "BadgeEvaluationResult" AS ENUM ('AWARDED', 'NOT_ELIGIBLE', 'ALREADY_AWARDED', 'NO_RULES', 'ERROR');

-- CreateEnum
CREATE TYPE "StudentVerificationMethod" AS ENUM ('UNIVERSITY_EMAIL', 'MANUAL_PROOF');

-- CreateEnum
CREATE TYPE "StudentProofStatus" AS ENUM ('PENDING', 'APPROVED', 'REJECTED');

-- CreateEnum
CREATE TYPE "StudentVerificationAction" AS ENUM ('DOMAIN_CHECKED', 'OTP_REQUESTED', 'OTP_FAILED', 'OTP_VERIFIED', 'PROOF_SUBMITTED', 'PROOF_APPROVED', 'PROOF_REJECTED', 'REVOKED');

-- CreateEnum
CREATE TYPE "BootcampAdminAction" AS ENUM ('ENROLLMENT_CLOSED', 'ENROLLMENT_REOPENED', 'ACCESS_REVOKED', 'ACCESS_RESTORED', 'ANNOUNCEMENT_SENT');

-- CreateEnum
CREATE TYPE "LifecycleMessageStatus" AS ENUM ('SCHEDULED', 'PROCESSING', 'ACCEPTED', 'DRY_RUN', 'CANCELLED', 'FAILED', 'UNCERTAIN');

-- CreateEnum
CREATE TYPE "LifecycleCategory" AS ENUM ('SERVICE', 'REMINDER', 'MOTIVATION');

-- CreateEnum
CREATE TYPE "DiscordRoleAction" AS ENUM ('GRANT', 'REVOKE');

-- CreateEnum
CREATE TYPE "DiscordSyncStatus" AS ENUM ('PENDING', 'SYNCED', 'FAILED');

-- CreateEnum
CREATE TYPE "GuidanceContentStatus" AS ENUM ('DRAFT', 'IN_REVIEW', 'CHANGES_REQUESTED', 'APPROVED', 'PUBLISHED', 'DEPRECATED');

-- CreateEnum
CREATE TYPE "GuidanceTrackFamily" AS ENUM ('AI', 'DATA_ANALYTICS', 'UX_UI', 'PROGRAMMING', 'NETWORKS', 'CLOUD_INFRA', 'CYBERSECURITY');

-- CreateEnum
CREATE TYPE "GuidanceEvidenceType" AS ENUM ('CODE', 'GIT_COMMIT', 'FILE', 'NOTEBOOK', 'DATASET', 'DASHBOARD', 'DESIGN', 'NETWORK_CONFIG', 'ARCHITECTURE_DOC', 'LAB_RESULT', 'DEMO_RECORDING', 'DEMO_LINK');

-- CreateEnum
CREATE TYPE "GuidanceQuestionKind" AS ENUM ('KNOWLEDGE', 'SCENARIO', 'EXPLORATION');

-- CreateEnum
CREATE TYPE "GuidanceAttemptStatus" AS ENUM ('IN_PROGRESS', 'COMPLETED', 'ABANDONED');

-- CreateEnum
CREATE TYPE "GuidanceAttemptStage" AS ENUM ('EXPLORATION', 'SKILLS');

-- CreateEnum
CREATE TYPE "GuidanceIntroStatus" AS ENUM ('BOOKED', 'CANCELLED', 'LATE_CANCELLED', 'CANCELLED_BY_STAFF', 'COMPLETED', 'NO_SHOW');

-- CreateEnum
CREATE TYPE "GuidanceIntroOutcome" AS ENUM ('INTERESTED', 'UNDECIDED', 'NEEDS_FOUNDATION', 'NOT_FIT');

-- CreateEnum
CREATE TYPE "GuidancePackageTier" AS ENUM ('BASIC', 'PRO', 'ULTIMATE');

-- CreateEnum
CREATE TYPE "GuidancePackageVersionStatus" AS ENUM ('DRAFT', 'PUBLISHED', 'RETIRED');

-- CreateEnum
CREATE TYPE "GuidanceEnrollmentStatus" AS ENUM ('PENDING_PAYMENT', 'PENDING_MATCH', 'DIAGNOSIS', 'ACTIVE', 'PAUSED', 'COMPLETED', 'EXPIRED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "GuidancePaymentPurpose" AS ENUM ('PURCHASE', 'UPGRADE', 'RENEWAL', 'REPURCHASE');

-- CreateEnum
CREATE TYPE "GuidanceEnrollmentPaymentStatus" AS ENUM ('PENDING', 'PAID', 'FAILED', 'REFUNDED');

-- CreateEnum
CREATE TYPE "GuidanceLedgerEntryType" AS ENUM ('GRANT', 'RESERVE', 'CONSUME', 'RELEASE', 'REVOKE');

-- CreateEnum
CREATE TYPE "GuidanceWaitlistStatus" AS ENUM ('WAITING', 'NOTIFIED', 'CANCELLED', 'CONVERTED');

-- CreateEnum
CREATE TYPE "KnowledgeCategory" AS ENUM ('CONTACT', 'COMPANY', 'POLICY_LEGAL', 'POLICY_FINANCIAL', 'PROCESS', 'FAQ', 'SERVICE');

-- CreateEnum
CREATE TYPE "KnowledgeSensitivity" AS ENUM ('PUBLIC_INFO', 'FINANCIAL_LEGAL');

-- CreateEnum
CREATE TYPE "KnowledgeRevisionStatus" AS ENUM ('DRAFT', 'IN_REVIEW', 'APPROVED', 'PUBLISHED', 'SUPERSEDED', 'REJECTED', 'ARCHIVED');

-- CreateEnum
CREATE TYPE "KnowledgeSourceKind" AS ENUM ('MANUAL', 'PUBLIC_SITE_SYNC', 'REPOSITORY_EXTRACT');

-- CreateEnum
CREATE TYPE "KnowledgeAuditAction" AS ENUM ('DRAFT_CREATED', 'SUBMITTED', 'APPROVED', 'REJECTED', 'PUBLISHED', 'ARCHIVED', 'SOURCE_VERIFIED', 'SOURCE_CHANGED', 'SYNC_SKIPPED');

-- CreateTable
CREATE TABLE "users" (
    "id" UUID NOT NULL,
    "email" TEXT NOT NULL,
    "passwordHash" TEXT,
    "googleId" TEXT,
    "fullName" TEXT NOT NULL,
    "phone" TEXT,
    "avatarUrl" TEXT,
    "bio" TEXT,
    "role" "Role" NOT NULL DEFAULT 'STUDENT',
    "status" "UserStatus" NOT NULL DEFAULT 'PENDING',
    "emailVerifiedAt" TIMESTAMP(3),
    "lastLoginAt" TIMESTAMP(3),
    "mentorPublishedAt" TIMESTAMP(3),
    "loginOtpExemptAt" TIMESTAMP(3),
    "loginOtpExemptById" UUID,
    "sessionVersion" INTEGER NOT NULL DEFAULT 0,
    "studentEmail" TEXT,
    "studentUniversityId" UUID,
    "studentVerifiedAt" TIMESTAMP(3),
    "studentVerifiedUntil" TIMESTAMP(3),
    "studentVerificationMethod" "StudentVerificationMethod",
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "deletedAt" TIMESTAMP(3),

    CONSTRAINT "users_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "mentor_profiles" (
    "id" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "title" TEXT,
    "specialization" TEXT,
    "expertise" TEXT[],
    "hiredAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "deletedAt" TIMESTAMP(3),

    CONSTRAINT "mentor_profiles_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ambassador_profiles" (
    "id" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "code" TEXT NOT NULL,
    "commissionPerSubscription" DECIMAL(10,2) NOT NULL DEFAULT 15,
    "totalEarnings" DECIMAL(12,2) NOT NULL DEFAULT 0,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "payoutAccountName" TEXT,
    "payoutBankName" TEXT,
    "payoutIban" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "deletedAt" TIMESTAMP(3),

    CONSTRAINT "ambassador_profiles_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "password_reset_tokens" (
    "id" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "token" TEXT NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "usedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "password_reset_tokens_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "refresh_tokens" (
    "sessionVersion" INTEGER NOT NULL DEFAULT 0,
    "id" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "tokenHash" TEXT NOT NULL,
    "userAgent" TEXT,
    "ipAddress" TEXT,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "revokedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "refresh_tokens_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "mentor_schedules" (
    "id" UUID NOT NULL,
    "mentorId" UUID NOT NULL,
    "title" TEXT NOT NULL,
    "description" TEXT,
    "startAt" TIMESTAMP(3) NOT NULL,
    "endAt" TIMESTAMP(3) NOT NULL,
    "meetingUrl" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "deletedAt" TIMESTAMP(3),

    CONSTRAINT "mentor_schedules_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "mentor_students" (
    "id" UUID NOT NULL,
    "mentorId" UUID NOT NULL,
    "studentId" UUID NOT NULL,
    "assignedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "deletedAt" TIMESTAMP(3),

    CONSTRAINT "mentor_students_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "categories" (
    "id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "description" TEXT,
    "iconUrl" TEXT,
    "parentId" UUID,
    "order" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "deletedAt" TIMESTAMP(3),

    CONSTRAINT "categories_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "courses" (
    "id" UUID NOT NULL,
    "title" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "shortDescription" TEXT,
    "description" TEXT,
    "thumbnailUrl" TEXT,
    "promoVideoUrl" TEXT,
    "price" DECIMAL(10,2) NOT NULL DEFAULT 0,
    "compareAtPrice" DECIMAL(10,2),
    "ambassadorEligible" BOOLEAN NOT NULL DEFAULT true,
    "isFree" BOOLEAN NOT NULL DEFAULT false,
    "level" "CourseLevel" NOT NULL DEFAULT 'BEGINNER',
    "status" "CourseStatus" NOT NULL DEFAULT 'DRAFT',
    "kind" "CourseKind" NOT NULL DEFAULT 'BOOTCAMP',
    "language" TEXT NOT NULL DEFAULT 'ar',
    "durationMinutes" INTEGER NOT NULL DEFAULT 0,
    "categoryId" UUID,
    "createdById" UUID,
    "publishedAt" TIMESTAMP(3),
    "streampayProductId" TEXT,
    "mentorId" UUID,
    "startsAt" TIMESTAMP(3),
    "endsAt" TIMESTAMP(3),
    "seats" INTEGER,
    "enrollmentClosesAt" TIMESTAMP(3),
    "discordUrl" TEXT,
    "deliveryMode" "BootcampDelivery" NOT NULL DEFAULT 'LIVE',
    "comingSoon" BOOLEAN NOT NULL DEFAULT false,
    "features" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "faqs" JSONB NOT NULL DEFAULT '[]',
    "hasCertificate" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "deletedAt" TIMESTAMP(3),

    CONSTRAINT "courses_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "partners" (
    "id" UUID NOT NULL,
    "slug" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "logoUrl" TEXT,
    "websiteUrl" TEXT,
    "bio" TEXT,
    "publishedAt" TIMESTAMP(3),
    "archivedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "partners_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "course_partners" (
    "courseId" UUID NOT NULL,
    "partnerId" UUID NOT NULL,
    "type" "PartnershipType" NOT NULL,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "course_partners_pkey" PRIMARY KEY ("courseId","partnerId")
);

-- CreateTable
CREATE TABLE "modules" (
    "id" UUID NOT NULL,
    "courseId" UUID NOT NULL,
    "title" TEXT NOT NULL,
    "description" TEXT,
    "order" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "deletedAt" TIMESTAMP(3),

    CONSTRAINT "modules_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "lessons" (
    "id" UUID NOT NULL,
    "moduleId" UUID NOT NULL,
    "title" TEXT NOT NULL,
    "description" TEXT,
    "type" "LessonType" NOT NULL DEFAULT 'VIDEO',
    "order" INTEGER NOT NULL DEFAULT 0,
    "isPreview" BOOLEAN NOT NULL DEFAULT false,
    "bunnyVideoId" TEXT,
    "videoUrl" TEXT,
    "durationSeconds" INTEGER NOT NULL DEFAULT 0,
    "content" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "deletedAt" TIMESTAMP(3),

    CONSTRAINT "lessons_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "lesson_resources" (
    "id" UUID NOT NULL,
    "lessonId" UUID NOT NULL,
    "title" TEXT NOT NULL,
    "fileUrl" TEXT NOT NULL,
    "fileType" TEXT,
    "fileSize" INTEGER,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "deletedAt" TIMESTAMP(3),

    CONSTRAINT "lesson_resources_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "lesson_video_uploads" (
    "id" UUID NOT NULL,
    "lessonId" UUID NOT NULL,
    "uploadedById" UUID NOT NULL,
    "bunnyVideoId" TEXT NOT NULL,
    "fileName" TEXT NOT NULL,
    "sizeMb" INTEGER,
    "durationSeconds" INTEGER NOT NULL DEFAULT 0,
    "status" "LessonVideoStatus" NOT NULL DEFAULT 'PENDING',
    "reviewedAt" TIMESTAMP(3),
    "reviewedById" UUID,
    "reviewNote" TEXT,
    "purgedAt" TIMESTAMP(3),
    "cleanupRetryAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "lesson_video_uploads_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "video_upload_intents" (
    "id" UUID NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "cleanupAfter" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "video_upload_intents_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "assignments" (
    "id" UUID NOT NULL,
    "courseId" UUID NOT NULL,
    "lessonId" UUID,
    "title" TEXT NOT NULL,
    "description" TEXT,
    "maxScore" INTEGER NOT NULL DEFAULT 100,
    "dueAt" TIMESTAMP(3),
    "kind" "AssignmentKind" NOT NULL DEFAULT 'HOMEWORK',
    "isRequired" BOOLEAN NOT NULL DEFAULT false,
    "requirements" TEXT,
    "deliverables" TEXT,
    "rubric" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "deletedAt" TIMESTAMP(3),

    CONSTRAINT "assignments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "assignment_submissions" (
    "id" UUID NOT NULL,
    "assignmentId" UUID NOT NULL,
    "studentId" UUID NOT NULL,
    "content" TEXT,
    "fileUrl" TEXT,
    "status" "SubmissionStatus" NOT NULL DEFAULT 'PENDING',
    "score" INTEGER,
    "feedback" TEXT,
    "certificatePassed" BOOLEAN,
    "reviewedById" UUID,
    "submittedAt" TIMESTAMP(3),
    "reviewedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "assignment_submissions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "quizzes" (
    "id" UUID NOT NULL,
    "courseId" UUID NOT NULL,
    "lessonId" UUID,
    "title" TEXT NOT NULL,
    "description" TEXT,
    "passingScore" INTEGER NOT NULL DEFAULT 60,
    "timeLimitMin" INTEGER,
    "maxAttempts" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "deletedAt" TIMESTAMP(3),

    CONSTRAINT "quizzes_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "quiz_questions" (
    "id" UUID NOT NULL,
    "quizId" UUID NOT NULL,
    "type" "QuestionType" NOT NULL DEFAULT 'MCQ',
    "text" TEXT NOT NULL,
    "points" INTEGER NOT NULL DEFAULT 1,
    "order" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "quiz_questions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "quiz_question_options" (
    "id" UUID NOT NULL,
    "questionId" UUID NOT NULL,
    "text" TEXT NOT NULL,
    "isCorrect" BOOLEAN NOT NULL DEFAULT false,
    "order" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "quiz_question_options_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "quiz_attempts" (
    "id" UUID NOT NULL,
    "quizId" UUID NOT NULL,
    "studentId" UUID NOT NULL,
    "attemptNo" INTEGER NOT NULL DEFAULT 1,
    "score" INTEGER,
    "passed" BOOLEAN NOT NULL DEFAULT false,
    "status" "QuizAttemptStatus" NOT NULL DEFAULT 'IN_PROGRESS',
    "startedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "submittedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "quiz_attempts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "quiz_answers" (
    "id" UUID NOT NULL,
    "attemptId" UUID NOT NULL,
    "questionId" UUID NOT NULL,
    "selectedOptionId" UUID,
    "textAnswer" TEXT,
    "isCorrect" BOOLEAN,
    "pointsAwarded" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "quiz_answers_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "enrollments" (
    "activeGrantId" UUID,
    "id" UUID NOT NULL,
    "studentId" UUID NOT NULL,
    "courseId" UUID NOT NULL,
    "mentorId" UUID,
    "status" "EnrollmentStatus" NOT NULL DEFAULT 'ACTIVE',
    "progressPercent" INTEGER NOT NULL DEFAULT 0,
    "enrolledAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "completedAt" TIMESTAMP(3),
    "expiresAt" TIMESTAMP(3),
    "accessStartsAt" TIMESTAMP(3),
    "accessPolicyVersion" TEXT,
    "welcomePending" BOOLEAN NOT NULL DEFAULT false,
    "certificateConfirmedName" TEXT,
    "certificateNameConfirmedAt" TIMESTAMP(3),
    "certificateReadyNotifiedAt" TIMESTAMP(3),
    "certificateManualPending" BOOLEAN NOT NULL DEFAULT false,
    "certificatePendingPdf" BYTEA,
    "certificatePendingUploadedById" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "deletedAt" TIMESTAMP(3),

    CONSTRAINT "enrollments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "access_grants" (
    "syncPending" BOOLEAN NOT NULL DEFAULT false,
    "syncVersion" INTEGER NOT NULL DEFAULT 0,
    "id" UUID NOT NULL,
    "studentId" UUID NOT NULL,
    "courseId" UUID NOT NULL,
    "grantedById" UUID,
    "reason" TEXT NOT NULL,
    "note" TEXT,
    "listPriceSnapshot" DECIMAL(10,2) NOT NULL,
    "enrollmentId" UUID,
    "revokedAt" TIMESTAMP(3),
    "revokedById" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "access_grants_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "lesson_progress" (
    "id" UUID NOT NULL,
    "enrollmentId" UUID NOT NULL,
    "lessonId" UUID NOT NULL,
    "studentId" UUID NOT NULL,
    "status" "ProgressStatus" NOT NULL DEFAULT 'NOT_STARTED',
    "watchedSeconds" INTEGER NOT NULL DEFAULT 0,
    "completedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "lesson_progress_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "payments" (
    "id" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "type" "PaymentType" NOT NULL,
    "status" "PaymentStatus" NOT NULL DEFAULT 'PENDING',
    "provider" "PaymentProvider" NOT NULL DEFAULT 'MOYASAR',
    "amount" DECIMAL(10,2) NOT NULL,
    "currency" TEXT NOT NULL DEFAULT 'SAR',
    "moyasarPaymentId" TEXT,
    "offlineReference" TEXT,
    "offlineTransferredAt" TIMESTAMP(3),
    "courseId" UUID,
    "subscriptionId" UUID,
    "ambassadorCode" TEXT,
    "description" TEXT,
    "metadata" JSONB,
    "paidAt" TIMESTAMP(3),
    "refundedAt" TIMESTAMP(3),
    "settlementPending" BOOLEAN NOT NULL DEFAULT false,
    "settlementRetryAt" TIMESTAMP(3),
    "accessGrantedAt" TIMESTAMP(3),
    "accessRevokedAt" TIMESTAMP(3),
    "receiptSentAt" TIMESTAMP(3),
    "checkoutKey" TEXT,
    "checkoutUrl" TEXT,
    "checkoutExpiresAt" TIMESTAMP(3),
    "checkoutSupersededAt" TIMESTAMP(3),
    "linkDeactivatedAt" TIMESTAMP(3),
    "linkDeactivationError" TEXT,
    "checkoutClosedAt" TIMESTAMP(3),
    "linkCheckAttempts" INTEGER NOT NULL DEFAULT 0,
    "linkCheckNextAt" TIMESTAMP(3),
    "linkCheckLastError" TEXT,
    "linkCheckEscalatedAt" TIMESTAMP(3),
    "earningMentorId" UUID,
    "mentorSharePctSnapshot" DECIMAL(5,2),
    "mentorShareAmount" DECIMAL(10,2),
    "originalAmount" DECIMAL(10,2),
    "discountAmount" DECIMAL(10,2),
    "couponId" UUID,
    "studentDiscountAmount" DECIMAL(10,2),
    "studentDiscountPctSnapshot" DECIMAL(5,2),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "payments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "payment_refund_audits" (
    "id" UUID NOT NULL,
    "paymentId" UUID NOT NULL,
    "actorId" UUID,
    "reason" TEXT NOT NULL,
    "note" TEXT,
    "overridden" BOOLEAN NOT NULL DEFAULT false,
    "outsideWindow" BOOLEAN NOT NULL,
    "bootcampStarted" BOOLEAN NOT NULL,
    "daysSincePayment" INTEGER,
    "progressPercent" INTEGER,
    "watchedSeconds" INTEGER,
    "amount" DECIMAL(10,2) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "payment_refund_audits_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "manual_payment_audits" (
    "id" UUID NOT NULL,
    "paymentId" UUID NOT NULL,
    "actorId" UUID,
    "reference" TEXT NOT NULL,
    "amount" DECIMAL(10,2) NOT NULL,
    "expectedAmount" DECIMAL(10,2),
    "underpayment" BOOLEAN NOT NULL DEFAULT false,
    "transferredAt" TIMESTAMP(3) NOT NULL,
    "note" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "manual_payment_audits_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "payment_link_audits" (
    "id" UUID NOT NULL,
    "paymentId" UUID NOT NULL,
    "providerLinkId" TEXT,
    "mode" TEXT NOT NULL,
    "phase" TEXT NOT NULL,
    "outcome" TEXT NOT NULL,
    "providerStatus" TEXT,
    "amountCollected" DECIMAL(10,2),
    "detail" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "payment_link_audits_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "coupons" (
    "id" UUID NOT NULL,
    "code" TEXT NOT NULL,
    "description" TEXT,
    "type" "CouponType" NOT NULL,
    "value" DECIMAL(10,2) NOT NULL,
    "maxDiscount" DECIMAL(10,2),
    "minAmount" DECIMAL(10,2),
    "scope" "CouponScope" NOT NULL DEFAULT 'ALL',
    "courseIds" UUID[],
    "maxRedemptions" INTEGER,
    "maxPerUser" INTEGER NOT NULL DEFAULT 1,
    "redemptionCount" INTEGER NOT NULL DEFAULT 0,
    "startsAt" TIMESTAMP(3),
    "expiresAt" TIMESTAMP(3),
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdById" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "coupons_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "coupon_redemptions" (
    "id" UUID NOT NULL,
    "couponId" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "paymentId" UUID NOT NULL,
    "discountAmount" DECIMAL(10,2) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "coupon_redemptions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "invoices" (
    "id" UUID NOT NULL,
    "number" TEXT NOT NULL,
    "paymentId" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "sellerName" TEXT NOT NULL,
    "buyerName" TEXT,
    "buyerEmail" TEXT,
    "subtotal" DECIMAL(10,2) NOT NULL,
    "discountAmount" DECIMAL(10,2) NOT NULL DEFAULT 0,
    "total" DECIMAL(10,2) NOT NULL,
    "currency" TEXT NOT NULL DEFAULT 'SAR',
    "issuedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "invoices_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "subscriptions" (
    "id" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "plan" "SubscriptionPlan" NOT NULL,
    "status" "SubscriptionStatus" NOT NULL DEFAULT 'PENDING',
    "amount" DECIMAL(10,2) NOT NULL,
    "currency" TEXT NOT NULL DEFAULT 'SAR',
    "autoRenew" BOOLEAN NOT NULL DEFAULT true,
    "startedAt" TIMESTAMP(3),
    "currentPeriodStart" TIMESTAMP(3),
    "currentPeriodEnd" TIMESTAMP(3),
    "cancelledAt" TIMESTAMP(3),
    "moyasarSubscriptionId" TEXT,
    "ambassadorId" UUID,
    "ambassadorCode" TEXT,
    "referredUserId" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "subscriptions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "referrals" (
    "id" UUID NOT NULL,
    "ambassadorId" UUID NOT NULL,
    "subscriptionId" UUID NOT NULL,
    "referredUserId" UUID,
    "commissionAmount" DECIMAL(10,2) NOT NULL,
    "status" "CommissionStatus" NOT NULL DEFAULT 'PENDING',
    "paidAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "referrals_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ambassador_applications" (
    "id" UUID NOT NULL,
    "userId" UUID,
    "email" TEXT NOT NULL,
    "fullName" TEXT NOT NULL,
    "phone" TEXT,
    "city" TEXT,
    "isAdult" BOOLEAN NOT NULL DEFAULT false,
    "occupation" TEXT,
    "topics" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "platforms" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "primaryLink" TEXT,
    "otherLinks" TEXT,
    "channels" TEXT NOT NULL,
    "followersRange" TEXT,
    "audienceTypes" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "audienceSize" TEXT,
    "etraRelation" TEXT,
    "hasPriorExperience" BOOLEAN NOT NULL DEFAULT false,
    "priorExperience" TEXT,
    "promotionPlan" TEXT,
    "monthlyGoal" TEXT,
    "weeklyHours" TEXT,
    "motivation" TEXT NOT NULL,
    "agreedTerms" BOOLEAN NOT NULL DEFAULT false,
    "status" "AmbassadorApplicationStatus" NOT NULL DEFAULT 'PENDING',
    "reviewNote" TEXT,
    "reviewedById" UUID,
    "reviewedAt" TIMESTAMP(3),
    "shortlisted" BOOLEAN NOT NULL DEFAULT false,
    "rating" INTEGER NOT NULL DEFAULT 0,
    "internalNote" TEXT,
    "triagedById" UUID,
    "triagedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ambassador_applications_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ambassador_sales" (
    "id" UUID NOT NULL,
    "ambassadorId" UUID NOT NULL,
    "paymentId" UUID NOT NULL,
    "buyerId" UUID NOT NULL,
    "courseId" UUID,
    "amount" DECIMAL(10,2) NOT NULL,
    "paidAt" TIMESTAMP(3) NOT NULL,
    "status" "AmbassadorSaleStatus" NOT NULL DEFAULT 'ACTIVE',
    "voidedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ambassador_sales_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ambassador_earnings" (
    "id" UUID NOT NULL,
    "ambassadorId" UUID NOT NULL,
    "period" TEXT NOT NULL,
    "qualifiedSales" INTEGER NOT NULL,
    "amount" DECIMAL(10,2) NOT NULL,
    "tiersSnapshot" JSONB,
    "noticeSentAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ambassador_earnings_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ambassador_payouts" (
    "id" UUID NOT NULL,
    "ambassadorId" UUID NOT NULL,
    "amount" DECIMAL(12,2) NOT NULL,
    "currency" TEXT NOT NULL DEFAULT 'SAR',
    "status" "PayoutStatus" NOT NULL DEFAULT 'PENDING',
    "reference" TEXT,
    "accountName" TEXT,
    "bankName" TEXT,
    "iban" TEXT,
    "note" TEXT,
    "periodStart" TIMESTAMP(3),
    "periodEnd" TIMESTAMP(3),
    "paidAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ambassador_payouts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "certificates" (
    "id" UUID NOT NULL,
    "studentId" UUID NOT NULL,
    "courseId" UUID NOT NULL,
    "enrollmentId" UUID NOT NULL,
    "certificateNumber" TEXT NOT NULL,
    "verificationCode" TEXT NOT NULL,
    "pdfUrl" TEXT,
    "status" "CertificateStatus" NOT NULL DEFAULT 'ISSUED',
    "issuedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "revokedAt" TIMESTAMP(3),
    "templateSnapshot" JSONB,
    "documentSnapshot" JSONB,
    "attachedPdf" BYTEA,
    "source" TEXT NOT NULL DEFAULT 'GENERATED',
    "uploadedById" UUID,
    "emailedAt" TIMESTAMP(3),
    "partnersSnapshot" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "certificates_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "certificate_templates" (
    "id" UUID NOT NULL,
    "courseId" UUID NOT NULL,
    "backgroundUrl" TEXT NOT NULL,
    "backgroundKey" TEXT NOT NULL,
    "width" INTEGER NOT NULL,
    "height" INTEGER NOT NULL,
    "fields" JSONB NOT NULL,
    "createdById" UUID NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "certificate_templates_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "blog_categories" (
    "id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "description" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "deletedAt" TIMESTAMP(3),

    CONSTRAINT "blog_categories_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "blog_posts" (
    "id" UUID NOT NULL,
    "authorId" UUID,
    "categoryId" UUID,
    "title" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "excerpt" TEXT,
    "content" TEXT NOT NULL,
    "coverImageUrl" TEXT,
    "blocks" JSONB,
    "status" "PostStatus" NOT NULL DEFAULT 'DRAFT',
    "viewCount" INTEGER NOT NULL DEFAULT 0,
    "publishedAt" TIMESTAMP(3),
    "isFeatured" BOOLEAN NOT NULL DEFAULT false,
    "submittedAt" TIMESTAMP(3),
    "reviewNote" TEXT,
    "reviewedById" UUID,
    "reviewedAt" TIMESTAMP(3),
    "revision" JSONB,
    "revisionSubmittedAt" TIMESTAMP(3),
    "revisionNote" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "deletedAt" TIMESTAMP(3),

    CONSTRAINT "blog_posts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "blog_tags" (
    "id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "blog_tags_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "blog_post_tags" (
    "postId" UUID NOT NULL,
    "tagId" UUID NOT NULL,

    CONSTRAINT "blog_post_tags_pkey" PRIMARY KEY ("postId","tagId")
);

-- CreateTable
CREATE TABLE "blog_comments" (
    "id" UUID NOT NULL,
    "postId" UUID NOT NULL,
    "userId" UUID,
    "parentId" UUID,
    "content" TEXT NOT NULL,
    "isApproved" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "deletedAt" TIMESTAMP(3),

    CONSTRAINT "blog_comments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "notifications" (
    "id" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "type" "NotificationType" NOT NULL DEFAULT 'SYSTEM',
    "title" TEXT NOT NULL,
    "message" TEXT NOT NULL,
    "data" JSONB,
    "isRead" BOOLEAN NOT NULL DEFAULT false,
    "readAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "dedupeKey" TEXT,

    CONSTRAINT "notifications_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "wallets" (
    "id" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "balance" DECIMAL(12,2) NOT NULL DEFAULT 0,
    "currency" TEXT NOT NULL DEFAULT 'SAR',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "wallets_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "wallet_transactions" (
    "id" UUID NOT NULL,
    "walletId" UUID NOT NULL,
    "type" "WalletTxnType" NOT NULL,
    "amount" DECIMAL(12,2) NOT NULL,
    "description" TEXT,
    "referenceId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "wallet_transactions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "settings" (
    "id" UUID NOT NULL,
    "key" TEXT NOT NULL,
    "value" JSONB NOT NULL,
    "group" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "settings_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "email_otps" (
    "id" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "purpose" "OtpPurpose" NOT NULL,
    "codeHash" TEXT NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "consumedAt" TIMESTAMP(3),
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "email_otps_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "support_tickets" (
    "id" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "assignedToId" UUID,
    "subject" TEXT NOT NULL,
    "category" "SupportCategory" NOT NULL DEFAULT 'TECHNICAL',
    "priority" "SupportPriority" NOT NULL DEFAULT 'MEDIUM',
    "status" "SupportStatus" NOT NULL DEFAULT 'OPEN',
    "lastReplyAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "closedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "support_tickets_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "support_messages" (
    "id" UUID NOT NULL,
    "ticketId" UUID NOT NULL,
    "authorId" UUID NOT NULL,
    "body" TEXT NOT NULL,
    "isStaff" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "support_messages_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "suggestions" (
    "id" UUID NOT NULL,
    "userId" UUID,
    "name" TEXT,
    "email" TEXT,
    "message" TEXT NOT NULL,
    "status" "SuggestionStatus" NOT NULL DEFAULT 'NEW',
    "adminNote" TEXT,
    "reviewedAt" TIMESTAMP(3),
    "reviewedById" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "suggestions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "announcements" (
    "id" UUID NOT NULL,
    "title" TEXT NOT NULL,
    "body" TEXT NOT NULL,
    "audience" "AnnouncementAudience" NOT NULL DEFAULT 'ALL',
    "externalAudience" BOOLEAN NOT NULL DEFAULT false,
    "externalRecipients" JSONB NOT NULL DEFAULT '[]',
    "isPublished" BOOLEAN NOT NULL DEFAULT false,
    "publishedAt" TIMESTAMP(3),
    "expiresAt" TIMESTAMP(3),
    "notifiedCount" INTEGER NOT NULL DEFAULT 0,
    "emailedCount" INTEGER NOT NULL DEFAULT 0,
    "createdById" UUID,
    "notifyInApp" BOOLEAN NOT NULL DEFAULT true,
    "sendEmail" BOOLEAN NOT NULL DEFAULT false,
    "imageUrls" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "ctaLabel" TEXT,
    "ctaUrl" TEXT,
    "emailSubject" TEXT,
    "preheader" TEXT,
    "personalize" BOOLEAN NOT NULL DEFAULT true,
    "featuredCourseId" UUID,
    "excludeEnrolled" BOOLEAN NOT NULL DEFAULT true,
    "scheduledAt" TIMESTAMP(3),
    "lastTestSentAt" TIMESTAMP(3),
    "emailQueuedCount" INTEGER NOT NULL DEFAULT 0,
    "emailFailedCount" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "announcements_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "announcement_deliveries" (
    "id" UUID NOT NULL,
    "announcementId" UUID NOT NULL,
    "userId" UUID,
    "recipientEmail" TEXT,
    "recipientName" TEXT,
    "status" "AnnouncementDeliveryStatus" NOT NULL DEFAULT 'PENDING',
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "nextAttemptAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lastError" TEXT,
    "sentAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "announcement_deliveries_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "external_marketing_opt_outs" (
    "email" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "external_marketing_opt_outs_pkey" PRIMARY KEY ("email")
);

-- CreateTable
CREATE TABLE "live_sessions" (
    "id" UUID NOT NULL,
    "mentorId" UUID NOT NULL,
    "courseId" UUID,
    "scheduleId" UUID,
    "title" TEXT NOT NULL,
    "description" TEXT,
    "kind" "SessionKind" NOT NULL DEFAULT 'ONE_ON_ONE',
    "status" "SessionStatus" NOT NULL DEFAULT 'SCHEDULED',
    "startAt" TIMESTAMP(3) NOT NULL,
    "endAt" TIMESTAMP(3) NOT NULL,
    "meetingUrl" TEXT,
    "capacity" INTEGER NOT NULL DEFAULT 1,
    "summary" TEXT,
    "recordingUrl" TEXT,
    "remindedDayBeforeAt" TIMESTAMP(3),
    "remindedBeforeStartAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "deletedAt" TIMESTAMP(3),

    CONSTRAINT "live_sessions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "session_participants" (
    "id" UUID NOT NULL,
    "sessionId" UUID NOT NULL,
    "studentId" UUID NOT NULL,
    "goals" TEXT,
    "attended" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "session_participants_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "session_action_items" (
    "id" UUID NOT NULL,
    "sessionId" UUID NOT NULL,
    "text" TEXT NOT NULL,
    "done" BOOLEAN NOT NULL DEFAULT false,
    "order" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "session_action_items_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "forum_categories" (
    "id" UUID NOT NULL,
    "courseId" UUID,
    "name" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "description" TEXT,
    "order" INTEGER NOT NULL DEFAULT 0,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "deletedAt" TIMESTAMP(3),

    CONSTRAINT "forum_categories_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "forum_threads" (
    "id" UUID NOT NULL,
    "categoryId" UUID NOT NULL,
    "authorId" UUID NOT NULL,
    "title" TEXT NOT NULL,
    "body" TEXT NOT NULL,
    "status" "ThreadStatus" NOT NULL DEFAULT 'OPEN',
    "isPinned" BOOLEAN NOT NULL DEFAULT false,
    "viewCount" INTEGER NOT NULL DEFAULT 0,
    "replyCount" INTEGER NOT NULL DEFAULT 0,
    "lastReplyAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "deletedAt" TIMESTAMP(3),

    CONSTRAINT "forum_threads_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "forum_replies" (
    "id" UUID NOT NULL,
    "threadId" UUID NOT NULL,
    "authorId" UUID NOT NULL,
    "parentId" UUID,
    "body" TEXT NOT NULL,
    "isAnswer" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "deletedAt" TIMESTAMP(3),

    CONSTRAINT "forum_replies_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "conversations" (
    "id" UUID NOT NULL,
    "subject" TEXT,
    "lastMessageAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "deletedAt" TIMESTAMP(3),

    CONSTRAINT "conversations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "conversation_participants" (
    "id" UUID NOT NULL,
    "conversationId" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "lastReadAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "conversation_participants_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "messages" (
    "id" UUID NOT NULL,
    "conversationId" UUID NOT NULL,
    "senderId" UUID NOT NULL,
    "body" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "deletedAt" TIMESTAMP(3),

    CONSTRAINT "messages_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "mentor_application_cvs" (
    "applicationId" UUID NOT NULL,
    "data" BYTEA NOT NULL,

    CONSTRAINT "mentor_application_cvs_pkey" PRIMARY KEY ("applicationId")
);

-- CreateTable
CREATE TABLE "mentor_applications" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "fullName" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "phone" TEXT,
    "domain" TEXT NOT NULL,
    "yearsOfExperience" INTEGER NOT NULL,
    "city" TEXT,
    "qualification" TEXT,
    "weeklyHours" INTEGER,
    "topics" TEXT,
    "teachingExperience" TEXT,
    "cvFileName" TEXT,
    "shortlisted" BOOLEAN NOT NULL DEFAULT false,
    "rating" INTEGER NOT NULL DEFAULT 0,
    "internalNote" TEXT,
    "triagedById" UUID,
    "triagedAt" TIMESTAMP(3),
    "link" TEXT,
    "bio" TEXT NOT NULL,
    "status" "MentorApplicationStatus" NOT NULL DEFAULT 'PENDING',
    "reviewedAt" TIMESTAMP(3),
    "reviewedById" UUID,
    "reviewNote" TEXT,
    "createdUserId" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "mentor_applications_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "badges" (
    "id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "description" TEXT,
    "icon" TEXT,
    "category" TEXT,
    "rarity" "BadgeRarity" NOT NULL DEFAULT 'COMMON',
    "active" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "deletedAt" TIMESTAMP(3),

    CONSTRAINT "badges_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "badge_rules" (
    "id" UUID NOT NULL,
    "badgeId" UUID NOT NULL,
    "eventType" "BadgeEventType" NOT NULL,
    "conditionType" "BadgeConditionType" NOT NULL,
    "operator" "BadgeOperator" NOT NULL DEFAULT 'GTE',
    "conditionValue" TEXT NOT NULL,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "badge_rules_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "user_badges" (
    "id" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "badgeId" UUID NOT NULL,
    "awardedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "awardReason" TEXT,
    "sourceEventId" TEXT,

    CONSTRAINT "user_badges_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "badge_events" (
    "id" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "eventType" "BadgeEventType" NOT NULL,
    "eventData" JSONB,
    "result" "BadgeEvaluationResult" NOT NULL,
    "badgeId" UUID,
    "sourceEventId" TEXT,
    "detail" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "badge_events_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "universities" (
    "id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "acceptedDomains" TEXT[],
    "active" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "deletedAt" TIMESTAMP(3),

    CONSTRAINT "universities_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "student_email_otps" (
    "id" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "universityId" UUID NOT NULL,
    "universityEmail" TEXT NOT NULL,
    "codeHash" TEXT NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "consumedAt" TIMESTAMP(3),
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "student_email_otps_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "student_proof_requests" (
    "id" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "universityId" UUID,
    "universityNameRaw" TEXT,
    "universityEmail" TEXT,
    "proofUrl" TEXT,
    "status" "StudentProofStatus" NOT NULL DEFAULT 'PENDING',
    "reviewedAt" TIMESTAMP(3),
    "reviewedById" UUID,
    "reviewNote" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "student_proof_requests_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "student_proof_files" (
    "requestId" UUID NOT NULL,
    "contentType" TEXT NOT NULL,
    "data" BYTEA NOT NULL,

    CONSTRAINT "student_proof_files_pkey" PRIMARY KEY ("requestId")
);

-- CreateTable
CREATE TABLE "student_verification_audits" (
    "id" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "action" "StudentVerificationAction" NOT NULL,
    "universityEmail" TEXT,
    "universityId" UUID,
    "success" BOOLEAN NOT NULL,
    "detail" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "student_verification_audits_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "bootcamp_admin_audits" (
    "id" UUID NOT NULL,
    "courseId" UUID NOT NULL,
    "actorId" UUID NOT NULL,
    "studentId" UUID,
    "action" "BootcampAdminAction" NOT NULL,
    "reason" TEXT NOT NULL,
    "metadata" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "bootcamp_admin_audits_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "lifecycle_messages" (
    "id" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "enrollmentId" UUID,
    "kind" TEXT NOT NULL,
    "category" "LifecycleCategory" NOT NULL,
    "dedupeKey" TEXT NOT NULL,
    "data" JSONB NOT NULL DEFAULT '{}',
    "status" "LifecycleMessageStatus" NOT NULL DEFAULT 'SCHEDULED',
    "scheduledAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "leaseToken" TEXT,
    "leaseUntil" TIMESTAMP(3),
    "dispatchStartedAt" TIMESTAMP(3),
    "lastError" TEXT,
    "acceptedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "lifecycle_messages_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "lifecycle_preferences" (
    "userId" UUID NOT NULL,
    "reminders" BOOLEAN NOT NULL DEFAULT true,
    "motivation" BOOLEAN NOT NULL DEFAULT true,
    "news" BOOLEAN NOT NULL DEFAULT true,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "lifecycle_preferences_pkey" PRIMARY KEY ("userId")
);

-- CreateTable
CREATE TABLE "lifecycle_rules" (
    "kind" TEXT NOT NULL,
    "enabled" BOOLEAN NOT NULL DEFAULT true,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "lifecycle_rules_pkey" PRIMARY KEY ("kind")
);

-- CreateTable
CREATE TABLE "lifecycle_audits" (
    "id" UUID NOT NULL,
    "actorId" UUID,
    "action" TEXT NOT NULL,
    "target" TEXT NOT NULL,
    "reason" TEXT NOT NULL,
    "data" JSONB NOT NULL DEFAULT '{}',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "lifecycle_audits_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "lifecycle_state" (
    "key" TEXT NOT NULL,
    "startedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "lifecycle_state_pkey" PRIMARY KEY ("key")
);

-- CreateTable
CREATE TABLE "discord_accounts" (
    "id" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "discordUserId" TEXT NOT NULL,
    "username" TEXT NOT NULL,
    "globalName" TEXT,
    "avatarHash" TEXT,
    "connectedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "discord_accounts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "bootcamp_discord_configs" (
    "id" UUID NOT NULL,
    "courseId" UUID NOT NULL,
    "enabled" BOOLEAN NOT NULL DEFAULT false,
    "guildId" TEXT NOT NULL,
    "roleId" TEXT NOT NULL,
    "liveChannelId" TEXT NOT NULL,
    "updatedById" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "bootcamp_discord_configs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "discord_role_grants" (
    "id" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "courseId" UUID NOT NULL,
    "discordUserId" TEXT NOT NULL,
    "guildId" TEXT NOT NULL,
    "roleId" TEXT NOT NULL,
    "action" "DiscordRoleAction" NOT NULL,
    "status" "DiscordSyncStatus" NOT NULL DEFAULT 'PENDING',
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "lastErrorCode" TEXT,
    "lastErrorAt" TIMESTAMP(3),
    "nextAttemptAt" TIMESTAMP(3),
    "syncedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "discord_role_grants_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "discord_oauth_states" (
    "id" UUID NOT NULL,
    "stateHash" TEXT NOT NULL,
    "userId" UUID NOT NULL,
    "courseId" UUID,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "consumedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "discord_oauth_states_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "guidance_tracks" (
    "id" UUID NOT NULL,
    "slug" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "family" "GuidanceTrackFamily" NOT NULL,
    "summary" TEXT,
    "enrollmentCapacity" INTEGER,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "deletedAt" TIMESTAMP(3),

    CONSTRAINT "guidance_tracks_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "guidance_skills" (
    "id" UUID NOT NULL,
    "slug" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "deletedAt" TIMESTAMP(3),

    CONSTRAINT "guidance_skills_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "guidance_track_versions" (
    "id" UUID NOT NULL,
    "trackId" UUID NOT NULL,
    "version" INTEGER NOT NULL,
    "status" "GuidanceContentStatus" NOT NULL DEFAULT 'DRAFT',
    "changeNote" TEXT,
    "requirements" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "reviewNote" TEXT,
    "createdById" UUID,
    "submittedAt" TIMESTAMP(3),
    "approvedById" UUID,
    "approvedAt" TIMESTAMP(3),
    "publishedAt" TIMESTAMP(3),
    "deprecatedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "guidance_track_versions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "guidance_track_levels" (
    "id" UUID NOT NULL,
    "versionId" UUID NOT NULL,
    "key" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "description" TEXT,
    "position" INTEGER NOT NULL,

    CONSTRAINT "guidance_track_levels_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "guidance_track_skills" (
    "id" UUID NOT NULL,
    "versionId" UUID NOT NULL,
    "skillId" UUID NOT NULL,
    "levelId" UUID,
    "targetLevel" INTEGER NOT NULL,
    "position" INTEGER NOT NULL,

    CONSTRAINT "guidance_track_skills_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "guidance_skill_prerequisites" (
    "id" UUID NOT NULL,
    "versionId" UUID NOT NULL,
    "skillId" UUID NOT NULL,
    "requiresSkillId" UUID NOT NULL,

    CONSTRAINT "guidance_skill_prerequisites_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "guidance_rubrics" (
    "id" UUID NOT NULL,
    "versionId" UUID NOT NULL,
    "key" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "passingScore" INTEGER NOT NULL,

    CONSTRAINT "guidance_rubrics_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "guidance_rubric_criteria" (
    "id" UUID NOT NULL,
    "rubricId" UUID NOT NULL,
    "title" TEXT NOT NULL,
    "description" TEXT,
    "weight" INTEGER NOT NULL,
    "isCritical" BOOLEAN NOT NULL DEFAULT false,
    "position" INTEGER NOT NULL,

    CONSTRAINT "guidance_rubric_criteria_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "guidance_milestones" (
    "id" UUID NOT NULL,
    "versionId" UUID NOT NULL,
    "key" TEXT NOT NULL,
    "levelId" UUID,
    "position" INTEGER NOT NULL,
    "title" TEXT NOT NULL,
    "problem" TEXT NOT NULL,
    "expectedOutput" TEXT NOT NULL,
    "concept" TEXT,
    "demo" TEXT,
    "practice" TEXT,
    "acceptanceCriteria" TEXT NOT NULL,
    "mentorInsight" TEXT,
    "estimatedHours" INTEGER NOT NULL,
    "evidenceTypes" "GuidanceEvidenceType"[],
    "rubricId" UUID,
    "isRequired" BOOLEAN NOT NULL DEFAULT true,
    "resources" JSONB NOT NULL DEFAULT '[]',

    CONSTRAINT "guidance_milestones_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "guidance_milestone_skills" (
    "milestoneId" UUID NOT NULL,
    "skillId" UUID NOT NULL,

    CONSTRAINT "guidance_milestone_skills_pkey" PRIMARY KEY ("milestoneId","skillId")
);

-- CreateTable
CREATE TABLE "guidance_challenges" (
    "id" UUID NOT NULL,
    "milestoneId" UUID NOT NULL,
    "key" TEXT NOT NULL,
    "position" INTEGER NOT NULL,
    "title" TEXT NOT NULL,
    "prompt" TEXT NOT NULL,
    "evidenceTypes" "GuidanceEvidenceType"[],
    "rubricId" UUID,
    "isBaseline" BOOLEAN NOT NULL DEFAULT false,

    CONSTRAINT "guidance_challenges_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "guidance_audits" (
    "id" UUID NOT NULL,
    "actorId" UUID NOT NULL,
    "action" TEXT NOT NULL,
    "entityType" TEXT NOT NULL,
    "entityId" UUID NOT NULL,
    "reason" TEXT,
    "metadata" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "guidance_audits_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "guidance_questions" (
    "id" UUID NOT NULL,
    "kind" "GuidanceQuestionKind" NOT NULL,
    "skillId" UUID,
    "difficulty" INTEGER,
    "variantGroup" TEXT NOT NULL,
    "prompt" TEXT NOT NULL,
    "options" JSONB NOT NULL,
    "archivedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "guidance_questions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "guidance_assessment_attempts" (
    "id" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "status" "GuidanceAttemptStatus" NOT NULL DEFAULT 'IN_PROGRESS',
    "stage" "GuidanceAttemptStage" NOT NULL,
    "rulesVersion" TEXT NOT NULL,
    "goal" TEXT NOT NULL,
    "background" TEXT NOT NULL,
    "weeklyHours" INTEGER NOT NULL,
    "targetRole" TEXT,
    "chosenTrackId" UUID,
    "recommendedTrackId" UUID,
    "trackVersionId" UUID,
    "questions" JSONB NOT NULL DEFAULT '[]',
    "startedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "completedAt" TIMESTAMP(3),
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "guidance_assessment_attempts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "guidance_assessment_answers" (
    "attemptId" UUID NOT NULL,
    "questionId" UUID NOT NULL,
    "optionKey" TEXT NOT NULL,
    "answeredAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "guidance_assessment_answers_pkey" PRIMARY KEY ("attemptId","questionId")
);

-- CreateTable
CREATE TABLE "guidance_assessment_results" (
    "id" UUID NOT NULL,
    "attemptId" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "trackVersionId" UUID NOT NULL,
    "rulesVersion" TEXT NOT NULL,
    "recommendedLevelKey" TEXT,
    "skills" JSONB NOT NULL,
    "brief" JSONB NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "guidance_assessment_results_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "guidance_intro_slots" (
    "id" UUID NOT NULL,
    "hostId" UUID NOT NULL,
    "startAt" TIMESTAMP(3) NOT NULL,
    "endAt" TIMESTAMP(3) NOT NULL,
    "meetingUrl" TEXT NOT NULL,
    "createdById" UUID NOT NULL,
    "cancelledAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "guidance_intro_slots_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "guidance_intro_bookings" (
    "id" UUID NOT NULL,
    "slotId" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "status" "GuidanceIntroStatus" NOT NULL DEFAULT 'BOOKED',
    "reason" TEXT NOT NULL,
    "outcome" "GuidanceIntroOutcome",
    "outcomeNotes" TEXT,
    "markedById" UUID,
    "cancelledAt" TIMESTAMP(3),
    "markedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "guidance_intro_bookings_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "guidance_packages" (
    "id" UUID NOT NULL,
    "slug" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "tier" "GuidancePackageTier" NOT NULL,
    "description" TEXT,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "archivedAt" TIMESTAMP(3),

    CONSTRAINT "guidance_packages_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "guidance_package_versions" (
    "id" UUID NOT NULL,
    "packageId" UUID NOT NULL,
    "version" INTEGER NOT NULL,
    "status" "GuidancePackageVersionStatus" NOT NULL DEFAULT 'DRAFT',
    "price" DECIMAL(10,2) NOT NULL,
    "currency" TEXT NOT NULL DEFAULT 'SAR',
    "durationWeeks" INTEGER NOT NULL,
    "summary" TEXT NOT NULL,
    "outcome" TEXT NOT NULL,
    "entitlements" JSONB NOT NULL,
    "createdById" UUID NOT NULL,
    "publishedById" UUID,
    "publishedAt" TIMESTAMP(3),
    "retiredAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "guidance_package_versions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "guidance_enrollments" (
    "id" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "trackId" UUID NOT NULL,
    "trackVersionId" UUID NOT NULL,
    "packageId" UUID NOT NULL,
    "packageVersionId" UUID NOT NULL,
    "assessmentResultId" UUID,
    "status" "GuidanceEnrollmentStatus" NOT NULL DEFAULT 'PENDING_PAYMENT',
    "checkoutKey" TEXT,
    "entitlementSnapshot" JSONB NOT NULL,
    "holdExpiresAt" TIMESTAMP(3),
    "paidAt" TIMESTAMP(3),
    "startsAt" TIMESTAMP(3),
    "endsAt" TIMESTAMP(3),
    "cancelledAt" TIMESTAMP(3),
    "cancelReason" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "guidance_enrollments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "guidance_enrollment_payments" (
    "id" UUID NOT NULL,
    "enrollmentId" UUID NOT NULL,
    "paymentId" UUID NOT NULL,
    "purpose" "GuidancePaymentPurpose" NOT NULL,
    "amount" DECIMAL(10,2) NOT NULL,
    "status" "GuidanceEnrollmentPaymentStatus" NOT NULL DEFAULT 'PENDING',
    "idempotencyKey" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "guidance_enrollment_payments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "guidance_entitlement_balances" (
    "id" UUID NOT NULL,
    "enrollmentId" UUID NOT NULL,
    "key" TEXT NOT NULL,
    "granted" INTEGER NOT NULL DEFAULT 0,
    "reserved" INTEGER NOT NULL DEFAULT 0,
    "consumed" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "guidance_entitlement_balances_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "guidance_credit_ledger" (
    "id" UUID NOT NULL,
    "enrollmentId" UUID NOT NULL,
    "balanceId" UUID NOT NULL,
    "key" TEXT NOT NULL,
    "type" "GuidanceLedgerEntryType" NOT NULL,
    "quantity" INTEGER NOT NULL,
    "idempotencyKey" TEXT NOT NULL,
    "reservationId" UUID,
    "reason" TEXT,
    "actorId" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "guidance_credit_ledger_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "guidance_waitlist_entries" (
    "id" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "trackId" UUID NOT NULL,
    "packageId" UUID,
    "status" "GuidanceWaitlistStatus" NOT NULL DEFAULT 'WAITING',
    "notifiedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "guidance_waitlist_entries_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "knowledge_entries" (
    "id" UUID NOT NULL,
    "key" TEXT NOT NULL,
    "locale" TEXT NOT NULL DEFAULT 'ar',
    "category" "KnowledgeCategory" NOT NULL,
    "sensitivity" "KnowledgeSensitivity" NOT NULL,
    "publishedRevisionId" UUID,
    "divergedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "knowledge_entries_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "knowledge_revisions" (
    "id" UUID NOT NULL,
    "entryId" UUID NOT NULL,
    "version" INTEGER NOT NULL,
    "title" TEXT NOT NULL,
    "body" TEXT NOT NULL,
    "sourceKind" "KnowledgeSourceKind" NOT NULL,
    "sourceUrl" TEXT,
    "sourceRef" TEXT,
    "contentHash" TEXT NOT NULL,
    "status" "KnowledgeRevisionStatus" NOT NULL DEFAULT 'DRAFT',
    "authorId" UUID,
    "approvedById" UUID,
    "approvedAt" TIMESTAMP(3),
    "publishedAt" TIMESTAMP(3),
    "lastVerifiedAt" TIMESTAMP(3),
    "contentFlags" TEXT[],
    "acknowledgedFlags" TEXT[],
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "knowledge_revisions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "knowledge_audit_events" (
    "id" UUID NOT NULL,
    "entryId" UUID,
    "revisionId" UUID,
    "action" "KnowledgeAuditAction" NOT NULL,
    "actorId" UUID,
    "detail" JSONB NOT NULL DEFAULT '{}',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "knowledge_audit_events_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "student_wallets" (
    "id" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "currency" TEXT NOT NULL DEFAULT 'SAR',
    "status" TEXT NOT NULL DEFAULT 'ACTIVE',
    "version" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "student_wallets_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "student_wallet_accounts" (
    "id" UUID NOT NULL,
    "walletId" UUID NOT NULL,
    "category" TEXT NOT NULL,
    "bucket" TEXT NOT NULL,
    "balanceMinor" BIGINT NOT NULL DEFAULT 0,

    CONSTRAINT "student_wallet_accounts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "student_wallet_journals" (
    "id" UUID NOT NULL,
    "sequence" BIGSERIAL NOT NULL,
    "walletId" UUID NOT NULL,
    "businessKey" TEXT NOT NULL,
    "fingerprint" TEXT NOT NULL,
    "transactionId" BIGINT NOT NULL DEFAULT txid_current(),
    "type" TEXT NOT NULL,
    "sourceId" TEXT NOT NULL,
    "reason" TEXT NOT NULL,
    "actorId" UUID,
    "amountMinor" BIGINT NOT NULL,
    "signedAmountMinor" BIGINT NOT NULL,
    "balanceAfterMinor" BIGINT NOT NULL,
    "result" JSONB NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "student_wallet_journals_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "student_wallet_postings" (
    "id" UUID NOT NULL,
    "journalId" UUID NOT NULL,
    "accountId" UUID NOT NULL,
    "debitMinor" BIGINT NOT NULL DEFAULT 0,
    "creditMinor" BIGINT NOT NULL DEFAULT 0,

    CONSTRAINT "student_wallet_postings_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "student_wallet_lots" (
    "id" UUID NOT NULL,
    "walletId" UUID NOT NULL,
    "category" TEXT NOT NULL,
    "sourceId" TEXT NOT NULL,
    "originalMinor" BIGINT NOT NULL,
    "availableMinor" BIGINT NOT NULL,
    "reservedMinor" BIGINT NOT NULL DEFAULT 0,
    "pendingMinor" BIGINT NOT NULL DEFAULT 0,
    "consumedMinor" BIGINT NOT NULL DEFAULT 0,
    "availableAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expiresAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "student_wallet_lots_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "student_wallet_lot_allocations" (
    "id" UUID NOT NULL,
    "lotId" UUID NOT NULL,
    "journalId" UUID NOT NULL,
    "holdId" UUID,
    "amountMinor" BIGINT NOT NULL,
    "kind" TEXT NOT NULL,

    CONSTRAINT "student_wallet_lot_allocations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "student_wallet_holds" (
    "id" UUID NOT NULL,
    "walletId" UUID NOT NULL,
    "sourceId" TEXT NOT NULL,
    "amountMinor" BIGINT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'RESERVED',
    "nextReviewAt" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "student_wallet_holds_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "student_wallet_adjustments" (
    "id" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "requestedById" UUID NOT NULL,
    "approvedById" UUID,
    "businessKey" TEXT NOT NULL,
    "fingerprint" TEXT NOT NULL,
    "direction" TEXT NOT NULL,
    "category" TEXT NOT NULL,
    "amountMinor" BIGINT NOT NULL,
    "reason" TEXT NOT NULL,
    "reference" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'PENDING',
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "approvedAt" TIMESTAMP(3),
    "journalId" UUID,

    CONSTRAINT "student_wallet_adjustments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "student_wallet_audit" (
    "id" UUID NOT NULL,
    "actorId" UUID,
    "userId" UUID,
    "action" TEXT NOT NULL,
    "reason" TEXT NOT NULL,
    "data" JSONB NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "student_wallet_audit_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "student_wallet_reconciliations" (
    "id" UUID NOT NULL,
    "walletId" UUID NOT NULL,
    "passed" BOOLEAN NOT NULL,
    "differences" JSONB NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "student_wallet_reconciliations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "student_wallet_orders" (
    "id" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "courseId" UUID NOT NULL,
    "paymentId" UUID,
    "totalMinor" BIGINT NOT NULL,
    "walletMinor" BIGINT NOT NULL,
    "externalMinor" BIGINT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'PENDING',
    "snapshot" JSONB NOT NULL,
    "idempotencyKey" TEXT NOT NULL,
    "holdId" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "student_wallet_orders_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "student_wallet_policy_changes" (
    "id" UUID NOT NULL,
    "requestedById" UUID NOT NULL,
    "approvedById" UUID,
    "values" JSONB NOT NULL,
    "reason" TEXT NOT NULL,
    "evidenceReference" TEXT,
    "status" TEXT NOT NULL DEFAULT 'PENDING',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "approvedAt" TIMESTAMP(3),

    CONSTRAINT "student_wallet_policy_changes_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "student_wallet_outbox" (
    "id" UUID NOT NULL,
    "businessKey" TEXT NOT NULL,
    "userId" UUID NOT NULL,
    "type" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "message" TEXT NOT NULL,
    "deliveredAt" TIMESTAMP(3),
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "nextAttemptAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "student_wallet_outbox_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "student_wallet_cashback_awards" (
    "id" UUID NOT NULL,
    "walletId" UUID NOT NULL,
    "sourceId" TEXT NOT NULL,
    "eligibleExternalMinor" BIGINT NOT NULL,
    "rateBps" INTEGER NOT NULL,
    "capMinor" BIGINT,
    "amountMinor" BIGINT NOT NULL,
    "reversedMinor" BIGINT NOT NULL DEFAULT 0,
    "recoveryMinor" BIGINT NOT NULL DEFAULT 0,
    "availableAt" TIMESTAMP(3) NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'PENDING',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "student_wallet_cashback_awards_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "users_email_key" ON "users"("email");

-- CreateIndex
CREATE UNIQUE INDEX "users_googleId_key" ON "users"("googleId");

-- CreateIndex
CREATE UNIQUE INDEX "users_studentEmail_key" ON "users"("studentEmail");

-- CreateIndex
CREATE INDEX "users_role_idx" ON "users"("role");

-- CreateIndex
CREATE INDEX "users_status_idx" ON "users"("status");

-- CreateIndex
CREATE INDEX "users_deletedAt_idx" ON "users"("deletedAt");

-- CreateIndex
CREATE INDEX "users_studentVerifiedUntil_idx" ON "users"("studentVerifiedUntil");

-- CreateIndex
CREATE UNIQUE INDEX "mentor_profiles_userId_key" ON "mentor_profiles"("userId");

-- CreateIndex
CREATE UNIQUE INDEX "ambassador_profiles_userId_key" ON "ambassador_profiles"("userId");

-- CreateIndex
CREATE UNIQUE INDEX "ambassador_profiles_code_key" ON "ambassador_profiles"("code");

-- CreateIndex
CREATE INDEX "ambassador_profiles_code_idx" ON "ambassador_profiles"("code");

-- CreateIndex
CREATE INDEX "ambassador_profiles_isActive_idx" ON "ambassador_profiles"("isActive");

-- CreateIndex
CREATE UNIQUE INDEX "password_reset_tokens_token_key" ON "password_reset_tokens"("token");

-- CreateIndex
CREATE INDEX "password_reset_tokens_userId_idx" ON "password_reset_tokens"("userId");

-- CreateIndex
CREATE INDEX "password_reset_tokens_token_idx" ON "password_reset_tokens"("token");

-- CreateIndex
CREATE UNIQUE INDEX "refresh_tokens_tokenHash_key" ON "refresh_tokens"("tokenHash");

-- CreateIndex
CREATE INDEX "refresh_tokens_userId_idx" ON "refresh_tokens"("userId");

-- CreateIndex
CREATE INDEX "refresh_tokens_tokenHash_idx" ON "refresh_tokens"("tokenHash");

-- CreateIndex
CREATE INDEX "mentor_schedules_mentorId_idx" ON "mentor_schedules"("mentorId");

-- CreateIndex
CREATE INDEX "mentor_schedules_startAt_idx" ON "mentor_schedules"("startAt");

-- CreateIndex
CREATE INDEX "mentor_students_mentorId_idx" ON "mentor_students"("mentorId");

-- CreateIndex
CREATE INDEX "mentor_students_studentId_idx" ON "mentor_students"("studentId");

-- CreateIndex
CREATE UNIQUE INDEX "mentor_students_mentorId_studentId_key" ON "mentor_students"("mentorId", "studentId");

-- CreateIndex
CREATE UNIQUE INDEX "categories_slug_key" ON "categories"("slug");

-- CreateIndex
CREATE INDEX "categories_slug_idx" ON "categories"("slug");

-- CreateIndex
CREATE INDEX "categories_parentId_idx" ON "categories"("parentId");

-- CreateIndex
CREATE UNIQUE INDEX "courses_slug_key" ON "courses"("slug");

-- CreateIndex
CREATE INDEX "courses_slug_idx" ON "courses"("slug");

-- CreateIndex
CREATE INDEX "courses_status_idx" ON "courses"("status");

-- CreateIndex
CREATE INDEX "courses_categoryId_idx" ON "courses"("categoryId");

-- CreateIndex
CREATE INDEX "courses_createdById_idx" ON "courses"("createdById");

-- CreateIndex
CREATE INDEX "courses_mentorId_idx" ON "courses"("mentorId");

-- CreateIndex
CREATE INDEX "courses_kind_status_idx" ON "courses"("kind", "status");

-- CreateIndex
CREATE INDEX "courses_startsAt_idx" ON "courses"("startsAt");

-- CreateIndex
CREATE INDEX "courses_level_idx" ON "courses"("level");

-- CreateIndex
CREATE INDEX "courses_deletedAt_idx" ON "courses"("deletedAt");

-- CreateIndex
CREATE UNIQUE INDEX "partners_slug_key" ON "partners"("slug");

-- CreateIndex
CREATE INDEX "partners_archivedAt_idx" ON "partners"("archivedAt");

-- CreateIndex
CREATE INDEX "course_partners_partnerId_idx" ON "course_partners"("partnerId");

-- CreateIndex
CREATE INDEX "modules_courseId_idx" ON "modules"("courseId");

-- CreateIndex
CREATE INDEX "lessons_moduleId_idx" ON "lessons"("moduleId");

-- CreateIndex
CREATE INDEX "lessons_type_idx" ON "lessons"("type");

-- CreateIndex
CREATE INDEX "lesson_resources_lessonId_idx" ON "lesson_resources"("lessonId");

-- CreateIndex
CREATE UNIQUE INDEX "lesson_video_uploads_bunnyVideoId_key" ON "lesson_video_uploads"("bunnyVideoId");

-- CreateIndex
CREATE INDEX "lesson_video_uploads_status_createdAt_idx" ON "lesson_video_uploads"("status", "createdAt");

-- CreateIndex
CREATE INDEX "lesson_video_uploads_uploadedById_status_idx" ON "lesson_video_uploads"("uploadedById", "status");

-- CreateIndex
CREATE INDEX "lesson_video_uploads_lessonId_idx" ON "lesson_video_uploads"("lessonId");

-- CreateIndex
CREATE INDEX "video_upload_intents_cleanupAfter_idx" ON "video_upload_intents"("cleanupAfter");

-- CreateIndex
CREATE INDEX "assignments_courseId_idx" ON "assignments"("courseId");

-- CreateIndex
CREATE INDEX "assignments_lessonId_idx" ON "assignments"("lessonId");

-- CreateIndex
CREATE INDEX "assignment_submissions_studentId_idx" ON "assignment_submissions"("studentId");

-- CreateIndex
CREATE INDEX "assignment_submissions_status_idx" ON "assignment_submissions"("status");

-- CreateIndex
CREATE INDEX "assignment_submissions_reviewedById_idx" ON "assignment_submissions"("reviewedById");

-- CreateIndex
CREATE UNIQUE INDEX "assignment_submissions_assignmentId_studentId_key" ON "assignment_submissions"("assignmentId", "studentId");

-- CreateIndex
CREATE INDEX "quizzes_courseId_idx" ON "quizzes"("courseId");

-- CreateIndex
CREATE INDEX "quizzes_lessonId_idx" ON "quizzes"("lessonId");

-- CreateIndex
CREATE INDEX "quiz_questions_quizId_idx" ON "quiz_questions"("quizId");

-- CreateIndex
CREATE INDEX "quiz_question_options_questionId_idx" ON "quiz_question_options"("questionId");

-- CreateIndex
CREATE INDEX "quiz_attempts_studentId_idx" ON "quiz_attempts"("studentId");

-- CreateIndex
CREATE INDEX "quiz_attempts_status_idx" ON "quiz_attempts"("status");

-- CreateIndex
CREATE UNIQUE INDEX "quiz_attempts_quizId_studentId_attemptNo_key" ON "quiz_attempts"("quizId", "studentId", "attemptNo");

-- CreateIndex
CREATE INDEX "quiz_answers_attemptId_idx" ON "quiz_answers"("attemptId");

-- CreateIndex
CREATE INDEX "quiz_answers_questionId_idx" ON "quiz_answers"("questionId");

-- CreateIndex
CREATE INDEX "quiz_answers_selectedOptionId_idx" ON "quiz_answers"("selectedOptionId");

-- CreateIndex
CREATE INDEX "enrollments_studentId_idx" ON "enrollments"("studentId");

-- CreateIndex
CREATE INDEX "enrollments_courseId_idx" ON "enrollments"("courseId");

-- CreateIndex
CREATE INDEX "enrollments_mentorId_idx" ON "enrollments"("mentorId");

-- CreateIndex
CREATE INDEX "enrollments_status_idx" ON "enrollments"("status");

-- CreateIndex
CREATE UNIQUE INDEX "enrollments_studentId_courseId_key" ON "enrollments"("studentId", "courseId");

-- CreateIndex
CREATE INDEX "access_grants_studentId_idx" ON "access_grants"("studentId");

-- CreateIndex
CREATE INDEX "access_grants_courseId_idx" ON "access_grants"("courseId");

-- CreateIndex
CREATE INDEX "access_grants_createdAt_idx" ON "access_grants"("createdAt");

-- CreateIndex
CREATE INDEX "lesson_progress_studentId_idx" ON "lesson_progress"("studentId");

-- CreateIndex
CREATE INDEX "lesson_progress_lessonId_idx" ON "lesson_progress"("lessonId");

-- CreateIndex
CREATE INDEX "lesson_progress_status_idx" ON "lesson_progress"("status");

-- CreateIndex
CREATE UNIQUE INDEX "lesson_progress_enrollmentId_lessonId_key" ON "lesson_progress"("enrollmentId", "lessonId");

-- CreateIndex
CREATE UNIQUE INDEX "payments_moyasarPaymentId_key" ON "payments"("moyasarPaymentId");

-- CreateIndex
CREATE UNIQUE INDEX "payments_offlineReference_key" ON "payments"("offlineReference");

-- CreateIndex
CREATE UNIQUE INDEX "payments_checkoutKey_key" ON "payments"("checkoutKey");

-- CreateIndex
CREATE INDEX "payments_userId_idx" ON "payments"("userId");

-- CreateIndex
CREATE INDEX "payments_status_idx" ON "payments"("status");

-- CreateIndex
CREATE INDEX "payments_type_idx" ON "payments"("type");

-- CreateIndex
CREATE INDEX "payments_courseId_idx" ON "payments"("courseId");

-- CreateIndex
CREATE INDEX "payments_subscriptionId_idx" ON "payments"("subscriptionId");

-- CreateIndex
CREATE INDEX "payments_moyasarPaymentId_idx" ON "payments"("moyasarPaymentId");

-- CreateIndex
CREATE INDEX "payments_couponId_idx" ON "payments"("couponId");

-- CreateIndex
CREATE INDEX "payments_earningMentorId_status_paidAt_idx" ON "payments"("earningMentorId", "status", "paidAt");

-- CreateIndex
CREATE INDEX "payments_status_paidAt_idx" ON "payments"("status", "paidAt");

-- CreateIndex
CREATE INDEX "payments_status_checkoutClosedAt_idx" ON "payments"("status", "checkoutClosedAt");

-- CreateIndex
CREATE INDEX "payment_refund_audits_paymentId_idx" ON "payment_refund_audits"("paymentId");

-- CreateIndex
CREATE INDEX "payment_refund_audits_overridden_createdAt_idx" ON "payment_refund_audits"("overridden", "createdAt");

-- CreateIndex
CREATE INDEX "payment_refund_audits_createdAt_idx" ON "payment_refund_audits"("createdAt");

-- CreateIndex
CREATE INDEX "manual_payment_audits_paymentId_idx" ON "manual_payment_audits"("paymentId");

-- CreateIndex
CREATE INDEX "manual_payment_audits_actorId_idx" ON "manual_payment_audits"("actorId");

-- CreateIndex
CREATE INDEX "manual_payment_audits_createdAt_idx" ON "manual_payment_audits"("createdAt");

-- CreateIndex
CREATE INDEX "payment_link_audits_paymentId_createdAt_idx" ON "payment_link_audits"("paymentId", "createdAt");

-- CreateIndex
CREATE INDEX "payment_link_audits_outcome_createdAt_idx" ON "payment_link_audits"("outcome", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "coupons_code_key" ON "coupons"("code");

-- CreateIndex
CREATE INDEX "coupons_code_idx" ON "coupons"("code");

-- CreateIndex
CREATE INDEX "coupons_isActive_idx" ON "coupons"("isActive");

-- CreateIndex
CREATE INDEX "coupons_expiresAt_idx" ON "coupons"("expiresAt");

-- CreateIndex
CREATE UNIQUE INDEX "coupon_redemptions_paymentId_key" ON "coupon_redemptions"("paymentId");

-- CreateIndex
CREATE INDEX "coupon_redemptions_couponId_idx" ON "coupon_redemptions"("couponId");

-- CreateIndex
CREATE INDEX "coupon_redemptions_userId_idx" ON "coupon_redemptions"("userId");

-- CreateIndex
CREATE INDEX "coupon_redemptions_couponId_userId_idx" ON "coupon_redemptions"("couponId", "userId");

-- CreateIndex
CREATE UNIQUE INDEX "invoices_number_key" ON "invoices"("number");

-- CreateIndex
CREATE UNIQUE INDEX "invoices_paymentId_key" ON "invoices"("paymentId");

-- CreateIndex
CREATE INDEX "invoices_userId_idx" ON "invoices"("userId");

-- CreateIndex
CREATE INDEX "invoices_issuedAt_idx" ON "invoices"("issuedAt");

-- CreateIndex
CREATE UNIQUE INDEX "subscriptions_moyasarSubscriptionId_key" ON "subscriptions"("moyasarSubscriptionId");

-- CreateIndex
CREATE INDEX "subscriptions_userId_idx" ON "subscriptions"("userId");

-- CreateIndex
CREATE INDEX "subscriptions_status_idx" ON "subscriptions"("status");

-- CreateIndex
CREATE INDEX "subscriptions_plan_idx" ON "subscriptions"("plan");

-- CreateIndex
CREATE INDEX "subscriptions_ambassadorId_idx" ON "subscriptions"("ambassadorId");

-- CreateIndex
CREATE INDEX "subscriptions_ambassadorCode_idx" ON "subscriptions"("ambassadorCode");

-- CreateIndex
CREATE INDEX "subscriptions_referredUserId_idx" ON "subscriptions"("referredUserId");

-- CreateIndex
CREATE UNIQUE INDEX "referrals_subscriptionId_key" ON "referrals"("subscriptionId");

-- CreateIndex
CREATE INDEX "referrals_ambassadorId_idx" ON "referrals"("ambassadorId");

-- CreateIndex
CREATE INDEX "referrals_status_idx" ON "referrals"("status");

-- CreateIndex
CREATE INDEX "ambassador_applications_userId_idx" ON "ambassador_applications"("userId");

-- CreateIndex
CREATE INDEX "ambassador_applications_email_idx" ON "ambassador_applications"("email");

-- CreateIndex
CREATE INDEX "ambassador_applications_status_idx" ON "ambassador_applications"("status");

-- CreateIndex
CREATE UNIQUE INDEX "ambassador_sales_paymentId_key" ON "ambassador_sales"("paymentId");

-- CreateIndex
CREATE INDEX "ambassador_sales_ambassadorId_paidAt_idx" ON "ambassador_sales"("ambassadorId", "paidAt");

-- CreateIndex
CREATE INDEX "ambassador_sales_status_idx" ON "ambassador_sales"("status");

-- CreateIndex
CREATE UNIQUE INDEX "ambassador_earnings_ambassadorId_period_key" ON "ambassador_earnings"("ambassadorId", "period");

-- CreateIndex
CREATE INDEX "ambassador_payouts_ambassadorId_idx" ON "ambassador_payouts"("ambassadorId");

-- CreateIndex
CREATE INDEX "ambassador_payouts_status_idx" ON "ambassador_payouts"("status");

-- CreateIndex
CREATE UNIQUE INDEX "certificates_enrollmentId_key" ON "certificates"("enrollmentId");

-- CreateIndex
CREATE UNIQUE INDEX "certificates_certificateNumber_key" ON "certificates"("certificateNumber");

-- CreateIndex
CREATE UNIQUE INDEX "certificates_verificationCode_key" ON "certificates"("verificationCode");

-- CreateIndex
CREATE INDEX "certificates_studentId_idx" ON "certificates"("studentId");

-- CreateIndex
CREATE INDEX "certificates_courseId_idx" ON "certificates"("courseId");

-- CreateIndex
CREATE INDEX "certificates_certificateNumber_idx" ON "certificates"("certificateNumber");

-- CreateIndex
CREATE INDEX "certificates_verificationCode_idx" ON "certificates"("verificationCode");

-- CreateIndex
CREATE UNIQUE INDEX "certificate_templates_courseId_key" ON "certificate_templates"("courseId");

-- CreateIndex
CREATE INDEX "certificate_templates_createdById_idx" ON "certificate_templates"("createdById");

-- CreateIndex
CREATE UNIQUE INDEX "blog_categories_slug_key" ON "blog_categories"("slug");

-- CreateIndex
CREATE INDEX "blog_categories_slug_idx" ON "blog_categories"("slug");

-- CreateIndex
CREATE UNIQUE INDEX "blog_posts_slug_key" ON "blog_posts"("slug");

-- CreateIndex
CREATE INDEX "blog_posts_slug_idx" ON "blog_posts"("slug");

-- CreateIndex
CREATE INDEX "blog_posts_status_idx" ON "blog_posts"("status");

-- CreateIndex
CREATE INDEX "blog_posts_authorId_idx" ON "blog_posts"("authorId");

-- CreateIndex
CREATE INDEX "blog_posts_categoryId_idx" ON "blog_posts"("categoryId");

-- CreateIndex
CREATE INDEX "blog_posts_publishedAt_idx" ON "blog_posts"("publishedAt");

-- CreateIndex
CREATE INDEX "blog_posts_isFeatured_idx" ON "blog_posts"("isFeatured");

-- CreateIndex
CREATE UNIQUE INDEX "blog_tags_slug_key" ON "blog_tags"("slug");

-- CreateIndex
CREATE INDEX "blog_tags_slug_idx" ON "blog_tags"("slug");

-- CreateIndex
CREATE INDEX "blog_post_tags_tagId_idx" ON "blog_post_tags"("tagId");

-- CreateIndex
CREATE INDEX "blog_comments_postId_idx" ON "blog_comments"("postId");

-- CreateIndex
CREATE INDEX "blog_comments_userId_idx" ON "blog_comments"("userId");

-- CreateIndex
CREATE INDEX "blog_comments_parentId_idx" ON "blog_comments"("parentId");

-- CreateIndex
CREATE UNIQUE INDEX "notifications_dedupeKey_key" ON "notifications"("dedupeKey");

-- CreateIndex
CREATE INDEX "notifications_userId_createdAt_idx" ON "notifications"("userId", "createdAt");

-- CreateIndex
CREATE INDEX "notifications_userId_isRead_idx" ON "notifications"("userId", "isRead");

-- CreateIndex
CREATE INDEX "notifications_isRead_idx" ON "notifications"("isRead");

-- CreateIndex
CREATE INDEX "notifications_type_idx" ON "notifications"("type");

-- CreateIndex
CREATE UNIQUE INDEX "wallets_userId_key" ON "wallets"("userId");

-- CreateIndex
CREATE INDEX "wallet_transactions_walletId_idx" ON "wallet_transactions"("walletId");

-- CreateIndex
CREATE INDEX "wallet_transactions_type_idx" ON "wallet_transactions"("type");

-- CreateIndex
CREATE UNIQUE INDEX "wallet_transactions_walletId_type_referenceId_key" ON "wallet_transactions"("walletId", "type", "referenceId");

-- CreateIndex
CREATE UNIQUE INDEX "settings_key_key" ON "settings"("key");

-- CreateIndex
CREATE INDEX "settings_key_idx" ON "settings"("key");

-- CreateIndex
CREATE INDEX "settings_group_idx" ON "settings"("group");

-- CreateIndex
CREATE INDEX "email_otps_userId_purpose_idx" ON "email_otps"("userId", "purpose");

-- CreateIndex
CREATE INDEX "email_otps_expiresAt_idx" ON "email_otps"("expiresAt");

-- CreateIndex
CREATE INDEX "support_tickets_userId_idx" ON "support_tickets"("userId");

-- CreateIndex
CREATE INDEX "support_tickets_status_idx" ON "support_tickets"("status");

-- CreateIndex
CREATE INDEX "support_tickets_assignedToId_idx" ON "support_tickets"("assignedToId");

-- CreateIndex
CREATE INDEX "support_tickets_lastReplyAt_idx" ON "support_tickets"("lastReplyAt");

-- CreateIndex
CREATE INDEX "support_messages_ticketId_idx" ON "support_messages"("ticketId");

-- CreateIndex
CREATE INDEX "support_messages_authorId_idx" ON "support_messages"("authorId");

-- CreateIndex
CREATE INDEX "suggestions_status_createdAt_idx" ON "suggestions"("status", "createdAt");

-- CreateIndex
CREATE INDEX "suggestions_userId_idx" ON "suggestions"("userId");

-- CreateIndex
CREATE INDEX "announcements_isPublished_publishedAt_idx" ON "announcements"("isPublished", "publishedAt");

-- CreateIndex
CREATE INDEX "announcements_audience_idx" ON "announcements"("audience");

-- CreateIndex
CREATE INDEX "announcements_isPublished_scheduledAt_idx" ON "announcements"("isPublished", "scheduledAt");

-- CreateIndex
CREATE INDEX "announcement_deliveries_status_nextAttemptAt_idx" ON "announcement_deliveries"("status", "nextAttemptAt");

-- CreateIndex
CREATE UNIQUE INDEX "announcement_deliveries_announcementId_userId_key" ON "announcement_deliveries"("announcementId", "userId");

-- CreateIndex
CREATE UNIQUE INDEX "announcement_deliveries_announcementId_recipientEmail_key" ON "announcement_deliveries"("announcementId", "recipientEmail");

-- CreateIndex
CREATE UNIQUE INDEX "live_sessions_scheduleId_key" ON "live_sessions"("scheduleId");

-- CreateIndex
CREATE INDEX "live_sessions_mentorId_startAt_idx" ON "live_sessions"("mentorId", "startAt");

-- CreateIndex
CREATE INDEX "live_sessions_status_idx" ON "live_sessions"("status");

-- CreateIndex
CREATE INDEX "live_sessions_startAt_idx" ON "live_sessions"("startAt");

-- CreateIndex
CREATE INDEX "live_sessions_courseId_idx" ON "live_sessions"("courseId");

-- CreateIndex
CREATE INDEX "session_participants_studentId_idx" ON "session_participants"("studentId");

-- CreateIndex
CREATE UNIQUE INDEX "session_participants_sessionId_studentId_key" ON "session_participants"("sessionId", "studentId");

-- CreateIndex
CREATE INDEX "session_action_items_sessionId_idx" ON "session_action_items"("sessionId");

-- CreateIndex
CREATE UNIQUE INDEX "forum_categories_courseId_key" ON "forum_categories"("courseId");

-- CreateIndex
CREATE UNIQUE INDEX "forum_categories_slug_key" ON "forum_categories"("slug");

-- CreateIndex
CREATE INDEX "forum_categories_isActive_order_idx" ON "forum_categories"("isActive", "order");

-- CreateIndex
CREATE INDEX "forum_threads_categoryId_isPinned_lastReplyAt_idx" ON "forum_threads"("categoryId", "isPinned", "lastReplyAt");

-- CreateIndex
CREATE INDEX "forum_threads_authorId_idx" ON "forum_threads"("authorId");

-- CreateIndex
CREATE INDEX "forum_threads_status_idx" ON "forum_threads"("status");

-- CreateIndex
CREATE INDEX "forum_replies_threadId_createdAt_idx" ON "forum_replies"("threadId", "createdAt");

-- CreateIndex
CREATE INDEX "forum_replies_authorId_idx" ON "forum_replies"("authorId");

-- CreateIndex
CREATE INDEX "conversations_lastMessageAt_idx" ON "conversations"("lastMessageAt");

-- CreateIndex
CREATE INDEX "conversation_participants_userId_idx" ON "conversation_participants"("userId");

-- CreateIndex
CREATE UNIQUE INDEX "conversation_participants_conversationId_userId_key" ON "conversation_participants"("conversationId", "userId");

-- CreateIndex
CREATE INDEX "messages_conversationId_createdAt_idx" ON "messages"("conversationId", "createdAt");

-- CreateIndex
CREATE INDEX "messages_senderId_idx" ON "messages"("senderId");

-- CreateIndex
CREATE INDEX "mentor_applications_status_createdAt_idx" ON "mentor_applications"("status", "createdAt");

-- CreateIndex
CREATE INDEX "mentor_applications_email_idx" ON "mentor_applications"("email");

-- CreateIndex
CREATE UNIQUE INDEX "badges_slug_key" ON "badges"("slug");

-- CreateIndex
CREATE INDEX "badges_active_idx" ON "badges"("active");

-- CreateIndex
CREATE INDEX "badges_category_idx" ON "badges"("category");

-- CreateIndex
CREATE INDEX "badges_deletedAt_idx" ON "badges"("deletedAt");

-- CreateIndex
CREATE INDEX "badge_rules_badgeId_idx" ON "badge_rules"("badgeId");

-- CreateIndex
CREATE INDEX "badge_rules_eventType_active_idx" ON "badge_rules"("eventType", "active");

-- CreateIndex
CREATE INDEX "user_badges_userId_idx" ON "user_badges"("userId");

-- CreateIndex
CREATE INDEX "user_badges_badgeId_idx" ON "user_badges"("badgeId");

-- CreateIndex
CREATE UNIQUE INDEX "user_badges_userId_badgeId_key" ON "user_badges"("userId", "badgeId");

-- CreateIndex
CREATE INDEX "badge_events_userId_createdAt_idx" ON "badge_events"("userId", "createdAt");

-- CreateIndex
CREATE INDEX "badge_events_eventType_createdAt_idx" ON "badge_events"("eventType", "createdAt");

-- CreateIndex
CREATE INDEX "badge_events_badgeId_idx" ON "badge_events"("badgeId");

-- CreateIndex
CREATE INDEX "badge_events_result_idx" ON "badge_events"("result");

-- CreateIndex
CREATE UNIQUE INDEX "universities_slug_key" ON "universities"("slug");

-- CreateIndex
CREATE INDEX "universities_active_idx" ON "universities"("active");

-- CreateIndex
CREATE INDEX "universities_deletedAt_idx" ON "universities"("deletedAt");

-- CreateIndex
CREATE INDEX "student_email_otps_userId_idx" ON "student_email_otps"("userId");

-- CreateIndex
CREATE INDEX "student_email_otps_universityId_idx" ON "student_email_otps"("universityId");

-- CreateIndex
CREATE INDEX "student_email_otps_expiresAt_idx" ON "student_email_otps"("expiresAt");

-- CreateIndex
CREATE INDEX "student_proof_requests_status_createdAt_idx" ON "student_proof_requests"("status", "createdAt");

-- CreateIndex
CREATE INDEX "student_proof_requests_userId_idx" ON "student_proof_requests"("userId");

-- CreateIndex
CREATE INDEX "student_verification_audits_userId_createdAt_idx" ON "student_verification_audits"("userId", "createdAt");

-- CreateIndex
CREATE INDEX "student_verification_audits_action_createdAt_idx" ON "student_verification_audits"("action", "createdAt");

-- CreateIndex
CREATE INDEX "bootcamp_admin_audits_courseId_createdAt_idx" ON "bootcamp_admin_audits"("courseId", "createdAt");

-- CreateIndex
CREATE INDEX "bootcamp_admin_audits_studentId_createdAt_idx" ON "bootcamp_admin_audits"("studentId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "lifecycle_messages_dedupeKey_key" ON "lifecycle_messages"("dedupeKey");

-- CreateIndex
CREATE INDEX "lifecycle_messages_status_scheduledAt_idx" ON "lifecycle_messages"("status", "scheduledAt");

-- CreateIndex
CREATE INDEX "lifecycle_messages_userId_category_acceptedAt_idx" ON "lifecycle_messages"("userId", "category", "acceptedAt");

-- CreateIndex
CREATE INDEX "lifecycle_messages_enrollmentId_idx" ON "lifecycle_messages"("enrollmentId");

-- CreateIndex
CREATE INDEX "lifecycle_messages_kind_createdAt_idx" ON "lifecycle_messages"("kind", "createdAt");

-- CreateIndex
CREATE INDEX "lifecycle_audits_target_createdAt_idx" ON "lifecycle_audits"("target", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "discord_accounts_userId_key" ON "discord_accounts"("userId");

-- CreateIndex
CREATE UNIQUE INDEX "discord_accounts_discordUserId_key" ON "discord_accounts"("discordUserId");

-- CreateIndex
CREATE UNIQUE INDEX "bootcamp_discord_configs_courseId_key" ON "bootcamp_discord_configs"("courseId");

-- CreateIndex
CREATE INDEX "discord_role_grants_courseId_status_idx" ON "discord_role_grants"("courseId", "status");

-- CreateIndex
CREATE INDEX "discord_role_grants_status_nextAttemptAt_idx" ON "discord_role_grants"("status", "nextAttemptAt");

-- CreateIndex
CREATE UNIQUE INDEX "discord_role_grants_userId_courseId_key" ON "discord_role_grants"("userId", "courseId");

-- CreateIndex
CREATE UNIQUE INDEX "discord_oauth_states_stateHash_key" ON "discord_oauth_states"("stateHash");

-- CreateIndex
CREATE INDEX "discord_oauth_states_userId_idx" ON "discord_oauth_states"("userId");

-- CreateIndex
CREATE INDEX "discord_oauth_states_expiresAt_idx" ON "discord_oauth_states"("expiresAt");

-- CreateIndex
CREATE INDEX "guidance_tracks_slug_idx" ON "guidance_tracks"("slug");

-- CreateIndex
CREATE INDEX "guidance_tracks_deletedAt_idx" ON "guidance_tracks"("deletedAt");

-- CreateIndex
CREATE INDEX "guidance_skills_slug_idx" ON "guidance_skills"("slug");

-- CreateIndex
CREATE INDEX "guidance_skills_deletedAt_idx" ON "guidance_skills"("deletedAt");

-- CreateIndex
CREATE INDEX "guidance_track_versions_status_idx" ON "guidance_track_versions"("status");

-- CreateIndex
CREATE UNIQUE INDEX "guidance_track_versions_trackId_version_key" ON "guidance_track_versions"("trackId", "version");

-- CreateIndex
CREATE UNIQUE INDEX "guidance_track_levels_versionId_key_key" ON "guidance_track_levels"("versionId", "key");

-- CreateIndex
CREATE UNIQUE INDEX "guidance_track_levels_versionId_position_key" ON "guidance_track_levels"("versionId", "position");

-- CreateIndex
CREATE INDEX "guidance_track_skills_skillId_idx" ON "guidance_track_skills"("skillId");

-- CreateIndex
CREATE UNIQUE INDEX "guidance_track_skills_versionId_skillId_key" ON "guidance_track_skills"("versionId", "skillId");

-- CreateIndex
CREATE UNIQUE INDEX "guidance_skill_prerequisites_versionId_skillId_requiresSkil_key" ON "guidance_skill_prerequisites"("versionId", "skillId", "requiresSkillId");

-- CreateIndex
CREATE UNIQUE INDEX "guidance_rubrics_versionId_key_key" ON "guidance_rubrics"("versionId", "key");

-- CreateIndex
CREATE UNIQUE INDEX "guidance_rubric_criteria_rubricId_position_key" ON "guidance_rubric_criteria"("rubricId", "position");

-- CreateIndex
CREATE UNIQUE INDEX "guidance_milestones_versionId_key_key" ON "guidance_milestones"("versionId", "key");

-- CreateIndex
CREATE UNIQUE INDEX "guidance_milestones_versionId_position_key" ON "guidance_milestones"("versionId", "position");

-- CreateIndex
CREATE INDEX "guidance_milestone_skills_skillId_idx" ON "guidance_milestone_skills"("skillId");

-- CreateIndex
CREATE UNIQUE INDEX "guidance_challenges_milestoneId_key_key" ON "guidance_challenges"("milestoneId", "key");

-- CreateIndex
CREATE UNIQUE INDEX "guidance_challenges_milestoneId_position_key" ON "guidance_challenges"("milestoneId", "position");

-- CreateIndex
CREATE INDEX "guidance_audits_entityType_entityId_createdAt_idx" ON "guidance_audits"("entityType", "entityId", "createdAt");

-- CreateIndex
CREATE INDEX "guidance_audits_actorId_createdAt_idx" ON "guidance_audits"("actorId", "createdAt");

-- CreateIndex
CREATE INDEX "guidance_questions_skillId_archivedAt_idx" ON "guidance_questions"("skillId", "archivedAt");

-- CreateIndex
CREATE INDEX "guidance_questions_kind_archivedAt_idx" ON "guidance_questions"("kind", "archivedAt");

-- CreateIndex
CREATE INDEX "guidance_questions_variantGroup_idx" ON "guidance_questions"("variantGroup");

-- CreateIndex
CREATE INDEX "guidance_assessment_attempts_userId_status_idx" ON "guidance_assessment_attempts"("userId", "status");

-- CreateIndex
CREATE INDEX "guidance_assessment_attempts_userId_completedAt_idx" ON "guidance_assessment_attempts"("userId", "completedAt");

-- CreateIndex
CREATE UNIQUE INDEX "guidance_assessment_results_attemptId_key" ON "guidance_assessment_results"("attemptId");

-- CreateIndex
CREATE INDEX "guidance_assessment_results_userId_createdAt_idx" ON "guidance_assessment_results"("userId", "createdAt");

-- CreateIndex
CREATE INDEX "guidance_intro_slots_startAt_cancelledAt_idx" ON "guidance_intro_slots"("startAt", "cancelledAt");

-- CreateIndex
CREATE INDEX "guidance_intro_slots_hostId_startAt_idx" ON "guidance_intro_slots"("hostId", "startAt");

-- CreateIndex
CREATE INDEX "guidance_intro_bookings_userId_status_idx" ON "guidance_intro_bookings"("userId", "status");

-- CreateIndex
CREATE INDEX "guidance_intro_bookings_slotId_idx" ON "guidance_intro_bookings"("slotId");

-- CreateIndex
CREATE INDEX "guidance_packages_archivedAt_sortOrder_idx" ON "guidance_packages"("archivedAt", "sortOrder");

-- CreateIndex
CREATE INDEX "guidance_package_versions_status_idx" ON "guidance_package_versions"("status");

-- CreateIndex
CREATE UNIQUE INDEX "guidance_package_versions_packageId_version_key" ON "guidance_package_versions"("packageId", "version");

-- CreateIndex
CREATE UNIQUE INDEX "guidance_enrollments_checkoutKey_key" ON "guidance_enrollments"("checkoutKey");

-- CreateIndex
CREATE INDEX "guidance_enrollments_userId_status_idx" ON "guidance_enrollments"("userId", "status");

-- CreateIndex
CREATE INDEX "guidance_enrollments_trackId_status_idx" ON "guidance_enrollments"("trackId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "guidance_enrollment_payments_paymentId_key" ON "guidance_enrollment_payments"("paymentId");

-- CreateIndex
CREATE UNIQUE INDEX "guidance_enrollment_payments_idempotencyKey_key" ON "guidance_enrollment_payments"("idempotencyKey");

-- CreateIndex
CREATE INDEX "guidance_enrollment_payments_enrollmentId_idx" ON "guidance_enrollment_payments"("enrollmentId");

-- CreateIndex
CREATE UNIQUE INDEX "guidance_entitlement_balances_enrollmentId_key_key" ON "guidance_entitlement_balances"("enrollmentId", "key");

-- CreateIndex
CREATE UNIQUE INDEX "guidance_credit_ledger_idempotencyKey_key" ON "guidance_credit_ledger"("idempotencyKey");

-- CreateIndex
CREATE INDEX "guidance_credit_ledger_enrollmentId_createdAt_idx" ON "guidance_credit_ledger"("enrollmentId", "createdAt");

-- CreateIndex
CREATE INDEX "guidance_credit_ledger_balanceId_idx" ON "guidance_credit_ledger"("balanceId");

-- CreateIndex
CREATE INDEX "guidance_waitlist_entries_trackId_status_createdAt_idx" ON "guidance_waitlist_entries"("trackId", "status", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "knowledge_entries_publishedRevisionId_key" ON "knowledge_entries"("publishedRevisionId");

-- CreateIndex
CREATE INDEX "knowledge_entries_category_locale_idx" ON "knowledge_entries"("category", "locale");

-- CreateIndex
CREATE UNIQUE INDEX "knowledge_entries_key_locale_key" ON "knowledge_entries"("key", "locale");

-- CreateIndex
CREATE INDEX "knowledge_revisions_entryId_status_idx" ON "knowledge_revisions"("entryId", "status");

-- CreateIndex
CREATE INDEX "knowledge_revisions_contentHash_idx" ON "knowledge_revisions"("contentHash");

-- CreateIndex
CREATE UNIQUE INDEX "knowledge_revisions_entryId_version_key" ON "knowledge_revisions"("entryId", "version");

-- CreateIndex
CREATE INDEX "knowledge_audit_events_entryId_createdAt_idx" ON "knowledge_audit_events"("entryId", "createdAt");

-- CreateIndex
CREATE INDEX "knowledge_audit_events_action_createdAt_idx" ON "knowledge_audit_events"("action", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "student_wallets_userId_key" ON "student_wallets"("userId");

-- CreateIndex
CREATE UNIQUE INDEX "student_wallet_accounts_walletId_category_bucket_key" ON "student_wallet_accounts"("walletId", "category", "bucket");

-- CreateIndex
CREATE UNIQUE INDEX "student_wallet_journals_sequence_key" ON "student_wallet_journals"("sequence");

-- CreateIndex
CREATE UNIQUE INDEX "student_wallet_journals_businessKey_key" ON "student_wallet_journals"("businessKey");

-- CreateIndex
CREATE INDEX "student_wallet_journals_walletId_sequence_idx" ON "student_wallet_journals"("walletId", "sequence");

-- CreateIndex
CREATE INDEX "student_wallet_journals_sourceId_type_idx" ON "student_wallet_journals"("sourceId", "type");

-- CreateIndex
CREATE INDEX "student_wallet_postings_accountId_idx" ON "student_wallet_postings"("accountId");

-- CreateIndex
CREATE INDEX "student_wallet_lots_walletId_availableAt_createdAt_idx" ON "student_wallet_lots"("walletId", "availableAt", "createdAt");

-- CreateIndex
CREATE INDEX "student_wallet_lot_allocations_holdId_kind_idx" ON "student_wallet_lot_allocations"("holdId", "kind");

-- CreateIndex
CREATE UNIQUE INDEX "student_wallet_holds_sourceId_key" ON "student_wallet_holds"("sourceId");

-- CreateIndex
CREATE INDEX "student_wallet_holds_status_nextReviewAt_idx" ON "student_wallet_holds"("status", "nextReviewAt");

-- CreateIndex
CREATE UNIQUE INDEX "student_wallet_adjustments_businessKey_key" ON "student_wallet_adjustments"("businessKey");

-- CreateIndex
CREATE UNIQUE INDEX "student_wallet_adjustments_journalId_key" ON "student_wallet_adjustments"("journalId");

-- CreateIndex
CREATE INDEX "student_wallet_adjustments_status_createdAt_idx" ON "student_wallet_adjustments"("status", "createdAt");

-- CreateIndex
CREATE INDEX "student_wallet_audit_userId_createdAt_idx" ON "student_wallet_audit"("userId", "createdAt");

-- CreateIndex
CREATE INDEX "student_wallet_reconciliations_walletId_createdAt_idx" ON "student_wallet_reconciliations"("walletId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "student_wallet_orders_paymentId_key" ON "student_wallet_orders"("paymentId");

-- CreateIndex
CREATE UNIQUE INDEX "student_wallet_orders_idempotencyKey_key" ON "student_wallet_orders"("idempotencyKey");

-- CreateIndex
CREATE UNIQUE INDEX "student_wallet_orders_holdId_key" ON "student_wallet_orders"("holdId");

-- CreateIndex
CREATE INDEX "student_wallet_orders_userId_createdAt_idx" ON "student_wallet_orders"("userId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "student_wallet_outbox_businessKey_key" ON "student_wallet_outbox"("businessKey");

-- CreateIndex
CREATE INDEX "student_wallet_outbox_deliveredAt_nextAttemptAt_idx" ON "student_wallet_outbox"("deliveredAt", "nextAttemptAt");

-- CreateIndex
CREATE UNIQUE INDEX "student_wallet_cashback_awards_walletId_sourceId_key" ON "student_wallet_cashback_awards"("walletId", "sourceId");

-- AddForeignKey
ALTER TABLE "users" ADD CONSTRAINT "users_loginOtpExemptById_fkey" FOREIGN KEY ("loginOtpExemptById") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "users" ADD CONSTRAINT "users_studentUniversityId_fkey" FOREIGN KEY ("studentUniversityId") REFERENCES "universities"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "mentor_profiles" ADD CONSTRAINT "mentor_profiles_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ambassador_profiles" ADD CONSTRAINT "ambassador_profiles_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "password_reset_tokens" ADD CONSTRAINT "password_reset_tokens_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "refresh_tokens" ADD CONSTRAINT "refresh_tokens_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "mentor_schedules" ADD CONSTRAINT "mentor_schedules_mentorId_fkey" FOREIGN KEY ("mentorId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "mentor_students" ADD CONSTRAINT "mentor_students_mentorId_fkey" FOREIGN KEY ("mentorId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "mentor_students" ADD CONSTRAINT "mentor_students_studentId_fkey" FOREIGN KEY ("studentId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "categories" ADD CONSTRAINT "categories_parentId_fkey" FOREIGN KEY ("parentId") REFERENCES "categories"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "courses" ADD CONSTRAINT "courses_categoryId_fkey" FOREIGN KEY ("categoryId") REFERENCES "categories"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "courses" ADD CONSTRAINT "courses_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "courses" ADD CONSTRAINT "courses_mentorId_fkey" FOREIGN KEY ("mentorId") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "course_partners" ADD CONSTRAINT "course_partners_courseId_fkey" FOREIGN KEY ("courseId") REFERENCES "courses"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "course_partners" ADD CONSTRAINT "course_partners_partnerId_fkey" FOREIGN KEY ("partnerId") REFERENCES "partners"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "modules" ADD CONSTRAINT "modules_courseId_fkey" FOREIGN KEY ("courseId") REFERENCES "courses"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "lessons" ADD CONSTRAINT "lessons_moduleId_fkey" FOREIGN KEY ("moduleId") REFERENCES "modules"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "lesson_resources" ADD CONSTRAINT "lesson_resources_lessonId_fkey" FOREIGN KEY ("lessonId") REFERENCES "lessons"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "lesson_video_uploads" ADD CONSTRAINT "lesson_video_uploads_lessonId_fkey" FOREIGN KEY ("lessonId") REFERENCES "lessons"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "lesson_video_uploads" ADD CONSTRAINT "lesson_video_uploads_uploadedById_fkey" FOREIGN KEY ("uploadedById") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "lesson_video_uploads" ADD CONSTRAINT "lesson_video_uploads_reviewedById_fkey" FOREIGN KEY ("reviewedById") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "assignments" ADD CONSTRAINT "assignments_courseId_fkey" FOREIGN KEY ("courseId") REFERENCES "courses"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "assignments" ADD CONSTRAINT "assignments_lessonId_fkey" FOREIGN KEY ("lessonId") REFERENCES "lessons"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "assignment_submissions" ADD CONSTRAINT "assignment_submissions_assignmentId_fkey" FOREIGN KEY ("assignmentId") REFERENCES "assignments"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "assignment_submissions" ADD CONSTRAINT "assignment_submissions_studentId_fkey" FOREIGN KEY ("studentId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "assignment_submissions" ADD CONSTRAINT "assignment_submissions_reviewedById_fkey" FOREIGN KEY ("reviewedById") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "quizzes" ADD CONSTRAINT "quizzes_courseId_fkey" FOREIGN KEY ("courseId") REFERENCES "courses"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "quizzes" ADD CONSTRAINT "quizzes_lessonId_fkey" FOREIGN KEY ("lessonId") REFERENCES "lessons"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "quiz_questions" ADD CONSTRAINT "quiz_questions_quizId_fkey" FOREIGN KEY ("quizId") REFERENCES "quizzes"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "quiz_question_options" ADD CONSTRAINT "quiz_question_options_questionId_fkey" FOREIGN KEY ("questionId") REFERENCES "quiz_questions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "quiz_attempts" ADD CONSTRAINT "quiz_attempts_quizId_fkey" FOREIGN KEY ("quizId") REFERENCES "quizzes"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "quiz_attempts" ADD CONSTRAINT "quiz_attempts_studentId_fkey" FOREIGN KEY ("studentId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "quiz_answers" ADD CONSTRAINT "quiz_answers_attemptId_fkey" FOREIGN KEY ("attemptId") REFERENCES "quiz_attempts"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "quiz_answers" ADD CONSTRAINT "quiz_answers_questionId_fkey" FOREIGN KEY ("questionId") REFERENCES "quiz_questions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "quiz_answers" ADD CONSTRAINT "quiz_answers_selectedOptionId_fkey" FOREIGN KEY ("selectedOptionId") REFERENCES "quiz_question_options"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "enrollments" ADD CONSTRAINT "enrollments_studentId_fkey" FOREIGN KEY ("studentId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "enrollments" ADD CONSTRAINT "enrollments_courseId_fkey" FOREIGN KEY ("courseId") REFERENCES "courses"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "enrollments" ADD CONSTRAINT "enrollments_mentorId_fkey" FOREIGN KEY ("mentorId") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "access_grants" ADD CONSTRAINT "access_grants_studentId_fkey" FOREIGN KEY ("studentId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "access_grants" ADD CONSTRAINT "access_grants_courseId_fkey" FOREIGN KEY ("courseId") REFERENCES "courses"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "access_grants" ADD CONSTRAINT "access_grants_grantedById_fkey" FOREIGN KEY ("grantedById") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "access_grants" ADD CONSTRAINT "access_grants_revokedById_fkey" FOREIGN KEY ("revokedById") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "lesson_progress" ADD CONSTRAINT "lesson_progress_enrollmentId_fkey" FOREIGN KEY ("enrollmentId") REFERENCES "enrollments"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "lesson_progress" ADD CONSTRAINT "lesson_progress_lessonId_fkey" FOREIGN KEY ("lessonId") REFERENCES "lessons"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "lesson_progress" ADD CONSTRAINT "lesson_progress_studentId_fkey" FOREIGN KEY ("studentId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payments" ADD CONSTRAINT "payments_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payments" ADD CONSTRAINT "payments_courseId_fkey" FOREIGN KEY ("courseId") REFERENCES "courses"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payments" ADD CONSTRAINT "payments_subscriptionId_fkey" FOREIGN KEY ("subscriptionId") REFERENCES "subscriptions"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payments" ADD CONSTRAINT "payments_couponId_fkey" FOREIGN KEY ("couponId") REFERENCES "coupons"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payment_refund_audits" ADD CONSTRAINT "payment_refund_audits_paymentId_fkey" FOREIGN KEY ("paymentId") REFERENCES "payments"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payment_refund_audits" ADD CONSTRAINT "payment_refund_audits_actorId_fkey" FOREIGN KEY ("actorId") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "manual_payment_audits" ADD CONSTRAINT "manual_payment_audits_paymentId_fkey" FOREIGN KEY ("paymentId") REFERENCES "payments"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "manual_payment_audits" ADD CONSTRAINT "manual_payment_audits_actorId_fkey" FOREIGN KEY ("actorId") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payment_link_audits" ADD CONSTRAINT "payment_link_audits_paymentId_fkey" FOREIGN KEY ("paymentId") REFERENCES "payments"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "coupon_redemptions" ADD CONSTRAINT "coupon_redemptions_couponId_fkey" FOREIGN KEY ("couponId") REFERENCES "coupons"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "coupon_redemptions" ADD CONSTRAINT "coupon_redemptions_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "coupon_redemptions" ADD CONSTRAINT "coupon_redemptions_paymentId_fkey" FOREIGN KEY ("paymentId") REFERENCES "payments"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "invoices" ADD CONSTRAINT "invoices_paymentId_fkey" FOREIGN KEY ("paymentId") REFERENCES "payments"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "invoices" ADD CONSTRAINT "invoices_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "subscriptions" ADD CONSTRAINT "subscriptions_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "subscriptions" ADD CONSTRAINT "subscriptions_referredUserId_fkey" FOREIGN KEY ("referredUserId") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "subscriptions" ADD CONSTRAINT "subscriptions_ambassadorId_fkey" FOREIGN KEY ("ambassadorId") REFERENCES "ambassador_profiles"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "referrals" ADD CONSTRAINT "referrals_ambassadorId_fkey" FOREIGN KEY ("ambassadorId") REFERENCES "ambassador_profiles"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "referrals" ADD CONSTRAINT "referrals_subscriptionId_fkey" FOREIGN KEY ("subscriptionId") REFERENCES "subscriptions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ambassador_applications" ADD CONSTRAINT "ambassador_applications_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ambassador_sales" ADD CONSTRAINT "ambassador_sales_ambassadorId_fkey" FOREIGN KEY ("ambassadorId") REFERENCES "ambassador_profiles"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ambassador_sales" ADD CONSTRAINT "ambassador_sales_paymentId_fkey" FOREIGN KEY ("paymentId") REFERENCES "payments"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ambassador_earnings" ADD CONSTRAINT "ambassador_earnings_ambassadorId_fkey" FOREIGN KEY ("ambassadorId") REFERENCES "ambassador_profiles"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ambassador_payouts" ADD CONSTRAINT "ambassador_payouts_ambassadorId_fkey" FOREIGN KEY ("ambassadorId") REFERENCES "ambassador_profiles"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "certificates" ADD CONSTRAINT "certificates_studentId_fkey" FOREIGN KEY ("studentId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "certificates" ADD CONSTRAINT "certificates_courseId_fkey" FOREIGN KEY ("courseId") REFERENCES "courses"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "certificates" ADD CONSTRAINT "certificates_enrollmentId_fkey" FOREIGN KEY ("enrollmentId") REFERENCES "enrollments"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "certificate_templates" ADD CONSTRAINT "certificate_templates_courseId_fkey" FOREIGN KEY ("courseId") REFERENCES "courses"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "certificate_templates" ADD CONSTRAINT "certificate_templates_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "blog_posts" ADD CONSTRAINT "blog_posts_authorId_fkey" FOREIGN KEY ("authorId") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "blog_posts" ADD CONSTRAINT "blog_posts_categoryId_fkey" FOREIGN KEY ("categoryId") REFERENCES "blog_categories"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "blog_post_tags" ADD CONSTRAINT "blog_post_tags_postId_fkey" FOREIGN KEY ("postId") REFERENCES "blog_posts"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "blog_post_tags" ADD CONSTRAINT "blog_post_tags_tagId_fkey" FOREIGN KEY ("tagId") REFERENCES "blog_tags"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "blog_comments" ADD CONSTRAINT "blog_comments_postId_fkey" FOREIGN KEY ("postId") REFERENCES "blog_posts"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "blog_comments" ADD CONSTRAINT "blog_comments_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "blog_comments" ADD CONSTRAINT "blog_comments_parentId_fkey" FOREIGN KEY ("parentId") REFERENCES "blog_comments"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "notifications" ADD CONSTRAINT "notifications_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "wallets" ADD CONSTRAINT "wallets_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "wallet_transactions" ADD CONSTRAINT "wallet_transactions_walletId_fkey" FOREIGN KEY ("walletId") REFERENCES "wallets"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "email_otps" ADD CONSTRAINT "email_otps_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "support_tickets" ADD CONSTRAINT "support_tickets_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "support_tickets" ADD CONSTRAINT "support_tickets_assignedToId_fkey" FOREIGN KEY ("assignedToId") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "support_messages" ADD CONSTRAINT "support_messages_ticketId_fkey" FOREIGN KEY ("ticketId") REFERENCES "support_tickets"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "support_messages" ADD CONSTRAINT "support_messages_authorId_fkey" FOREIGN KEY ("authorId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "suggestions" ADD CONSTRAINT "suggestions_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "suggestions" ADD CONSTRAINT "suggestions_reviewedById_fkey" FOREIGN KEY ("reviewedById") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "announcements" ADD CONSTRAINT "announcements_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "announcements" ADD CONSTRAINT "announcements_featuredCourseId_fkey" FOREIGN KEY ("featuredCourseId") REFERENCES "courses"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "announcement_deliveries" ADD CONSTRAINT "announcement_deliveries_announcementId_fkey" FOREIGN KEY ("announcementId") REFERENCES "announcements"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "announcement_deliveries" ADD CONSTRAINT "announcement_deliveries_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "live_sessions" ADD CONSTRAINT "live_sessions_mentorId_fkey" FOREIGN KEY ("mentorId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "live_sessions" ADD CONSTRAINT "live_sessions_courseId_fkey" FOREIGN KEY ("courseId") REFERENCES "courses"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "live_sessions" ADD CONSTRAINT "live_sessions_scheduleId_fkey" FOREIGN KEY ("scheduleId") REFERENCES "mentor_schedules"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "session_participants" ADD CONSTRAINT "session_participants_sessionId_fkey" FOREIGN KEY ("sessionId") REFERENCES "live_sessions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "session_participants" ADD CONSTRAINT "session_participants_studentId_fkey" FOREIGN KEY ("studentId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "session_action_items" ADD CONSTRAINT "session_action_items_sessionId_fkey" FOREIGN KEY ("sessionId") REFERENCES "live_sessions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "forum_categories" ADD CONSTRAINT "forum_categories_courseId_fkey" FOREIGN KEY ("courseId") REFERENCES "courses"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "forum_threads" ADD CONSTRAINT "forum_threads_categoryId_fkey" FOREIGN KEY ("categoryId") REFERENCES "forum_categories"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "forum_threads" ADD CONSTRAINT "forum_threads_authorId_fkey" FOREIGN KEY ("authorId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "forum_replies" ADD CONSTRAINT "forum_replies_threadId_fkey" FOREIGN KEY ("threadId") REFERENCES "forum_threads"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "forum_replies" ADD CONSTRAINT "forum_replies_authorId_fkey" FOREIGN KEY ("authorId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "forum_replies" ADD CONSTRAINT "forum_replies_parentId_fkey" FOREIGN KEY ("parentId") REFERENCES "forum_replies"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "conversation_participants" ADD CONSTRAINT "conversation_participants_conversationId_fkey" FOREIGN KEY ("conversationId") REFERENCES "conversations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "conversation_participants" ADD CONSTRAINT "conversation_participants_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "messages" ADD CONSTRAINT "messages_conversationId_fkey" FOREIGN KEY ("conversationId") REFERENCES "conversations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "messages" ADD CONSTRAINT "messages_senderId_fkey" FOREIGN KEY ("senderId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "mentor_application_cvs" ADD CONSTRAINT "mentor_application_cvs_applicationId_fkey" FOREIGN KEY ("applicationId") REFERENCES "mentor_applications"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "mentor_applications" ADD CONSTRAINT "mentor_applications_reviewedById_fkey" FOREIGN KEY ("reviewedById") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "badge_rules" ADD CONSTRAINT "badge_rules_badgeId_fkey" FOREIGN KEY ("badgeId") REFERENCES "badges"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "user_badges" ADD CONSTRAINT "user_badges_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "user_badges" ADD CONSTRAINT "user_badges_badgeId_fkey" FOREIGN KEY ("badgeId") REFERENCES "badges"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "badge_events" ADD CONSTRAINT "badge_events_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "badge_events" ADD CONSTRAINT "badge_events_badgeId_fkey" FOREIGN KEY ("badgeId") REFERENCES "badges"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "student_email_otps" ADD CONSTRAINT "student_email_otps_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "student_email_otps" ADD CONSTRAINT "student_email_otps_universityId_fkey" FOREIGN KEY ("universityId") REFERENCES "universities"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "student_proof_requests" ADD CONSTRAINT "student_proof_requests_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "student_proof_requests" ADD CONSTRAINT "student_proof_requests_universityId_fkey" FOREIGN KEY ("universityId") REFERENCES "universities"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "student_proof_requests" ADD CONSTRAINT "student_proof_requests_reviewedById_fkey" FOREIGN KEY ("reviewedById") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "student_proof_files" ADD CONSTRAINT "student_proof_files_requestId_fkey" FOREIGN KEY ("requestId") REFERENCES "student_proof_requests"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "student_verification_audits" ADD CONSTRAINT "student_verification_audits_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "bootcamp_admin_audits" ADD CONSTRAINT "bootcamp_admin_audits_actorId_fkey" FOREIGN KEY ("actorId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "bootcamp_admin_audits" ADD CONSTRAINT "bootcamp_admin_audits_studentId_fkey" FOREIGN KEY ("studentId") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "discord_accounts" ADD CONSTRAINT "discord_accounts_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "bootcamp_discord_configs" ADD CONSTRAINT "bootcamp_discord_configs_courseId_fkey" FOREIGN KEY ("courseId") REFERENCES "courses"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "discord_role_grants" ADD CONSTRAINT "discord_role_grants_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "discord_role_grants" ADD CONSTRAINT "discord_role_grants_courseId_fkey" FOREIGN KEY ("courseId") REFERENCES "courses"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "discord_oauth_states" ADD CONSTRAINT "discord_oauth_states_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "guidance_track_versions" ADD CONSTRAINT "guidance_track_versions_trackId_fkey" FOREIGN KEY ("trackId") REFERENCES "guidance_tracks"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "guidance_track_versions" ADD CONSTRAINT "guidance_track_versions_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "guidance_track_versions" ADD CONSTRAINT "guidance_track_versions_approvedById_fkey" FOREIGN KEY ("approvedById") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "guidance_track_levels" ADD CONSTRAINT "guidance_track_levels_versionId_fkey" FOREIGN KEY ("versionId") REFERENCES "guidance_track_versions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "guidance_track_skills" ADD CONSTRAINT "guidance_track_skills_versionId_fkey" FOREIGN KEY ("versionId") REFERENCES "guidance_track_versions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "guidance_track_skills" ADD CONSTRAINT "guidance_track_skills_skillId_fkey" FOREIGN KEY ("skillId") REFERENCES "guidance_skills"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "guidance_track_skills" ADD CONSTRAINT "guidance_track_skills_levelId_fkey" FOREIGN KEY ("levelId") REFERENCES "guidance_track_levels"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "guidance_skill_prerequisites" ADD CONSTRAINT "guidance_skill_prerequisites_versionId_fkey" FOREIGN KEY ("versionId") REFERENCES "guidance_track_versions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "guidance_skill_prerequisites" ADD CONSTRAINT "guidance_skill_prerequisites_skillId_fkey" FOREIGN KEY ("skillId") REFERENCES "guidance_skills"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "guidance_skill_prerequisites" ADD CONSTRAINT "guidance_skill_prerequisites_requiresSkillId_fkey" FOREIGN KEY ("requiresSkillId") REFERENCES "guidance_skills"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "guidance_rubrics" ADD CONSTRAINT "guidance_rubrics_versionId_fkey" FOREIGN KEY ("versionId") REFERENCES "guidance_track_versions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "guidance_rubric_criteria" ADD CONSTRAINT "guidance_rubric_criteria_rubricId_fkey" FOREIGN KEY ("rubricId") REFERENCES "guidance_rubrics"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "guidance_milestones" ADD CONSTRAINT "guidance_milestones_versionId_fkey" FOREIGN KEY ("versionId") REFERENCES "guidance_track_versions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "guidance_milestones" ADD CONSTRAINT "guidance_milestones_levelId_fkey" FOREIGN KEY ("levelId") REFERENCES "guidance_track_levels"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "guidance_milestones" ADD CONSTRAINT "guidance_milestones_rubricId_fkey" FOREIGN KEY ("rubricId") REFERENCES "guidance_rubrics"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "guidance_milestone_skills" ADD CONSTRAINT "guidance_milestone_skills_milestoneId_fkey" FOREIGN KEY ("milestoneId") REFERENCES "guidance_milestones"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "guidance_milestone_skills" ADD CONSTRAINT "guidance_milestone_skills_skillId_fkey" FOREIGN KEY ("skillId") REFERENCES "guidance_skills"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "guidance_challenges" ADD CONSTRAINT "guidance_challenges_milestoneId_fkey" FOREIGN KEY ("milestoneId") REFERENCES "guidance_milestones"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "guidance_challenges" ADD CONSTRAINT "guidance_challenges_rubricId_fkey" FOREIGN KEY ("rubricId") REFERENCES "guidance_rubrics"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "guidance_audits" ADD CONSTRAINT "guidance_audits_actorId_fkey" FOREIGN KEY ("actorId") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "guidance_questions" ADD CONSTRAINT "guidance_questions_skillId_fkey" FOREIGN KEY ("skillId") REFERENCES "guidance_skills"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "guidance_assessment_attempts" ADD CONSTRAINT "guidance_assessment_attempts_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "guidance_assessment_attempts" ADD CONSTRAINT "guidance_assessment_attempts_trackVersionId_fkey" FOREIGN KEY ("trackVersionId") REFERENCES "guidance_track_versions"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "guidance_assessment_answers" ADD CONSTRAINT "guidance_assessment_answers_attemptId_fkey" FOREIGN KEY ("attemptId") REFERENCES "guidance_assessment_attempts"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "guidance_assessment_answers" ADD CONSTRAINT "guidance_assessment_answers_questionId_fkey" FOREIGN KEY ("questionId") REFERENCES "guidance_questions"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "guidance_assessment_results" ADD CONSTRAINT "guidance_assessment_results_attemptId_fkey" FOREIGN KEY ("attemptId") REFERENCES "guidance_assessment_attempts"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "guidance_assessment_results" ADD CONSTRAINT "guidance_assessment_results_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "guidance_assessment_results" ADD CONSTRAINT "guidance_assessment_results_trackVersionId_fkey" FOREIGN KEY ("trackVersionId") REFERENCES "guidance_track_versions"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "guidance_intro_slots" ADD CONSTRAINT "guidance_intro_slots_hostId_fkey" FOREIGN KEY ("hostId") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "guidance_intro_slots" ADD CONSTRAINT "guidance_intro_slots_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "guidance_intro_bookings" ADD CONSTRAINT "guidance_intro_bookings_slotId_fkey" FOREIGN KEY ("slotId") REFERENCES "guidance_intro_slots"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "guidance_intro_bookings" ADD CONSTRAINT "guidance_intro_bookings_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "guidance_intro_bookings" ADD CONSTRAINT "guidance_intro_bookings_markedById_fkey" FOREIGN KEY ("markedById") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "guidance_package_versions" ADD CONSTRAINT "guidance_package_versions_packageId_fkey" FOREIGN KEY ("packageId") REFERENCES "guidance_packages"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "guidance_package_versions" ADD CONSTRAINT "guidance_package_versions_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "guidance_package_versions" ADD CONSTRAINT "guidance_package_versions_publishedById_fkey" FOREIGN KEY ("publishedById") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "guidance_enrollments" ADD CONSTRAINT "guidance_enrollments_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "guidance_enrollments" ADD CONSTRAINT "guidance_enrollments_trackId_fkey" FOREIGN KEY ("trackId") REFERENCES "guidance_tracks"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "guidance_enrollments" ADD CONSTRAINT "guidance_enrollments_trackVersionId_fkey" FOREIGN KEY ("trackVersionId") REFERENCES "guidance_track_versions"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "guidance_enrollments" ADD CONSTRAINT "guidance_enrollments_packageId_fkey" FOREIGN KEY ("packageId") REFERENCES "guidance_packages"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "guidance_enrollments" ADD CONSTRAINT "guidance_enrollments_packageVersionId_fkey" FOREIGN KEY ("packageVersionId") REFERENCES "guidance_package_versions"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "guidance_enrollments" ADD CONSTRAINT "guidance_enrollments_assessmentResultId_fkey" FOREIGN KEY ("assessmentResultId") REFERENCES "guidance_assessment_results"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "guidance_enrollment_payments" ADD CONSTRAINT "guidance_enrollment_payments_enrollmentId_fkey" FOREIGN KEY ("enrollmentId") REFERENCES "guidance_enrollments"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "guidance_enrollment_payments" ADD CONSTRAINT "guidance_enrollment_payments_paymentId_fkey" FOREIGN KEY ("paymentId") REFERENCES "payments"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "guidance_entitlement_balances" ADD CONSTRAINT "guidance_entitlement_balances_enrollmentId_fkey" FOREIGN KEY ("enrollmentId") REFERENCES "guidance_enrollments"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "guidance_credit_ledger" ADD CONSTRAINT "guidance_credit_ledger_enrollmentId_fkey" FOREIGN KEY ("enrollmentId") REFERENCES "guidance_enrollments"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "guidance_credit_ledger" ADD CONSTRAINT "guidance_credit_ledger_balanceId_fkey" FOREIGN KEY ("balanceId") REFERENCES "guidance_entitlement_balances"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "guidance_credit_ledger" ADD CONSTRAINT "guidance_credit_ledger_reservationId_fkey" FOREIGN KEY ("reservationId") REFERENCES "guidance_credit_ledger"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "guidance_credit_ledger" ADD CONSTRAINT "guidance_credit_ledger_actorId_fkey" FOREIGN KEY ("actorId") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "guidance_waitlist_entries" ADD CONSTRAINT "guidance_waitlist_entries_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "guidance_waitlist_entries" ADD CONSTRAINT "guidance_waitlist_entries_trackId_fkey" FOREIGN KEY ("trackId") REFERENCES "guidance_tracks"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "guidance_waitlist_entries" ADD CONSTRAINT "guidance_waitlist_entries_packageId_fkey" FOREIGN KEY ("packageId") REFERENCES "guidance_packages"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "knowledge_entries" ADD CONSTRAINT "knowledge_entries_publishedRevisionId_fkey" FOREIGN KEY ("publishedRevisionId") REFERENCES "knowledge_revisions"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "knowledge_revisions" ADD CONSTRAINT "knowledge_revisions_entryId_fkey" FOREIGN KEY ("entryId") REFERENCES "knowledge_entries"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "knowledge_audit_events" ADD CONSTRAINT "knowledge_audit_events_entryId_fkey" FOREIGN KEY ("entryId") REFERENCES "knowledge_entries"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "student_wallets" ADD CONSTRAINT "student_wallets_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "student_wallet_accounts" ADD CONSTRAINT "student_wallet_accounts_walletId_fkey" FOREIGN KEY ("walletId") REFERENCES "student_wallets"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "student_wallet_journals" ADD CONSTRAINT "student_wallet_journals_walletId_fkey" FOREIGN KEY ("walletId") REFERENCES "student_wallets"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "student_wallet_postings" ADD CONSTRAINT "student_wallet_postings_journalId_fkey" FOREIGN KEY ("journalId") REFERENCES "student_wallet_journals"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "student_wallet_postings" ADD CONSTRAINT "student_wallet_postings_accountId_fkey" FOREIGN KEY ("accountId") REFERENCES "student_wallet_accounts"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "student_wallet_lots" ADD CONSTRAINT "student_wallet_lots_walletId_fkey" FOREIGN KEY ("walletId") REFERENCES "student_wallets"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "student_wallet_lot_allocations" ADD CONSTRAINT "student_wallet_lot_allocations_lotId_fkey" FOREIGN KEY ("lotId") REFERENCES "student_wallet_lots"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "student_wallet_lot_allocations" ADD CONSTRAINT "student_wallet_lot_allocations_journalId_fkey" FOREIGN KEY ("journalId") REFERENCES "student_wallet_journals"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "student_wallet_lot_allocations" ADD CONSTRAINT "student_wallet_lot_allocations_holdId_fkey" FOREIGN KEY ("holdId") REFERENCES "student_wallet_holds"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "student_wallet_holds" ADD CONSTRAINT "student_wallet_holds_walletId_fkey" FOREIGN KEY ("walletId") REFERENCES "student_wallets"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
