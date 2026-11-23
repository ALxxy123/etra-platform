import { useEffect, useState, type FormEvent } from 'react'
import { Link } from 'react-router-dom'
import { BellRing, Search, X } from 'lucide-react'
import { Button } from '../components/Button/Button'
import { Card } from '../components/Card/Card'
import { Container } from '../components/Container/Container'
import { InputField, TextAreaField } from '../components/InputField/InputField'
import { PageHeader } from '../components/PageHeader/PageHeader'
import { backendErrorMessage, backendGet, backendPost, useBackendUser } from '../lib/backendClient'
import { formatArNumber } from '../lib/formatAr'
import { roleLabel } from './admin/shared'
import './admin-send-notification.css'

type Recipient = { id: string; fullName: string; email: string; role: string }
type SendResult = {
  recipients: number
  skipped: number
  notified: number
  withDevices: number
  emailed: number
  emailFailed: number
}

const MAX_RECIPIENTS = 50

/** يقرأ صفحة `/users` سواء أعادها الخادم مغلّفة أم مصفوفة. */
function rows(raw: unknown): Recipient[] {
  const items = Array.isArray(raw) ? raw : (raw as { items?: unknown })?.items
  return Array.isArray(items) ? items as Recipient[] : []
}

export function resultSummary(result: SendResult, sentEmail: boolean): string {
  const parts = [
    `وصل الإشعار داخل المنصة إلى ${formatArNumber(result.notified)}`,
    `${formatArNumber(result.withDevices)} منهم فعّلوا إشعارات الجوال فيصلهم خلال ثوانٍ`,
  ]
  if (sentEmail) parts.push(`أُرسل البريد إلى ${formatArNumber(result.emailed)}${result.emailFailed ? ` وتعذّر لـ${formatArNumber(result.emailFailed)}` : ''}`)
  if (result.skipped) parts.push(`تُخطّي ${formatArNumber(result.skipped)} لأن حسابهم غير نشط`)
  return `${parts.join('، ')}.`
}

/**
 * إشعار من الأدمن لشخص (أو أشخاص) بعينهم: داخل المنصة + الجوال + بريد اختياري.
 * الجماعات الكبيرة (كل الطلاب مثلاً) مكانها «الإعلانات» بإحصاءاتها وطابورها.
 */
export function AdminSendNotification() {
  const me = useBackendUser()
  const [query, setQuery] = useState('')
  const [matches, setMatches] = useState<Recipient[]>([])
  const [searching, setSearching] = useState(false)
  const [selected, setSelected] = useState<Recipient[]>([])
  const [title, setTitle] = useState('')
  const [message, setMessage] = useState('')
  const [link, setLink] = useState('')
  const [sendEmail, setSendEmail] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [done, setDone] = useState<string | null>(null)

  useEffect(() => {
    const q = query.trim()
    if (q.length < 2) { setMatches([]); return }
    let active = true
    setSearching(true)
    const timer = window.setTimeout(() => {
      void backendGet<unknown>(`/users?${new URLSearchParams({ q, pageSize: '8', page: '1' })}`)
        .then((raw) => { if (active) setMatches(rows(raw)) })
        .catch(() => { if (active) setMatches([]) })
        .finally(() => { if (active) setSearching(false) })
    }, 300)
    return () => { active = false; window.clearTimeout(timer) }
  }, [query])

  function add(user: Recipient) {
    setSelected((current) => current.some((row) => row.id === user.id) || current.length >= MAX_RECIPIENTS
      ? current
      : [...current, user])
    setQuery('')
    setMatches([])
  }

  function remove(id: string) {
    setSelected((current) => current.filter((row) => row.id !== id))
  }

  const linkValid = !link.trim() || /^\/(?!\/)\S*$/.test(link.trim())
  const ready = selected.length > 0 && title.trim().length >= 2 && message.trim().length >= 2 && linkValid

  async function submit(event: FormEvent) {
    event.preventDefault()
    if (!ready || busy) return
    setBusy(true)
    setError(null)
    setDone(null)
    try {
      const result = await backendPost<SendResult>('/notifications/admin/send', {
        userIds: selected.map((row) => row.id),
        title: title.trim(),
        message: message.trim(),
        ...(link.trim() ? { link: link.trim() } : {}),
        sendEmail,
      })
      setDone(resultSummary(result, sendEmail))
      setTitle('')
      setMessage('')
      setLink('')
    } catch (err) {
      setError(backendErrorMessage(err, 'تعذّر إرسال الإشعار. حاول مجدداً.'))
    } finally {
      setBusy(false)
    }
  }

  return (
    <Container className="admin-send-notice">
      <PageHeader
        title="إرسال إشعار"
        subtitle="يصل الإشعار داخل المنصة، وعلى جوال من فعّل الإشعارات، وبالبريد إن اخترت."
      />
      <p className="admin-send-notice__aside">
        للإرسال إلى مجموعة كاملة (كل الطلاب، كل المرشدين…) استخدم <Link to="/admin/announcements">الإعلانات</Link> — تصل
        هي أيضاً للجوال والبريد. ولتجربة الإشعارات على جوالك افتح <Link to="/install-app">إشعارات الجوال</Link>.
      </p>
      <form onSubmit={(event) => void submit(event)} className="admin-send-notice__grid">
        <Card className="admin-send-notice__card">
          <h2>المستلمون</h2>
          <div className="admin-send-notice__search">
            <InputField
              label="ابحث بالاسم أو البريد"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="مثال: ahmed@ أو محمد"
              autoComplete="off"
            />
            <Search size={16} aria-hidden />
          </div>
          {searching ? <p role="status" className="admin-send-notice__muted">جارٍ البحث…</p> : null}
          {matches.length ? (
            <ul className="admin-send-notice__matches" aria-label="نتائج البحث">
              {matches.map((user) => (
                <li key={user.id}>
                  <button type="button" onClick={() => add(user)} disabled={selected.some((row) => row.id === user.id)}>
                    <strong>{user.fullName}</strong>
                    <span dir="ltr">{user.email}</span>
                    <small>{roleLabel(user.role)}</small>
                  </button>
                </li>
              ))}
            </ul>
          ) : query.trim().length >= 2 && !searching ? <p className="admin-send-notice__muted">لا نتائج.</p> : null}
          {me ? (
            <Button type="button" variant="ghost" size="sm" onClick={() => add({ id: me.id, fullName: me.fullName ?? 'أنا', email: me.email ?? '', role: me.role })}>
              أضفني (للتجربة على جوالي)
            </Button>
          ) : null}
          {selected.length ? (
            <ul className="admin-send-notice__chips" aria-label="المستلمون المختارون">
              {selected.map((user) => (
                <li key={user.id}>
                  <span>{user.fullName}</span>
                  <button type="button" aria-label={`أزل ${user.fullName}`} onClick={() => remove(user.id)}><X size={14} aria-hidden /></button>
                </li>
              ))}
            </ul>
          ) : <p className="admin-send-notice__muted">لم تختر أحداً بعد.</p>}
          <p className="admin-send-notice__muted">{formatArNumber(selected.length)} / {formatArNumber(MAX_RECIPIENTS)}</p>
        </Card>

        <Card className="admin-send-notice__card">
          <h2>الإشعار</h2>
          <InputField label="العنوان" value={title} maxLength={120} required onChange={(event) => setTitle(event.target.value)} hint="يظهر عريضاً على شاشة الجوال." />
          <TextAreaField label="النص" value={message} maxLength={1000} rows={5} required onChange={(event) => setMessage(event.target.value)} hint="يظهر على شاشة القفل أول ١٨٠ حرفاً، والنص كاملاً داخل المنصة والبريد." />
          <InputField
            label="رابط داخل المنصة (اختياري)"
            dir="ltr"
            value={link}
            placeholder="/student/bootcamps"
            onChange={(event) => setLink(event.target.value)}
            error={linkValid ? undefined : 'الرابط يبدأ بـ / ويكون داخل المنصة'}
            hint="يُفتح عند الضغط على الإشعار. اتركه فارغاً لفتح صفحة الإشعارات."
          />
          <label className="admin-send-notice__check">
            <input type="checkbox" checked={sendEmail} onChange={(event) => setSendEmail(event.target.checked)} />
            أرسله بالبريد أيضاً
          </label>
          <div className="admin-send-notice__preview" aria-label="معاينة على الجوال">
            <BellRing size={18} aria-hidden />
            <div>
              <strong>{title.trim() || 'عنوان الإشعار'}</strong>
              <p>{message.trim().slice(0, 180) || 'نص الإشعار يظهر هنا كما يراه المستلم على جواله.'}</p>
            </div>
          </div>
          {error ? <p role="alert" className="admin-send-notice__error">{error}</p> : null}
          {done ? <p role="status" className="admin-send-notice__done">{done}</p> : null}
          <Button type="submit" disabled={!ready || busy}>
            {busy ? 'جارٍ الإرسال…' : `أرسل إلى ${formatArNumber(selected.length)}`}
          </Button>
        </Card>
      </form>
    </Container>
  )
}
