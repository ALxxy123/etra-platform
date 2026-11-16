import { useId, useState, type FormEvent } from 'react'
import { Bookmark, Clock, Plus } from 'lucide-react'
import { Button } from '../Button/Button'
import { backendDelete, backendErrorMessage, backendPut } from '../../lib/backendClient'
import { useBackendResource } from '../../lib/useBackendResource'
import './LessonVideoNotes.css'

type Note = { id: string; atSecond: number; body: string }
const EMPTY: Note[] = []

function timeLabel(seconds: number) {
  const part = (value: number) => String(value).padStart(2, '0')
  const hours = Math.floor(seconds / 3600)
  const minutes = Math.floor(seconds / 60) % 60
  return [hours ? String(hours) : null, part(minutes), part(seconds % 60)].filter(Boolean).join(':')
}

export function LessonVideoNotes({
  lessonId, readTime, seek,
}: {
  lessonId: string
  readTime: () => number | null
  seek: (at: number) => boolean
}) {
  const id = useId()
  const path = `/enrollments/lessons/${lessonId}/video-notes`
  const resource = useBackendResource({ path, initial: EMPTY, isEmpty: (rows) => rows.length === 0, errorMessage: 'تعذّر تحميل ملاحظات الفيديو.' })
  const [updated, setUpdated] = useState<Note[] | null>(null)
  const notes = updated ?? resource.data
  const [draft, setDraft] = useState<{ atSecond: number; body: string } | null>(null)
  const [busy, setBusy] = useState(false)
  const [notice, setNotice] = useState<{ text: string; error?: boolean } | null>(null)
  const [confirmDelete, setConfirmDelete] = useState<string | null>(null)
  const ready = resource.status === 'success' || resource.status === 'empty'

  function capture() {
    const at = readTime()
    if (at === null || !Number.isFinite(at) || at < 0 || at > 86_400) {
      setNotice({ text: 'شغّل الفيديو أولًا لتحديد الموضع الذي تريد حفظه.', error: true })
      return
    }
    const atSecond = Math.floor(at)
    setNotice(null)
    setDraft({ atSecond, body: notes.find((note) => note.atSecond === atSecond)?.body ?? '' })
  }

  async function save(event: FormEvent) {
    event.preventDefault()
    if (!draft || busy) return
    setBusy(true)
    setNotice(null)
    try {
      const note = await backendPut<Note>(path, { atSecond: draft.atSecond, body: draft.body })
      setUpdated([...notes.filter((row) => row.id !== note.id), note].sort((a, b) => a.atSecond - b.atSecond))
      setDraft(null)
      setNotice({ text: note.body ? 'حُفظت الملاحظة.' : 'حُفظت العلامة.' })
    } catch (error) {
      setNotice({ text: backendErrorMessage(error, 'تعذّر الحفظ. حاول مجددًا.'), error: true })
    } finally {
      setBusy(false)
    }
  }

  async function remove(note: Note) {
    if (busy) return
    setBusy(true)
    setNotice(null)
    try {
      await backendDelete(`${path}/${note.id}`)
      setUpdated(notes.filter((row) => row.id !== note.id))
      setConfirmDelete(null)
      setNotice({ text: 'حُذف الموضع المحفوظ.' })
    } catch (error) {
      setNotice({ text: backendErrorMessage(error, 'تعذّر الحذف. حاول مجددًا.'), error: true })
    } finally {
      setBusy(false)
    }
  }

  return (
    <section className="lesson-video-notes" aria-labelledby={`${id}-heading`}>
      <header className="lesson-video-notes__header">
        <div>
          <h2 id={`${id}-heading`}><Bookmark size={18} aria-hidden /> ملاحظاتي وعلاماتي</h2>
          <p>احفظ لحظة من الفيديو وارجع إليها بنقرة. ملاحظاتك خاصة بك.</p>
        </div>
        <Button size="sm" variant="secondary" onClick={capture} disabled={!ready || busy || draft !== null || confirmDelete !== null}>
          <Plus size={16} aria-hidden /> احفظ الموضع الحالي
        </Button>
      </header>
      {resource.status === 'loading' ? <p role="status">جارٍ تحميل المواضع المحفوظة…</p> : null}
      {resource.error ? <p role="alert">{resource.error} <Button variant="ghost" size="sm" onClick={resource.retry}>أعد المحاولة</Button></p> : null}
      {draft ? (
        <form className="lesson-video-notes__form" onSubmit={save}>
          <label htmlFor={`${id}-body`}>ملاحظة عند <bdi dir="ltr">{timeLabel(draft.atSecond)}</bdi> (اختياري)</label>
          <textarea
            id={`${id}-body`} maxLength={500} rows={3} dir="auto" disabled={busy}
            value={draft.body} placeholder="اكتب فكرة تتذكّرها أو اتركها فارغة لحفظ علامة."
            onChange={(event) => setDraft({ ...draft, body: event.target.value })}
          />
          <div className="lesson-video-notes__actions">
            <Button type="submit" size="sm" disabled={busy}>{busy ? 'جارٍ الحفظ…' : 'حفظ'}</Button>
            <Button size="sm" variant="ghost" disabled={busy} onClick={() => { setDraft(null); setNotice(null) }}>إلغاء</Button>
          </div>
        </form>
      ) : null}
      {ready && notes.length > 0 ? (
        <ul className="lesson-video-notes__list">
          {notes.map((note) => (
            <li key={note.id}>
              <Button variant="secondary" size="sm" aria-label={`انتقل إلى ${timeLabel(note.atSecond)}`} onClick={() => {
                setNotice(seek(note.atSecond) ? null : { text: 'انتظر حتى يصبح الفيديو جاهزًا ثم حاول مجددًا.', error: true })
              }}>
                <Clock size={14} aria-hidden /><bdi dir="ltr">{timeLabel(note.atSecond)}</bdi>
              </Button>
              <p dir="auto">{note.body || 'علامة فيديو'}</p>
              <div className="lesson-video-notes__actions">
                {confirmDelete === note.id ? (
                  <>
                    <Button variant="danger" size="sm" disabled={busy} onClick={() => void remove(note)}>أكّد الحذف</Button>
                    <Button variant="ghost" size="sm" disabled={busy} onClick={() => setConfirmDelete(null)}>تراجع</Button>
                  </>
                ) : (
                  <>
                    <Button variant="ghost" size="sm" disabled={busy || draft !== null || confirmDelete !== null} onClick={() => { setNotice(null); setDraft(note) }}>تعديل</Button>
                    <Button variant="ghost" size="sm" disabled={busy || draft !== null || confirmDelete !== null} onClick={() => setConfirmDelete(note.id)}>حذف</Button>
                  </>
                )}
              </div>
            </li>
          ))}
        </ul>
      ) : null}
      {notice ? <p role={notice.error ? 'alert' : 'status'}>{notice.text}</p> : null}
    </section>
  )
}
