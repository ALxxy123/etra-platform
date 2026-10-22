import { describe, expect, it, vi } from 'vitest';
import {
  createHeroPreloadProvider,
  heroCovers,
  heroPreloadTags,
  injectIntoHead,
  safePreloadHref,
  type HeroSource,
} from './home-preload';

const ORIGINS = ['https://files.etra.sa'];
const row = (
  thumbnailUrl: string | null,
  enrollmentOpen = true,
): HeroSource => ({ enrollmentOpen, course: { thumbnailUrl } });

describe('اختيار أغلفة الهيرو (مطابق لـshowcaseBootcamps)', () => {
  it('المفتوح للتسجيل أولاً ثم صاحب الغلاف المرفوع ثم ترتيب الخادم', () => {
    const covers = heroCovers([
      row('https://files.etra.sa/closed.webp', false),
      row(null, true),
      row('https://files.etra.sa/open-a.webp', true),
      row('https://files.etra.sa/open-b.webp', true),
    ]);
    expect(covers).toEqual([
      'https://files.etra.sa/open-a.webp',
      'https://files.etra.sa/open-b.webp',
      null,
    ]);
  });

  it('لا يتجاوز ثلاث بطاقات، ويعامل الفراغ غياباً', () => {
    const covers = heroCovers([row('  '), row('x'), row('y'), row('z')]);
    expect(covers).toHaveLength(3);
    expect(covers[0]).toBe('x');
  });
});

describe('وسوم التحميل المسبق', () => {
  it('الأولى بأولوية عالية والثانية عادية، والثالثة لا تُحمَّل مسبقاً', () => {
    const tags = heroPreloadTags(
      [
        'https://files.etra.sa/a.webp',
        'https://files.etra.sa/b.webp',
        'https://files.etra.sa/c.webp',
      ],
      ORIGINS,
    );
    expect(tags).toBe(
      '<link rel="preload" as="image" href="https://files.etra.sa/a.webp" fetchpriority="high">' +
        '<link rel="preload" as="image" href="https://files.etra.sa/b.webp">',
    );
  });

  it('الغلاف المنسَّق الاحتياطي (null) لا يُحمَّل مسبقاً ولا يُزاح ترتيب الأولوية', () => {
    const tags = heroPreloadTags([null, 'https://files.etra.sa/b.webp'], ORIGINS);
    expect(tags).toBe('<link rel="preload" as="image" href="https://files.etra.sa/b.webp">');
  });

  it('يرمّز العربية كما يفعل المتصفح لوسم img فيتطابق الطلبان', () => {
    const href = safePreloadHref('https://files.etra.sa/product-images/معسكر شبكات.webp', ORIGINS);
    expect(href).toBe(
      'https://files.etra.sa/product-images/%D9%85%D8%B9%D8%B3%D9%83%D8%B1%20%D8%B4%D8%A8%D9%83%D8%A7%D8%AA.webp',
    );
  });
});

describe('أمان القيم القادمة من القاعدة', () => {
  it.each([
    ['نطاق غير مسموح في img-src', 'https://evil.example/x.webp'],
    ['http غير مشفّر', 'http://files.etra.sa/x.webp'],
    ['مخطط javascript', 'javascript:alert(1)'],
    ['data URL', 'data:image/png;base64,AAAA'],
    ['شبه-مسار بروتوكولي', '//evil.example/x.webp'],
    ['حرف تحكّم/حقن سطر', 'https://files.etra.sa/x.webp\n<script>'],
    ['نص ليس رابطاً', 'not a url'],
  ])('يرفض %s', (_label, value) => {
    expect(safePreloadHref(value, ORIGINS)).toBeNull();
    expect(heroPreloadTags([value], ORIGINS)).toBe('');
  });

  it('يقبل مساراً من الأصل نفسه', () => {
    expect(safePreloadHref('/editorial/a.webp', ORIGINS)).toBe('/editorial/a.webp');
  });

  it('يهرّب علامات الاقتباس فلا يخرج من قيمة السمة', () => {
    const tags = heroPreloadTags(['https://files.etra.sa/a".webp'], ORIGINS);
    expect(tags).toBe(
      '<link rel="preload" as="image" href="https://files.etra.sa/a%22.webp" fetchpriority="high">',
    );
  });
});

describe('الحقن في head', () => {
  it('يضع الوسوم مباشرة بعد <head> مرة واحدة', () => {
    const html = '<html><head><title>x</title></head><body></body></html>';
    expect(injectIntoHead(html, '<link a>')).toBe(
      '<html><head><link a><title>x</title></head><body></body></html>',
    );
  });

  it('بلا وسوم أو بلا head يعيد HTML كما هو', () => {
    expect(injectIntoHead('<html></html>', '<link a>')).toBe('<html></html>');
    expect(injectIntoHead('<head></head>', '')).toBe('<head></head>');
  });
});

describe('مزوّد الوسوم', () => {
  const cover = (n: number) => row(`https://files.etra.sa/${n}.webp`);

  it('يخزّن النتيجة طوال المهلة ثم يحدّثها', async () => {
    let t = 0;
    const load = vi.fn(async () => [cover(load.mock.calls.length)]);
    const get = createHeroPreloadProvider({ load, allowedOrigins: ORIGINS, ttlMs: 1000, now: () => t });
    expect(await get()).toContain('/1.webp');
    t = 500;
    await get();
    expect(load).toHaveBeenCalledTimes(1);
    t = 1500;
    // انتهت المهلة: يخدم المخزَّن فوراً ويحدّث في الخلفية.
    expect(await get()).toContain('/1.webp');
    await vi.waitFor(() => expect(load).toHaveBeenCalledTimes(2));
    t = 1600;
    expect(await get()).toContain('/2.webp');
  });

  it('يشارك الاستعلامَ المتزامنين', async () => {
    const load = vi.fn(async () => [cover(1)]);
    const get = createHeroPreloadProvider({ load, allowedOrigins: ORIGINS });
    await Promise.all([get(), get(), get()]);
    expect(load).toHaveBeenCalledTimes(1);
  });

  it('فشل الاستعلام لا يرمي ولا يُسقط الصفحة (وسوم فارغة)', async () => {
    const get = createHeroPreloadProvider({
      load: async () => {
        throw new Error('db down');
      },
      allowedOrigins: ORIGINS,
    });
    await expect(get()).resolves.toBe('');
  });

  it('بعد فشل التحديث يبقي آخر نتيجة سليمة', async () => {
    let t = 0;
    let fail = false;
    const get = createHeroPreloadProvider({
      load: async () => {
        if (fail) throw new Error('db down');
        return [cover(1)];
      },
      allowedOrigins: ORIGINS,
      ttlMs: 1000,
      now: () => t,
    });
    expect(await get()).toContain('/1.webp');
    fail = true;
    t = 2000;
    expect(await get()).toContain('/1.webp');
    await new Promise((resolve) => setTimeout(resolve, 10));
    t = 2100;
    expect(await get()).toContain('/1.webp');
  });

  it('أول طلب لا ينتظر استعلاماً بطيئاً أكثر من المهلة', async () => {
    const get = createHeroPreloadProvider({
      load: () => new Promise(() => undefined),
      allowedOrigins: ORIGINS,
      timeoutMs: 20,
    });
    const started = Date.now();
    expect(await get()).toBe('');
    expect(Date.now() - started).toBeLessThan(500);
  });
});
