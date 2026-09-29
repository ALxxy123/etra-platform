import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  announcementEmail,
  formatAnnouncementBody,
  greetingName,
  trackedLink,
  type AnnouncementEmailContent,
  type FeaturedBootcampCard,
} from './announcement.template';

const content = (overrides: Partial<AnnouncementEmailContent> = {}): AnnouncementEmailContent => ({
  id: 'a1',
  title: 'معسكر جديد',
  body: 'التسجيل مفتوح الآن',
  imageUrls: [],
  personalize: true,
  ...overrides,
});

const card = (overrides: Partial<FeaturedBootcampCard> = {}): FeaturedBootcampCard => ({
  title: 'معسكر الأمن السيبراني',
  slug: 'cyber',
  coverUrl: 'https://files.etra.sa/product-images/cover.webp',
  shortDescription: 'ستة أسابيع مباشرة',
  startsAt: new Date('2026-10-10T18:00:00Z'),
  mentorName: 'م. أحمد',
  isFree: false,
  price: 330,
  compareAtPrice: 650,
  seatsLeft: null,
  enrollmentOpen: true,
  ...overrides,
});

describe('announcementEmail', () => {
  const previous = process.env.WEB_ORIGIN;
  beforeEach(() => {
    process.env.WEB_ORIGIN = 'https://etra.sa';
  });
  afterEach(() => {
    process.env.WEB_ORIGIN = previous;
  });

  it('يهرّب HTML الأدمن ولا يمرّره خاماً', () => {
    const mail = announcementEmail({
      to: 'x@y.z',
      content: content({ title: '<b>x</b>', body: '<script>alert(1)</script>' }),
    });
    expect(mail.html).not.toContain('<script>');
    expect(mail.html).toContain('&lt;script&gt;');
    expect(mail.html).not.toContain('<b>x</b>');
  });

  it('يضع الصورة الأولى رئيسية بعرض 600 والبقية داخل المتن', () => {
    const mail = announcementEmail({
      to: 'x@y.z',
      content: content({
        imageUrls: ['https://files.etra.sa/a.jpg', 'https://files.etra.sa/b.jpg'],
      }),
    });
    expect(mail.html).toMatch(/<img src="https:\/\/files\.etra\.sa\/a\.jpg" width="600"/);
    expect(mail.html).toMatch(/<img src="https:\/\/files\.etra\.sa\/b\.jpg" width="536"/);
  });

  it('يحيّي بالاسم الأول حين يُطلب، ولا يحيّي حين يُطفأ', () => {
    const on = announcementEmail({ to: 'x', content: content(), recipientName: 'سارة محمد العلي' });
    expect(on.html).toContain('مرحباً سارة،');
    expect(on.text).toContain('مرحباً سارة،');
    const off = announcementEmail({
      to: 'x',
      content: content({ personalize: false }),
      recipientName: 'سارة',
    });
    expect(off.html).not.toContain('مرحباً');
  });

  it('زرّ الدعوة داخلي ويحمل وسوم الحملة', () => {
    const mail = announcementEmail({
      to: 'x',
      content: content({ ctaLabel: 'سجّل الآن', ctaUrl: '/bootcamps/cyber' }),
    });
    expect(mail.html).toContain(
      'https://etra.sa/bootcamps/cyber?utm_source=email&amp;utm_medium=announcement&amp;utm_campaign=a1',
    );
    expect(mail.html).toContain('سجّل الآن');
  });

  it('يسقط رابط زرّ إلى نطاق آخر إلى الرئيسية — لا بوابة تصيّد', () => {
    expect(trackedLink('https://evil.example/login', 'a1')).toBe(
      'https://etra.sa/?utm_source=email&utm_medium=announcement&utm_campaign=a1',
    );
  });

  it('الموضوع يبدأ بـ[تجربة] في رسالة التجربة، ويأخذ الموضوع المخصّص إن وُجد', () => {
    expect(announcementEmail({ to: 'x', content: content(), test: true }).subject).toBe(
      '[تجربة] معسكر جديد',
    );
    expect(
      announcementEmail({ to: 'x', content: content({ emailSubject: 'فرصة أخيرة' }) }).subject,
    ).toBe('فرصة أخيرة');
  });

  it('بطاقة المعسكر: السعر والشطب والرابط، بلا ذكر مقاعد لمعسكر بلا حدّ', () => {
    const mail = announcementEmail({ to: 'x', content: content(), bootcamp: card() });
    expect(mail.html).toContain('معسكر الأمن السيبراني');
    expect(mail.html).toContain('/bootcamps/cyber?utm_source=email');
    expect(mail.html).toContain('line-through');
    expect(mail.html).not.toContain('تبقّى');
    expect(mail.html).toContain('سجّل الآن');
  });

  it('بطاقة المعسكر: تذكر المقاعد القليلة الحقيقية، وتغيّر الزرّ حين يُغلق التسجيل', () => {
    expect(
      announcementEmail({ to: 'x', content: content(), bootcamp: card({ seatsLeft: 3 }) }).html,
    ).toContain('تبقّى ٣ مقاعد');
    const closed = announcementEmail({
      to: 'x',
      content: content(),
      bootcamp: card({ enrollmentOpen: false }),
    }).html;
    expect(closed).toContain('التسجيل مغلق حالياً');
    expect(closed).toContain('تفاصيل المعسكر');
  });

  it('يستعمل نصّ المعاينة المخصّص، وإلا أول سطر بلا علامات التنسيق', () => {
    const custom = announcementEmail({ to: 'x', content: content({ preheader: 'خصم ٥٠٪' }) });
    expect(custom.html).toContain('>خصم ٥٠٪</div>');
    const derived = announcementEmail({ to: 'x', content: content({ body: '**عرض** اليوم' }) });
    expect(derived.html).toContain('>عرض اليوم</div>');
  });
});

describe('formatAnnouncementBody', () => {
  it('فقرات وأسطر وقوائم نقطية وعريض', () => {
    const html = formatAnnouncementBody('سطر أول\nسطر ثانٍ\n\n- نقطة\n- **مهمّة**');
    expect(html).toContain('سطر أول<br />سطر ثانٍ');
    expect(html).toMatch(/<ul[^>]*><li[^>]*>نقطة<\/li><li[^>]*><strong[^>]*>مهمّة<\/strong><\/li><\/ul>/);
  });
});

describe('greetingName', () => {
  it('الاسم الأول أو لا شيء', () => {
    expect(greetingName('  أحمد علي ')).toBe('أحمد');
    expect(greetingName('')).toBeNull();
    expect(greetingName(null)).toBeNull();
  });
});
