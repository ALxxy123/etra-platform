-- تقوية قاعدة البيانات: فهارس المفاتيح الأجنبية الناقصة، مفتاح أجنبي حقيقي
-- لسفير الاشتراك، وقيود CHECK تحمي الثوابت المالية والمنطقية على مستوى القاعدة
-- بدل الاعتماد على كود التطبيق وحده.

-- ---------------------------------------------------------------------------
-- 1) فهارس على أعمدة مفاتيح أجنبية كانت بلا فهرس
--    (بطء في الربط، وبطء في الحذف المتتالي على الجدول الأب)
-- ---------------------------------------------------------------------------
CREATE INDEX IF NOT EXISTS "courses_createdById_idx" ON "courses"("createdById");
CREATE INDEX IF NOT EXISTS "quiz_answers_selectedOptionId_idx" ON "quiz_answers"("selectedOptionId");
CREATE INDEX IF NOT EXISTS "subscriptions_referredUserId_idx" ON "subscriptions"("referredUserId");

-- ---------------------------------------------------------------------------
-- 2) subscriptions.ambassadorId كان عموداً حراً بلا أي تكامل مرجعي:
--    لا شيء يمنع اشتراكاً يشير إلى سفير غير موجود.
--    SET NULL لأن الاشتراك يجب أن يبقى قائماً لو حُذف ملف السفير.
-- ---------------------------------------------------------------------------
UPDATE "subscriptions" s
   SET "ambassadorId" = NULL
 WHERE s."ambassadorId" IS NOT NULL
   AND NOT EXISTS (SELECT 1 FROM "ambassador_profiles" a WHERE a."id" = s."ambassadorId");

ALTER TABLE "subscriptions"
  ADD CONSTRAINT "subscriptions_ambassadorId_fkey"
  FOREIGN KEY ("ambassadorId") REFERENCES "ambassador_profiles"("id")
  ON DELETE SET NULL ON UPDATE CASCADE;

-- ---------------------------------------------------------------------------
-- 3) قيود CHECK — المال
--    القيود تتجاهل NULL تلقائياً، فالأعمدة الاختيارية تبقى اختيارية.
-- ---------------------------------------------------------------------------
ALTER TABLE "courses"
  ADD CONSTRAINT "courses_price_non_negative" CHECK ("price" >= 0);

ALTER TABLE "payments"
  ADD CONSTRAINT "payments_amount_positive" CHECK ("amount" > 0);

ALTER TABLE "subscriptions"
  ADD CONSTRAINT "subscriptions_amount_non_negative" CHECK ("amount" >= 0);

ALTER TABLE "referrals"
  ADD CONSTRAINT "referrals_commission_non_negative" CHECK ("commissionAmount" >= 0);

ALTER TABLE "ambassador_profiles"
  ADD CONSTRAINT "ambassador_commission_non_negative" CHECK ("commissionPerSubscription" >= 0),
  ADD CONSTRAINT "ambassador_earnings_non_negative" CHECK ("totalEarnings" >= 0);

ALTER TABLE "ambassador_payouts"
  ADD CONSTRAINT "ambassador_payouts_amount_positive" CHECK ("amount" > 0);

ALTER TABLE "wallets"
  ADD CONSTRAINT "wallets_balance_non_negative" CHECK ("balance" >= 0);

ALTER TABLE "wallet_transactions"
  ADD CONSTRAINT "wallet_txn_amount_positive" CHECK ("amount" > 0);

-- الفاتورة الضريبية: أرقام غير سالبة، نسبة ضريبة ضمن المدى، والإجمالي مطابق
-- للمجموع. الفاتورة لا تُعدَّل بعد الإصدار، فالقيد يحرس صحّتها لحظة الإنشاء.
ALTER TABLE "invoices"
  ADD CONSTRAINT "invoices_subtotal_non_negative" CHECK ("subtotal" >= 0),
  ADD CONSTRAINT "invoices_vat_amount_non_negative" CHECK ("vatAmount" >= 0),
  ADD CONSTRAINT "invoices_total_non_negative" CHECK ("total" >= 0),
  ADD CONSTRAINT "invoices_vat_rate_range" CHECK ("vatRate" >= 0 AND "vatRate" <= 1),
  ADD CONSTRAINT "invoices_total_matches_sum"
    CHECK (round("subtotal" + "vatAmount", 2) = round("total", 2));

-- ---------------------------------------------------------------------------
-- 4) قيود CHECK — التقدّم والتقييم
-- ---------------------------------------------------------------------------
ALTER TABLE "enrollments"
  ADD CONSTRAINT "enrollments_progress_range"
    CHECK ("progressPercent" >= 0 AND "progressPercent" <= 100);

ALTER TABLE "lesson_progress"
  ADD CONSTRAINT "lesson_progress_watched_non_negative" CHECK ("watchedSeconds" >= 0);

ALTER TABLE "lessons"
  ADD CONSTRAINT "lessons_duration_non_negative" CHECK ("durationSeconds" >= 0);

ALTER TABLE "courses"
  ADD CONSTRAINT "courses_duration_non_negative" CHECK ("durationMinutes" >= 0);

ALTER TABLE "assignments"
  ADD CONSTRAINT "assignments_max_score_positive" CHECK ("maxScore" > 0);

ALTER TABLE "assignment_submissions"
  ADD CONSTRAINT "submissions_score_non_negative" CHECK ("score" IS NULL OR "score" >= 0);

ALTER TABLE "quizzes"
  ADD CONSTRAINT "quizzes_passing_score_range"
    CHECK ("passingScore" >= 0 AND "passingScore" <= 100),
  ADD CONSTRAINT "quizzes_max_attempts_non_negative" CHECK ("maxAttempts" >= 0),
  ADD CONSTRAINT "quizzes_time_limit_positive"
    CHECK ("timeLimitMin" IS NULL OR "timeLimitMin" > 0);

ALTER TABLE "quiz_questions"
  ADD CONSTRAINT "quiz_questions_points_positive" CHECK ("points" > 0);

ALTER TABLE "quiz_attempts"
  ADD CONSTRAINT "quiz_attempts_score_non_negative"
    CHECK ("score" IS NULL OR "score" >= 0),
  ADD CONSTRAINT "quiz_attempts_attempt_no_positive" CHECK ("attemptNo" > 0);

-- ---------------------------------------------------------------------------
-- 5) قيود CHECK — المدد الزمنية
-- ---------------------------------------------------------------------------
ALTER TABLE "mentor_schedules"
  ADD CONSTRAINT "mentor_schedules_end_after_start" CHECK ("endAt" > "startAt");

ALTER TABLE "subscriptions"
  ADD CONSTRAINT "subscriptions_period_order"
    CHECK ("currentPeriodStart" IS NULL
        OR "currentPeriodEnd" IS NULL
        OR "currentPeriodEnd" > "currentPeriodStart");
