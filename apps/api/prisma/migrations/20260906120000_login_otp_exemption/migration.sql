-- إعفاء حساب بعينه من رمز الدخول (قرار أدمن صريح)
ALTER TABLE "users" ADD COLUMN "loginOtpExemptAt" TIMESTAMP(3);
ALTER TABLE "users" ADD COLUMN "loginOtpExemptById" UUID;

-- من منح الإعفاء. حذف حساب المانح لا يسحب الإعفاء الممنوح (SET NULL): سحبٌ
-- صامت لتخفيفٍ ما زال مقصوداً أسوأ من فقدان اسم المانح.
ALTER TABLE "users"
  ADD CONSTRAINT "users_loginOtpExemptById_fkey"
  FOREIGN KEY ("loginOtpExemptById") REFERENCES "users"("id")
  ON DELETE SET NULL ON UPDATE CASCADE;

-- لا فهرس: مسار الدخول يقرأ الصف بالبريد ثم يقرأ العمود منه، ولوحة الأدمن
-- تمسح الصفحة كاملة أصلاً. فهرسٌ هنا كلفة كتابةٍ بلا قارئ.
