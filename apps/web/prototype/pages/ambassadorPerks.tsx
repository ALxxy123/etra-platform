import { useEffect, useState } from 'react'
import { mailtoUrl } from '@etra/constants'
import { Link } from 'react-router-dom'
import {
  Check,
  Copy,
  Flag,
  Gift,
  Headset,
  MessagesSquare,
  ScrollText,
  ShieldCheck,
} from 'lucide-react'
import { ChatPanel, type ChatAction } from '../components/AmbassadorChat/ChatPanel'
import { Badge } from '../components/Badge/Badge'
import { Button } from '../components/Button/Button'
import { Modal } from '../components/Modal/Modal'
import { DashboardResourceState } from '../components/ResourceState/ResourceState'
import { SaudiRiyalAmount } from '../components/SaudiRiyalAmount/SaudiRiyalAmount'
import { AMBASSADOR_CHAT_READ, badgeCount, remainingLabel, type ChatMessage } from '../lib/ambassadorChat'
import { backendErrorMessage, backendPost } from '../lib/backendClient'
import { copyText } from '../lib/clipboard'
import { formatArNumber } from '../lib/formatAr'
import { useAmbassadorChat } from '../lib/useAmbassadorChat'
import { useBackendResource } from '../lib/useBackendResource'
import './ambassador-perks.css'

/**
 * مزايا السفير الجديدة: خصمه الشخصي، مجتمع السفراء، والتواصل مع الإدارة.
 * كل حالة هنا من الخادم — الكود ونسبته وحالته وشروطه كما ستُطبَّق عند الدفع.
 */

// ───────────────────────────── خصمي الحصري ─────────────────────────────

export type PersonalDiscount = {
  code: string
  percent: number
  status:
    | 'ACTIVE'
    | 'MEMBERSHIP_INACTIVE'
    | 'DISABLED'
    | 'EXPIRED'
    | 'NOT_STARTED'
    | 'PROGRAM_DISABLED'
  statusText: string
  usable: boolean
  uses: number
  maxUses: number | null
  totalSaved: number
  expiresAt: string | null
  terms: string[]
}

const NO_DISCOUNT: PersonalDiscount = {
  code: '',
  percent: 0,
  status: 'ACTIVE',
  statusText: '',
  usable: false,
  uses: 0,
  maxUses: null,
  totalSaved: 0,
  expiresAt: null,
  terms: [],
}

const STATUS_TONE: Record<PersonalDiscount['status'], 'success' | 'warning' | 'error' | 'gray'> = {
  ACTIVE: 'success',
  MEMBERSHIP_INACTIVE: 'warning',
  DISABLED: 'error',
  EXPIRED: 'gray',
  NOT_STARTED: 'gray',
  PROGRAM_DISABLED: 'warning',
}

export function usePersonalDiscount() {
  return useBackendResource<PersonalDiscount>({
    path: '/ambassadors/personal-discount',
    initial: NO_DISCOUNT,
    isEmpty: () => false,
    errorMessage: 'تعذّر تحميل خصمك الشخصي',
  })
}

function CopyCode({ code, disabled }: { code: string; disabled?: boolean }) {
  const [copied, setCopied] = useState(false)
  return (
    <div className="amb-gift__code">
      <span className="amb-gift__code-label">كود خصمك الشخصي</span>
      <strong dir="ltr" data-testid="personal-discount-code">
        {code}
      </strong>
      <button
        type="button"
        aria-label="نسخ كود الخصم"
        disabled={disabled}
        onClick={async () => {
          if (await copyText(code)) {
            setCopied(true)
            window.setTimeout(() => setCopied(false), 2000)
          }
        }}
      >
        {copied ? <Check size={16} aria-hidden /> : <Copy size={16} aria-hidden />}
        <span role="status">{copied ? 'نُسخ الكود' : 'نسخ الكود'}</span>
      </button>
    </div>
  )
}

/**
 * بطاقة «هدية من إترا لك». `compact` للرئيسية (مع رابط للقسم)، والكاملة لقسم
 * «خصمي الحصري» بشروط الاستخدام.
 */
export function GiftCard({
  discount,
  compact,
  onOpen,
}: {
  discount: PersonalDiscount
  compact?: boolean
  onOpen?: () => void
}) {
  return (
    <section
      className={`amb-gift ${compact ? 'amb-gift--compact' : ''} ${discount.usable ? '' : 'is-off'}`.trim()}
      aria-label="خصم السفير الشخصي"
    >
      <div className="amb-gift__copy">
        <span className="amb-gift__eyebrow">
          <Gift size={15} aria-hidden /> ميزة حصرية للسفراء
        </span>
        <h2>هدية من إترا لك 🎁</h2>
        <p>
          لأنك جزء من عائلة إترا، يسعدنا أن نقدم لك خصمًا حصريًا بنسبة{' '}
          <b>{formatArNumber(discount.percent)}٪</b> على مشترياتك المؤهلة من المنصة. هذه هديتنا لك
          تقديرًا لكونك أحد سفراء إترا.
        </p>
        {!compact ? (
          <p className="amb-gift__note">
            هذا الكود لاستخدامك الشخصي عند الدفع، وهو غير رابطك التسويقي: مشترياتك به لا تُحتسب إحالة ولا
            عمولة.
          </p>
        ) : null}
      </div>
      <div className="amb-gift__side">
        <div className="amb-gift__percent" aria-hidden>
          <strong>{formatArNumber(discount.percent)}٪</strong>
          <span>خصم</span>
        </div>
        <CopyCode code={discount.code} disabled={!discount.usable} />
        <div className="amb-gift__meta">
          <Badge tone={STATUS_TONE[discount.status]}>{discount.statusText}</Badge>
          {compact && onOpen ? (
            <button type="button" className="amb-link-btn" onClick={onOpen}>
              شروط الاستخدام
            </button>
          ) : compact ? (
            <Link className="amb-link-btn" to="/ambassador/discount">
              شروط الاستخدام
            </Link>
          ) : (
            <a className="amb-link-btn" href="#amb-discount-terms">
              شروط الاستخدام
            </a>
          )}
        </div>
      </div>
    </section>
  )
}

export function PersonalDiscountSection() {
  const discount = usePersonalDiscount()
  return (
    <DashboardResourceState state={discount} emptyTitle="" onRetry={discount.retry}>
      {(data) => (
        <>
          <GiftCard discount={data} />
          {!data.usable ? (
            <p className="amb-alert" role="status">
              {data.status === 'MEMBERSHIP_INACTIVE'
                ? 'كودك محفوظ، لكنه لا يعمل الآن لأن عضويتك في البرنامج غير نشطة. يعود للعمل تلقائياً عند إعادة تفعيلها.'
                : data.status === 'DISABLED'
                  ? 'عطّلت الإدارة هذا الكود مؤقتاً. راسلنا من «تواصل مع الإدارة» لمعرفة التفاصيل.'
                  : data.status === 'PROGRAM_DISABLED'
                    ? 'ميزة خصم السفراء متوقفة مؤقتاً لكل السفراء، وتعود قريباً.'
                    : data.status === 'EXPIRED'
                      ? 'انتهت صلاحية هذا الكود.'
                      : 'لم يبدأ سريان هذا الكود بعد.'}
            </p>
          ) : null}
          <div className="amb-stats amb-stats--three">
            <article className="amb-stat">
              <p>مرات استخدامك</p>
              <strong>{formatArNumber(data.uses)}</strong>
              <small>
                {data.maxUses === null
                  ? 'بلا حدّ طوال عضويتك النشطة'
                  : `من ${formatArNumber(data.maxUses)} مرة متاحة`}
              </small>
            </article>
            <article className="amb-stat">
              <p>إجمالي ما وفّرته</p>
              <strong>
                <SaudiRiyalAmount amount={data.totalSaved} />
              </strong>
            </article>
            <article className="amb-stat">
              <p>كيف تستخدمه؟</p>
              <strong className="amb-stat__text">عند الدفع</strong>
              <small>اكتب الكود في خانة «كوبون الخصم» وأنت داخل حسابك هذا.</small>
            </article>
          </div>
          <section className="amb-panel" id="amb-discount-terms" aria-label="شروط استخدام الخصم">
            <div className="amb-panel__head">
              <h2>
                <ScrollText size={18} aria-hidden /> شروط الاستخدام
              </h2>
            </div>
            <ul className="amb-terms">
              {data.terms.map((term) => (
                <li key={term}>{term}</li>
              ))}
            </ul>
          </section>
        </>
      )}
    </DashboardResourceState>
  )
}

// ───────────────────────────── ملخّص المحادثات ─────────────────────────────

export type ChatOverview = {
  enabled: boolean
  membership: 'ACTIVE' | 'SUSPENDED' | 'NONE'
  group: { title: string; unread: number; mutedUntil: string | null; lastMessageAt: string | null } | null
  direct: { unread: number; lastMessageAt: string | null } | null
}

const NO_OVERVIEW: ChatOverview = { enabled: true, membership: 'ACTIVE', group: null, direct: null }

export function useChatOverview() {
  const overview = useBackendResource<ChatOverview>({
    path: '/ambassadors/chat/overview',
    initial: NO_OVERVIEW,
    isEmpty: () => false,
    errorMessage: 'تعذّر تحميل ملخّص المحادثات',
  })
  const refresh = overview.retry
  useEffect(() => {
    const refreshVisible = () => {
      if (document.visibilityState === 'visible') refresh()
    }
    const timer = window.setInterval(refreshVisible, 30_000)
    document.addEventListener('visibilitychange', refreshVisible)
    window.addEventListener(AMBASSADOR_CHAT_READ, refresh)
    return () => {
      window.clearInterval(timer)
      document.removeEventListener('visibilitychange', refreshVisible)
      window.removeEventListener(AMBASSADOR_CHAT_READ, refresh)
    }
  }, [refresh])
  return overview
}

/** اختصارات المحادثات في الرئيسية بعدّادات غير المقروء. */
export function ChatShortcuts({
  overview,
  onOpen,
}: {
  overview: ChatOverview
  onOpen: (section: 'community' | 'contact') => void
}) {
  if (!overview.enabled) return null
  const groupUnread = overview.group?.unread ?? 0
  const directUnread = overview.direct?.unread ?? 0
  return (
    <div className="amb-shortcuts" aria-label="اختصارات المحادثات">
      {overview.group ? (
        <button type="button" className="amb-shortcut" onClick={() => onOpen('community')}>
          <span className="amb-shortcut__icon">
            <MessagesSquare size={20} aria-hidden />
          </span>
          <span className="amb-shortcut__text">
            <strong>مجتمع السفراء</strong>
            <small>
              {groupUnread
                ? `${formatArNumber(groupUnread)} رسالة جديدة`
                : 'تحدّث مع بقية السفراء وتابع إعلانات إترا'}
            </small>
          </span>
          {groupUnread ? (
            <span className="amb-unread" aria-label={`${groupUnread} رسالة غير مقروءة`}>
              {badgeCount(groupUnread)}
            </span>
          ) : null}
        </button>
      ) : null}
      <button type="button" className="amb-shortcut" onClick={() => onOpen('contact')}>
        <span className="amb-shortcut__icon">
          <Headset size={20} aria-hidden />
        </span>
        <span className="amb-shortcut__text">
          <strong>تواصل مع الإدارة</strong>
          <small>
            {directUnread ? `${formatArNumber(directUnread)} رد جديد من الإدارة` : 'استفساراتك تصل فريق إترا مباشرة'}
          </small>
        </span>
        {directUnread ? (
          <span className="amb-unread" aria-label={`${directUnread} رد غير مقروء`}>
            {badgeCount(directUnread)}
          </span>
        ) : null}
      </button>
    </div>
  )
}

// ───────────────────────────── مجتمع السفراء ─────────────────────────────

function ReportDialog({
  message,
  onClose,
}: {
  message: ChatMessage | null
  onClose: (reported: boolean) => void
}) {
  const [reason, setReason] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  useEffect(() => {
    setReason('')
    setError(null)
  }, [message?.id])

  async function submit() {
    if (!message) return
    setBusy(true)
    setError(null)
    try {
      await backendPost(`/ambassadors/chat/messages/${message.id}/report`, { reason })
      onClose(true)
    } catch (cause) {
      setError(backendErrorMessage(cause, 'تعذّر إرسال البلاغ'))
    } finally {
      setBusy(false)
    }
  }

  return (
    <Modal
      open={Boolean(message)}
      title="الإبلاغ عن رسالة"
      onClose={() => onClose(false)}
      footer={
        <>
          <Button variant="secondary" onClick={() => onClose(false)}>
            إلغاء
          </Button>
          <Button variant="danger" disabled={busy || reason.trim().length < 3} onClick={() => void submit()}>
            {busy ? 'جارٍ الإرسال…' : 'إرسال البلاغ'}
          </Button>
        </>
      }
    >
      <div className="amb-chat-dialog">
        <p>يصل البلاغ إلى إدارة إترا فقط، ولا يعرف كاتب الرسالة من أبلغ.</p>
        {message ? <blockquote>{message.body.slice(0, 220)}</blockquote> : null}
        <label htmlFor="amb-report-reason">سبب البلاغ</label>
        <textarea
          id="amb-report-reason"
          value={reason}
          maxLength={500}
          placeholder="مثال: إعلان لا علاقة له بالبرنامج، أو إساءة لأحد الأعضاء"
          onChange={(event) => setReason(event.target.value)}
        />
        {error ? (
          <span className="amb-chat-dialog__error" role="alert">
            {error}
          </span>
        ) : null}
      </div>
    </Modal>
  )
}

export function AmbassadorCommunity() {
  const chat = useAmbassadorChat({ basePath: '/ambassadors/chat/group', scope: 'group' })
  const [reporting, setReporting] = useState<ChatMessage | null>(null)
  const [reported, setReported] = useState(false)
  const mutedUntil = chat.meta.mutedUntil ?? null

  const actions = (message: ChatMessage): ChatAction[] =>
    !message.mine && message.state === 'VISIBLE'
      ? [
          {
            key: 'report',
            label: 'إبلاغ عن الرسالة',
            icon: <Flag size={15} aria-hidden />,
            danger: true,
            onSelect: () => {
              setReported(false)
              setReporting(message)
            },
          },
        ]
      : []

  return (
    <>
      <ChatPanel
        chat={chat}
        heading={chat.meta.title ?? 'مجتمع سفراء إترا | ETRA Ambassadors'}
        subheading="مجموعة رسمية لسفراء إترا — خاضعة لإشراف الإدارة"
        leading={<MessagesSquare size={20} aria-hidden />}
        emptyTitle="ابدأ أول محادثة في المجتمع"
        emptyHint="عرّف بنفسك، شارك تجربتك في الترويج، أو اسأل زملاءك السفراء. إعلانات إترا الرسمية تظهر هنا أيضاً."
        placeholder="اكتب رسالة لمجتمع السفراء…"
        messageActions={actions}
        canDeleteOwn
        lockedReason={
          mutedUntil
            ? `قيّدت الإدارة كتابتك في المجموعة مؤقتاً (باقي ${remainingLabel(mutedUntil)})${
                chat.meta.muteReason ? ` — السبب: ${chat.meta.muteReason}` : ''
              }. تستطيع القراءة، ومراسلة الإدارة من «تواصل مع الإدارة».`
            : null
        }
        notice={
          reported ? (
            <p className="amb-chat__locked" role="status">
              وصل بلاغك إلى الإدارة. شكراً لحرصك على المجتمع.
            </p>
          ) : null
        }
      />
      {chat.meta.rules?.length ? (
        <details className="amb-chat-rules">
          <summary>
            <ShieldCheck size={18} aria-hidden /> قواعد مجتمع السفراء
          </summary>
          <ol>
            {chat.meta.rules.map((rule) => (
              <li key={rule}>{rule}</li>
            ))}
          </ol>
        </details>
      ) : null}
      <ReportDialog
        message={reporting}
        onClose={(done) => {
          setReporting(null)
          if (done) setReported(true)
        }}
      />
    </>
  )
}

// ───────────────────────────── تواصل مع الإدارة ─────────────────────────────

export function AmbassadorContact({ suspended = false }: { suspended?: boolean }) {
  const chat = useAmbassadorChat({ basePath: '/ambassadors/chat/direct', scope: 'direct' })
  // عضوية منتهية (لا موقوفة): لا قناة داخلية — يبقى البريد.
  if (chat.status === 'error' && chat.errorStatus === 403) {
    return (
      <div className="amb-panel amb-status">
        <h2>التواصل مع الإدارة</h2>
        <p>المراسلة من داخل المنصة متاحة لسفراء إترا. يمكنك مراسلتنا بالبريد.</p>
        <a className="etra-btn etra-btn--secondary etra-btn--md" href={mailtoUrl('استفسار عن برنامج السفراء')}>
          راسل الدعم بالبريد
        </a>
      </div>
    )
  }
  return (
    <ChatPanel
      chat={chat}
      heading="تواصل مع الإدارة"
      subheading="محادثة خاصة بينك وبين فريق إترا — لا يراها أي سفير آخر"
      leading={<Headset size={20} aria-hidden />}
      emptyTitle="اكتب استفسارك وسنردّ عليك هنا"
      emptyHint="اسأل عن عمولاتك، طلبات الصرف، خصمك الشخصي، أو أي شيء يخصّ البرنامج. يصلك إشعار عند الرد."
      placeholder="اكتب رسالتك لإدارة إترا…"
      canDeleteOwn
      notice={
        suspended ? (
          <p className="amb-chat__locked" role="status">
            عضويتك موقوفة مؤقتاً — هذه القناة تبقى مفتوحة للاستفسار عن الإيقاف.
          </p>
        ) : null
      }
    />
  )
}
