-- فهرس على courseId في الجلسات.
-- كل استعلامات المعسكر ترشّح عليه (enrolledDetail، سجلّ المشاركين، الجلسات
-- المرتبطة بالدفعة) ولم يكن له فهرس، فكان المسح كاملاً على جدول ينمو بكل جلسة.
CREATE INDEX IF NOT EXISTS "live_sessions_courseId_idx" ON "live_sessions"("courseId");

-- ردم مرشد التسجيل من الدورة.
--
-- `Enrollment.mentorId` كان يُترك فارغاً عند كل تسجيل، وهو الحقل الذي تقرؤه
-- ثلاثة حرّاس: مراسلة المرشد، وتقييمه للتسليم، وإشعاره به. فبقاؤه فارغاً عطّل
-- الثلاثة لكل من اشترى — وأوضحها مشتري المعسكر.
--
-- ملاحظة: `@updatedAt` في Prisma تُضبط في التطبيق لا في القاعدة، فهذا التحديث
-- الخام لن يحرّك `updatedAt`. مقصود — والصفوف لم تتغيّر منطقياً، بل اكتمل حقل
-- كان يجب أن يُملأ منذ إنشائها.
UPDATE "enrollments" e
SET "mentorId" = c."mentorId"
FROM "courses" c
WHERE c.id = e."courseId"
  AND e."mentorId" IS NULL
  AND c."mentorId" IS NOT NULL;
