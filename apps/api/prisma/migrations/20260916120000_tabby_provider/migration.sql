-- تقسيط تابي (2026-09-16) — بوابة ثانية بجانب StreamPay.
--
-- قيمة تعداد جديدة فقط: معرّف دفعة تابي يُحفظ في العمود العام
-- `moyasarPaymentId` كسائر البوابات، ولا يتغيّر شيء في المال ولا القيود.
ALTER TYPE "PaymentProvider" ADD VALUE IF NOT EXISTS 'TABBY';
