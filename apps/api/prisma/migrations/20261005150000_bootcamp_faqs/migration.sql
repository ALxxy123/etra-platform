/*
  الأسئلة الشائعة عن المعسكر: JSONB مصفوفة { question, answer } بترتيب الأدمن.
  إضافة بقيمة افتراضية فالكود القديم يبقى سليماً، ولا مساس بالبيانات القائمة.
  كُتبت يدوياً لا بمولّد Prisma (انحراف `mentor_applications.id` القائم).
*/

ALTER TABLE "courses" ADD COLUMN "faqs" JSONB NOT NULL DEFAULT '[]';

ALTER TABLE "courses" ADD CONSTRAINT "courses_faqs_is_array"
  CHECK (jsonb_typeof("faqs") = 'array');
