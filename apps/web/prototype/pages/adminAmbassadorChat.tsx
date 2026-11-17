import { useEffect, useMemo, useState } from 'react'
import {
  ArrowRight,
  CheckCheck,
  Eye,
  EyeOff,
  Flag,
  Headset,
  Inbox,
  MessagesSquare,
  Pin,
  PinOff,
  RotateCcw,
  Search,
  ShieldAlert,
  VolumeX,
  Volume2,
} from 'lucide-react'
import { ChatPanel, type ChatAction } from '../components/AmbassadorChat/ChatPanel'
import { Avatar } from '../components/Avatar/Avatar'
import { Badge } from '../components/Badge/Badge'
import { Button } from '../components/Button/Button'
import { Modal } from '../components/Modal/Modal'
import { DashboardResourceState } from '../components/ResourceState/ResourceState'
import { badgeCount, fullTimestamp, remainingLabel, type ChatMessage } from '../lib/ambassadorChat'
import {
  backendDelete,
  backendErrorMessage,
  backendPatch,
  backendPost,
} from '../lib/backendClient'
import { formatArNumber } from '../lib/formatAr'
import { useAmbassadorChat, type ChatAmbassador } from '../lib/useAmbassadorChat'
import { useBackendResource } from '../lib/useBackendResource'
import './admin-ambassador-chat.css'

/**
 * إشراف الإدارة على محادثات السفراء: المجموعة العامة (إرسال، إعلان رسمي،
 * تثبيت، إخفاء، تقييد، بلاغات، سجل) وصندوق المحادثات الخاصة الموحّد.
 *
 * كل إجراء هنا يُنفَّذ في الخادم بصلاحية الأدمن ويُكتب في سجل التدقيق؛ الواجهة
 * تعرض النتيجة فقط.
 */

const MUTE_OPTIONS = [
  { minutes: 60, label: 'ساعة واحدة' },
  { minutes: 360, label: '٦ ساعات' },
  { minutes: 1440, label: 'يوم واحد' },
  { minutes: 4320, label: '٣ أيام' },
  { minutes: 10080, label: 'أسبوع' },
  { minutes: 43200, label: '٣٠ يوماً' },
]

const ACTION_LABELS: Record<string, string> = {
  'chat.official_message': 'إعلان رسمي باسم إترا',
  'chat.message_hidden': 'إخفاء رسالة',
  'chat.message_restored': 'إعادة رسالة مخفية',
  'chat.message_pinned': 'تثبيت رسالة',
  'chat.message_unpinned': 'إلغاء تثبيت',
  'chat.member_muted': 'تقييد كتابة سفير',
  'chat.member_unmuted': 'رفع التقييد',
  'chat.report_handled': 'معالجة بلاغ',
  'chat.direct_reply': 'رد على محادثة خاصة',
  'chat.direct_resolved': 'تعليم محادثة «تمّت»',
  'chat.direct_reopened': 'إعادة فتح محادثة',
  'discount.issued': 'إصدار كود خصم',
  'discount.updated': 'تعديل كود خصم',
  'discount.policy_updated': 'تعديل سياسة الخصم',
  'discount.unauthorized_attempt': 'محاولة استعمال غير مصرّح بها',
  'membership.suspended': 'إيقاف عضوية',
  'membership.reactivated': 'إعادة تفعيل عضوية',
}

export const auditActionLabel = (action: string) => ACTION_LABELS[action] ?? action

type AuditRow = {
  id: string
  action: string
  createdAt: string
  metadata: Record<string, unknown> | null
  actor: { fullName: string } | null
  target: { fullName: string } | null
}

type Member = {
  userId: string
  fullName: string
  avatarUrl: string | null
  email: string
  code: string
  mutedUntil: string | null
  muteReason: string | null
}

type Report = {
  id: string
  reason: string
  createdAt: string
  reporter: { fullName: string }
  message: ChatMessage
}

// ───────────────────────────── نوافذ السبب ─────────────────────────────

function ReasonDialog({
  open,
  title,
  hint,
  quote,
  confirmLabel,
  danger,
  children,
  onClose,
  onConfirm,
}: {
  open: boolean
  title: string
  hint: string
  quote?: string
  confirmLabel: string
  danger?: boolean
  children?: React.ReactNode
  onClose: () => void
  onConfirm: (reason: string) => Promise<void>
}) {
  const [reason, setReason] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  useEffect(() => {
    if (open) {
      setReason('')
      setError(null)
    }
  }, [open])
  return (
    <Modal
      open={open}
      title={title}
      onClose={onClose}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            إلغاء
          </Button>
          <Button
            variant={danger ? 'danger' : 'primary'}
            disabled={busy || reason.trim().length < 3}
            onClick={async () => {
              setBusy(true)
              setError(null)
              try {
                await onConfirm(reason.trim())
                onClose()
              } catch (cause) {
                setError(backendErrorMessage(cause, 'تعذّر تنفيذ الإجراء'))
              } finally {
                setBusy(false)
              }
            }}
          >
            {busy ? 'جارٍ التنفيذ…' : confirmLabel}
          </Button>
        </>
      }
    >
      <div className="amb-chat-dialog">
        <p>{hint}</p>
        {quote ? <blockquote>{quote.slice(0, 240)}</blockquote> : null}
        {children}
        <label htmlFor="amb-reason-input">السبب (يُحفظ في سجل الإشراف)</label>
        <textarea
          id="amb-reason-input"
          value={reason}
          maxLength={300}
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

// ───────────────────────────── إشراف المجموعة ─────────────────────────────

type SidePanel = 'reports' | 'members' | 'audit'

export function AdminAmbassadorCommunity({ revision, onCountsChanged }: { revision: number; onCountsChanged: () => void }) {
  const [search, setSearch] = useState('')
  const [applied, setApplied] = useState('')
  const basePath = '/ambassadors/admin/chat/group'
  const chat = useAmbassadorChat({ basePath, scope: 'group' })
  const [side, setSide] = useState<SidePanel>('reports')
  const [auditPage, setAuditPage] = useState(1)
  const [hiding, setHiding] = useState<ChatMessage | null>(null)
  const [muting, setMuting] = useState<{ userId: string; name: string } | null>(null)
  const [minutes, setMinutes] = useState(1440)
  const [notice, setNotice] = useState<string | null>(null)

  const reports = useBackendResource<Report[]>({
    path: '/ambassadors/admin/chat/reports',
    initial: [],
    isEmpty: () => false,
    errorMessage: 'تعذّر تحميل البلاغات',
  })
  const refreshReports = reports.retry
  useEffect(() => {
    if (revision) refreshReports()
  }, [refreshReports, revision])
  const members = useBackendResource<Member[]>({
    path: side === 'members' ? '/ambassadors/admin/chat/group/members' : null,
    initial: [],
    isEmpty: () => false,
    errorMessage: 'تعذّر تحميل الأعضاء',
  })
  const audit = useBackendResource<{ items: AuditRow[]; page: number; totalPages: number }>({
    path: side === 'audit' ? `/ambassadors/admin/chat/audit?page=${auditPage}` : null,
    initial: { items: [], page: 1, totalPages: 1 },
    isEmpty: () => false,
    errorMessage: 'تعذّر تحميل سجل الإشراف',
  })
  const found = useBackendResource<{ messages: ChatMessage[] }>({
    path: applied ? `${basePath}/messages?search=${encodeURIComponent(applied)}` : null,
    initial: { messages: [] },
    isEmpty: () => false,
    errorMessage: 'تعذّر البحث في المحادثة',
  })

  const afterAction = async (text: string) => {
    setNotice(text)
    await chat.refresh()
    reports.retry()
    if (side === 'members') members.retry()
    if (side === 'audit') audit.retry()
    onCountsChanged()
  }

  const run = async (path: string, text: string, body: unknown = {}) => {
    setNotice(null)
    try {
      await backendPatch(path, body)
      await afterAction(text)
    } catch (cause) {
      setNotice(backendErrorMessage(cause, 'تعذّر تنفيذ الإجراء'))
    }
  }

  const actions = (message: ChatMessage): ChatAction[] => {
    const list: ChatAction[] = []
    if (message.state === 'DELETED') return list
    if (message.state === 'VISIBLE') {
      list.push(
        message.pinned
          ? {
              key: 'unpin',
              label: 'إلغاء التثبيت',
              icon: <PinOff size={15} aria-hidden />,
              onSelect: () => void run(`/ambassadors/admin/chat/messages/${message.id}/unpin`, 'أُلغي تثبيت الرسالة.'),
            }
          : {
              key: 'pin',
              label: 'تثبيت الرسالة',
              icon: <Pin size={15} aria-hidden />,
              onSelect: () => void run(`/ambassadors/admin/chat/messages/${message.id}/pin`, 'ثُبّتت الرسالة أعلى المجموعة.'),
            },
      )
      list.push({
        key: 'hide',
        label: 'إخفاء الرسالة',
        icon: <EyeOff size={15} aria-hidden />,
        danger: true,
        onSelect: () => setHiding(message),
      })
    } else {
      list.push({
        key: 'restore',
        label: 'إعادة إظهار الرسالة',
        icon: <Eye size={15} aria-hidden />,
        onSelect: () => void run(`/ambassadors/admin/chat/messages/${message.id}/restore`, 'أُعيد إظهار الرسالة.'),
      })
    }
    if (message.sender.kind === 'AMBASSADOR' && message.sender.userId) {
      list.push({
        key: 'mute',
        label: 'تقييد الكاتب مؤقتاً',
        icon: <VolumeX size={15} aria-hidden />,
        danger: true,
        onSelect: () => setMuting({ userId: message.sender.userId!, name: message.sender.name }),
      })
    }
    return list
  }

  const openReports = reports.data.length

  return (
    <div className="aac">
      <div className="aac__main">
        <form
          className="aac__search"
          role="search"
          onSubmit={(event) => {
            event.preventDefault()
            setApplied(search.trim())
          }}
        >
          <label className="aap-search">
            <Search size={16} aria-hidden />
            <input
              type="search"
              aria-label="ابحث في رسائل المجموعة"
              placeholder="ابحث عن رسالة أو اسم…"
              value={search}
              maxLength={100}
              onChange={(event) => setSearch(event.target.value)}
            />
          </label>
          <Button type="submit" variant="secondary" disabled={!search.trim()}>
            بحث
          </Button>
          {applied ? (
            <Button
              variant="ghost"
              onClick={() => {
                setApplied('')
                setSearch('')
              }}
            >
              <RotateCcw size={15} aria-hidden /> عودة للمحادثة
            </Button>
          ) : null}
        </form>

        {notice ? (
          <p className="aac__notice" role="status">
            {notice}
          </p>
        ) : null}

        {applied ? (
          <section className="amb-panel" aria-label="نتائج البحث">
            <div className="amb-panel__head">
              <h2>نتائج البحث عن «{applied}»</h2>
              <span className="amb-muted">{formatArNumber(found.data.messages.length)} نتيجة</span>
            </div>
            <DashboardResourceState state={found} emptyTitle="" onRetry={found.retry}>
              {(data) =>
                data.messages.length ? (
                  <ul className="aac__results">
                    {data.messages.map((message) => (
                      <li key={message.id}>
                        <div>
                          <strong>{message.sender.actualName ?? message.sender.name}</strong>
                          {message.official ? <Badge tone="brand">إعلان رسمي</Badge> : null}
                          {message.state !== 'VISIBLE' ? <Badge tone="gray">{message.state === 'HIDDEN' ? 'مخفية' : 'محذوفة'}</Badge> : null}
                          <time dateTime={message.createdAt}>{fullTimestamp(message.createdAt)}</time>
                        </div>
                        <p dir="auto">{message.body}</p>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="amb-muted">لا رسائل تطابق البحث.</p>
                )
              }
            </DashboardResourceState>
          </section>
        ) : (
          <ChatPanel
            chat={chat}
            heading="مجتمع سفراء إترا"
            subheading="تظهر لك الرسائل المخفية بصفتك مشرفًا"
            leading={<MessagesSquare size={20} aria-hidden />}
            emptyTitle="لا رسائل في المجموعة بعد"
            emptyHint="أرسل ترحيباً أو إعلاناً رسمياً باسم إترا ليبدأ المجتمع."
            placeholder="اكتب رسالة أو إعلاناً للسفراء…"
            allowOfficial
            messageActions={actions}
          />
        )}
      </div>

      <aside className="aac__side" aria-label="أدوات الإشراف">
        <h2 className="aac__side-heading"><ShieldAlert size={17} aria-hidden /> أدوات الإشراف</h2>
        <nav className="aac__side-tabs" aria-label="لوحات الإشراف">
          {(
            [
              ['reports', 'البلاغات', openReports],
              ['members', 'الأعضاء', 0],
              ['audit', 'سجل الإشراف', 0],
            ] as Array<[SidePanel, string, number]>
          ).map(([key, label, count]) => (
            <button
              key={key}
              type="button"
              aria-pressed={side === key}
              className={side === key ? 'is-active' : undefined}
              onClick={() => setSide(key)}
            >
              {label}
              {count ? <span className="aap-count">{badgeCount(count)}</span> : null}
            </button>
          ))}
        </nav>

        {side === 'reports' ? (
          <DashboardResourceState state={reports} emptyTitle="" onRetry={reports.retry}>
            {(rows) =>
              rows.length ? (
                <ul className="aac__list">
                  {rows.map((report) => (
                    <li key={report.id} className="aac__card">
                      <span className="aac__card-head">
                        <Flag size={14} aria-hidden /> بلاغ من {report.reporter.fullName}
                      </span>
                      <p className="aac__reason">{report.reason}</p>
                      <blockquote dir="auto">
                        <strong>{report.message.sender.name}</strong>
                        {report.message.body.slice(0, 200)}
                      </blockquote>
                      <small>{fullTimestamp(report.createdAt)}</small>
                      <div className="aac__card-actions">
                        <Button size="sm" variant="danger" onClick={() => setHiding(report.message)}>
                          <EyeOff size={14} aria-hidden /> إخفاء الرسالة
                        </Button>
                        <Button
                          size="sm"
                          variant="secondary"
                          onClick={() =>
                            void run(`/ambassadors/admin/chat/reports/${report.id}`, 'رُفض البلاغ وأُغلق.', {
                              status: 'DISMISSED',
                            })
                          }
                        >
                          لا مخالفة
                        </Button>
                      </div>
                    </li>
                  ))}
                </ul>
              ) : (
                <div className="aap-empty">
                  <CheckCheck size={22} aria-hidden />
                  <p>لا بلاغات مفتوحة.</p>
                </div>
              )
            }
          </DashboardResourceState>
        ) : null}

        {side === 'members' ? (
          <DashboardResourceState state={members} emptyTitle="" onRetry={members.retry}>
            {(rows) =>
              rows.length ? (
                <ul className="aac__list">
                  {rows.map((member) => (
                    <li key={member.userId} className="aac__member">
                      <Avatar name={member.fullName} src={member.avatarUrl ?? undefined} size="sm" />
                      <div>
                        <strong>{member.fullName}</strong>
                        <small dir="ltr">{member.code}</small>
                        {member.mutedUntil ? (
                          <Badge tone="warning">مقيَّد — باقي {remainingLabel(member.mutedUntil)}</Badge>
                        ) : null}
                      </div>
                      {member.mutedUntil ? (
                        <Button
                          size="sm"
                          variant="secondary"
                          onClick={async () => {
                            try {
                              await backendDelete(`/ambassadors/admin/chat/mutes/${member.userId}`)
                              await afterAction(`رُفع التقييد عن ${member.fullName}.`)
                            } catch (cause) {
                              setNotice(backendErrorMessage(cause, 'تعذّر رفع التقييد'))
                            }
                          }}
                        >
                          <Volume2 size={14} aria-hidden /> رفع التقييد
                        </Button>
                      ) : (
                        <Button
                          size="sm"
                          variant="ghost"
                          aria-label={`تقييد ${member.fullName}`}
                          onClick={() => setMuting({ userId: member.userId, name: member.fullName })}
                        >
                          <VolumeX size={14} aria-hidden /> تقييد
                        </Button>
                      )}
                    </li>
                  ))}
                </ul>
              ) : (
                <div className="aap-empty">
                  <Inbox size={22} aria-hidden />
                  <p>لا سفراء نشطون بعد.</p>
                </div>
              )
            }
          </DashboardResourceState>
        ) : null}

        {side === 'audit' ? (
          <DashboardResourceState state={audit} emptyTitle="" onRetry={audit.retry}>
            {(data) => (
              <>
                <AuditList rows={data.items} empty="لا إجراءات إشراف مسجّلة بعد." />
                {data.totalPages > 1 ? (
                  <nav className="aai__pager" aria-label="صفحات سجل الإشراف">
                    <Button size="sm" variant="secondary" disabled={data.page <= 1} onClick={() => setAuditPage(data.page - 1)}>السابق</Button>
                    <span>{formatArNumber(data.page)} من {formatArNumber(data.totalPages)}</span>
                    <Button size="sm" variant="secondary" disabled={data.page >= data.totalPages} onClick={() => setAuditPage(data.page + 1)}>التالي</Button>
                  </nav>
                ) : null}
              </>
            )}
          </DashboardResourceState>
        ) : null}
      </aside>

      <ReasonDialog
        open={Boolean(hiding)}
        title="إخفاء رسالة من المجموعة"
        hint="تختفي الرسالة عن كل السفراء ويظهر مكانها «أُخفيت من قِبل الإدارة». يبقى نصّها للمراجعة الداخلية ويمكن إعادتها."
        quote={hiding?.body}
        confirmLabel="إخفاء الرسالة"
        danger
        onClose={() => setHiding(null)}
        onConfirm={async (reason) => {
          await backendPatch(`/ambassadors/admin/chat/messages/${hiding!.id}/hide`, { reason })
          await afterAction('أُخفيت الرسالة وأُغلقت بلاغاتها.')
        }}
      />
      <ReasonDialog
        open={Boolean(muting)}
        title={`تقييد كتابة ${muting?.name ?? ''} مؤقتاً`}
        hint="يستطيع السفير قراءة المجموعة ومراسلة الإدارة، ولا يكتب في المجموعة حتى تنتهي المدة أو ترفع التقييد. يصله إشعار بالسبب."
        confirmLabel="تقييد الكتابة"
        danger
        onClose={() => setMuting(null)}
        onConfirm={async (reason) => {
          await backendPost('/ambassadors/admin/chat/mutes', { userId: muting!.userId, minutes, reason })
          await afterAction(`قُيّدت كتابة ${muting!.name}.`)
        }}
      >
        <label htmlFor="amb-mute-duration">مدة التقييد</label>
        <select id="amb-mute-duration" value={minutes} onChange={(event) => setMinutes(Number(event.target.value))}>
          {MUTE_OPTIONS.map((option) => (
            <option key={option.minutes} value={option.minutes}>
              {option.label}
            </option>
          ))}
        </select>
      </ReasonDialog>
    </div>
  )
}

export function AuditList({ rows, empty }: { rows: AuditRow[]; empty: string }) {
  if (!rows.length) {
    return (
      <div className="aap-empty">
        <ShieldAlert size={22} aria-hidden />
        <p>{empty}</p>
      </div>
    )
  }
  return (
    <ul className="aac__list aac__audit">
      {rows.map((row) => {
        const reason = typeof row.metadata?.reason === 'string' ? row.metadata.reason : null
        return (
          <li key={row.id}>
            <strong>{auditActionLabel(row.action)}</strong>
            <span>
              {row.actor ? `بواسطة ${row.actor.fullName}` : 'النظام'}
              {row.target ? ` — ${row.target.fullName}` : ''}
            </span>
            {reason ? <em>السبب: {reason}</em> : null}
            <time dateTime={row.createdAt}>{fullTimestamp(row.createdAt)}</time>
          </li>
        )
      })}
    </ul>
  )
}

export function AdminAmbassadorAudit() {
  const [scope, setScope] = useState<'membership' | 'discount'>('membership')
  const [page, setPage] = useState(1)
  const audit = useBackendResource<{ items: AuditRow[]; page: number; totalPages: number }>({
    path: `/ambassadors/admin/audit?scope=${scope}&page=${page}`,
    initial: { items: [], page: 1, totalPages: 1 },
    isEmpty: () => false,
    errorMessage: 'تعذّر تحميل سجل البرنامج',
  })
  return (
    <section className="amb-panel" aria-label="سجل البرنامج">
      <div className="aai__filters" role="group" aria-label="تصفية السجل">
        {(['membership', 'discount'] as const).map((item) => (
          <button key={item} type="button" aria-pressed={scope === item} className={scope === item ? 'is-active' : undefined} onClick={() => {
            setScope(item)
            setPage(1)
          }}>
            {item === 'membership' ? 'العضويات' : 'الخصومات'}
          </button>
        ))}
      </div>
      <DashboardResourceState state={audit} emptyTitle="" onRetry={audit.retry}>
        {(data) => (
          <>
            <AuditList rows={data.items} empty="لا توجد إجراءات مسجّلة في هذا القسم." />
            {data.totalPages > 1 ? (
              <nav className="aai__pager" aria-label="صفحات سجل البرنامج">
                <Button size="sm" variant="secondary" disabled={data.page <= 1} onClick={() => setPage(data.page - 1)}>السابق</Button>
                <span>{formatArNumber(data.page)} من {formatArNumber(data.totalPages)}</span>
                <Button size="sm" variant="secondary" disabled={data.page >= data.totalPages} onClick={() => setPage(data.page + 1)}>التالي</Button>
              </nav>
            ) : null}
          </>
        )}
      </DashboardResourceState>
    </section>
  )
}

// ───────────────────────────── صندوق محادثات السفراء ─────────────────────────────

type InboxRow = {
  threadId: string
  ambassador: ChatAmbassador | null
  lastMessage: { excerpt: string; createdAt: string; fromAmbassador: boolean; senderName: string } | null
  lastMessageAt: string | null
  unread: number
  needsReply: boolean
  resolvedAt: string | null
}

type InboxPage = {
  items: InboxRow[]
  total: number
  page: number
  totalPages: number
  counts: { unreadThreads: number; needsReply: number }
}

type InboxFilter = 'all' | 'needsReply' | 'unread' | 'resolved'

const FILTERS: Array<{ key: InboxFilter; label: string }> = [
  { key: 'all', label: 'الكل' },
  { key: 'needsReply', label: 'تحتاج رداً' },
  { key: 'unread', label: 'غير مقروءة' },
  { key: 'resolved', label: 'تمّت معالجتها' },
]

const MEMBERSHIP_BADGE: Record<ChatAmbassador['membership'], { text: string; tone: 'success' | 'warning' | 'gray' }> = {
  ACTIVE: { text: 'نشط', tone: 'success' },
  SUSPENDED: { text: 'موقوف', tone: 'warning' },
  NONE: { text: 'عضوية منتهية', tone: 'gray' },
}

export function AdminAmbassadorInbox({
  initialThreadId,
  revision,
  onCountsChanged,
}: {
  initialThreadId?: string | null
  revision: number
  onCountsChanged: () => void
}) {
  const [query, setQuery] = useState('')
  const [applied, setApplied] = useState('')
  const [filter, setFilter] = useState<InboxFilter>('all')
  const [page, setPage] = useState(1)
  const [selected, setSelected] = useState<string | null>(initialThreadId ?? null)

  // البحث بعد توقّف الكتابة: لا طلب مع كل حرف.
  useEffect(() => {
    const timer = window.setTimeout(() => {
      setApplied(query.trim())
      setPage(1)
    }, 350)
    return () => window.clearTimeout(timer)
  }, [query])

  const path = useMemo(() => {
    const params = new URLSearchParams({ filter, page: String(page) })
    if (applied) params.set('search', applied)
    return `/ambassadors/admin/chat/inbox?${params.toString()}`
  }, [applied, filter, page])

  const inbox = useBackendResource<InboxPage>({
    path,
    initial: { items: [], total: 0, page: 1, totalPages: 1, counts: { unreadThreads: 0, needsReply: 0 } },
    isEmpty: () => false,
    errorMessage: 'تعذّر تحميل صندوق المحادثات',
  })
  const refreshInbox = inbox.retry
  useEffect(() => {
    if (revision) refreshInbox()
  }, [refreshInbox, revision])
  // آخر قائمة وصلت تبقى معروضة أثناء إعادة الجلب: لا يومض الصندوق مع كل رسالة.
  const [rows, setRows] = useState<InboxPage | null>(null)
  useEffect(() => {
    if (inbox.status === 'success') setRows(inbox.data)
  }, [inbox.status, inbox.data])
  const shown = rows ?? inbox.data

  const refreshList = () => {
    inbox.retry()
    onCountsChanged()
  }

  return (
    <div className={`aai ${selected ? 'has-thread' : ''}`.trim()}>
      <section className="aai__list" aria-label="محادثات السفراء">
        <div className="aai__tools">
          <label className="aap-search">
            <Search size={16} aria-hidden />
            <input
              type="search"
              aria-label="ابحث عن سفير"
              placeholder="ابحث بالاسم أو البريد أو الرمز…"
              value={query}
              maxLength={100}
              onChange={(event) => setQuery(event.target.value)}
            />
          </label>
          <div className="aai__filters" role="group" aria-label="تصفية المحادثات">
            {FILTERS.map((item) => (
              <button
                key={item.key}
                type="button"
                aria-pressed={filter === item.key}
                className={filter === item.key ? 'is-active' : undefined}
                onClick={() => {
                  setFilter(item.key)
                  setPage(1)
                }}
              >
                {item.label}
                {item.key === 'needsReply' && shown.counts.needsReply ? (
                  <span className="aap-count">{badgeCount(shown.counts.needsReply)}</span>
                ) : null}
                {item.key === 'unread' && shown.counts.unreadThreads ? (
                  <span className="aap-count">{badgeCount(shown.counts.unreadThreads)}</span>
                ) : null}
              </button>
            ))}
          </div>
        </div>

        {inbox.status === 'error' ? (
          <div className="aap-empty" role="alert">
            <p>{inbox.error}</p>
            <Button variant="secondary" onClick={inbox.retry}>
              أعد المحاولة
            </Button>
          </div>
        ) : inbox.status === 'loading' && !rows ? (
          <p className="amb-muted aai__loading" role="status">
            جارٍ تحميل المحادثات…
          </p>
        ) : shown.items.length ? (
          <ul className="aai__rows">
            {shown.items.map((row) => (
              <li key={row.threadId}>
                <button
                  type="button"
                  className={`aai__row ${selected === row.threadId ? 'is-active' : ''} ${row.unread ? 'is-unread' : ''}`.trim()}
                  aria-current={selected === row.threadId ? 'true' : undefined}
                  onClick={() => setSelected(row.threadId)}
                >
                  <Avatar name={row.ambassador?.fullName ?? 'سفير'} src={row.ambassador?.avatarUrl ?? undefined} size="md" />
                  <span className="aai__row-text">
                    <span className="aai__row-top">
                      <strong>{row.ambassador?.fullName ?? 'حساب محذوف'}</strong>
                      {row.lastMessageAt ? (
                        <time dateTime={row.lastMessageAt}>{fullTimestamp(row.lastMessageAt)}</time>
                      ) : null}
                    </span>
                    <span className="aai__row-last">
                      {row.lastMessage
                        ? `${row.lastMessage.fromAmbassador ? '' : 'الإدارة: '}${row.lastMessage.excerpt}`
                        : 'لا رسائل بعد'}
                    </span>
                    <span className="aai__row-tags">
                      {row.needsReply ? <Badge tone="warning">تحتاج رداً</Badge> : null}
                      {row.resolvedAt ? <Badge tone="success">تمّت</Badge> : null}
                      {row.ambassador && row.ambassador.membership !== 'ACTIVE' ? (
                        <Badge tone={MEMBERSHIP_BADGE[row.ambassador.membership].tone}>
                          {MEMBERSHIP_BADGE[row.ambassador.membership].text}
                        </Badge>
                      ) : null}
                    </span>
                  </span>
                  {row.unread ? (
                    <span className="amb-unread" aria-label={`${row.unread} رسالة غير مقروءة`}>
                      {badgeCount(row.unread)}
                    </span>
                  ) : null}
                </button>
              </li>
            ))}
          </ul>
        ) : (
          <div className="aap-empty">
            <Inbox size={22} aria-hidden />
            <p>
              {applied || filter !== 'all'
                ? 'لا محادثات تطابق البحث أو التصفية.'
                : 'لا محادثات بعد. تظهر هنا رسائل السفراء إلى الإدارة.'}
            </p>
          </div>
        )}

        {shown.totalPages > 1 ? (
          <div className="aai__pager">
            <Button size="sm" variant="secondary" disabled={page <= 1} onClick={() => setPage((p) => p - 1)}>
              السابق
            </Button>
            <span>
              {formatArNumber(shown.page)} من {formatArNumber(shown.totalPages)}
            </span>
            <Button
              size="sm"
              variant="secondary"
              disabled={page >= shown.totalPages}
              onClick={() => setPage((p) => p + 1)}
            >
              التالي
            </Button>
          </div>
        ) : null}
      </section>

      <section className="aai__thread" aria-label="المحادثة المفتوحة">
        {selected ? (
          <InboxThread
            key={selected}
            threadId={selected}
            onBack={() => setSelected(null)}
            onChanged={refreshList}
          />
        ) : (
          <div className="aai__placeholder">
            <Headset size={30} aria-hidden />
            <strong>اختر محادثة للرد عليها</strong>
            <p>الصندوق موحّد لكل المسؤولين: يرى السفير الرد باسم «إدارة إترا»، ويُحفظ اسم من ردّ في سجل الإشراف.</p>
          </div>
        )}
      </section>
    </div>
  )
}

function InboxThread({
  threadId,
  onBack,
  onChanged,
}: {
  threadId: string
  onBack: () => void
  onChanged: () => void
}) {
  const chat = useAmbassadorChat({
    basePath: `/ambassadors/admin/chat/inbox/${threadId}`,
    scope: 'direct',
    threadId,
  })
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const ambassador = chat.meta.ambassador ?? null
  const resolved = Boolean(chat.meta.resolvedAt)
  const count = chat.messages.length + chat.pending.length

  // أي رسالة جديدة أو قراءة تغيّر ترتيب القائمة وعدّاداتها.
  useEffect(() => {
    if (chat.status === 'ready') onChanged()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [count, chat.lastReadSeq, chat.status])

  async function toggleResolved() {
    setBusy(true)
    setError(null)
    try {
      await backendPatch(`/ambassadors/admin/chat/inbox/${threadId}/resolve`, { resolved: !resolved })
      await chat.sync()
      await chat.refresh()
      onChanged()
    } catch (cause) {
      setError(backendErrorMessage(cause, 'تعذّر تحديث حالة المحادثة'))
    } finally {
      setBusy(false)
    }
  }

  return (
    <ChatPanel
      chat={chat}
      heading={ambassador?.fullName ?? 'محادثة سفير'}
      subheading={
        ambassador
          ? `${ambassador.email}${ambassador.code ? ` · ${ambassador.code}` : ''} · ${MEMBERSHIP_BADGE[ambassador.membership].text}`
          : undefined
      }
      leading={
        ambassador ? (
          <Avatar name={ambassador.fullName} src={ambassador.avatarUrl ?? undefined} size="md" />
        ) : (
          <Headset size={20} aria-hidden />
        )
      }
      headerActions={
        <>
          <Button size="sm" variant="ghost" className="aai__back" onClick={onBack} aria-label="العودة لقائمة المحادثات">
            <ArrowRight size={16} aria-hidden /> القائمة
          </Button>
          <Button size="sm" variant={resolved ? 'secondary' : 'primary'} disabled={busy} onClick={() => void toggleResolved()}>
            <CheckCheck size={15} aria-hidden /> {resolved ? 'إعادة فتح' : 'تمّت المعالجة'}
          </Button>
        </>
      }
      emptyTitle="لا رسائل في هذه المحادثة"
      emptyHint="اكتب رسالتك ليصل السفير إشعار بها."
      placeholder="اكتب ردّك — يظهر للسفير باسم «إدارة إترا»…"
      notice={
        error ? (
          <p className="amb-chat__error" role="alert">
            {error}
          </p>
        ) : resolved ? (
          <p className="amb-chat__locked" role="status">
            عُلّمت هذه المحادثة «تمّت معالجتها» — رسالة جديدة من السفير تعيد فتحها تلقائياً.
          </p>
        ) : null
      }
    />
  )
}
