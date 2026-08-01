-- معرّف منتج StreamPay تصدره بوابة خارجية، فتقييده بنوع uuid يربط نجاح الشراء
-- بشكل معرّفات طرف ثالث: أي معرّف غير uuid كان يُسقط إنشاء الدفعة بخطأ 500.
-- بقية معرّفات البوابات (moyasarPaymentId، moyasarSubscriptionId) نصّية أصلاً.
ALTER TABLE "courses"
  ALTER COLUMN "streampayProductId" SET DATA TYPE TEXT;
