import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import * as securityHeaders from './security-headers';
import {
  buildBaseDirectives,
  buildHtmlDirectives,
  collectInlineHashes,
  hashesFromHtml,
  isCrossOriginAsset,
  originOf,
  parseWebOrigins,
  PERMISSIONS_POLICY,
  REFERRER_POLICY,
  resolveCspHosts,
  serializeCsp,
  sourceHash,
  toWebSocketOrigin,
} from './security-headers';

const PROD_ENV = {
  WEB_ORIGIN: 'https://etra.sa',
  R2_PUBLIC_URL: 'https://files.etra.sa',
} as NodeJS.ProcessEnv;

/** كل توجيه يجب أن يخلو من المصادر الفضفاضة التي رصدها OWASP ZAP. */
function assertNoWildcards(directives: Record<string, string[]>): void {
  for (const [name, values] of Object.entries(directives)) {
    for (const value of values) {
      expect(value, `${name} يحوي مصدراً فضفاضاً`).not.toBe('*');
      expect(value, `${name} يحوي مخطّطاً مفتوحاً`).not.toBe('https:');
      expect(value, `${name} يحوي مخطّطاً مفتوحاً`).not.toBe('http:');
      expect(value, `${name} يحوي مخطّطاً مفتوحاً`).not.toBe('wss:');
      expect(value, `${name} يحوي نطاقاً ببدل`).not.toContain('*.');
    }
  }
}

describe('هاشات السكربتات الداخلية', () => {
  it('يستخرج السكربتات الداخلية ويتجاهل ذوات src', () => {
    const html =
      '<script src="/a.js"></script><script>alert(1)</script>' +
      '<script type="module">alert(2)</script>';
    const hashes = hashesFromHtml(html);
    expect(hashes.scripts).toEqual([
      sourceHash('alert(1)'),
      sourceHash('alert(2)'),
    ]);
  });

  it('يزيل التكرار بين الصفحات', () => {
    const html = '<script>same()</script><script>same()</script>';
    expect(hashesFromHtml(html).scripts).toHaveLength(1);
  });

  it('يجمع من كل صفحات البناء مهما تداخلت مجلداتها', () => {
    const dist = mkdtempSync(join(tmpdir(), 'etra-dist-'));
    writeFileSync(join(dist, 'index.html'), '<script>shell()</script>');
    mkdirSync(join(dist, 'payment'), { recursive: true });
    writeFileSync(
      join(dist, 'payment', 'callback.html'),
      '<script>pay()</script>',
    );

    const hashes = collectInlineHashes(dist);
    expect(hashes.scripts).toContain(sourceHash('shell()'));
    expect(hashes.scripts).toContain(sourceHash('pay()'));
  });

  it('يلتقط عناصر style الداخلية', () => {
    expect(hashesFromHtml('<style>a{color:red}</style>').styles).toEqual([
      sourceHash('a{color:red}'),
    ]);
  });
});

describe('السياسة الأساسية', () => {
  const directives = buildBaseDirectives(PROD_ENV);

  it('لا تسمح بسكربتات داخلية ولا eval', () => {
    expect(directives['script-src']).toEqual(["'self'"]);
    expect(directives['script-src']).not.toContain("'unsafe-inline'");
    expect(directives['script-src']).not.toContain("'unsafe-eval'");
  });

  it('لا تحوي أي مصدر فضفاض', () => {
    assertNoWildcards(directives);
  });

  it('تضبط التوجيهات الدفاعية المطلوبة', () => {
    expect(directives['default-src']).toEqual(["'self'"]);
    expect(directives['object-src']).toEqual(["'none'"]);
    expect(directives['base-uri']).toEqual(["'self'"]);
    expect(directives['frame-ancestors']).toEqual(["'none'"]);
    expect(directives['form-action']).toEqual(["'self'"]);
    expect(directives['script-src-attr']).toEqual(["'none'"]);
  });

  /*
   * رفع مقطع الدرس يذهب من متصفّح المرشد إلى Bunny مباشرة عبر TUS — نداء
   * `connect-src` لا إطار. ونقصُه يفشل الرفع **صامتاً**: خطأ في وحدة تحكّم
   * المتصفّح لا يراه المرشد ولا يملك تفسيره.
   */
  it('تسمح برفع TUS إلى Bunny من المتصفّح', () => {
    expect(directives['connect-src']).toContain('https://video.bunnycdn.com');
  });

  it('تحصر الصور والاتصال في نطاقات إترا المعروفة', () => {
    expect(directives['img-src']).toContain('https://files.etra.sa');
    expect(directives['img-src']).not.toContain('https:');
    expect(directives['connect-src']).toContain('wss://etra.sa');
  });

  // كانت معلّقة بمتغيّر بيئة غاب من الإنتاج فاختفت صور حسابات قوقل كلها.
  it('تسمح بصور حسابات قوقل دون الاعتماد على متغيّر بيئة', () => {
    expect(directives['img-src']).toContain('https://lh3.googleusercontent.com');
    expect(directives['img-src']).not.toContain('https://*.googleusercontent.com');
  });

  /*
   * سكربت SDK يأتي من stream-embed، لكنّ الإطار الذي يركّبه يمرّ بثلاث قفزات
   * (رابط مختصر ← خدمة التوجيه ← صفحة الدفع). وCSP يفحص **كل قفزة**، فنقص
   * أيّ حلقة يحجب الإطار ويعرض «هذا المحتوى محظور» بدل نموذج الدفع — وهو ما
   * أوقف المبيعات فعلاً حتى 2026-09-03.
   */
  it('تسمح بكل قفزات سلسلة رابط الدفع لا بالقفزة الأولى وحدها', () => {
    for (const host of [
      'https://stream-embed.streampay.sa',
      'https://streampay.sa',
      'https://stream-app-service.streampay.sa',
      'https://billing.streampay.sa',
    ]) {
      expect(directives['frame-src']).toContain(host);
    }
  });

  /*
   * الإطار يُركَّب على النطاق المحسّن للخصوصية بينما تأتي الواجهة البرمجية من
   * `www.youtube.com`؛ ونقصُ أيّهما يحجب الدرس ويترك مستطيلاً أسود بلا رسالة.
   */
  it('تسمح بنطاقَي مشغّل YouTube معاً لدروس الفيديو', () => {
    expect(directives['frame-src']).toContain('https://www.youtube.com');
    expect(directives['frame-src']).toContain(
      'https://www.youtube-nocookie.com',
    );
  });
});

describe('سياسة الأذونات', () => {
  it('allows authenticated PDF blob previews and the explicitly configured API document origin', () => {
    const hosts = resolveCspHosts({ API_PUBLIC_URL: 'https://api.etra.test/api' });
    const policy = buildBaseDirectives({}, hosts);
    expect(policy['frame-src']).toContain('blob:');
    expect(policy['frame-src']).toContain('https://api.etra.test');
    expect(policy['frame-src']).not.toContain('*');
  });
  /*
   * `payment=(self)` كانت تحجب Apple Pay/Google Pay داخل إطار البوابة: الإذن
   * يُمنح للأصل المُدرَج، و`self` هي إترا لا `billing.streampay.sa`.
   */
  it('تفوّض الدفع لأصل البوابة لا لإترا وحدها', () => {
    expect(PERMISSIONS_POLICY).toContain(
      'payment=(self "https://billing.streampay.sa")',
    );
  });

  /*
   * `fullscreen=(self)` وحدها كانت تمنع إطار YouTube من ملء الشاشة، فيستبدل
   * YouTube زرّ ملء الشاشة بزرّ «Watch on YouTube» — سياستنا نحن كانت تدفع
   * الطالب خارج الموقع وتسلّمه رابط الدرس. وبلا `autoplay` مفوَّضاً يرفض
   * المتصفّح أمر التشغيل الآتي من أزرارنا فيبقى الدرس ساكناً.
   */
  it('تفوّض ملء الشاشة والتشغيل لإطارات الفيديو لا لإترا وحدها', () => {
    for (const feature of ['fullscreen', 'autoplay', 'encrypted-media']) {
      expect(PERMISSIONS_POLICY).toContain(
        `${feature}=(self "https://iframe.mediadelivery.net" "https://www.youtube-nocookie.com" "https://www.youtube.com")`,
      );
    }
  });

  it('تُبقي الواجهات غير المستعملة مغلقة', () => {
    for (const feature of ['camera', 'microphone', 'geolocation', 'usb']) {
      expect(PERMISSIONS_POLICY).toContain(`${feature}=()`);
    }
  });
});

describe('سياسة صفحات HTML', () => {
  const hashes = {
    scripts: [sourceHash('boot()')],
    styles: [sourceHash('a{}')],
  };
  const directives = buildHtmlDirectives(PROD_ENV, hashes);

  it('تسمح بسكربتات Next بالهاش لا بـunsafe-inline', () => {
    expect(directives['script-src']).toContain(sourceHash('boot()'));
    expect(directives['script-src']).not.toContain("'unsafe-inline'");
    expect(directives['script-src']).not.toContain("'unsafe-eval'");
  });

  it('تحصر السكربتات الخارجية في الدفع والتحليلات ومشغّل الفيديو وودجات تابي', () => {
    const external = (directives['script-src'] ?? []).filter((source) =>
      source.startsWith('https://'),
    );
    expect(external).toEqual([
      'https://stream-embed.streampay.sa',
      'https://static.cloudflareinsights.com',
      'https://www.youtube.com',
      'https://checkout.tabby.ai',
    ]);
  });

  it('تُبقي style-src صارمة وتحصر التساهل في خواص style', () => {
    expect(directives['style-src']).not.toContain("'unsafe-inline'");
    expect(directives['style-src']).toContain(sourceHash('a{}'));
    expect(directives['style-src-attr']).toEqual(["'unsafe-inline'"]);
  });

  it('لا تحوي أي مصدر فضفاض', () => {
    assertNoWildcards(directives);
  });

  /*
   * ودجات تابي الرسمية شرطٌ في فحص تابي (QA round 1). ما تحتاجه مقيس في متصفح
   * بسكربتاتها الحقيقية (`TABBY_WIDGETS`)، وهذا الاختبار يثبّته **بالضبط**: أي
   * نطاق تابي زائد، أو تساهل ينتقل إلى `style-src` أو `script-src`، يُسقطه.
   */
  it('تسمح لودجات تابي بأصولها الرسمية وحدها وفي توجيهاتها وحدها', () => {
    const tabbyByDirective = Object.fromEntries(
      Object.entries(directives)
        .map(
          ([name, values]): [string, string[]] => [
            name,
            values.filter((source) => source.includes('tabby')),
          ],
        )
        .filter(([, values]) => values.length > 0),
    );
    expect(tabbyByDirective).toEqual({
      'script-src': ['https://checkout.tabby.ai'],
      'img-src': ['https://checkout.tabby.ai'],
      'font-src': ['https://cdn.tabby.ai'],
      'connect-src': ['https://checkout.tabby.ai'],
    });
    // لا إطار: نوافذ الودجات طبقات داخل الصفحة.
    expect(directives['frame-src']?.some((source) => source.includes('tabby'))).toBe(false);
  });

  /*
   * ودجات تابي تحقن `<style>` في Shadow DOM وقت التشغيل، فالتساهل محصور في
   * عناصر النمط وحدها — وبلا هاشات في التوجيه نفسه، لأن وجود هاش يُبطل
   * `'unsafe-inline'` في CSP3 فتنكسر الودجات بصمت.
   */
  it('تحصر تساهل الأنماط الجديد في style-src-elem بلا هاشات', () => {
    expect(directives['style-src-elem']).toEqual(["'self'", "'unsafe-inline'"]);
    expect(directives['style-src']).toEqual(["'self'", sourceHash('a{}')]);
  });

  it('لا تمسّ ودجات تابي سياسة استجابات الـAPI', () => {
    const base = buildBaseDirectives(PROD_ENV);
    const all = Object.values(base).flat();
    expect(all.some((source) => source.includes('tabby'))).toBe(false);
    expect(base).not.toHaveProperty('style-src-elem');
  });
});

/*
 * ودجات تابي ترفض طلب خطط التقسيط بلا `Referer` (٤٠٠ ⇒ أرقام عامّة لا خطط إترا).
 * `strict-origin` يرسل الأصل وحده: أي سياسة ترسل المسار أو الاستعلام لطرف ثالث
 * (`unsafe-url`، `no-referrer-when-downgrade`، `origin-when-cross-origin`،
 * `strict-origin-when-cross-origin`) تسرّب رموز الروابط، وأي سياسة لا ترسل شيئاً
 * تكسر تابي.
 */
describe('Referrer-Policy', () => {
  it('الأصل وحده، ولا شيء عند النزول إلى HTTP', () => {
    expect(REFERRER_POLICY).toBe('strict-origin');
  });
});

describe('لا صندوق رملي بعد حذف محرّر الأكواد', () => {
  /*
   * كان `'unsafe-eval'` محصوراً في صفحة المحرّر لتشغيل كود الطالب. وقد حُذف
   * المحرّر، فبقاء الاستثناء يعني سطح هجوم بلا ميزة تبرّره.
   */
  it('لا تصدّر الوحدة باني سياسة صندوق رملي', () => {
    expect(securityHeaders).not.toHaveProperty('buildSandboxDirectives');
  });

  it('لا يظهر unsafe-eval في أي سياسة', () => {
    const html = buildHtmlDirectives(PROD_ENV, {
      scripts: [sourceHash('boot()')],
      styles: [sourceHash('a{}')],
    });
    expect(serializeCsp(html)).not.toContain('unsafe-eval');
    expect(serializeCsp(buildBaseDirectives(PROD_ENV))).not.toContain(
      'unsafe-eval',
    );
  });
});

describe('اشتقاق النطاقات من البيئة', () => {
  it('تسمح باتصال Cloudflare Web Analytics', () => {
    expect(resolveCspHosts(PROD_ENV).connect).toContain(
      'https://cloudflareinsights.com',
    );
  });

  it('تشتق نطاق رفع R2 من العنوان الصريح أو معرّف الحساب', () => {
    const explicit = resolveCspHosts({
      ...PROD_ENV,
      R2_ENDPOINT:
        'https://8b8daa0a27105b44edf0c5f52da5603c.r2.cloudflarestorage.com/path',
    } as NodeJS.ProcessEnv);
    expect(explicit.connect).toContain(
      'https://8b8daa0a27105b44edf0c5f52da5603c.r2.cloudflarestorage.com',
    );

    const byAccount = resolveCspHosts({
      ...PROD_ENV,
      R2_ACCOUNT_ID: '8b8daa0a27105b44edf0c5f52da5603c',
    } as NodeJS.ProcessEnv);
    expect(byAccount.connect).toContain(
      'https://8b8daa0a27105b44edf0c5f52da5603c.r2.cloudflarestorage.com',
    );
  });

  it('يقبل توسيعاً من متغيّرات CSP_*_HOSTS', () => {
    const hosts = resolveCspHosts({
      ...PROD_ENV,
      CSP_IMG_HOSTS: 'https://extra.example, https://two.example',
      CSP_FRAME_HOSTS: 'https://frames.example',
    } as NodeJS.ProcessEnv);
    expect(hosts.img).toContain('https://extra.example');
    expect(hosts.img).toContain('https://two.example');
    expect(hosts.frame).toContain('https://frames.example');
  });

  it('يضيف نطاق أصول PostHog المرافق أياً كانت المنطقة', () => {
    expect(resolveCspHosts(PROD_ENV).connect).toContain(
      'https://eu-assets.i.posthog.com',
    );
    const us = resolveCspHosts({
      ...PROD_ENV,
      NEXT_PUBLIC_POSTHOG_HOST: 'https://us.i.posthog.com',
    } as NodeJS.ProcessEnv);
    expect(us.connect).toContain('https://us.i.posthog.com');
    expect(us.connect).toContain('https://us-assets.i.posthog.com');
  });

  it('يسمح للمتصفّح بالرفع المباشر إلى R2 بشكليه', () => {
    const hosts = resolveCspHosts({
      ...PROD_ENV,
      R2_ENDPOINT: 'https://8b8daa0a.r2.cloudflarestorage.com',
      R2_BUCKET_NAME: 'etra-files',
    } as NodeJS.ProcessEnv);

    // الرابط الموقّع يذهب إلى الحاوية كنطاق فرعي — وهو ما يبنيه SDK فعلاً.
    expect(hosts.connect).toContain(
      'https://etra-files.8b8daa0a.r2.cloudflarestorage.com',
    );
    expect(hosts.connect).toContain('https://8b8daa0a.r2.cloudflarestorage.com');
  });

  it('يشتقّ عنوان R2 من رقم الحساب حين لا يُضبط العنوان صراحةً', () => {
    const hosts = resolveCspHosts({
      ...PROD_ENV,
      R2_ACCOUNT_ID: '8b8daa0a',
      R2_BUCKET: 'etra-files',
    } as NodeJS.ProcessEnv);

    expect(hosts.connect).toContain(
      'https://etra-files.8b8daa0a.r2.cloudflarestorage.com',
    );
  });

  it('يسمح بعرض وسائط المحادثة الموقّعة من واجهة R2 في img-src وmedia-src', () => {
    const env = {
      ...PROD_ENV,
      R2_ACCOUNT_ID: '8b8daa0a',
      R2_BUCKET: 'etra-files',
    } as NodeJS.ProcessEnv;
    const directives = buildBaseDirectives(env);
    for (const directive of ['img-src', 'media-src'] as const) {
      expect(directives[directive]).toContain('https://etra-files.8b8daa0a.r2.cloudflarestorage.com');
      expect(directives[directive]).not.toContain('https:');
    }
  });

  it('لا يفتح connect-src على R2 حين لا تخزين مضبوطاً', () => {
    expect(
      resolveCspHosts(PROD_ENV).connect.some((host) =>
        host.includes('r2.cloudflarestorage.com'),
      ),
    ).toBe(false);
  });

  it('يشتقّ نطاق Sentry من الـDSN بلا كشف قيمته', () => {
    const hosts = resolveCspHosts({
      ...PROD_ENV,
      SENTRY_DSN: 'https://abc123@o1.ingest.de.sentry.io/42',
    } as NodeJS.ProcessEnv);
    expect(hosts.connect).toContain('https://o1.ingest.de.sentry.io');
  });

  it('يتجاهل القيم غير الصالحة بدل إسقاط الإقلاع', () => {
    expect(originOf('not a url')).toBeNull();
    expect(originOf(undefined)).toBeNull();
    expect(originOf('https://files.etra.sa/deep/path')).toBe(
      'https://files.etra.sa',
    );
  });

  it('يحوّل الأصل إلى نظيره على WebSocket', () => {
    expect(toWebSocketOrigin('https://etra.sa')).toBe('wss://etra.sa');
    expect(toWebSocketOrigin('http://localhost:3000')).toBe(
      'ws://localhost:3000',
    );
    expect(toWebSocketOrigin(null)).toBeNull();
  });

  it('يضمّ الأصول الإضافية إلى أصل الواجهة بلا تكرار', () => {
    expect(
      parseWebOrigins(
        'https://etra.sa',
        'https://www.etra.sa, https://etra.sa',
      ),
    ).toEqual(['https://etra.sa', 'https://www.etra.sa']);
    expect(parseWebOrigins('https://etra.sa')).toEqual(['https://etra.sa']);
    expect(parseWebOrigins(undefined)).toEqual(['http://localhost:3000']);
  });
});

describe('التسلسل', () => {
  it('يكتب التوجيهات بلا قيم كتوجيه مفرد', () => {
    expect(
      serializeCsp({
        'default-src': ["'self'"],
        'upgrade-insecure-requests': [],
      }),
    ).toBe("default-src 'self'; upgrade-insecure-requests");
  });
});

describe('isCrossOriginAsset', () => {
  it('شعار البريد وحده يُضمَّن من أصول أخرى — والبقية محصورة', () => {
    expect(isCrossOriginAsset('logo-email.png')).toBe(true);
    expect(isCrossOriginAsset('etra-logo.png')).toBe(true);
    expect(isCrossOriginAsset('seat-gift-etra.jpg')).toBe(true);
    expect(isCrossOriginAsset('seat-gift-etra.webp')).toBe(false);
    expect(isCrossOriginAsset('private-upload.png')).toBe(false);
    expect(isCrossOriginAsset('index.html')).toBe(false);
  });
});

describe('HSTS صريحة', () => {
  it('الافتراضي سنة بلا includeSubDomains ولا preload (مطابق لما يراه المتصفّح اليوم)', () => {
    expect(securityHeaders.resolveHsts({} as NodeJS.ProcessEnv)).toEqual({
      maxAge: 31_536_000,
      includeSubDomains: false,
      preload: false,
    });
  });

  it('includeSubDomains قرار صريح بمتغيّر بيئة', () => {
    const hsts = securityHeaders.resolveHsts({
      HSTS_INCLUDE_SUBDOMAINS: 'true',
    } as NodeJS.ProcessEnv);
    expect(hsts.includeSubDomains).toBe(true);
    expect(hsts.preload).toBe(false);
  });

  it('preload لا يُفعَّل بدون includeSubDomains', () => {
    expect(
      securityHeaders.resolveHsts({ HSTS_PRELOAD: 'true' } as NodeJS.ProcessEnv)
        .preload,
    ).toBe(false);
  });

  it('preload لا يُفعَّل بمدّة أقصر من سنة', () => {
    expect(
      securityHeaders.resolveHsts({
        HSTS_PRELOAD: 'true',
        HSTS_INCLUDE_SUBDOMAINS: 'true',
        HSTS_MAX_AGE: '15552000',
      } as NodeJS.ProcessEnv).preload,
    ).toBe(false);
  });

  it('preload يُفعَّل حين تتحقق كل شروطه معاً', () => {
    expect(
      securityHeaders.resolveHsts({
        HSTS_PRELOAD: 'true',
        HSTS_INCLUDE_SUBDOMAINS: 'true',
        HSTS_MAX_AGE: '63072000',
      } as NodeJS.ProcessEnv),
    ).toEqual({ maxAge: 63_072_000, includeSubDomains: true, preload: true });
  });

  it.each(['abc', '-5', '999999999', ''])(
    'قيمة max-age غير صالحة (%s) تعود للافتراضي',
    (value) => {
      expect(
        securityHeaders.resolveHsts({ HSTS_MAX_AGE: value } as NodeJS.ProcessEnv)
          .maxAge,
      ).toBe(31_536_000);
    },
  );
});

/*
 * قفل القوائم المبرَّرة. إضافة نطاق إطار أو worker هنا يستلزم تعديل هذا الاختبار
 * عمداً وكتابة سببه — فلا يتسلّل مصدر جديد بصمت.
 */
describe('قائمتا frame-src وworker-src مبرَّرتان ومحصورتان', () => {
  const html = () => buildHtmlDirectives(PROD_ENV, { scripts: [], styles: [] });

  it('frame-src: الأصول المحددة للدفع والفيديو ومعاينات اللابات الاختيارية', () => {
    expect([...(html()['frame-src'] ?? [])].sort()).toEqual(
      [
        "'self'",
        // معاينة PDF للشهادة عند الأدمن (iframe على blob: URL).
        'blob:',
        // StreamPay: سكربت الـSDK ثم القفزات الثلاث لرابط الدفع.
        'https://stream-embed.streampay.sa',
        'https://streampay.sa',
        'https://stream-app-service.streampay.sa',
        'https://billing.streampay.sa',
        // مشغّل Bunny Stream لدروس الفيديو.
        'https://iframe.mediadelivery.net',
        // مشغّل YouTube (النطاقان معاً — انظر الشرح في resolveCspHosts).
        'https://www.youtube.com',
        'https://www.youtube-nocookie.com',
        // Lab previews load only after explicit user consent; exact pinned origins, no wildcard.
        'https://2-19-8-sandpack.codesandbox.io',
        'https://embed.figma.com',
        'https://www.figma.com',
      ].sort(),
    );
  });

  it('frame-src لا يفتح الصفحات لأي إطار عام ولا data:', () => {
    for (const source of html()['frame-src'] ?? []) {
      expect(['*', 'https:', 'http:', 'data:']).not.toContain(source);
    }
  });

  it('frame-ancestors none: لا أحد يضمّن إترا في إطار', () => {
    expect(html()['frame-ancestors']).toEqual(["'none'"]);
  });

  it('worker-src: الأصل وblob فقط — blob لازم لـfflate (فكّ xlsx > 512KB في استيراد الأدمن)', () => {
    expect(html()['worker-src']).toEqual(["'self'", 'blob:']);
    expect(buildBaseDirectives(PROD_ENV)['worker-src']).toEqual(["'self'", 'blob:']);
  });
});

describe('static media caching', () => {
  it('caches unhashed images and fonts but never HTML or scripts', () => {
    const { isStaticMedia, CACHE_STATIC_MEDIA } = securityHeaders;
    for (const name of ['muath-alshanqiti.webp', 'logo.PNG', 'map.svg', 'font.woff2', 'photo.jpeg']) {
      expect(isStaticMedia(name)).toBe(true);
    }
    for (const name of ['index.html', 'app.js', 'robots.txt', 'manifest.webmanifest']) {
      expect(isStaticMedia(name)).toBe(false);
    }
    expect(CACHE_STATIC_MEDIA).not.toContain('immutable');
  });
});
