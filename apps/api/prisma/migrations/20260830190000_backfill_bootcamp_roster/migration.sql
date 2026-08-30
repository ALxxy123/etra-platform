-- ردم سجلّ مشاركي المعسكرات.
--
-- شراء المعسكر كان يُنشئ `Enrollment` فقط، بينما جلسات الطالب تُقرأ من
-- `session_participants`. فمشتري المعسكر لم يكن يرى جلساته، و`GET /sessions/:id`
-- يردّ ٤٠٣، ولم يكن يمكن رصد حضوره فيبقى تقرير الحضور صفراً للجميع.
--
-- من هنا فصاعداً تُنشأ الصفوف في الشيفرة عند التسجيل وعند إنشاء الجلسة؛ وهذا
-- الردم يعالج ما سبق.
--
-- `gen_random_uuid()` مبنيّة في PostgreSQL 13+ — و`@default(uuid())` في Prisma
-- تُولَّد في التطبيق لا في القاعدة، فلا تُغني هنا.
-- و`ON CONFLICT DO NOTHING` يجعل إعادة التشغيل بلا أثر.
INSERT INTO "session_participants" ("id", "sessionId", "studentId", "attended", "createdAt", "updatedAt")
SELECT gen_random_uuid(), s.id, e."studentId", false, now(), now()
FROM "live_sessions" s
JOIN "courses" c ON c.id = s."courseId" AND c.kind = 'BOOTCAMP'
JOIN "enrollments" e ON e."courseId" = s."courseId"
WHERE s."deletedAt" IS NULL
  AND e."deletedAt" IS NULL
  AND e.status IN ('ACTIVE', 'COMPLETED')
ON CONFLICT ("sessionId", "studentId") DO NOTHING;
