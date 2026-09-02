/**
 * تسميات عربية لقيم الخادم الخام.
 *
 * كانت شاشة الإشعارات تعرض `SYSTEM` كما جاءت من الـenum تحت كل إشعار —
 * كلمة إنجليزية وسط واجهة عربية لا تعني للمستخدم شيئاً.
 *
 * المفاتيح هي `NotificationType` في مخطَّط Prisma حرفياً. ونوعٌ يضيفه الخادم
 * ولم يُترجَم بعد يسقط على «إشعار» لا على قيمته الخام: كلمة عامة مفهومة
 * أفضل من رمز داخلي مكشوف.
 */
const NOTIFICATION_TYPES: Record<string, string> = {
  SYSTEM: 'النظام',
  ENROLLMENT: 'تسجيل',
  PAYMENT: 'دفع',
  SUBSCRIPTION: 'اشتراك',
  ASSIGNMENT: 'واجب',
  QUIZ: 'اختبار',
  CERTIFICATE: 'شهادة',
  COMMISSION: 'عمولة',
  COURSE_UPDATE: 'تحديث معسكر',
  BADGE: 'وسام',
}

export function notificationTypeLabel(type: string): string {
  return NOTIFICATION_TYPES[type] ?? 'إشعار'
}
