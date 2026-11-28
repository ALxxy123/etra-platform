import { Fragment, useEffect, useRef, useState } from 'react'
import { ArrowRight, Eye, MessagesSquare, RefreshCw, Search, Trash2, X } from 'lucide-react'
import { Avatar } from '../components/Avatar/Avatar'
import { Container } from '../components/Container/Container'
import { PageHeader } from '../components/PageHeader/PageHeader'
import { ChatMediaGallery } from '../components/ChatMedia/ChatMediaGallery'
import { ChatMediaViewer } from '../components/ChatMedia/ChatMediaViewer'
import { useLoadable, type ChatAttachment, type PublicUser } from '../lib/collaborationApi'
import './admin-chat.css'

type Summary = {
  id: string; subject: string | null; deletedAt: string | null; lastMessageAt: string | null
  participants: Array<{ user: PublicUser }>; _count: { messages: number }
  messages: Array<{ body: string; deletedAt: string | null; attachments?: Array<{ kind: 'IMAGE' | 'VIDEO' }> }>
}
type List = { items: Summary[]; total: number; page: number; totalPages: number }
type Detail = {
  conversation: Pick<Summary, 'id' | 'subject' | 'deletedAt' | 'participants'>
  items: Array<{ id: string; body: string; createdAt: string; deletedAt: string | null; sender: PublicUser; attachments?: ChatAttachment[] }>
  total: number; page: number; totalPages: number
}
const EMPTY: List = { items: [], total: 0, page: 1, totalPages: 1 }
const STATUSES = [
  { value: 'all', label: 'الكل' },
  { value: 'active', label: 'القائمة' },
  { value: 'deleted', label: 'المحذوفة' },
] as const
const roleName = (role?: string) => ({ MENTOR: 'مرشد', STUDENT: 'طالب', ADMIN: 'أدمن' } as Record<string, string>)[role ?? ''] ?? role ?? ''
const count = (value: number) => value.toLocaleString('ar-SA')

// كل الأوقات بتوقيت الرياض: المراجِع قد يكون خارجها، والرسائل تُقرأ بتوقيت المنصة.
const RIYADH = { timeZone: 'Asia/Riyadh', calendar: 'gregory' } as const
const timeFmt = new Intl.DateTimeFormat('ar-SA', { ...RIYADH, hour: 'numeric', minute: '2-digit' })
const shortDateFmt = new Intl.DateTimeFormat('ar-SA', { ...RIYADH, day: 'numeric', month: 'short' })
const fullDateFmt = new Intl.DateTimeFormat('ar-SA', { ...RIYADH, weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })
const dayKey = (date: string) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Riyadh' }).format(new Date(date))
/** وقت الصفّ في القائمة: الساعة لرسائل اليوم، والتاريخ لما قبله. */
const listStamp = (date: string) =>
  dayKey(date) === dayKey(new Date().toISOString()) ? timeFmt.format(new Date(date)) : shortDateFmt.format(new Date(date))

/**
 * الاسمان كلٌّ في `<bdi>`: اسم لاتيني بجوار عربي كان يقلب ترتيب السطر ويقصّ
 * بداية الاسم الأول («…qiti ↔ Abdulrahman»).
 */
function Names({ participants }: { participants: Array<{ user: PublicUser }> }) {
  return (
    <>
      {participants.map((p, index) => (
        <Fragment key={p.user.id}>
          {index ? <span className="admin-chat-sep"> ↔ </span> : null}
          <bdi>{p.user.fullName}</bdi>
        </Fragment>
      ))}
    </>
  )
}

/** `viewable` خارج صفوف القائمة فقط: الصفّ نفسه زرّ ولا يحوي زرّاً. */
function AvatarPair({ participants, viewable = false }: { participants: Array<{ user: PublicUser }>; viewable?: boolean }) {
  return (
    <span className="admin-chat-avatars">
      {participants.slice(0, 2).map((p) => (
        <Avatar key={p.user.id} name={p.user.fullName} src={p.user.avatarUrl ?? undefined}
          size={viewable ? 'md' : 'sm'} viewable={viewable} caption={roleName(p.user.role)} />
      ))}
    </span>
  )
}

export function AdminChat() {
  const [search, setSearch] = useState('')
  const [query, setQuery] = useState('')
  const [status, setStatus] = useState('all')
  const [page, setPage] = useState(1)
  const [selected, setSelected] = useState('')
  const list = useLoadable<List>(`/chat/admin/conversations?${new URLSearchParams({
    page: String(page), search: query, status,
  })}`, EMPTY)
  const firstLoad = list.loading && !list.data.items.length
  const shellRef = useRef<HTMLDivElement | null>(null)

  useEffect(() => {
    if (selected && window.matchMedia('(max-width: 900px)').matches) {
      shellRef.current?.scrollIntoView({ block: 'start' })
    }
  }, [selected])

  return (
    <Container>
      <PageHeader title="مراقبة المحادثات"
        subtitle="مراجعة جودة التواصل بين مستخدمي إترا. اطلاعك لا يغيّر حالة قراءة الرسائل لدى أطراف المحادثة، والأوقات بتوقيت الرياض."
        meta={<span className="admin-chat-readonly-tag"><Eye size={14} aria-hidden /> عرض إشرافي للقراءة فقط</span>} />

      <div ref={shellRef} className={`admin-chat-shell${selected ? ' has-selection' : ''}`}>
        <section className="admin-chat-sidebar" aria-label="قائمة المحادثات" aria-busy={list.loading}>
          <form className="admin-chat-search" role="search" onSubmit={(event) => {
            event.preventDefault(); setQuery(search.trim()); setPage(1)
          }}>
            <Search size={18} aria-hidden />
            <input type="search" value={search} maxLength={100} aria-label="البحث في المحادثات"
              placeholder="ابحث بالاسم أو البريد أو نص رسالة"
              onChange={(event) => setSearch(event.target.value)} />
            {search ? (
              <button type="button" className="admin-chat-icon-btn" aria-label="مسح البحث" onClick={() => {
                setSearch(''); setQuery(''); setPage(1)
              }}><X size={16} aria-hidden /></button>
            ) : null}
          </form>
          <div className="admin-chat-toolbar">
            <div className="admin-chat-segments" role="group" aria-label="حالة المحادثة">
              {STATUSES.map((option) => (
                <button key={option.value} type="button" aria-pressed={status === option.value}
                  onClick={() => { setStatus(option.value); setPage(1) }}>{option.label}</button>
              ))}
            </div>
            <button type="button" className="admin-chat-icon-btn" aria-label="تحديث القائمة"
              title="تحديث القائمة" onClick={list.reload} disabled={list.loading}>
              <RefreshCw size={16} aria-hidden className={list.loading ? 'is-spinning' : ''} />
            </button>
          </div>
          <p className="admin-chat-count" role="status">
            {firstLoad ? 'جارٍ التحميل…' : `${count(list.data.total)} محادثة${query ? ` تطابق «${query}»` : ''}`}
          </p>

          <div className="admin-chat-list">
            {firstLoad ? Array.from({ length: 6 }, (_, index) => (
              <div key={index} className="admin-chat-skeleton" aria-hidden><span /><span /><span /></div>
            )) : list.error ? (
              <div className="admin-chat-state" role="alert">
                <p>{list.error}</p>
                <button type="button" className="admin-chat-link" onClick={list.reload}>إعادة المحاولة</button>
              </div>
            ) : !list.data.items.length ? (
              <div className="admin-chat-state">
                <MessagesSquare size={28} aria-hidden />
                <p>لا توجد محادثات مطابقة لمعايير البحث.</p>
              </div>
            ) : list.data.items.map((row) => {
              const last = row.messages[0]
              return (
                <button type="button" key={row.id} aria-pressed={selected === row.id}
                  className={`admin-chat-row${selected === row.id ? ' is-selected' : ''}`}
                  onClick={() => setSelected(row.id)}>
                  <AvatarPair participants={row.participants} />
                  <span className="admin-chat-row__main">
                    <span className="admin-chat-row__top">
                      <strong><Names participants={row.participants} /></strong>
                      {row.lastMessageAt ? <time dateTime={row.lastMessageAt}>{listStamp(row.lastMessageAt)}</time> : null}
                    </span>
                    <span className={`admin-chat-row__preview${last?.deletedAt || !last ? ' is-muted' : ''}`}>
                      {last?.deletedAt ? 'آخر رسالة محذوفة' : last?.body || (last?.attachments?.length ? (last.attachments.some((a) => a.kind === 'VIDEO') ? 'مقطع فيديو' : 'صورة') : 'لا رسائل بعد')}
                    </span>
                    <span className="admin-chat-row__meta">
                      <span>{row.participants.map((p) => roleName(p.user.role)).join(' · ')}</span>
                      <span className="admin-chat-pill">{count(row._count.messages)} رسالة</span>
                      {row.deletedAt ? <span className="admin-chat-pill is-danger"><Trash2 size={12} aria-hidden /> محذوفة</span> : null}
                    </span>
                  </span>
                </button>
              )
            })}
          </div>

          {list.data.totalPages > 1 ? (
            <nav className="admin-chat-pager" aria-label="صفحات المحادثات">
              <button type="button" disabled={page <= 1} onClick={() => setPage((p) => p - 1)}>السابق</button>
              <span>صفحة {count(page)} من {count(list.data.totalPages)}</span>
              <button type="button" disabled={page >= list.data.totalPages} onClick={() => setPage((p) => p + 1)}>التالي</button>
            </nav>
          ) : null}
        </section>

        {selected ? <ConversationReview key={selected} id={selected} onBack={() => setSelected('')} /> : (
          <section className="admin-chat-thread admin-chat-thread--empty" aria-label="سجل المحادثة">
            <MessagesSquare size={44} aria-hidden />
            <h2>اختر محادثة لمراجعتها</h2>
            <p>يظهر هنا سجل الرسائل كاملاً بما فيه الرسائل المحذوفة لدى المستخدمين.</p>
          </section>
        )}
      </div>
    </Container>
  )
}

function ConversationReview({ id, onBack }: { id: string; onBack: () => void }) {
  const [page, setPage] = useState(1)
  const detail = useLoadable<Detail | null>(`/chat/admin/conversations/${id}?page=${page}`, null)
  const data = detail.data
  const scrollRef = useRef<HTMLDivElement | null>(null)
  const [viewer, setViewer] = useState<{ items: ChatAttachment[]; index: number; title: string; subtitle: string } | null>(null)
  const participants = data?.conversation.participants ?? []
  // الطرف الأول يمين المحادثة والثاني يسارها — ثابتٌ لكل رسالة فيُقرأ السجلّ كحوار.
  const firstId = participants[0]?.user.id

  useEffect(() => {
    const box = scrollRef.current
    if (box) box.scrollTop = box.scrollHeight
  }, [data])

  return (
    <section className="admin-chat-thread" aria-label="سجل المحادثة" aria-busy={detail.loading}>
      <header className="admin-chat-thread__head">
        <button type="button" className="admin-chat-icon-btn admin-chat-back" aria-label="العودة إلى القائمة" onClick={onBack}>
          <ArrowRight size={18} aria-hidden />
        </button>
        <AvatarPair participants={participants} viewable />
        <div className="admin-chat-thread__title">
          <h2>{data ? <Names participants={participants} /> : 'سجل المحادثة'}</h2>
          {data ? (
            <p>
              {participants.map((p) => `${p.user.fullName} (${roleName(p.user.role)})`).join(' · ')}
              {' · '}{count(data.total)} رسالة
            </p>
          ) : null}
        </div>
        <button type="button" className="admin-chat-icon-btn" aria-label="تحديث الرسائل" title="تحديث الرسائل"
          onClick={detail.reload} disabled={detail.loading}>
          <RefreshCw size={16} aria-hidden className={detail.loading ? 'is-spinning' : ''} />
        </button>
      </header>

      {data?.conversation.subject ? <p className="admin-chat-subject">الموضوع: {data.conversation.subject}</p> : null}
      {data?.conversation.deletedAt ? (
        <p className="admin-chat-banner"><Trash2 size={16} aria-hidden /> هذه المحادثة محذوفة لدى المستخدمين — تظهر هنا للمراجعة فقط.</p>
      ) : null}

      <div className="admin-chat-messages" ref={scrollRef}>
        {detail.loading && !data ? <p className="admin-chat-state" role="status">جارٍ تحميل الرسائل…</p> : detail.error ? (
          <div className="admin-chat-state" role="alert">
            <p>{detail.error}</p>
            <button type="button" className="admin-chat-link" onClick={detail.reload}>إعادة المحاولة</button>
          </div>
        ) : data ? <>
          {page < data.totalPages ? (
            <button type="button" className="admin-chat-more" onClick={() => setPage((p) => p + 1)}>عرض رسائل أقدم</button>
          ) : null}
          {data.items.map((message, index) => {
            const previous = data.items[index - 1]
            const newDay = !previous || dayKey(previous.createdAt) !== dayKey(message.createdAt)
            const sameSender = !newDay && previous?.sender.id === message.sender.id
            const side = message.sender.id === firstId ? 'is-start' : 'is-end'
            return (
              <Fragment key={message.id}>
                {newDay ? <div className="admin-chat-day"><span>{fullDateFmt.format(new Date(message.createdAt))}</span></div> : null}
                <article className={`admin-chat-bubble ${side}${message.deletedAt ? ' is-deleted' : ''}${sameSender ? ' is-grouped' : ''}`}>
                  {sameSender ? null : (
                    <header>
                      <Avatar name={message.sender.fullName} src={message.sender.avatarUrl ?? undefined} size="sm"
                        viewable caption={roleName(message.sender.role)} />
                      <strong><bdi>{message.sender.fullName}</bdi></strong><span>{roleName(message.sender.role)}</span>
                    </header>
                  )}
                  {message.deletedAt ? (
                    <p className="admin-chat-bubble__flag"><Trash2 size={12} aria-hidden /> حذفها المرسل — ظاهرة للإدارة فقط</p>
                  ) : null}
                  {message.attachments?.length ? (
                    <ChatMediaGallery
                      attachments={message.attachments}
                      onBroken={detail.reload}
                      onOpen={(index) => setViewer({
                        items: message.attachments ?? [],
                        index,
                        title: message.sender.fullName,
                        subtitle: `${fullDateFmt.format(new Date(message.createdAt))} · ${timeFmt.format(new Date(message.createdAt))}`,
                      })}
                    />
                  ) : null}
                  {message.body ? <p className="admin-chat-bubble__body">{message.body}</p> : null}
                  <time dateTime={message.createdAt}>{timeFmt.format(new Date(message.createdAt))}</time>
                </article>
              </Fragment>
            )
          })}
          {!data.items.length ? (
            <div className="admin-chat-state"><MessagesSquare size={28} aria-hidden /><p>لا توجد رسائل في هذه المحادثة.</p></div>
          ) : null}
          {page > 1 ? (
            <button type="button" className="admin-chat-more" onClick={() => setPage((p) => p - 1)}>عرض رسائل أحدث</button>
          ) : null}
        </> : null}
      </div>
      {data && data.totalPages > 1 ? (
        <footer className="admin-chat-thread__foot">صفحة {count(page)} من {count(data.totalPages)} · الأحدث في الصفحة الأولى</footer>
      ) : null}
      {viewer ? (
        <ChatMediaViewer items={viewer.items} startIndex={viewer.index} title={viewer.title}
          subtitle={viewer.subtitle} onClose={() => setViewer(null)} />
      ) : null}
    </section>
  )
}
