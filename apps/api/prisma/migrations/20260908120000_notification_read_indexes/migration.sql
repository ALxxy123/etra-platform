-- فهارس قراءة الإشعارات.
--
-- كل قراءات الجدول مقيَّدة بـ"userId" ثم مرتَّبة بالتاريخ أو مُرشَّحة بـ"isRead"
-- (listForUser / unreadCount / markAllRead). الفهرس المفرد على "userId" كان
-- يترك الترتيب والترشيح للمسح والفرز في الذاكرة.
CREATE INDEX "notifications_userId_createdAt_idx" ON "notifications"("userId", "createdAt");
CREATE INDEX "notifications_userId_isRead_idx" ON "notifications"("userId", "isRead");

-- زائد بعد ما سبق: "userId" بادئة الفهرسين أعلاه، فبقاؤه يُبطئ الإدراج بلا
-- أن يُسرِّع قراءة. والجدول أسرع الجداول نموّاً في المنصة.
DROP INDEX "notifications_userId_idx";
