/*
  إسقاط جدول محرّر الأكواد بعد حذف الميزة من الواجهة والباكند.

  ⚠️ يُتلف بيانات: كل ما حفظه الطلاب في المحرّر يزول. خُذ نسخة احتياطية قبل
  تشغيل هذه الهجرة على الإنتاج.

  ملاحظة: مولّد Prisma أضاف هنا سطر
  `ALTER TABLE "mentor_applications" ALTER COLUMN "id" DROP DEFAULT;`
  وقد أُزيل عمداً. هو انحراف قائم لا علاقة له بهذا الحذف: القاعدة تحمل
  `DEFAULT gen_random_uuid()` مكتوبةً يدوياً في هجرة إنشاء الجدول، بينما
  `@default(uuid())` في Prisma يولّد المعرّف في العميل فيرى الافتراضية زائدة.
  إسقاط افتراضية مفتاح أساسي في الإنتاج قرارٌ مستقلّ، ولا يُهرَّب داخل هجرة
  غرضها حذف جدول آخر.
*/

-- DropForeignKey
ALTER TABLE "code_snippets" DROP CONSTRAINT "code_snippets_lessonId_fkey";

-- DropForeignKey
ALTER TABLE "code_snippets" DROP CONSTRAINT "code_snippets_userId_fkey";

-- DropTable
DROP TABLE "code_snippets";
