import { useEffect, useRef, useState, type FormEvent } from 'react'
import { Gift, Link2, Ticket, Users } from 'lucide-react'
import { useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { Badge } from '../components/Badge/Badge'
import { Button } from '../components/Button/Button'
import { Container } from '../components/Container/Container'
import { DashboardResourceState } from '../components/ResourceState/ResourceState'
import { SaudiRiyalAmount } from '../components/SaudiRiyalAmount/SaudiRiyalAmount'
import { backendDelete, backendErrorMessage, backendPost, useBackendUser } from '../lib/backendClient'
import { copyText } from '../lib/clipboard'
import { formatArNumber } from '../lib/formatAr'
import { useBootcampSeatSales } from '../lib/bootcampSeatSales'
import { useBackendResource } from '../lib/useBackendResource'
import './bootcamp-seat-orders.css'

const API = '/bootcamp-seat-orders'
const TOKEN_KEY = 'etra-seat-invite'
const TOKEN = /^[A-Za-z0-9_-]{43}$/
const STATUS = {
  PAYMENT: 'بانتظار الدفع', CONFIRMING: 'جارٍ التحقق', READY: 'متاح للتوزيع',
  CLOSED: 'مغلق', REFUNDED: 'مسترد', REVIEW: 'قيد المراجعة',
} as const
const INVITE_STATUS = {
  INVITED: 'دعوة سارية', CLAIMED: 'استُلم المقعد', EXPIRED: 'انتهت الدعوة', REVOKED: 'أُلغيت',
} as const
const date = new Intl.DateTimeFormat('ar-SA', { dateStyle: 'medium', timeZone: 'Asia/Riyadh', calendar: 'gregory' })

type Quote = { courseTitle: string; quantity: number; unitMinor: string; totalMinor: string }
type Invite = { id: string; email: string; expiresAt: string; status: keyof typeof INVITE_STATUS }
type ShareLink = { url: string; email: string }
type Order = Quote & {
  id: string; paymentId: string; paymentUrl: string | null; status: keyof typeof STATUS;
  remaining: number; availableInvites: number; invites: Invite[]; organization: string | null;
  giftRecipientEmail?: string | null; giftActivated?: boolean;
}
const EMPTY_ORDERS: Order[] = []

function safeCheckout(value: string | null) {
  if (!value) return null
  try {
    const url = new URL(value)
    return url.protocol === 'https:' && !url.username && !url.password ? url.href : null
  } catch {
    return null
  }
}

export function NewBootcampSeatOrder() {
  const { courseId } = useParams()
  const [params] = useSearchParams()
  const giftMode = params.get('gift')
  const navigate = useNavigate()
  const sales = useBootcampSeatSales()
  const [quantity, setQuantity] = useState(params.get('quantity') === '2' ? 2 : 1)
  const [sendDirect, setSendDirect] = useState(giftMode === '1')
  const [recipientEmail, setRecipientEmail] = useState('')
  const [giftMessage, setGiftMessage] = useState('')
  const [organization, setOrganization] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const request = useRef<{ fingerprint: string; id: string } | null>(null)
  const quote = useBackendResource<Quote | null>({
    path: courseId ? `${API}/quote/${courseId}?quantity=${quantity}` : null,
    initial: null, auth: false, isEmpty: (value) => !value, errorMessage: 'تعذّر تسعير طلب المقاعد.',
  })
  const current = quote.data?.quantity === quantity ? quote.data : null
  const direct = quantity === 1 && sendDirect && sales.data.directGift === true
  const giftViaInvite = quantity === 1 && !direct && (giftMode === 'link' || giftMode === '1')

  async function buy(event: FormEvent) {
    event.preventDefault()
    if (!current || !courseId || busy) return
    setBusy(true)
    setError('')
    const input = {
      courseId, quantity, organization: organization.trim(), expectedTotalMinor: current.totalMinor,
      ...(direct ? { gift: { email: recipientEmail.trim(), message: giftMessage.trim() } } : {}),
      ...(giftViaInvite ? { giftViaInvite } : {}),
    }
    const fingerprint = JSON.stringify(input)
    if (request.current?.fingerprint !== fingerprint) request.current = { fingerprint, id: crypto.randomUUID() }
    try {
      const order = await backendPost<Order>(API, { ...input, requestId: request.current.id })
      const url = safeCheckout(order.paymentUrl)
      if (url) window.location.assign(url)
      else navigate(`/student/seat-orders?order=${encodeURIComponent(order.id)}`)
    } catch (failure) {
      setError(backendErrorMessage(failure, 'تعذّر إنشاء الطلب. راجع طلباتك إذا بدأت عملية دفع بالفعل.'))
    } finally {
      setBusy(false)
    }
  }

  return (
    <section className="student-page seat-orders">
      <header className="seat-orders__hero">
        <p><Gift size={20} aria-hidden /> هدية تعلّم أو طلب لفريق</p>
        <h1>شراء مقاعد المعسكر</h1>
        <p>اختر العدد وادفع مرة واحدة. بعد تأكيد الدفع، ترسل لكل مستفيد رابطًا خاصًا ببريده.</p>
        <Button size="sm" variant="secondary" to="/student/seat-orders">طلبات المقاعد</Button>
      </header>
      <form className="seat-orders__card seat-orders__form" onSubmit={buy}>
        {current ? <h2>{current.courseTitle}</h2> : null}
        <label>عدد المقاعد
          <select value={quantity} disabled={busy} onChange={(event) => { setQuantity(Number(event.target.value)); setError('') }}>
            {Array.from({ length: 20 }, (_, i) => <option key={i} value={i + 1}>{formatArNumber(i + 1)}</option>)}
          </select>
        </label>
        <label>اسم الجهة في الفاتورة (اختياري)
          <input value={organization} maxLength={120} disabled={busy} onChange={(event) => setOrganization(event.target.value)} />
        </label>
        {quantity === 1 && sales.data.directGift === true ? (
          <fieldset className="seat-orders__gift">
            <legend>إهداء المقعد</legend>
            <label className="seat-orders__gift-toggle">
              <input type="checkbox" checked={sendDirect} disabled={busy} onChange={(event) => setSendDirect(event.target.checked)} />
              أرسل هدية مباشرة بالبريد
            </label>
            {direct ? (
              <>
                <label>بريد المستفيد الموثّق
                  <input dir="ltr" type="email" required maxLength={254} disabled={busy} value={recipientEmail} onChange={(event) => setRecipientEmail(event.target.value)} />
                </label>
                <label>رسالتك للمستفيد (اختياري)
                  <textarea maxLength={280} disabled={busy} value={giftMessage} onChange={(event) => setGiftMessage(event.target.value)} />
                </label>
                <p>بعد تأكيد الدفع، يظهر المعسكر في حساب المستفيد وتُرسل له رسالة إهداء من إترا.</p>
              </>
            ) : null}
          </fieldset>
        ) : null}
        {sendDirect && quantity === 1 && sales.status !== 'loading' && !sales.data.directGift ? (
          <div>
            <p role="status">{sales.error ? 'تعذّر التحقق من إتاحة الإهداء بالبريد.' : 'الإهداء بالبريد غير متاح الآن.'}</p>
            {sales.error ? <Button type="button" variant="ghost" onClick={sales.retry}>حاول مرة أخرى</Button> : null}
            <Button type="button" variant="secondary" onClick={() => setSendDirect(false)}>اختَر التوزيع برابط دعوة</Button>
          </div>
        ) : null}
        <DashboardResourceState state={quote} emptyTitle="لا يوجد عرض سعر" onRetry={quote.retry}>
          {() => current ? <dl className="seat-orders__totals">
            <div><dt>سعر المقعد</dt><dd><SaudiRiyalAmount amount={Number(current.unitMinor) / 100} /></dd></div>
            <div><dt>إجمالي الطلب</dt><dd><SaudiRiyalAmount amount={Number(current.totalMinor) / 100} /></dd></div>
          </dl> : null}
        </DashboardResourceState>
        <p>الدفع بالبطاقة عبر بوابة إترا. تحصل على فاتورة واحدة، وتظهر المقاعد في طلباتك بعد التحصيل.</p>
        {error ? <p role="alert">{error} <Button variant="ghost" size="sm" onClick={quote.retry}>حدّث السعر</Button></p> : null}
        <Button type="submit" disabled={busy || !current || quote.status !== 'success' || (sendDirect && quantity === 1 && !direct)}>{busy ? 'جارٍ تجهيز الدفع…' : 'تابع إلى الدفع'}</Button>
      </form>
    </section>
  )
}

function SeatOrderCard({ order, featured, reload, link, setLink }: {
  order: Order; featured: boolean; reload: () => void; link: ShareLink | null; setLink: (link: ShareLink | null) => void;
}) {
  const [email, setEmail] = useState('')
  const [busy, setBusy] = useState(false)
  const [notice, setNotice] = useState<{ text: string; error?: boolean } | null>(null)
  const checkout = safeCheckout(order.paymentUrl)

  async function perform(action: () => Promise<void>, refresh = true) {
    if (busy) return
    setBusy(true)
    setNotice(null)
    try {
      await action()
      if (refresh) reload()
    } catch (failure) {
      setNotice({ text: backendErrorMessage(failure, 'تعذّر إتمام العملية. حاول مرة أخرى.'), error: true })
    } finally {
      setBusy(false)
    }
  }

  async function issue(event: FormEvent) {
    event.preventDefault()
    const recipient = email.trim()
    await perform(async () => {
      const invite = await backendPost<{ token: string }>(`${API}/${order.id}/invites`, { email: recipient })
      setLink({ url: `${window.location.origin}/redeem-seat#${invite.token}`, email: recipient })
      setEmail('')
    })
  }

  return (
    <article className="seat-orders__card" data-featured={featured}>
      <header className="seat-orders__row">
        <div><h2>{order.courseTitle}</h2>{order.organization ? <p>{order.organization}</p> : null}</div>
        <Badge tone={order.status === 'READY' ? 'success' : order.status === 'REVIEW' ? 'warning' : 'gray'}>{STATUS[order.status]}</Badge>
      </header>
      <dl className="seat-orders__totals">
        <div><dt>إجمالي الطلب</dt><dd><SaudiRiyalAmount amount={Number(order.totalMinor) / 100} /></dd></div>
        <div><dt>عدد المقاعد</dt><dd>{formatArNumber(order.quantity)}</dd></div>
        <div><dt>استُلم منها</dt><dd>{formatArNumber(order.quantity - order.remaining)}</dd></div>
      </dl>
      {order.status === 'PAYMENT' && checkout ? <a className="etra-btn etra-btn--primary etra-btn--sm" href={checkout}>تابع الدفع</a> : null}
      {order.status === 'PAYMENT' || order.status === 'CONFIRMING' || order.status === 'REVIEW' ? (
        <Button size="sm" variant="secondary" disabled={busy} onClick={() => void perform(async () => {
          await backendPost(`/payments/mine/${order.paymentId}/sync`, {})
        })}>تحقّق من الدفع</Button>
      ) : null}
      {order.status === 'CONFIRMING' ? <p>نعمل على تأكيد العملية. لا تبدأ طلبًا جديدًا قبل اتضاح الحالة.</p> : null}
      {order.status === 'REVIEW' ? <p>تحتاج العملية مراجعة. تواصل مع الدعم إذا استمرت هذه الحالة.</p> : null}
      {order.status === 'READY' ? (
        <>
          {order.giftActivated ? <p>تفعّل المقعد في حساب <bdi>{order.giftRecipientEmail}</bdi>.</p> : (
            <p>{order.giftRecipientEmail ? 'تعذّر التفعيل المباشر. المقعد متاح للتوزيع بدعوة خاصة.' : `يمكنك إنشاء ${formatArNumber(order.availableInvites)} دعوة من المقاعد المتبقية. الدعوة لا تُقبل إلا بالبريد المحدد.`}</p>
          )}
          {order.availableInvites > 0 ? <form className="seat-orders__form" onSubmit={issue}>
            <label>بريد المستفيد <input dir="ltr" type="email" value={email} maxLength={254} required disabled={busy} onChange={(event) => setEmail(event.target.value)} /></label>
            <Button type="submit" size="sm" disabled={busy}><Link2 size={16} aria-hidden /> أنشئ رابط الدعوة</Button>
          </form> : null}
          <Button to="/student/invoices" size="sm" variant="ghost">عرض الفواتير</Button>
        </>
      ) : null}
      {link && order.status === 'READY' ? (
        <div className="seat-orders__invite-result">
          <p>شارك هذا الرابط مع <bdi>{link.email}</bdi>. يظهر الرابط عند إنشائه فقط.</p>
          <label>رابط الدعوة<input readOnly dir="ltr" value={link.url} onFocus={(event) => event.currentTarget.select()} /></label>
          <Button size="sm" variant="secondary" onClick={() => void copyText(link.url).then((ok) => setNotice({
            text: ok ? 'تم نسخ رابط الدعوة.' : 'تعذّر النسخ. حدّد الرابط وانسخه يدويًا.', error: !ok,
          }))}>انسخ الرابط</Button>
        </div>
      ) : null}
      {order.invites.length ? (
        <ul className="seat-orders__invites">
          {order.invites.map((invite) => <li key={invite.id}>
            <div><bdi>{invite.email}</bdi><small>{INVITE_STATUS[invite.status]} · {date.format(new Date(invite.expiresAt))}</small></div>
            {invite.status === 'INVITED' && order.status === 'READY' ? <Button size="sm" variant="ghost" disabled={busy} onClick={() => void perform(async () => {
              await backendDelete(`${API}/${order.id}/invites/${invite.id}`)
              if (link?.email.toLowerCase() === invite.email) setLink(null)
              setNotice({ text: 'أُلغيت الدعوة. المقعد متاح لدعوة أخرى.' })
            })}>ألغِ الدعوة</Button> : null}
          </li>)}
        </ul>
      ) : null}
      {notice ? <p role={notice.error ? 'alert' : 'status'}>{notice.text}</p> : null}
    </article>
  )
}

export function BootcampSeatOrders() {
  const [params] = useSearchParams()
  const paymentId = params.get('paymentId')
  const selectedId = params.get('order')
  const synced = useRef<string | null>(null)
  const [links, setLinks] = useState<Record<string, ShareLink | null>>({})
  const orders = useBackendResource({ path: API, initial: EMPTY_ORDERS, isEmpty: (rows) => rows.length === 0, errorMessage: 'تعذّر تحميل طلبات المقاعد.' })
  const { retry } = orders
  useEffect(() => {
    if (!paymentId || !/^[0-9a-f-]{36}$/i.test(paymentId) || synced.current === paymentId) return
    synced.current = paymentId
    void backendPost(`/payments/mine/${encodeURIComponent(paymentId)}/sync`, {}).catch(() => undefined).finally(retry)
  }, [paymentId, retry])
  return (
    <section className="student-page seat-orders">
      <header className="seat-orders__hero">
        <p><Users size={20} aria-hidden /> الإهداء ومقاعد الفرق</p>
        <h1>طلبات المقاعد</h1>
        <p>راجع عملياتك ووزّع المقاعد المدفوعة. تظل بيانات تعلّم المستفيدين خاصة بهم.</p>
        <Button size="sm" variant="secondary" to="/bootcamps">تصفّح المعسكرات</Button>
      </header>
      <DashboardResourceState state={orders} emptyTitle="ما عندك طلبات مقاعد بعد" onRetry={retry}>
        {(items) => <div className="seat-orders__list">
          {items.map((order) => <SeatOrderCard key={order.id} order={order} featured={order.id === selectedId || order.paymentId === paymentId}
            reload={retry} link={links[order.id] ?? null} setLink={(link) => setLinks((old) => ({ ...old, [order.id]: link }))} />)}
        </div>}
      </DashboardResourceState>
    </section>
  )
}

function localToken() {
  if (typeof window === 'undefined') return ''
  const hash = window.location.hash.slice(1)
  try {
    if (TOKEN.test(hash)) {
      sessionStorage.setItem(TOKEN_KEY, hash)
      return hash
    }
    if (hash) {
      sessionStorage.removeItem(TOKEN_KEY)
      return ''
    }
    const previous = sessionStorage.getItem(TOKEN_KEY) ?? ''
    return TOKEN.test(previous) ? previous : ''
  } catch {
    return TOKEN.test(hash) ? hash : ''
  }
}

export function RedeemBootcampSeat() {
  const user = useBackendUser()
  const navigate = useNavigate()
  const [token] = useState(localToken)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    if (TOKEN.test(window.location.hash.slice(1))) window.history.replaceState(window.history.state, '', '/redeem-seat')
  }, [])

  async function claim() {
    setBusy(true)
    setError('')
    try {
      const result = await backendPost<{ courseId: string }>(`${API}/claim`, { token })
      try { sessionStorage.removeItem(TOKEN_KEY) } catch { /* storage is optional */ }
      navigate(`/student/bootcamps/${encodeURIComponent(result.courseId)}`, { replace: true })
    } catch (failure) {
      setError(backendErrorMessage(failure, 'تعذّر استلام المقعد. تحقّق من الدعوة أو اطلب رابطًا جديدًا.'))
    } finally {
      setBusy(false)
    }
  }

  return (
    <Container className="seat-orders seat-orders--redeem">
      <section className="seat-orders__hero">
        <p><Ticket size={20} aria-hidden /> دعوة إلى معسكر إترا</p>
        <h1>استلم مقعدك</h1>
        <p>استخدم حساب الطالب المرتبط بالبريد الذي أُرسلت له الدعوة. لا يُطلب منك دفع أي مبلغ.</p>
        {!token ? <p role="alert">رابط الدعوة غير متاح. افتح الرابط الأصلي أو اطلب رابطًا جديدًا من المشتري.</p>
          : !user ? <Button to="/login?next=%2Fredeem-seat">سجّل الدخول لاستلام المقعد</Button>
          : user.role !== 'STUDENT' ? <p role="alert">سجّل الدخول بحساب طالب لاستلام المقعد.</p>
          : <Button disabled={busy} onClick={() => void claim()}>{busy ? 'جارٍ استلام المقعد…' : 'استلم المقعد'}</Button>}
        {error ? <p role="alert">{error}</p> : null}
      </section>
    </Container>
  )
}
