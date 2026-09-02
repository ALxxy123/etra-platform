import { describe, expect, it } from 'vitest'
import { notificationTypeLabel } from './studentLabels'

describe('notificationTypeLabel', () => {
  /*
   * القيم هي `NotificationType` في مخطَّط Prisma حرفياً — لا تخميناً. أي
   * نوع يضيفه الخادم ولا يُترجَم هنا يسقط على التسمية العامة لا على الخام.
   */
  it('يترجم كل نوع يرسله الخادم إلى العربية', () => {
    expect(notificationTypeLabel('SYSTEM')).toBe('النظام')
    expect(notificationTypeLabel('ENROLLMENT')).toBe('تسجيل')
    expect(notificationTypeLabel('PAYMENT')).toBe('دفع')
    expect(notificationTypeLabel('SUBSCRIPTION')).toBe('اشتراك')
    expect(notificationTypeLabel('ASSIGNMENT')).toBe('واجب')
    expect(notificationTypeLabel('QUIZ')).toBe('اختبار')
    expect(notificationTypeLabel('CERTIFICATE')).toBe('شهادة')
    expect(notificationTypeLabel('COMMISSION')).toBe('عمولة')
    expect(notificationTypeLabel('COURSE_UPDATE')).toBe('تحديث معسكر')
    expect(notificationTypeLabel('BADGE')).toBe('وسام')
  })

  /*
   * الخادم قد يضيف نوعاً جديداً قبل أن تعرفه الواجهة. عرض القيمة الخام
   * («BADGE_AWARDED») أسوأ من كلمة عامة مفهومة — والمستخدم لا يقرأ enum.
   */
  it('يردّ تسمية عامة لنوع لا يعرفه بدل القيمة الخام', () => {
    expect(notificationTypeLabel('SOMETHING_NEW')).toBe('إشعار')
    expect(notificationTypeLabel('')).toBe('إشعار')
  })
})
