import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { lifecycleEmail } from '../../mail/lifecycle.templates';
import { categoryOf } from '../../lifecycle/lifecycle.rules';
import { GUIDANCE_NOTICE_PREFIX, mailKind, mailPath, toMailIntent, type RelayNotice } from './guidance-mail.rules';

const E = '11111111-1111-4111-8111-111111111111';
const Q = '22222222-2222-4222-8222-222222222222';
const notice = (over: Partial<RelayNotice> = {}): RelayNotice => ({
  id: 'n1',
  userId: 'u1',
  title: 'أجاب مرشدك عن سؤالك',
  message: 'خطأ ٤٠٩ عند الحجز المتزامن',
  dedupeKey: `guidance-inquiry-message:m1`,
  data: { enrollmentId: E, inquiryId: Q },
  ...over,
});

describe('بريد انتقالات الإرشاد', () => {
  it('إشعار الإرشاد رسالة واحدة بمفتاح من معرّف الإشعار', () => {
    expect(toMailIntent(notice())).toEqual({
      userId: 'u1',
      kind: 'guidance_update',
      dedupeKey: 'guidance-mail:n1',
      data: { title: 'أجاب مرشدك عن سؤالك', message: 'خطأ ٤٠٩ عند الحجز المتزامن', path: `/student/guidance/${E}/inquiries/${Q}`, guidanceEnrollmentId: E },
    });
    expect(toMailIntent(notice({ dedupeKey: 'support:ticket:1' }))).toBeNull();
    expect(toMailIntent(notice({ dedupeKey: null }))).toBeNull();
    // تأكيد الاشتراك يغطّيه إيصال الدفع؛ بقية إشعارات الاشتراك (نهاية المدة) تُنسخ.
    expect(toMailIntent(notice({ dedupeKey: `guidance-enrollment:${E}:paid` }))).toBeNull();
    expect(toMailIntent(notice({ dedupeKey: `guidance-enrollment:${E}:ending-soon` }))?.kind).toBe('guidance_update');
  });

  it('خطوة المتابعة المساعدة اختيارية يوقفها الطالب، وما سواها خدمة', () => {
    expect(mailKind('guidance-risk:f1:student')).toBe('guidance_nudge');
    expect(mailKind('guidance-risk:f1:owner:u2')).toBe('guidance_update');
    expect(mailKind('guidance-certificate:c1:issued')).toBe('guidance_update');
    expect(categoryOf('guidance_nudge')).toBe('MOTIVATION');
    expect(categoryOf('guidance_update')).toBe('SERVICE');
  });

  it('الوجهة داخل المنصة دائماً، ومعرّف غير صالح لا يدخل الرابط', () => {
    expect(mailPath('guidance-plan:p1:proposed', { enrollmentId: E })).toBe('/student/guidance');
    expect(mailPath('guidance-certificate:c1:issued', { enrollmentId: E })).toBe(`/student/guidance/${E}/report`);
    expect(mailPath('guidance-intro:b1', null)).toBe('/guidance/intro');
    expect(mailPath('guidance-waitlist:w1', {})).toBe('/guidance/plans');
    expect(mailPath('guidance-inquiry:q1:asked', { enrollmentId: '../admin', inquiryId: Q })).toBe('/student/guidance');
    expect(mailPath('guidance-inquiry:q1:asked', { enrollmentId: E, inquiryId: 'https://evil.test' })).toBe('/student/guidance');
    expect(mailPath('guidance-session:s1:reminder:slot:0', { enrollmentId: E })).toBe(`/student/guidance/${E}`);
  });

  it('تذكير الجلسة يحمل هوية الموعد لإعادة فحصها قبل الإرسال ولا ينسخ أسرار الاجتماع', () => {
    const metadata = {
      enrollmentId: E, sessionId: Q, slotId: '33333333-3333-4333-8333-333333333333',
      rescheduleCount: 2, startsAt: '2026-10-27T10:00:00.000Z',
    };
    const intent = toMailIntent(notice({
      dedupeKey: `guidance-session:${Q}:reminder:${metadata.slotId}:2`,
      data: { ...metadata, meetingUrl: 'https://private.test/secret', internalNotes: 'private' },
    }));
    expect(intent?.data).toMatchObject({ guidanceSessionReminder: metadata, path: `/student/guidance/${E}` });
    expect(JSON.stringify(intent)).not.toMatch(/private.test|internalNotes|meetingUrl/);
    expect(toMailIntent(notice({ dedupeKey: `guidance-session:${Q}:reminder:slot:0`, data: {} }))).toBeNull();
  });

  it('نتيجة اللاب تفتح المحاولة الآمنة من البريد ولا تثق برابط الإشعار', () => {
    const path = `/student/guidance/labs?attemptId=${Q}`;
    const intent = toMailIntent(notice({
      dedupeKey: `guidance-lab:${Q}:reviewed`,
      data: { enrollmentId: E, attemptId: Q, url: 'https://evil.test' },
    }));
    expect(intent?.kind).toBe('guidance_update');
    expect(intent?.data?.path).toBe(path);
    expect(mailPath(`guidance-lab:${Q}:changes_requested`, { attemptId: Q })).toBe(path);
    expect(mailPath('guidance-lab:wrong:reviewed', { attemptId: '../admin' })).toBe('/student/guidance/labs');
    const mail = lifecycleEmail('guidance_update', { title: 'نتيجة اللاب', message: 'راجع الملاحظات', path });
    expect(mail.html).toContain(path);
    for (const bad of [
      '/student/guidance/labs?attemptId=../admin',
      `${path}&next=https://evil.test`,
      '/student/guidance/labs?url=https://evil.test',
    ]) {
      const rejected = lifecycleEmail('guidance_update', { title: 'نتيجة اللاب', message: 'نص', path: bad });
      expect(rejected.html).not.toContain(bad);
      expect(rejected.html).toContain('/student/guidance"');
    }
    // Existing notices without the guidance prefix were never eligible and are not resent.
    expect(toMailIntent(notice({ dedupeKey: `lab-reviewed:${Q}` }))).toBeNull();
  });

  it('القالب: العنوان والنص من الإشعار مهرَّبَين، والرابط داخل المنصة، والإلغاء للاختيارية وحدها', () => {
    const update = lifecycleEmail('guidance_update', { name: 'ريم', title: 'صدرت <b>شهادتك</b>', message: 'مبروك & بالتوفيق', path: `/student/guidance/${E}/report` });
    expect(update.subject).toBe('إرشادك — صدرت <b>شهادتك</b> | إترا');
    expect(update.html).toContain('صدرت &lt;b&gt;شهادتك&lt;/b&gt;');
    expect(update.html).not.toContain('<b>شهادتك</b>');
    expect(update.html).toContain(`/student/guidance/${E}/report`);
    expect(update.text).toContain('مبروك & بالتوفيق');
    expect(update.html).not.toContain('إيقاف هذا النوع من الرسائل');

    // رابط خارج المنصة أو خارج الإرشاد لا يدخل الرسالة.
    for (const path of ['https://evil.test/x', '//evil.test', '/admin/users', 'javascript:alert(1)']) {
      const mail = lifecycleEmail('guidance_update', { title: 'تحديث', message: 'نص التحديث', path });
      expect(mail.html).toContain('/student/guidance"');
      expect(mail.html).not.toContain('evil.test');
      expect(mail.html).not.toContain('/admin/users');
    }

    const nudge = lifecycleEmail('guidance_nudge', { title: 'خطوتك التالية بانتظارك', message: 'افتح «إرشادي».', path: '/student/guidance', unsubscribeUrl: 'https://etra.sa/email/unsubscribe?token=t' });
    expect(nudge.html).toContain('إيقاف هذا النوع من الرسائل');
    expect(nudge.html).not.toMatch(/تعثّر|يحتاج انتباهاً|يحتاج تدخّلاً/);
  });
});

/**
 * حارس مصدر: النسخ إلى البريد يعرف إشعار الإرشاد ببادئة مفتاحه. إشعار جديد بمفتاح بلا
 * البادئة يصل داخل المنصة ولا يصل بالبريد — بلا أي اختبار سلوكي يفشل.
 */
describe('مفاتيح إشعارات الإرشاد', () => {
  const ROOT = join(__dirname, '..');
  const files = (dir: string): string[] =>
    readdirSync(dir).flatMap((name) => {
      const full = join(dir, name);
      if (statSync(full).isDirectory()) return files(full);
      return name.endsWith('.ts') && !name.endsWith('.spec.ts') ? [full] : [];
    });

  it('كل مفتاح إشعار في وحدة الإرشاد يبدأ ببادئتها', () => {
    // مفاتيح أحداث التعثّر مفاتيح صفوف لا إشعارات.
    const EVENT_KEYS = join(ROOT, 'risk', 'risk-rules.ts');
    const found: string[] = [];
    for (const file of files(ROOT)) {
      if (file === EVENT_KEYS) continue;
      for (const match of readFileSync(file, 'utf8').matchAll(/dedupeKey: [`']([^`'$]*)/g)) {
        found.push(match[1]!);
        expect(match[1]!.startsWith(GUIDANCE_NOTICE_PREFIX) || match[1] === '', `${file}: ${match[1]}`).toBe(true);
      }
    }
    expect(found.length).toBeGreaterThan(30);
  });
});
