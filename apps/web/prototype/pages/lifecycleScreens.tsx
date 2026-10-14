import { useEffect, useMemo, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { BellRing, MailCheck, MailX, ShieldCheck } from 'lucide-react'
import { Badge } from '../components/Badge/Badge'
import { Button } from '../components/Button/Button'
import { Card } from '../components/Card/Card'
import { Container } from '../components/Container/Container'
import { SelectField, TextAreaField } from '../components/InputField/InputField'
import { Modal } from '../components/Modal/Modal'
import { PageHeader } from '../components/PageHeader/PageHeader'
import { DashboardResourceState } from '../components/ResourceState/ResourceState'
import { Switch } from '../components/Switch/Switch'
import { Table } from '../components/Table/Table'
import {
  backendErrorMessage,
  backendGet,
  backendPatch,
  backendPost,
} from '../lib/backendClient'
import { formatArNumber } from '../lib/formatAr'
import {
  LIFECYCLE_CATEGORY,
  LIFECYCLE_MODE,
  LIFECYCLE_STATUS,
  PREFERENCE_COPY,
  formatRiyadhDateTime,
  preferenceTitle,
  type LifecycleStatus,
  type PreferenceKey,
} from '../lib/lifecycleUi'
import { useBackendResource } from '../lib/useBackendResource'
import './lifecycleScreens.css'

type Preferences = Record<PreferenceKey, boolean>

// ───────────────────────────── تفضيلات البريد ─────────────────────────────

const DEFAULT_PREFERENCES: Preferences = { reminders: true, motivation: true, news: true }

/**
 * تفضيلات البريد للطالب. رسائل الأمان والخدمة (رموز التحقق، تأكيد التسجيل،
 * نهاية الوصول، الاسترداد) خارج هذه الشاشة عمداً: إيقافها يعني ألّا يعرف
 * صاحب الحساب ما يحدث لحسابه.
 */
export function StudentEmailPreferences() {
  const resource = useBackendResource<Preferences>({
    path: '/lifecycle/preferences',
    initial: DEFAULT_PREFERENCES,
    isEmpty: () => false,
    errorMessage: 'تعذّر تحميل تفضيلات البريد.',
  })
  const [saving, setSaving] = useState<PreferenceKey | null>(null)
  const [notice, setNotice] = useState<{ tone: 'success' | 'error'; text: string } | null>(null)
  // القيمة المعروضة تتبع الخادم بعد الحفظ، لا ما نقره المستخدم وحده.
  const [values, setValues] = useState<Preferences>(resource.data)
  useEffect(() => setValues(resource.data), [resource.data])

  async function update(key: PreferenceKey, value: boolean) {
    setSaving(key)
    setNotice(null)
    try {
      const saved = await backendPatch<Preferences>('/lifecycle/preferences', { [key]: value })
      setValues(saved)
      setNotice({
        tone: 'success',
        text: value ? `فُعّلت «${preferenceTitle(key)}».` : `أُوقفت «${preferenceTitle(key)}».`,
      })
    } catch (error) {
      setNotice({ tone: 'error', text: backendErrorMessage(error, 'تعذّر حفظ اختيارك — حاول مجدداً.') })
    } finally {
      setSaving(null)
    }
  }

  return (
    <Container>
      <PageHeader
        title="تفضيلات البريد"
        subtitle="اختر الرسائل الاختيارية التي تفيدك. يُحفظ كل اختيار فور تغييره."
      />
      <DashboardResourceState
        state={resource}
        emptyTitle="لا تفضيلات"
        onRetry={resource.retry}
      >
        {() => (
          <div className="lifecycle-preferences">
            {PREFERENCE_COPY.map((item) => (
              <Card key={item.key} className="lifecycle-preference">
                <div className="lifecycle-preference__text">
                  <h2 id={`pref-${item.key}`}>{item.title}</h2>
                  <p>{item.description}</p>
                </div>
                <Switch
                  labelledBy={`pref-${item.key}`}
                  checked={values[item.key]}
                  disabled={saving !== null}
                  onCheckedChange={(checked) => void update(item.key, checked)}
                  stateText={
                    saving === item.key ? 'جارٍ الحفظ…' : values[item.key] ? 'مفعّلة' : 'موقوفة'
                  }
                />
              </Card>
            ))}
            {notice ? (
              <p className={`lifecycle-notice is-${notice.tone}`} role={notice.tone === 'error' ? 'alert' : 'status'}>
                {notice.text}
              </p>
            ) : null}
            <Card className="lifecycle-preference lifecycle-preference--fixed">
              <ShieldCheck size={22} aria-hidden />
              <div className="lifecycle-preference__text">
                <h2>رسائل تصلك دائماً</h2>
                <p>
                  رموز التحقق والأمان، وتأكيد التسجيل بتاريخ نهاية الوصول، وتذكير نهاية الوصول، وتغيير
                  مواعيد جلساتك، وردود الدعم، والاسترداد. هذه رسائل خدمة لحسابك ولا تُوقف.
                </p>
              </div>
            </Card>
          </div>
        )}
      </DashboardResourceState>
    </Container>
  )
}

// ───────────────────────────── الإيقاف من البريد ─────────────────────────────

type UnsubscribeCheck = { valid: true; key: PreferenceKey }

/**
 * صفحة الإيقاف من رابط البريد — بلا تسجيل دخول.
 *
 * فتح الرابط لا يغيّر شيئاً: ماسحات الروابط في عملاء البريد تفتحه آلياً،
 * فالإيقاف يتطلب ضغطة صريحة على «تأكيد».
 */
export function PublicUnsubscribePage() {
  const [params] = useSearchParams()
  const token = params.get('token') ?? ''
  const external = params.get('source') === 'external'
  const unsubscribePath = external ? '/announcements/external-unsubscribe' : '/lifecycle/unsubscribe'
  const [check, setCheck] = useState<UnsubscribeCheck | null>(null)
  const [state, setState] = useState<'loading' | 'ready' | 'saving' | 'done' | 'invalid' | 'error'>(
    token ? 'loading' : 'invalid',
  )

  useEffect(() => {
    if (!token) return
    let cancelled = false
    backendGet<UnsubscribeCheck>(`${unsubscribePath}?token=${encodeURIComponent(token)}`, false)
      .then((data) => {
        if (cancelled) return
        setCheck(data)
        setState('ready')
      })
      .catch(() => !cancelled && setState('invalid'))
    return () => {
      cancelled = true
    }
  }, [token, unsubscribePath])

  async function confirm() {
    setState('saving')
    try {
      await backendPost(unsubscribePath, { token }, false)
      setState('done')
    } catch {
      setState('error')
    }
  }

  const title = check ? preferenceTitle(check.key) : ''

  return (
    <Container>
      <div className="unsubscribe-card" aria-live="polite">
        {state === 'loading' ? (
          <p role="status">جارٍ التحقق من الرابط…</p>
        ) : state === 'invalid' ? (
          <>
            <MailX size={30} aria-hidden />
            <h1>الرابط غير صالح أو انتهت مدته</h1>
            <p>{external ? "افتح رابط إلغاء الاشتراك الموجود في البريد الذي وصلك." : "يمكنك تعديل الرسائل التي تصلك في أي وقت من تفضيلات البريد داخل حسابك."}</p>
            {!external && <Button to="/student/email-preferences">افتح تفضيلات البريد</Button>}
          </>
        ) : state === 'done' ? (
          <>
            <MailCheck size={30} aria-hidden />
            <h1>أُوقفت «{title}»</h1>
            <p>
              {external ? "لن تصلك حملات إترا المرسلة إلى القوائم الخارجية بعد الآن، حتى عند إعادة استيراد بريدك." : "لن تصلك هذه الرسائل بالبريد بعد الآن. يمكنك تعديل تفضيلاتك داخل حسابك."}
            </p>
            {!external && <Button variant="secondary" to="/student/email-preferences">تفضيلات البريد</Button>}
          </>
        ) : (
          <>
            <BellRing size={30} aria-hidden />
            <h1>إيقاف «{title}»</h1>
            <p>
              {external ? "أكد إيقاف الحملات الإعلانية المرسلة إلى بريدك من قوائم إترا الخارجية. لا تحتاج إلى حساب لإلغاء الاشتراك." : `ستتوقف رسائل «${title}» عن الوصول إلى بريدك. لن تتأثر رسائل الأمان والخدمة.`}
            </p>
            {state === 'error' ? (
              <p className="lifecycle-notice is-error" role="alert">
                تعذّر الحفظ — حاول مجدداً.
              </p>
            ) : null}
            <div className="unsubscribe-card__actions">
              <Button type="button" onClick={() => void confirm()} disabled={state === 'saving'}>
                {state === 'saving' ? 'جارٍ الإيقاف…' : 'تأكيد الإيقاف'}
              </Button>
              <Button type="button" variant="ghost" to="/">
                إلغاء
              </Button>
            </div>
          </>
        )}
      </div>
    </Container>
  )
}

// ───────────────────────────── لوحة الإدارة ─────────────────────────────

type Rule = {
  kind: string
  label: string
  category: string
  enabled: boolean
  counts: Partial<Record<LifecycleStatus, number>>
}

type Overview = {
  mode: 'off' | 'dry-run' | 'live'
  mailConfigured: boolean
  windowDays: number
  rules: Rule[]
  counts: Array<{ status: LifecycleStatus; count: number }>
  cancellationReasons: Array<{ reason: string; count: number }>
}

type LogRow = {
  id: string
  kind: string
  category: string
  status: LifecycleStatus
  scheduledAt: string
  createdAt: string
  attempts: number
  lastError: string | null
  recipient: { fullName: string; email: string } | null
}

type LogPage = { items: LogRow[]; nextCursor: string | null }

type Preview = { subject: string; html: string; text: string }

const EMPTY_OVERVIEW: Overview = {
  mode: 'off',
  mailConfigured: false,
  windowDays: 30,
  rules: [],
  counts: [],
  cancellationReasons: [],
}

const STAT_ORDER: LifecycleStatus[] = ['ACCEPTED', 'DRY_RUN', 'CANCELLED', 'FAILED', 'UNCERTAIN', 'SCHEDULED']

/** قرار يحتاج سبباً مكتوباً (إيقاف قاعدة أو إعادة رسالة) — يُحفظ في التدقيق. */
type PendingDecision =
  | { type: 'rule'; rule: Rule }
  | { type: 'retry'; row: LogRow }

/**
 * رسائل رحلة المتعلّم — للأدمن: وضع المحرك، والقواعد وأعدادها، ومعاينة
 * القوالب وإرسالها تجريبياً إلى بريده، وسجل الرسائل بأسباب إلغائها.
 */
export function AdminLifecyclePage() {
  const overview = useBackendResource<Overview>({
    path: '/lifecycle/admin/overview',
    initial: EMPTY_OVERVIEW,
    isEmpty: () => false,
    errorMessage: 'تعذّر تحميل حالة رسائل الرحلة.',
  })
  const [preview, setPreview] = useState<(Preview & { kind: string }) | null>(null)
  const [previewTab, setPreviewTab] = useState<'html' | 'text'>('html')
  const [decision, setDecision] = useState<PendingDecision | null>(null)
  const [notice, setNotice] = useState<{ tone: 'success' | 'error'; text: string } | null>(null)
  const [busy, setBusy] = useState<string | null>(null)
  const [logVersion, setLogVersion] = useState(0)

  const labels = useMemo(
    () => new Map(overview.data.rules.map((rule) => [rule.kind, rule.label])),
    [overview.data.rules],
  )
  const mode = LIFECYCLE_MODE[overview.data.mode] ?? LIFECYCLE_MODE.off!

  async function openPreview(kind: string) {
    setNotice(null)
    setBusy(`preview:${kind}`)
    try {
      const data = await backendGet<Preview>(`/lifecycle/admin/preview/${encodeURIComponent(kind)}`)
      setPreviewTab('html')
      setPreview({ ...data, kind })
    } catch (error) {
      setNotice({ tone: 'error', text: backendErrorMessage(error, 'تعذّرت المعاينة.') })
    } finally {
      setBusy(null)
    }
  }

  async function sendTest(kind: string) {
    setNotice(null)
    setBusy(`test:${kind}`)
    try {
      const result = await backendPost<{ sent: boolean; to: string }>('/lifecycle/admin/test', { kind })
      setNotice(
        result.sent
          ? { tone: 'success', text: `أُرسلت نسخة تجريبية إلى ${result.to} — لا يصل أي مستخدم آخر.` }
          : { tone: 'error', text: 'رفض مزوّد البريد الرسالة التجريبية. راجع إعداد المزوّد.' },
      )
    } catch (error) {
      setNotice({ tone: 'error', text: backendErrorMessage(error, 'تعذّر الإرسال التجريبي.') })
    } finally {
      setBusy(null)
    }
  }

  async function applyDecision(reason: string) {
    if (!decision) return
    try {
      if (decision.type === 'rule') {
        await backendPatch(`/lifecycle/admin/rules/${encodeURIComponent(decision.rule.kind)}`, {
          enabled: !decision.rule.enabled,
          reason,
        })
        setNotice({
          tone: 'success',
          text: decision.rule.enabled
            ? `أُوقفت قاعدة «${decision.rule.label}».`
            : `شُغّلت قاعدة «${decision.rule.label}».`,
        })
        overview.retry()
      } else {
        await backendPost(`/lifecycle/admin/messages/${decision.row.id}/retry`, { reason })
        setNotice({ tone: 'success', text: 'أُعيدت الرسالة إلى الصندوق، وستُفحص أهليتها من جديد قبل الإرسال.' })
        setLogVersion((version) => version + 1)
      }
      setDecision(null)
    } catch (error) {
      throw new Error(backendErrorMessage(error, 'تعذّر حفظ القرار.'))
    }
  }

  return (
    <Container>
      <PageHeader
        title="رسائل رحلة المتعلّم"
        subtitle="رسائل البريد الآلية: القواعد، والمعاينة، وسجل ما أُرسل وما أُلغي ولماذا."
      />

      <DashboardResourceState state={overview} emptyTitle="لا بيانات" onRetry={overview.retry}>
        {(data) => (
          <>
            <Card className={`lifecycle-mode is-${data.mode}`}>
              <div>
                <p className="etra-caption">وضع المحرك</p>
                <p className="lifecycle-mode__value">
                  <Badge tone={mode.tone}>{mode.label}</Badge>
                  {!data.mailConfigured ? <Badge tone="error">لا مزوّد بريد مهيّأ</Badge> : null}
                </p>
              </div>
              <p className="lifecycle-mode__description">{mode.description}</p>
            </Card>

            <div className="lifecycle-stats">
              {STAT_ORDER.map((status) => (
                <Card key={status} className="lifecycle-stat" title={LIFECYCLE_STATUS[status].hint}>
                  <p className="etra-caption">{LIFECYCLE_STATUS[status].label}</p>
                  <p className="etra-h3">
                    {formatArNumber(data.counts.find((row) => row.status === status)?.count ?? 0)}
                  </p>
                </Card>
              ))}
            </div>
            <p className="etra-caption lifecycle-window">
              الأعداد لآخر {formatArNumber(data.windowDays)} يوماً. «قبِلها المزوّد» لا تعني بالضرورة الوصول
              إلى صندوق المستلم.
            </p>

            {notice ? (
              <p className={`lifecycle-notice is-${notice.tone}`} role={notice.tone === 'error' ? 'alert' : 'status'}>
                {notice.text}
              </p>
            ) : null}

            <section className="lifecycle-admin" aria-labelledby="lifecycle-rules-title">
              <h2 id="lifecycle-rules-title">القواعد</h2>
              {/* بطاقات لا جدول: الإجراءات الثلاثة تبقى في متناول الإبهام على الجوال. */}
              <ul className="lifecycle-rules">
                {data.rules.map((rule) => {
                  const category = LIFECYCLE_CATEGORY[rule.category]
                  return (
                    <li key={rule.kind} className={`lifecycle-rule${rule.enabled ? '' : ' is-paused'}`}>
                      <div className="lifecycle-rule__name">
                        <strong>{rule.label}</strong>
                        <code>{rule.kind}</code>
                      </div>
                      <div className="lifecycle-rule__meta">
                        <Badge tone={category?.tone ?? 'gray'}>{category?.label ?? rule.category}</Badge>
                        {rule.enabled ? <Badge tone="success">مفعّلة</Badge> : <Badge tone="gray">موقوفة</Badge>}
                        <span className="etra-caption">
                          {data.mode === 'live'
                            ? `قبِلها المزوّد ${formatArNumber(rule.counts.ACCEPTED ?? 0)}`
                            : `محاكاة ${formatArNumber(rule.counts.DRY_RUN ?? 0)}`}
                          {' · '}
                          أُلغيت {formatArNumber(rule.counts.CANCELLED ?? 0)}
                        </span>
                      </div>
                      <div className="lifecycle-actions">
                        <Button
                          size="sm"
                          variant="ghost"
                          disabled={busy !== null}
                          onClick={() => void openPreview(rule.kind)}
                        >
                          معاينة
                        </Button>
                        <Button
                          size="sm"
                          variant="ghost"
                          disabled={busy !== null || !data.mailConfigured}
                          title={data.mailConfigured ? 'يصل إلى بريدك وحدك' : 'لا مزوّد بريد مهيّأ'}
                          onClick={() => void sendTest(rule.kind)}
                        >
                          {busy === `test:${rule.kind}` ? 'جارٍ الإرسال…' : 'إرسال تجريبي لبريدي'}
                        </Button>
                        <Button
                          size="sm"
                          variant={rule.enabled ? 'secondary' : 'primary'}
                          onClick={() => setDecision({ type: 'rule', rule })}
                        >
                          {rule.enabled ? 'إيقاف' : 'تشغيل'}
                        </Button>
                      </div>
                    </li>
                  )
                })}
              </ul>
            </section>

            {data.cancellationReasons.length ? (
              <section className="lifecycle-admin" aria-labelledby="lifecycle-reasons-title">
                <h2 id="lifecycle-reasons-title">أكثر أسباب الإلغاء</h2>
                <p className="etra-caption">
                  الإلغاء قبل الإرسال سلوك مقصود: عاد الطالب، أو سلّم، أو تغيّر الموعد، أو أوقف الرسالة.
                </p>
                <ul className="lifecycle-reasons">
                  {data.cancellationReasons.map((row) => (
                    <li key={row.reason}>
                      <span>{row.reason}</span>
                      <strong>{formatArNumber(row.count)}</strong>
                    </li>
                  ))}
                </ul>
              </section>
            ) : null}

            <MessageLog
              key={logVersion}
              labels={labels}
              onRetry={(row) => setDecision({ type: 'retry', row })}
            />
          </>
        )}
      </DashboardResourceState>

      <Modal
        open={preview !== null}
        title={preview ? `معاينة: ${labels.get(preview.kind) ?? preview.kind}` : ''}
        onClose={() => setPreview(null)}
        footer={
          <Button variant="secondary" onClick={() => setPreview(null)}>
            إغلاق
          </Button>
        }
      >
        {preview ? (
          <div className="lifecycle-preview">
            <p className="lifecycle-preview__subject">
              <span className="etra-caption">العنوان</span> {preview.subject}
            </p>
            <div className="lifecycle-tabs" role="tablist" aria-label="صيغة المعاينة">
              <button
                type="button"
                role="tab"
                aria-selected={previewTab === 'html'}
                onClick={() => setPreviewTab('html')}
              >
                كما تظهر
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={previewTab === 'text'}
                onClick={() => setPreviewTab('text')}
              >
                النسخة النصية
              </button>
            </div>
            {previewTab === 'html' ? (
              // `sandbox` فارغ: لا سكربت ولا نماذج ولا تنقّل — عرضٌ فقط.
              <iframe className="lifecycle-preview__frame" title="معاينة الرسالة" sandbox="" srcDoc={preview.html} />
            ) : (
              <pre className="lifecycle-preview__text">{preview.text}</pre>
            )}
            <p className="etra-caption">بيانات المعاينة تجريبية؛ الرسالة الفعلية تحمل اسم المستلم وتواريخه.</p>
          </div>
        ) : null}
      </Modal>

      <ReasonModal decision={decision} onCancel={() => setDecision(null)} onConfirm={applyDecision} />
    </Container>
  )
}

function MessageLog({
  labels,
  onRetry,
}: {
  labels: Map<string, string>
  onRetry: (row: LogRow) => void
}) {
  const [status, setStatus] = useState('')
  const [kind, setKind] = useState('')
  const [pages, setPages] = useState<LogRow[][]>([])
  const [cursor, setCursor] = useState<string | null>(null)
  const [loadingMore, setLoadingMore] = useState(false)
  const [moreError, setMoreError] = useState<string | null>(null)

  const query = new URLSearchParams({ ...(status ? { status } : {}), ...(kind ? { kind } : {}) }).toString()
  const first = useBackendResource<LogPage>({
    path: `/lifecycle/admin/messages${query ? `?${query}` : ''}`,
    initial: { items: [], nextCursor: null },
    isEmpty: (page) => page.items.length === 0,
    errorMessage: 'تعذّر تحميل سجل الرسائل.',
  })
  useEffect(() => {
    setPages([])
    setCursor(first.data.nextCursor)
  }, [first.data])

  async function loadMore() {
    if (!cursor) return
    setLoadingMore(true)
    setMoreError(null)
    try {
      const params = new URLSearchParams({ cursor, ...(status ? { status } : {}), ...(kind ? { kind } : {}) })
      const next = await backendGet<LogPage>(`/lifecycle/admin/messages?${params.toString()}`)
      setPages((current) => [...current, next.items])
      setCursor(next.nextCursor)
    } catch (error) {
      setMoreError(backendErrorMessage(error, 'تعذّر تحميل المزيد.'))
    } finally {
      setLoadingMore(false)
    }
  }

  const rows = [...first.data.items, ...pages.flat()]

  return (
    <section className="lifecycle-admin" aria-labelledby="lifecycle-log-title">
      <h2 id="lifecycle-log-title">سجل الرسائل</h2>
      <div className="lifecycle-filters">
        <SelectField
          id="lifecycle-status"
          label="الحالة"
          value={status}
          onChange={(event) => setStatus(event.target.value)}
        >
          <option value="">كل الحالات</option>
          {(Object.keys(LIFECYCLE_STATUS) as LifecycleStatus[]).map((value) => (
            <option key={value} value={value}>
              {LIFECYCLE_STATUS[value].label}
            </option>
          ))}
        </SelectField>
        <SelectField id="lifecycle-kind" label="الرسالة" value={kind} onChange={(event) => setKind(event.target.value)}>
          <option value="">كل الرسائل</option>
          {[...labels].map(([value, label]) => (
            <option key={value} value={value}>
              {label}
            </option>
          ))}
        </SelectField>
      </div>

      <DashboardResourceState
        state={first}
        emptyTitle="لا رسائل مطابقة"
        emptyDescription="تظهر الرسائل هنا منذ تشغيل المحرك في وضع المحاكاة أو الإرسال."
        onRetry={first.retry}
      >
        {() => (
          <>
            <Table
              className="lifecycle-log"
              rows={rows}
              rowKey={(row) => row.id}
              columns={[
                {
                  key: 'kind',
                  header: 'الرسالة',
                  render: (row) => labels.get(row.kind) ?? row.kind,
                },
                {
                  key: 'recipient',
                  header: 'المستلم',
                  render: (row) =>
                    row.recipient ? (
                      <div className="lifecycle-recipient">
                        <span>{row.recipient.fullName}</span>
                        <small dir="ltr">{row.recipient.email}</small>
                      </div>
                    ) : (
                      '—'
                    ),
                },
                {
                  key: 'status',
                  header: 'الحالة',
                  render: (row) => {
                    const meta = LIFECYCLE_STATUS[row.status]
                    return (
                      <Badge tone={meta?.tone ?? 'gray'} title={meta?.hint}>
                        {meta?.label ?? row.status}
                      </Badge>
                    )
                  },
                },
                {
                  key: 'when',
                  header: 'أُنشئت',
                  render: (row) => formatRiyadhDateTime(row.createdAt),
                },
                {
                  key: 'attempts',
                  header: 'المحاولات',
                  render: (row) => formatArNumber(row.attempts),
                },
                {
                  key: 'reason',
                  header: 'السبب / الملاحظة',
                  render: (row) => <span className="lifecycle-reason">{row.lastError ?? '—'}</span>,
                },
                {
                  key: 'actions',
                  header: '',
                  render: (row) =>
                    row.status === 'FAILED' ? (
                      <Button size="sm" variant="secondary" onClick={() => onRetry(row)}>
                        إعادة
                      </Button>
                    ) : null,
                },
              ]}
            />
            {moreError ? (
              <p className="lifecycle-notice is-error" role="alert">
                {moreError}
              </p>
            ) : null}
            {cursor ? (
              <div className="lifecycle-more">
                <Button variant="secondary" onClick={() => void loadMore()} disabled={loadingMore}>
                  {loadingMore ? 'جارٍ التحميل…' : 'عرض المزيد'}
                </Button>
              </div>
            ) : null}
          </>
        )}
      </DashboardResourceState>
    </section>
  )
}

function ReasonModal({
  decision,
  onCancel,
  onConfirm,
}: {
  decision: PendingDecision | null
  onCancel: () => void
  onConfirm: (reason: string) => Promise<void>
}) {
  const [reason, setReason] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  useEffect(() => {
    setReason('')
    setError(null)
  }, [decision])

  const copy =
    decision?.type === 'rule'
      ? decision.rule.enabled
        ? {
            title: `إيقاف «${decision.rule.label}»`,
            body: 'لن تُرسل رسائل هذه القاعدة، وتُلغى المجدولة منها عند موعدها. يمكن تشغيلها لاحقاً.',
            action: 'إيقاف القاعدة',
          }
        : {
            title: `تشغيل «${decision.rule.label}»`,
            body: 'تعود رسائل هذه القاعدة إلى الإرسال وفق شروطها في الدورة التالية.',
            action: 'تشغيل القاعدة',
          }
      : {
          title: 'إعادة رسالة فاشلة',
          body: 'تعود الرسالة إلى الصندوق وتُفحص أهليتها من جديد قبل الإرسال — قد تُلغى إن لم تعد مستحقة.',
          action: 'إعادة الإرسال',
        }

  async function submit() {
    if (reason.trim().length < 3) {
      setError('اكتب السبب — يُحفظ في سجل التدقيق.')
      return
    }
    setSaving(true)
    setError(null)
    try {
      await onConfirm(reason.trim())
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'تعذّر حفظ القرار.')
    } finally {
      setSaving(false)
    }
  }

  return (
    <Modal
      open={decision !== null}
      title={copy.title}
      onClose={onCancel}
      footer={
        <>
          <Button variant="ghost" onClick={onCancel} disabled={saving}>
            إلغاء
          </Button>
          <Button onClick={() => void submit()} disabled={saving}>
            {saving ? 'جارٍ الحفظ…' : copy.action}
          </Button>
        </>
      }
    >
      <p className="etra-body">{copy.body}</p>
      <TextAreaField
        id="lifecycle-reason"
        label="السبب (إلزامي)"
        rows={3}
        maxLength={500}
        value={reason}
        placeholder="مثال: شكاوى من كثرة التذكيرات بعد إطلاق المعسكر"
        error={error ?? undefined}
        onChange={(event) => setReason(event.target.value)}
      />
    </Modal>
  )
}
