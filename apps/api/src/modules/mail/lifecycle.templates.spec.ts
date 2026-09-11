import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { LIFECYCLE_KINDS } from '../lifecycle/lifecycle.rules';
import {
  LIFECYCLE_TEMPLATE_KINDS,
  lifecycleEmail,
  riyadhDateTime,
  siteLink,
} from './lifecycle.templates';

beforeEach(() => vi.stubEnv('WEB_ORIGIN', 'https://etra.sa'));
afterEach(() => vi.unstubAllEnvs());

const sample = {
  name: 'سارة',
  courseTitle: 'معسكر الويب',
  courseId: 'course-1',
  expiresAt: '2026-11-10T09:00:00.000Z',
  accessStartsAt: '2026-09-10T09:00:00.000Z',
  assignmentTitle: 'مشروع الواجهة',
  assignmentId: 'assignment-1',
  dueAt: '2026-10-01T18:00:00.000Z',
  sessionTitle: 'جلسة المراجعة',
  sessionId: 'session-1',
  startAt: '2026-10-02T17:00:00.000Z',
  amount: 299,
  currency: 'SAR',
  camps: [{ title: 'معسكر الويب', progressPercent: 40, expiresAt: '2026-11-10T09:00:00.000Z' }],
};

describe('قوالب رسائل رحلة المتعلّم', () => {
  it('لكل نوع في سجلّ القواعد قالبٌ، ولا قالب بلا قاعدة', () => {
    expect([...LIFECYCLE_TEMPLATE_KINDS].sort()).toEqual(Object.keys(LIFECYCLE_KINDS).sort());
  });

  it.each(LIFECYCLE_TEMPLATE_KINDS)('%s: عربي RTL، ونسخة نصية، وزر واحد داخل المنصة', (kind) => {
    const mail = lifecycleEmail(kind, sample);
    expect(mail.subject).toMatch(/إترا$/);
    expect(mail.html).toContain('dir="rtl"');
    expect(mail.text).toContain('سارة');
    expect(mail.text).toContain('https://etra.sa/');
    expect(mail.html).not.toMatch(/undefined|null|NaN|\[object/);
    expect(mail.text).not.toMatch(/undefined|null|NaN|\[object/);
    // زر رئيسي واحد: رابط الإجراء يظهر مرة واحدة كزرّ ملوّن
    expect(mail.html.match(/border-radius:10px;background:#5234b7/g)?.length).toBe(1);
  });

  it('يعمل بلا بيانات اختيارية دون فراغات أو قيم مكسورة', () => {
    for (const kind of LIFECYCLE_TEMPLATE_KINDS) {
      const mail = lifecycleEmail(kind, {});
      expect(mail.text).not.toMatch(/undefined|null|NaN/);
      expect(mail.text).toContain('أهلاً بك،');
    }
  });

  it('يهرّب الأسماء والمحتوى ويرفض الروابط الخارجية والبروتوكولات غير الآمنة', () => {
    const mail = lifecycleEmail('no_start', {
      name: '<script>alert(1)</script>',
      courseTitle: '<img src=x onerror=alert(1)>',
      actionUrl: 'javascript:alert(1)',
      unsubscribeUrl: 'https://evil.example/token',
    });
    expect(mail.html).not.toContain('<script>');
    expect(mail.html).not.toContain('<img src=x');
    expect(mail.html).not.toContain('javascript:');
    expect(mail.html).not.toContain('evil.example');
    expect(mail.html).toContain('&lt;script&gt;');
  });

  it('siteLink يقبل مسارات المنصة ويسقط غيرها إلى المسار الافتراضي', () => {
    expect(siteLink('/student/bootcamps/x', '/student')).toBe('https://etra.sa/student/bootcamps/x');
    expect(siteLink('https://user:pass@etra.sa/x', '/student')).toBe('https://etra.sa/student');
    expect(siteLink('//evil.example/x', '/student')).toBe('https://etra.sa/student');
    expect(siteLink(undefined, '/student')).toBe('https://etra.sa/student');
  });

  it('يعرض نهاية الوصول بتوقيت الرياض وبالتقويم الميلادي', () => {
    const mail = lifecycleEmail('expiry_7', sample);
    expect(mail.text).toContain(`نهاية الوصول: ${riyadhDateTime(sample.expiresAt)} بتوقيت الرياض`);
    expect(riyadhDateTime('2026-11-10T21:30:00Z')).toContain('نوفمبر');
    expect(riyadhDateTime('ليس تاريخاً')).toBeNull();
  });

  it('رسالة التأكيد تذكر المدة وما يبقى بعدها ولا توحي بوصول دائم', () => {
    const mail = lifecycleEmail('welcome', sample);
    expect(mail.text).toContain('شهران تقويميان');
    expect(mail.text).toContain('بداية الوصول');
    expect(mail.text).toContain('نهاية الوصول');
    expect(mail.text).not.toContain('دائم');
  });

  it('رسالة الانتهاء توضح ما بقي متاحاً', () => {
    const mail = lifecycleEmail('expired', sample);
    expect(mail.text).toContain('الشهادات');
    expect(mail.text).toContain('فواتيرك');
  });

  it('لا تدّعي الغياب: التعويض يقول «لم يُسجَّل حضورك»', () => {
    expect(lifecycleEmail('session_replay', sample).text).toContain('لم يُسجَّل حضورك');
  });

  it('الرسائل الاختيارية تحمل رابط الإيقاف في HTML والنص، ورسائل الخدمة لا', () => {
    const url = 'https://etra.sa/email/unsubscribe?token=signed';
    const optional = lifecycleEmail('inactive_5', { ...sample, unsubscribeUrl: url });
    expect(optional.html).toContain(url);
    expect(optional.text).toContain(url);
    expect(optional.text).toContain('تفضيلات البريد');
    expect(lifecycleEmail('expired', sample).text).not.toContain('تفضيلات البريد');
  });

  it('يستعمل الدرس التالي حين يُعرف', () => {
    const mail = lifecycleEmail('inactive_5', {
      ...sample,
      nextLessonTitle: 'مقدمة React',
      nextLessonPath: '/student/courses/course-1/lessons/lesson-3',
    });
    expect(mail.text).toContain('«مقدمة React»');
    expect(mail.text).toContain('https://etra.sa/student/courses/course-1/lessons/lesson-3');
  });

  it('إلغاء الجلسة يختلف عن تغيير موعدها', () => {
    expect(lifecycleEmail('session_updated', { ...sample, change: 'cancelled' }).subject).toContain('أُلغيت');
    expect(lifecycleEmail('session_updated', { ...sample, change: 'rescheduled' }).subject).toContain('موعد جديد');
  });

  it('يرفض النوع غير المعروف بدل إرسال محتوى خاطئ', () => {
    expect(() => lifecycleEmail('unknown', {})).toThrow();
  });
});
