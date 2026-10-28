import { afterEach, describe, expect, it, vi } from 'vitest'
import { BackendError, backendPost } from './backendClient'

/**
 * 204 بلا جسم نجاحٌ لا خطأ. كان `res.json()` يرمي عليه، فتظهر الأرشفة وإلغاء
 * الموعد والخروج من قائمة الانتظار «فاشلة» وهي قد تمّت على الخادم.
 */
describe('backendPost', () => {
  afterEach(() => vi.unstubAllGlobals())

  it('204 ⇒ يحلّ بلا قيمة', async () => {
    vi.stubGlobal('fetch', async () => new Response(null, { status: 204 }))
    await expect(backendPost('/guidance/admin/packages/x/archive', { reason: 'سبب' }, false)).resolves.toBeUndefined()
  })

  it('200 ⇒ يفكّ الغلاف', async () => {
    vi.stubGlobal('fetch', async () => Response.json({ success: true, data: { id: 'p1' } }))
    await expect(backendPost('/x', {}, false)).resolves.toEqual({ id: 'p1' })
  })

  it('400 من zod ⇒ رسائل الحقول العربية لا «Validation failed»', async () => {
    vi.stubGlobal('fetch', async () =>
      Response.json(
        {
          success: false,
          error: {
            statusCode: 400,
            message: 'Validation failed',
            errors: [
              { message: 'اكتب ملاحظة يفهمها الطالب', path: ['feedback'] },
              { message: 'اكتب ملاحظة يفهمها الطالب', path: ['feedback'] },
              { message: 'رابط https عام مطلوب', path: ['evidence', 0, 'url'] },
            ],
          },
        },
        { status: 400 },
      ),
    )
    const error = await backendPost('/x', {}, false).catch((e: unknown) => e)
    expect(error).toBeInstanceOf(BackendError)
    expect((error as BackendError).message).toBe('اكتب ملاحظة يفهمها الطالب، رابط https عام مطلوب')
  })

  it('رسالة الخادم العربية تبقى كما هي حين لا أخطاء حقول', async () => {
    vi.stubGlobal('fetch', async () => Response.json({ success: false, error: { message: 'تسليمك السابق ينتظر مراجعة المرشد' } }, { status: 409 }))
    await expect(backendPost('/x', {}, false)).rejects.toThrow('تسليمك السابق ينتظر مراجعة المرشد')
  })

  it('forwards the same idempotency key on each submission without altering the body', async () => {
    const fetch = vi.fn(async () => Response.json({ success: true, data: { id: 'adjustment' } }))
    vi.stubGlobal('fetch', fetch)
    const body = { amountMinor: '8500' }
    await backendPost('/student-wallet/admin/adjustments', body, false, { idempotencyKey: 'stable-wallet-request' })
    await backendPost('/student-wallet/admin/adjustments', body, false, { idempotencyKey: 'stable-wallet-request' })
    for (const [, request] of fetch.mock.calls as unknown as Array<[string, RequestInit]>) {
      expect(request.headers).toMatchObject({ 'Idempotency-Key': 'stable-wallet-request' })
      expect(request.body).toBe(JSON.stringify(body))
    }
  })
})
