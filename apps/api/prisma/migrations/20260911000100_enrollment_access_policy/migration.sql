-- سياسة مدة الوصول للمعسكر (شهران تقويميان): بداية النافذة ونسخة السياسة
-- تُحفظان مع التسجيل لحظة التفعيل. إضافية فقط — التسجيلات القائمة تبقى على
-- شروطها السابقة (`accessPolicyVersion = NULL`) ولا يُقلَّص وصولها.
ALTER TABLE "enrollments" ADD COLUMN "accessPolicyVersion" TEXT,
ADD COLUMN "accessStartsAt" TIMESTAMP(3);
