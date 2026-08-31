/**
 * حالة التوثيق الطلابي — دوال خالصة بلا قاعدة بيانات.
 *
 * سبب استقلالها: السؤال «هل هذا المستخدم طالب موثَّق الآن؟» يُطرح في مواضع
 * متباعدة (التسعير، المعاينة، الملف الشخصي، لوحة الإدارة). إجابته إن كُتبت
 * في كل موضع تختلف في التفاصيل — أحدها ينسى فحص انتهاء الصلاحية فيمنح خصماً
 * لخرّيج، وآخر يقارن بـ`>=` بدل `>` فيمنحه يوماً زائداً. فالإجابة هنا وحدها.
 */

export type StudentVerificationFields = {
  studentVerifiedAt: Date | null;
  studentVerifiedUntil: Date | null;
};

/**
 * هل التوثيق الطلابي ساري المفعول؟
 *
 * يشترط الأمرين معاً: أن يكون قد وُثِّق أصلاً، وألّا تكون صلاحيته انتهت.
 * التوثيق بلا تاريخ انتهاء يُعدّ **غير ساري** لا سارياً إلى الأبد — الغياب
 * يعني بيانات ناقصة، ومنح خصم على بيانات ناقصة خطأ في الجانب المكلف.
 */
export function isStudentActive(
  user: StudentVerificationFields | null | undefined,
  now: Date = new Date(),
): boolean {
  if (!user?.studentVerifiedAt || !user.studentVerifiedUntil) return false;
  return user.studentVerifiedUntil.getTime() > now.getTime();
}

/**
 * تاريخ انتهاء التوثيق ابتداءً من الآن.
 *
 * إعادة التحقق دورية لأن الطالب يتخرّج: خصم يُمنح مرّة ويبقى إلى الأبد يتحوّل
 * بعد سنوات إلى خصم دائم لغير مستحقّ، ولا سبيل لاكتشافه.
 */
export function expiryFrom(now: Date, months: number): Date {
  const expiry = new Date(now.getTime());
  expiry.setMonth(expiry.getMonth() + months);
  return expiry;
}
