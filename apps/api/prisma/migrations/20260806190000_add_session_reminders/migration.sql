-- تذكيرات الجلسة: قبل يوم وقبل ربع ساعة.
--
-- عمودان لا جدول: التذكير حدث واحد لكل جلسة لكل نوع، وجدول منفصل كان يعني
-- انضماماً في كل استعلام مقابل لا شيء.
--
-- ولماذا يُخزَّن وقت الإرسال أصلاً: بدونه ترسل المهمة المجدولة التذكير نفسه
-- في كل دورة تشغيل — تذكير كل خمس دقائق حتى موعد الجلسة.

ALTER TABLE "live_sessions"
  ADD COLUMN "remindedDayBeforeAt" TIMESTAMP(3),
  ADD COLUMN "remindedBeforeStartAt" TIMESTAMP(3);

-- المهمة تبحث عن الجلسات القادمة التي لم تُذكَّر بعد. الفهرس الجزئي يقصر
-- البحث على ما لم يُرسَل، فلا يكبر بكبر أرشيف الجلسات المنتهية.
CREATE INDEX "live_sessions_pending_reminders_idx"
  ON "live_sessions"("startAt")
  WHERE "status" = 'SCHEDULED'
    AND ("remindedDayBeforeAt" IS NULL OR "remindedBeforeStartAt" IS NULL);
