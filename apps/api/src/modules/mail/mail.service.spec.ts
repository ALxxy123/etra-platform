import { describe, expect, it, vi } from 'vitest';
import { MailService } from './mail.service';

/**
 * عقد الاتصال بـSNDR اكتُشف بالفحص لا من توثيق منشور، فتثبيته باختبار يمنع
 * انحرافه بصمت: أي تغيير في المسار أو شكل الحقول يكسر هذا الاختبار قبل
 * أن يكسر إرسال رموز التحقق في الإنتاج.
 */
function serviceWith(env: Record<string, string>) {
  return new MailService({
    get: (key: string) => env[key],
  } as never);
}

describe('MailService — SNDR', () => {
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
