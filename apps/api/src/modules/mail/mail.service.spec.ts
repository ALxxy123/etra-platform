import { describe, expect, it, vi } from 'vitest';
import { MAIL_PROVIDER_COOLDOWN_MS, MailService, mailProviderChain } from './mail.service';

/**
 * عقد الاتصال بـSNDR اكتُشف بالفحص لا من توثيق منشور، فتثبيته باختبار يمنع
 * انحرافه بصمت: أي تغيير في المسار أو شكل الحقول يكسر هذا الاختبار قبل
 * أن يكسر إرسال رموز التحقق في الإنتاج.
 */
function serviceWith(env: Record<string, string | undefined>) {
  return new MailService({
    get: (key: string) => env[key],
  } as never);
}

describe('MailService — SNDR', () => {
  it('falls back from an empty sender setting instead of submitting an invalid blank address', () => {
    expect(serviceWith({ SNDR_API_KEY: 'fixture', MAIL_FROM: '  ', PASSWORD_RESET_FROM: 'إترا <mail@etra.test>' }).senderIdentity).toBe('mail@etra.test');
  });
  it('keeps a definite provider rejection retryable and bounds the request duration', async () => {
    const fetchMock = vi.fn().mockResolvedValue({ ok: false, status: 429, text: async () => 'rate limited' });
    vi.stubGlobal('fetch', fetchMock);
    try {
      await expect(serviceWith({ SNDR_API_KEY: 'test' }).send(
        { to: 's@etra.test', subject: 's', html: 'h', text: 't' }, { throwOnUncertain: true },
      )).resolves.toBe(false);
      expect(fetchMock.mock.calls[0]![1].signal).toBeInstanceOf(AbortSignal);
    } finally { vi.unstubAllGlobals(); }
  });
  it.each([{ SNDR_API_KEY: 'test' }, { RESEND_API_KEY: 'test' }, { MAIL_WEBHOOK_URL: 'https://mail.test/send' }])('preserves ambiguous network failures: %j', async (env) => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('connection lost after accepting')));
    try {
      const message = { to: 's@etra.test', subject: 's', html: 'h', text: 't' };
      await expect(serviceWith(env).send(message, { throwOnUncertain: true })).rejects.toThrow();
      await expect(serviceWith(env).send(message)).resolves.toBe(false);
    } finally { vi.unstubAllGlobals(); }
  });
  it('يرسل على /v1/send بمصفوفة to وبريد مجرّد في from', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValue({ ok: true, status: 202, text: async () => '' });
    vi.stubGlobal('fetch', fetchMock);

    const service = serviceWith({
      SNDR_API_KEY: 'sndr_live_test',
      // الصيغة المركّبة هي ما يضبطه المستخدم عادةً
      MAIL_FROM: 'إترا <no-reply@etra.sa>',
    });

    const sent = await service.send({
      to: 'student@etra.sa',
      subject: 'رمز التحقق',
      html: '<p>123456</p>',
      text: '123456',
    });

    expect(sent).toBe(true);
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe('https://api.sndr.sh/v1/send');

    const body = JSON.parse(String(init.body)) as {
      from: string;
      to: string[];
    };
    // اسم العرض يُرفض من SNDR — نرسل البريد وحده
    expect(body.from).toBe('no-reply@etra.sa');
    expect(body.to).toEqual(['student@etra.sa']);
    expect((init.headers as Record<string, string>).authorization).toBe(
      'Bearer sndr_live_test',
    );

    vi.unstubAllGlobals();
  });

  it('يرجع false ولا يرمي عند رفض المزوّد — الإرسال لا يُسقط العملية', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok: false,
        status: 401,
        text: async () => '{"error":{"message":"invalid token"}}',
      }),
    );

    const service = serviceWith({ SNDR_API_KEY: 'bad' });
    await expect(
      service.send({ to: 'test@etra.sa', subject: 's', html: 'h', text: 't' }),
    ).resolves.toBe(false);

    vi.unstubAllGlobals();
  });

  it('بلا أي مزوّد: isConfigured=false ولا يُرسل شيء', async () => {
    const service = serviceWith({});
    expect(service.isConfigured).toBe(false);
    await expect(
      service.send({ to: 'test@etra.sa', subject: 's', html: 'h', text: 't' }),
    ).resolves.toBe(false);
  });

  it('يرسل مرفق PDF إلى Resend بترميز base64', async () => {
    const fetchMock = vi.fn().mockResolvedValue({ ok: true, status: 200, text: async () => '' });
    vi.stubGlobal('fetch', fetchMock);
    const service = serviceWith({ RESEND_API_KEY: 're_test', MAIL_FROM: 'إترا <no-reply@etra.sa>' });
    await service.send({
      to: 'student@etra.sa', subject: 'شهادتك', html: 'h', text: 't',
      attachments: [{ filename: 'ETRA-1.pdf', content: Buffer.from('pdf'), contentType: 'application/pdf' }],
    });
    const body = JSON.parse(String((fetchMock.mock.calls[0]![1] as RequestInit).body));
    expect(body.attachments).toEqual([{ filename: 'ETRA-1.pdf', content: Buffer.from('pdf').toString('base64'), content_type: 'application/pdf' }]);
    vi.unstubAllGlobals();
  });
});

/**
 * التحويل التلقائي: إن رفض المزوّد الأول الرسالة أو تعذّر الوصول إليه أُرسلت عبر
 * التالي. والحالة الملتبسة في عامل الصندوق لا تُحوَّل كي لا تصل الرسالة مرتين.
 */
describe('MailService — التحويل بين المزوّدين', () => {
  const message = { to: 's@etra.test', subject: 'رمز التحقق', html: 'h', text: 't' };
  const both = { SNDR_API_KEY: 'sndr', RESEND_API_KEY: 're', MAIL_FROM: 'إترا <no-reply@etra.sa>' };
  const ok = { ok: true, status: 200, text: async () => '' };
  const urls = (mock: ReturnType<typeof vi.fn>) => mock.mock.calls.map((call) => call[0]);
  const connectionRefused = () =>
    Object.assign(new TypeError('fetch failed'), { cause: { code: 'ECONNREFUSED' } });

  it.each([500, 503, 429, 401, 422])('رفض SNDR بـ%i ⇒ تُرسل عبر Resend', async (status) => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce({ ok: false, status, text: async () => 'down' })
      .mockResolvedValueOnce(ok);
    vi.stubGlobal('fetch', fetchMock);
    try {
      await expect(serviceWith(both).send(message, { throwOnUncertain: true })).resolves.toBe(true);
      expect(urls(fetchMock)).toEqual(['https://api.sndr.sh/v1/send', 'https://api.resend.com/emails']);
      // Resend يقبل اسم العرض، فلا يُجرَّد له
      expect(JSON.parse(String(fetchMock.mock.calls[1]![1].body)).from).toBe('إترا <no-reply@etra.sa>');
    } finally { vi.unstubAllGlobals(); }
  });

  it('تعذّر الاتصال قبل الإرسال (ECONNREFUSED) ⇒ تحويل حتى في عامل الصندوق', async () => {
    const fetchMock = vi.fn().mockRejectedValueOnce(connectionRefused()).mockResolvedValueOnce(ok);
    vi.stubGlobal('fetch', fetchMock);
    try {
      await expect(serviceWith(both).send(message, { throwOnUncertain: true })).resolves.toBe(true);
      expect(fetchMock).toHaveBeenCalledTimes(2);
    } finally { vi.unstubAllGlobals(); }
  });

  it('انقطاع ملتبس في عامل الصندوق ⇒ يرمي ولا يجرّب Resend (لا تكرار)', async () => {
    const fetchMock = vi.fn().mockRejectedValue(new Error('socket hang up after write'));
    vi.stubGlobal('fetch', fetchMock);
    try {
      await expect(serviceWith(both).send(message, { throwOnUncertain: true })).rejects.toThrow();
      expect(fetchMock).toHaveBeenCalledTimes(1);
    } finally { vi.unstubAllGlobals(); }
  });

  it('انقطاع ملتبس في الإرسال المباشر (رمز الدخول) ⇒ يحوّل لـResend', async () => {
    const fetchMock = vi.fn()
      .mockRejectedValueOnce(new DOMException('timed out', 'TimeoutError'))
      .mockResolvedValueOnce(ok);
    vi.stubGlobal('fetch', fetchMock);
    try {
      await expect(serviceWith(both).send(message)).resolves.toBe(true);
      expect(urls(fetchMock)[1]).toBe('https://api.resend.com/emails');
    } finally { vi.unstubAllGlobals(); }
  });

  it('فشل الجميع ⇒ false، ويُجرَّب كل مزوّد مرة واحدة', async () => {
    const fetchMock = vi.fn().mockResolvedValue({ ok: false, status: 503, text: async () => 'down' });
    vi.stubGlobal('fetch', fetchMock);
    try {
      const service = serviceWith({ ...both, MAIL_WEBHOOK_URL: 'https://mail.test/send' });
      await expect(service.send(message)).resolves.toBe(false);
      expect(urls(fetchMock)).toEqual([
        'https://api.sndr.sh/v1/send', 'https://api.resend.com/emails', 'https://mail.test/send',
      ]);
    } finally { vi.unstubAllGlobals(); }
  });

  it('المزوّد المعطّل يُؤجَّل دقيقة إلى آخر السلسلة ثم يعود أولاً', async () => {
    vi.useFakeTimers();
    const fetchMock = vi.fn()
      .mockResolvedValueOnce({ ok: false, status: 503, text: async () => 'down' })
      .mockResolvedValue(ok);
    vi.stubGlobal('fetch', fetchMock);
    try {
      const service = serviceWith(both);
      await service.send(message);
      fetchMock.mockClear();
      await service.send(message);
      // لا انتظار لمهلة SNDR المعطّل: Resend مباشرة
      expect(urls(fetchMock)).toEqual(['https://api.resend.com/emails']);

      vi.advanceTimersByTime(MAIL_PROVIDER_COOLDOWN_MS + 1);
      fetchMock.mockClear();
      await service.send(message);
      expect(urls(fetchMock)).toEqual(['https://api.sndr.sh/v1/send']);
    } finally { vi.unstubAllGlobals(); vi.useRealTimers(); }
  });

  it('رفض على مستوى الرسالة (422) لا يؤجّل المزوّد', async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce({ ok: false, status: 422, text: async () => 'bad field' })
      .mockResolvedValue(ok);
    vi.stubGlobal('fetch', fetchMock);
    try {
      const service = serviceWith(both);
      await service.send(message);
      fetchMock.mockClear();
      await service.send(message);
      expect(urls(fetchMock)).toEqual(['https://api.sndr.sh/v1/send']);
    } finally { vi.unstubAllGlobals(); }
  });

  it('MAIL_PROVIDER_ORDER يغيّر الأساسي ولا يُسقط الاحتياطي غير المذكور', () => {
    const get = (env: Record<string, string>) => (key: string) => env[key];
    expect(mailProviderChain(get(both))).toEqual(['sndr', 'resend']);
    expect(mailProviderChain(get({ ...both, MAIL_PROVIDER_ORDER: 'resend' }))).toEqual(['resend', 'sndr']);
    expect(mailProviderChain(get({ ...both, MAIL_PROVIDER_ORDER: ' Resend , bogus, webhook' })))
      .toEqual(['resend', 'sndr']);
    expect(mailProviderChain(get({ RESEND_API_KEY: 're', MAIL_PROVIDER_ORDER: 'sndr' }))).toEqual(['resend']);
    // هوية المُرسِل تتبع الأساسي: Resend يحتفظ باسم العرض
    expect(serviceWith({ ...both, MAIL_PROVIDER_ORDER: 'resend' }).senderIdentity).toBe('إترا <no-reply@etra.sa>');
    expect(serviceWith(both).senderIdentity).toBe('no-reply@etra.sa');
  });
});

/**
 * بيئة معاينة الإرشاد معزولة: البريد لا يصل إلا لقائمة السماح، ولا اتصال
 * بالمزوّد أصلاً لغيرها.
 */
describe('MailService — قائمة سماح معاينة الإرشاد', () => {
  const message = { to: 'student@gmail.com', subject: 's', html: 'h', text: 't' };

  it('في المعاينة: مستلم خارج القائمة ⇒ لا اتصال بالمزوّد', async () => {
    const fetchMock = vi.fn().mockResolvedValue({ ok: true, status: 202, text: async () => '' });
    vi.stubGlobal('fetch', fetchMock);
    try {
      const service = serviceWith({
        SNDR_API_KEY: 'test',
        GUIDANCE_PREVIEW: 'true',
        GUIDANCE_EMAIL_ALLOWLIST: '@etra.test',
      });
      await expect(service.send(message)).resolves.toBe(false);
      expect(fetchMock).not.toHaveBeenCalled();
      await expect(service.send({ ...message, to: 'qa@etra.test' })).resolves.toBe(true);
      expect(fetchMock).toHaveBeenCalledTimes(1);
    } finally { vi.unstubAllGlobals(); }
  });

  it('خارج المعاينة: لا قيد', async () => {
    const fetchMock = vi.fn().mockResolvedValue({ ok: true, status: 202, text: async () => '' });
    vi.stubGlobal('fetch', fetchMock);
    try {
      await expect(serviceWith({ SNDR_API_KEY: 'test' }).send(message)).resolves.toBe(true);
    } finally { vi.unstubAllGlobals(); }
  });
});
