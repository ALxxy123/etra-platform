import { useState } from 'react'
import { Button } from '../components/Button/Button'
import { Container } from '../components/Container/Container'
import { PageHeader } from '../components/PageHeader/PageHeader'
import { InputField, SelectField } from '../components/InputField/InputField'
import { useLoadable, type PublicUser } from '../lib/collaborationApi'
import './admin-chat.css'

type Summary = {
  id: string; subject: string | null; deletedAt: string | null; lastMessageAt: string | null
  participants: Array<{ user: PublicUser }>; _count: { messages: number }
  messages: Array<{ body: string; deletedAt: string | null }>
}
type List = { items: Summary[]; total: number; page: number; totalPages: number }
type Detail = {
  conversation: Pick<Summary, 'id' | 'subject' | 'deletedAt' | 'participants'>
  items: Array<{ id: string; body: string; createdAt: string; deletedAt: string | null; sender: PublicUser }>
  total: number; page: number; totalPages: number
}
const EMPTY: List = { items: [], total: 0, page: 1, totalPages: 1 }
const roleName = (role?: string) => ({ MENTOR: 'مرشد', STUDENT: 'طالب', ADMIN: 'أدمن' } as Record<string, string>)[role ?? ''] ?? role ?? ''
const when = (date: string) => new Intl.DateTimeFormat('ar-SA', {
  dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Riyadh', calendar: 'gregory',
}).format(new Date(date))

export function AdminChat() {
  const [search, setSearch] = useState('')
  const [query, setQuery] = useState('')
  const [status, setStatus] = useState('all')
  const [page, setPage] = useState(1)
  const [selected, setSelected] = useState('')
  const list = useLoadable<List>(`/chat/admin/conversations?${new URLSearchParams({
    page: String(page), search: query, status,
  })}`, EMPTY)
  return (
    <Container>
      <PageHeader title="مراقبة المحادثات" subtitle="مراجعة جودة التواصل بين مستخدمي إترا — عرض للقراءة فقط." />
      <p className="admin-chat-note">اطلاع الإدارة لا يغيّر حالة قراءة الرسائل لدى أطراف المحادثة. الأوقات بتوقيت الرياض.</p>
      <form className="admin-chat-filters" onSubmit={(event) => {
        event.preventDefault(); setQuery(search.trim()); setPage(1)
      }}>
        <InputField label="البحث في المحادثات" value={search} maxLength={100}
          placeholder="اسم المستخدم، البريد، أو نص رسالة"
          onChange={(event) => setSearch(event.target.value)} />
        <SelectField label="حالة المحادثة" value={status} onChange={(event) => {
          setStatus(event.target.value); setPage(1)
        }}>
          <option value="all">جميع المحادثات</option>
          <option value="active">غير المحذوفة</option>
          <option value="deleted">المحذوفة</option>
        </SelectField>
        <Button type="submit" variant="primary">بحث</Button>
        <Button type="button" variant="secondary" onClick={list.reload}>تحديث القائمة</Button>
      </form>
      <div className="admin-chat-layout">
        <section className="admin-chat-panel" aria-label="قائمة المحادثات" aria-busy={list.loading}>
          <h2>المحادثات</h2>
          {list.loading ? <p role="status">جارٍ التحميل…</p> : list.error ? (
            <div role="alert"><p>{list.error}</p><Button onClick={list.reload}>إعادة المحاولة</Button></div>
          ) : <>
            <p>{list.data.total.toLocaleString('ar-SA')} محادثة مطابقة</p>
            {!list.data.items.length ? <p>لا توجد محادثات مطابقة لمعايير البحث.</p> : null}
            <div className="admin-chat-list">
              {list.data.items.map((row) => (
                <button type="button" key={row.id} aria-pressed={selected === row.id}
                  className={selected === row.id ? 'is-selected' : ''}
                  onClick={() => setSelected(row.id)}>
                  <strong>{row.participants.map((p) => p.user.fullName).join(' — ')}</strong>
                  <small>{row.participants.map((p) => roleName(p.user.role)).join(' / ')} · {row._count.messages.toLocaleString('ar-SA')} رسالة</small>
                  {row.deletedAt ? <span className="admin-chat-deleted">محادثة محذوفة</span> : null}
                  <span>{row.messages[0]?.deletedAt ? 'آخر رسالة محذوفة' : row.messages[0]?.body.slice(0, 100) || 'لا رسائل بعد'}</span>
                  {row.lastMessageAt ? <small>{when(row.lastMessageAt)}</small> : null}
                </button>
              ))}
            </div>
            <nav className="admin-chat-pages" aria-label="صفحات المحادثات">
              <Button size="sm" disabled={page <= 1} onClick={() => setPage((p) => p - 1)}>السابق</Button>
              <span>{page} / {list.data.totalPages}</span>
              <Button size="sm" disabled={page >= list.data.totalPages} onClick={() => setPage((p) => p + 1)}>التالي</Button>
            </nav>
          </>}
        </section>
        {selected ? <ConversationReview key={selected} id={selected} /> : (
          <section className="admin-chat-panel"><h2>سجل المحادثة</h2><p>اختر محادثة لعرض المشاركين والرسائل.</p></section>
        )}
      </div>
    </Container>
  )
}

function ConversationReview({ id }: { id: string }) {
  const [page, setPage] = useState(1)
  const detail = useLoadable<Detail | null>(`/chat/admin/conversations/${id}?page=${page}`, null)
  const data = detail.data
  return (
    <section className="admin-chat-panel" aria-label="سجل المحادثة" aria-busy={detail.loading}>
      <div className="admin-chat-pages"><h2>سجل المحادثة</h2><Button size="sm" onClick={detail.reload}>تحديث</Button></div>
      {detail.loading ? <p role="status">جارٍ تحميل الرسائل…</p> : detail.error ? (
        <div role="alert"><p>{detail.error}</p><Button onClick={detail.reload}>إعادة المحاولة</Button></div>
      ) : data ? <>
        <h3>{data.conversation.participants.map((p) => p.user.fullName).join(' — ')}</h3>
        {data.conversation.subject ? <p>{data.conversation.subject}</p> : null}
        {data.conversation.deletedAt ? <p className="admin-chat-deleted">هذه المحادثة محذوفة لدى المستخدمين.</p> : null}
        <p className="admin-chat-note">عرض إشرافي فقط · {data.total.toLocaleString('ar-SA')} رسالة</p>
        <div className="admin-chat-messages">
          {data.items.map((message) => (
            <article key={message.id} className={message.deletedAt ? 'is-deleted' : ''}>
              <header><strong>{message.sender.fullName}</strong><span>{roleName(message.sender.role)}</span></header>
              <time dateTime={message.createdAt}>{when(message.createdAt)}</time>
              {message.deletedAt ? <p className="admin-chat-deleted">رسالة محذوفة — تظهر للإدارة للمراجعة</p> : null}
              <p className="admin-chat-body">{message.body}</p>
            </article>
          ))}
          {!data.items.length ? <p>لا توجد رسائل في هذه الصفحة.</p> : null}
        </div>
        <nav className="admin-chat-pages" aria-label="صفحات الرسائل">
          <Button size="sm" disabled={page <= 1} onClick={() => setPage((p) => p - 1)}>رسائل أحدث</Button>
          <span>{page} / {data.totalPages}</span>
          <Button size="sm" disabled={page >= data.totalPages} onClick={() => setPage((p) => p + 1)}>رسائل أقدم</Button>
        </nav>
      </> : null}
    </section>
  )
}
