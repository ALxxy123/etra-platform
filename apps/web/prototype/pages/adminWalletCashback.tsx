import { useRef, useState, type FormEvent } from 'react'
import { Card } from '../components/Card/Card'
import { Button } from '../components/Button/Button'
import { DashboardResourceState } from '../components/ResourceState/ResourceState'
import { backendPost } from '../lib/backendClient'
import { useBackendResource } from '../lib/useBackendResource'
import { formatWalletMinor } from './studentWallet'
import { walletAdminError } from './adminWalletGrants'
import './adminWallet.css'

type CourseOverride = { courseId: string; rateBps: number; capMinor: string; startsAt?: string; endsAt?: string }
type CashbackRules = {
  /** Both «تفعيل الكاش باك» and «السماح بمنح الأرصدة» are on; absent from older APIs. */
  enabled?: boolean
  rateBps: number
  capMinor: string
  delayDays: number
  excludedCourseIds: string[]
  overrides: CourseOverride[]
  courses: Array<{ id: string; title: string; status: string }>
}
type PolicyInput = { values: Record<string, unknown>; reason: string }

const KEY = 'studentWallet.cashbackCourseOverrides'
const EMPTY: CashbackRules = { rateBps: 0, capMinor: '0', delayDays: 7, excludedCourseIds: [], overrides: [], courses: [] }

/** نسبة مئوية بمنزلتين كحد أقصى إلى نقاط أساس (500 = 5٪) بلا حساب عشري عائم. */
function percentToBps(raw: string): number | null {
  const match = /^(\d{1,3})(?:\.(\d{1,2}))?$/.exec(raw.trim())
  if (!match) return null
  const bps = Number(match[1]) * 100 + Number((match[2] ?? '').padEnd(2, '0'))
  return bps <= 10_000 ? bps : null
}

/** ريال بمنزلتين عشريتين إلى هللات؛ الصفر مسموح لأنه «بلا سقف أعلى من الصفر». */
function sarToMinor(raw: string): string | null {
  const match = /^(\d{1,9})(?:\.(\d{1,2}))?$/.exec(raw.trim())
  if (!match) return null
  return (BigInt(match[1]!) * 100n + BigInt((match[2] ?? '').padEnd(2, '0'))).toString()
}

const percentLabel = (bps: number) => `${bps / 100}٪`

function windowLabel(row: CourseOverride) {
  const fmt = (value: string) => new Intl.DateTimeFormat('ar-SA-u-ca-gregory', { dateStyle: 'medium', timeZone: 'Asia/Riyadh' }).format(new Date(value))
  if (row.startsAt && row.endsAt) return `${fmt(row.startsAt)} ← ${fmt(row.endsAt)}`
  if (row.startsAt) return `من ${fmt(row.startsAt)}`
  if (row.endsAt) return `حتى ${fmt(row.endsAt)}`
  return 'بلا مدة'
}

/**
 * نسبة كاش باك خاصة بكل معسكر. الحفظ يمرّ بنفس مسار السياسات الموثّق (معاينة ثم
 * حفظ مسجَّل في سجلّ التدقيق)، لأن النسبة تحرّك مالاً.
 */
export function WalletCashbackCourses({ onSubmitted }: { onSubmitted: () => void }) {
  const rules = useBackendResource<CashbackRules>({
    path: '/student-wallet/admin/cashback-rules', initial: EMPTY,
    isEmpty: () => false, errorMessage: 'تعذّر تحميل قواعد الكاش باك.',
  })
  const [preview, setPreview] = useState<{ input: PolicyInput; summary: string } | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [message, setMessage] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const lock = useRef(false)

  async function run(action: () => Promise<void>) {
    if (lock.current) return
    lock.current = true; setBusy(true); setError(null); setMessage(null)
    try { await action() }
    catch (failure) { setError(walletAdminError(failure, 'تعذّر إتمام الإجراء. حدّث القواعد ثم أعد المحاولة.')) }
    finally { lock.current = false; setBusy(false) }
  }

  function stage(next: CourseOverride[], reason: string, summary: string) {
    void run(async () => {
      const input: PolicyInput = { values: { [KEY]: next }, reason }
      const result = await backendPost<PolicyInput>('/student-wallet/admin/policies/preview', input)
      setPreview({ input: { values: result.values, reason: result.reason }, summary })
    })
  }

  function submit(event: FormEvent<HTMLFormElement>, data: CashbackRules) {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    const courseId = String(form.get('course') ?? '')
    const rateBps = percentToBps(String(form.get('rate') ?? ''))
    const capMinor = sarToMinor(String(form.get('cap') ?? ''))
    const reason = String(form.get('reason') ?? '').trim()
    const startsRaw = String(form.get('startsAt') ?? '')
    const endsRaw = String(form.get('endsAt') ?? '')
    const course = data.courses.find(row => row.id === courseId)
    if (!course) { setError('اختر المعسكر.'); return }
    if (rateBps === null) { setError('النسبة بين 0 و100 بمنزلتين عشريتين كحد أقصى.'); return }
    if (capMinor === null || capMinor === '0') { setError('أدخل سقفاً أعلى من صفر للمكافأة الواحدة، فالسقف صفر يوقف المنح.'); return }
    if (reason.length < 5 || reason.length > 500) { setError('اكتب سبباً واضحاً من 5 إلى 500 حرف.'); return }
    if (startsRaw && endsRaw && Date.parse(startsRaw) >= Date.parse(endsRaw)) { setError('نهاية العرض يجب أن تكون بعد بدايته.'); return }
    const row: CourseOverride = {
      courseId, rateBps, capMinor,
      ...(startsRaw ? { startsAt: new Date(startsRaw).toISOString() } : {}),
      ...(endsRaw ? { endsAt: new Date(endsRaw).toISOString() } : {}),
    }
    const next = [...data.overrides.filter(existing => existing.courseId !== courseId), row]
    stage(next, reason, `${course.title}: ${percentLabel(rateBps)} بسقف ${formatWalletMinor(capMinor)} ر.س (${windowLabel(row)})`)
  }

  function remove(data: CashbackRules, row: CourseOverride) {
    const title = data.courses.find(course => course.id === row.courseId)?.title ?? row.courseId
    stage(data.overrides.filter(existing => existing.courseId !== row.courseId),
      `إزالة قاعدة الكاش باك الخاصة بمعسكر ${title}`, `إزالة قاعدة معسكر «${title}» والرجوع للنسبة العامة`)
  }

  return (
    <Card className="etra-wallet-history etra-wallet-admin-panel">
      <h2>كاش باك المعسكرات</h2>
      <p className="etra-wallet-caption">
        حدّد نسبة مختلفة لمعسكر بعينه، فتظهر للطالب في صفحة المعسكر والسلّة بمبلغ المكافأة المتوقع. المعسكر بلا قاعدة يأخذ النسبة العامة. التعديل يُعاين أولاً ثم يُطبَّق عند الحفظ ويُسجَّل في سجلّ التدقيق.
      </p>
      {error && <p role="alert" className="etra-admin-wallet-error">{error}</p>}
      {message && <p role="status">{message}</p>}
      <DashboardResourceState state={rules} onRetry={rules.retry} emptyTitle="لا قواعد">
        {data => (
          <>
            {data.enabled === false && (
              <p className="etra-wallet-admin-notice" role="status">
                الكاش باك متوقف الآن: لا يظهر للطلاب ولا يُمنح على أي شراء حتى تفعيل «تفعيل الكاش باك» و«السماح بمنح الأرصدة» من سياسات المحفظة أدناه.
              </p>
            )}
            {data.enabled !== false && data.capMinor === '0' && !data.overrides.length && (
              <p className="etra-wallet-admin-notice" role="status">
                السقف العام صفر، فلا كاش باك على أي معسكر. اضبط «سقف المكافأة للعملية» بقيمة أعلى من صفر، أو أضف قاعدة خاصة لمعسكر.
              </p>
            )}
            {data.enabled !== false && data.capMinor === '0' && data.overrides.length > 0 && (
              <p className="etra-wallet-caption">السقف العام صفر: الكاش باك يُمنح فقط على المعسكرات ذات القاعدة الخاصة أدناه.</p>
            )}
            {data.enabled !== false && data.rateBps === 0 && data.capMinor !== '0' && !data.overrides.length && (
              <p className="etra-wallet-admin-notice" role="status">النسبة العامة صفر، فلا كاش باك على أي معسكر حتى تُضبط النسبة أو تُضاف قاعدة لمعسكر.</p>
            )}
            <p className="etra-wallet-caption">
              النسبة العامة {percentLabel(data.rateBps)} بسقف {formatWalletMinor(data.capMinor)} ر.س، وتُعلَّق المكافأة {data.delayDays} أيام.
              {data.excludedCourseIds.length ? ` مستثنى من الكاش باك: ${data.excludedCourseIds.length} معسكر.` : ''}
            </p>
            {data.overrides.length ? (
              <ul className="etra-admin-wallet-requests">
                {data.overrides.map(row => (
                  <li key={row.courseId}>
                    <div>
                      <strong>{data.courses.find(course => course.id === row.courseId)?.title ?? 'معسكر غير معروف'}</strong>
                      <span>{percentLabel(row.rateBps)} · سقف {formatWalletMinor(row.capMinor)} ر.س · {windowLabel(row)}</span>
                    </div>
                    <Button variant="secondary" disabled={busy} onClick={() => remove(data, row)}>إزالة</Button>
                  </li>
                ))}
              </ul>
            ) : <p className="etra-wallet-caption">لا قواعد خاصة بمعسكرات حالياً.</p>}

            <form className="etra-admin-wallet-form" onSubmit={event => submit(event, data)} onChange={() => setPreview(null)}>
              <label>المعسكر
                <select name="course" required disabled={busy} defaultValue="">
                  <option value="" disabled>اختر المعسكر</option>
                  {data.courses.map(course => <option key={course.id} value={course.id}>{course.title}{course.status === 'PUBLISHED' ? '' : ' (غير منشور)'}</option>)}
                </select>
              </label>
              <label>نسبة الكاش باك ٪<input name="rate" inputMode="decimal" maxLength={6} required disabled={busy} placeholder="10" /></label>
              <label>أعلى مكافأة للعملية (ر.س)<input name="cap" inputMode="decimal" maxLength={12} required disabled={busy} placeholder="200" /></label>
              <label>يبدأ (اختياري)<input name="startsAt" type="datetime-local" disabled={busy} /></label>
              <label>ينتهي (اختياري)<input name="endsAt" type="datetime-local" disabled={busy} /></label>
              <label className="etra-admin-wallet-form__wide">سبب التغيير
                <textarea name="reason" minLength={5} maxLength={500} rows={2} required disabled={busy} aria-label="سبب التغيير" />
              </label>
              <Button type="submit" variant="secondary" disabled={busy}>معاينة القاعدة</Button>
            </form>
          </>
        )}
      </DashboardResourceState>
      {preview && (
        <div className="etra-wallet-notice">
          <h3>التعديل المقترح</h3>
          <p>{preview.summary}</p>
          <p>{preview.input.reason}</p>
          <p>يُطبَّق على المشتريات الجديدة عند الحفظ، ولا يعدّل مكافآت سبق منحها.</p>
          <Button disabled={busy} onClick={() => void run(async () => {
            await backendPost('/student-wallet/admin/policies', preview.input)
            setPreview(null); setMessage('تم حفظ القاعدة وتطبيقها على المشتريات الجديدة.')
            rules.retry(); onSubmitted()
          })}>حفظ وتطبيق</Button>
        </div>
      )}
    </Card>
  )
}
