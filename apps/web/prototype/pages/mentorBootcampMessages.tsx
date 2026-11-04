import { useState } from 'react'
import { Mail, Send, Users } from 'lucide-react'
import { Badge } from '../components/Badge/Badge'
import { Button } from '../components/Button/Button'
import { Container } from '../components/Container/Container'
import { InputField, SelectField, TextAreaField } from '../components/InputField/InputField'
import { PageHeader } from '../components/PageHeader/PageHeader'
import { DashboardResourceState } from '../components/ResourceState/ResourceState'
import { backendErrorMessage, backendPost } from '../lib/backendClient'
import { formatArNumber } from '../lib/formatAr'
import { useBackendResource } from '../lib/useBackendResource'
import './mentor-bootcamp-messages.css'

/**
 * «مراسلة طلابي» — المرشد يكتب رسالة بريدية لمشتركي معسكره من داخل المنصة.
 *
 * تصل الطلاب النشطين وحدهم بقالب إترا الرسمي، باسم المرشد والمعسكر، ولا يُكشف
 * بريد المرشد: الرد من محادثات المنصة. «إرسال تجربة» يصل بريد المرشد وحده.
 */

type MessageBootcamp = {
  id: string
  title: string
  status: string
  startsAt: string | null
  enrolledCount: number
  reachableCount: number
}

type SentMessage = {
  id: string
  course: { id: string; title: string }
  subject: string
  body: string
  recipientCount: number
  sentCount: number
  failedCount: number
  skippedCount: number
  pendingCount: number
  createdAt: string
  state: 'SENDING' | 'SENT' | 'PARTIAL'
}

type Notice = { tone: 'ok' | 'error'; text: string } | null

const LIMITS = { subjectMin: 3, subjectMax: 150, bodyMin: 10, bodyMax: 5000 }
const NO_BOOTCAMPS: MessageBootcamp[] = []
const NO_MESSAGES: SentMessage[] = []

const WHEN = new Intl.DateTimeFormat('ar-SA', {
  day: 'numeric',
  month: 'long',
  hour: 'numeric',
  minute: '2-digit',
  timeZone: 'Asia/Riyadh',
  calendar: 'gregory',
  numberingSystem: 'arab',
})

/** «طالب واحد» · «طالبان» · «٥ طلاب» · «٢٢ طالباً» — العدد مع معدوده. */
function studentsLabel(count: number): string {
  if (count === 1) return 'طالب واحد'
  if (count === 2) return 'طالبَين'
  const unit = count >= 3 && count <= 10 ? 'طلاب' : 'طالباً'
  return `${formatArNumber(count)} ${unit}`
}

const STATE_LABEL: Record<SentMessage['state'], { text: string; tone: 'info' | 'success' | 'warning' }> = {
  SENDING: { text: 'جارٍ الإرسال', tone: 'info' },
  SENT: { text: 'أُرسلت', tone: 'success' },
  PARTIAL: { text: 'أُرسلت جزئياً', tone: 'warning' },
}

export function MentorBootcampMessages() {
  const bootcamps = useBackendResource<MessageBootcamp[]>({
    path: '/mentor/messages/bootcamps',
    initial: NO_BOOTCAMPS,
    isEmpty: (rows) => rows.length === 0,
    errorMessage: 'تعذّر تحميل معسكراتك.',
  })
  const [selectedId, setSelectedId] = useState('')

  return (
    <Container>
      <PageHeader
        title="مراسلة طلابي"
        meta="اكتب رسالة بريدية لمشتركي معسكرك — تصل إلى بريدهم بقالب إترا الرسمي باسمك واسم المعسكر."
      />
      <DashboardResourceState
        state={bootcamps}
        onRetry={bootcamps.retry}
        emptyTitle="لا توجد معسكرات مسندة إليك"
        emptyDescription="حين يُسند إليك معسكر تستطيع مراسلة مشتركيه من هنا."
      >
        {(rows) => {
          const current = rows.find((row) => row.id === selectedId) ?? rows[0]
          if (!current) return null
          return (
            <div className="mbm">
              <SelectField
                id="message-course"
                label="المعسكر"
                value={current.id}
                onChange={(event) => setSelectedId(event.target.value)}
              >
                {rows.map((row) => (
                  <option key={row.id} value={row.id}>
                    {row.title}
                  </option>
                ))}
              </SelectField>
              <CourseMessages key={current.id} bootcamp={current} />
            </div>
          )
        }}
      </DashboardResourceState>
    </Container>
  )
}

function CourseMessages({ bootcamp }: { bootcamp: MessageBootcamp }) {
  const history = useBackendResource<SentMessage[]>({
    path: `/mentor/messages?courseId=${encodeURIComponent(bootcamp.id)}`,
    initial: NO_MESSAGES,
    isEmpty: (rows) => rows.length === 0,
    errorMessage: 'تعذّر تحميل الرسائل المرسلة.',
  })
  const [subject, setSubject] = useState('')
  const [body, setBody] = useState('')
  const [busy, setBusy] = useState<'test' | 'send' | null>(null)
  const [confirming, setConfirming] = useState(false)
  const [notice, setNotice] = useState<Notice>(null)

  const subjectOk = subject.trim().length >= LIMITS.subjectMin && subject.trim().length <= LIMITS.subjectMax
  const bodyOk = body.trim().length >= LIMITS.bodyMin && body.trim().length <= LIMITS.bodyMax
  const ready = subjectOk && bodyOk && !busy
  const reachable = bootcamp.reachableCount
  const unreachable = Math.max(0, bootcamp.enrolledCount - reachable)
  const payload = () => ({ subject: subject.trim(), body: body.trim() })

  async function sendTest() {
    if (!ready) return
    setBusy('test')
    setNotice(null)
    try {
      const result = await backendPost<{ sentTo: string }>(`/mentor/messages/bootcamps/${bootcamp.id}/test`, payload())
      setNotice({ tone: 'ok', text: `أُرسلت نسخة تجربة إلى بريدك ${result.sentTo} — راجعها قبل الإرسال للطلاب.` })
    } catch (cause) {
      setNotice({ tone: 'error', text: backendErrorMessage(cause, 'تعذّر إرسال نسخة التجربة.') })
    } finally {
      setBusy(null)
    }
  }

  async function send() {
    if (!ready || reachable === 0) return
    setBusy('send')
    setNotice(null)
    try {
      const result = await backendPost<{ recipientCount: number }>(`/mentor/messages/bootcamps/${bootcamp.id}`, payload())
      setSubject('')
      setBody('')
      setConfirming(false)
      setNotice({
        tone: 'ok',
        text: `بدأ إرسال رسالتك إلى ${studentsLabel(result.recipientCount)} — تتابع حالتها في «الرسائل المرسلة».`,
      })
      history.retry()
    } catch (cause) {
      setConfirming(false)
      setNotice({ tone: 'error', text: backendErrorMessage(cause, 'تعذّر إرسال الرسالة.') })
    } finally {
      setBusy(null)
    }
  }

  return (
    <>
      {notice ? (
        <p role={notice.tone === 'error' ? 'alert' : 'status'} className={`mbm__notice mbm__notice--${notice.tone}`}>
          {notice.text}
        </p>
      ) : null}

      <div className="mbm__layout">
        <section className="mbm__panel" aria-labelledby="mbm-compose">
          <header className="mbm__panel-head">
            <h2 id="mbm-compose">
              <Mail size={20} aria-hidden="true" /> رسالة جديدة
            </h2>
            <p className="mbm__audience">
              <Users size={16} aria-hidden="true" />
              تصل إلى <strong>{studentsLabel(reachable)}</strong> من مشتركي المعسكر
              {unreachable > 0 ? <span> · {formatArNumber(unreachable)} بلا بريد مؤكَّد أو حساب غير نشط</span> : null}
            </p>
          </header>

          <InputField
            id="message-subject"
            label="عنوان الرسالة"
            placeholder="مثال: تذكير بموعد الجلسة القادمة"
            value={subject}
            maxLength={LIMITS.subjectMax}
            onChange={(event) => setSubject(event.target.value.replace(/[\r\n]/g, ' '))}
            hint={`${formatArNumber(subject.trim().length)} / ${formatArNumber(LIMITS.subjectMax)}`}
          />
          <TextAreaField
            id="message-body"
            label="نص الرسالة"
            rows={10}
            placeholder={'اكتب رسالتك لطلابك…\n\nسطر فارغ يبدأ فقرة جديدة، والأسطر التي تبدأ بـ«- » تصير قائمة، و**نص** يصير عريضاً.'}
            value={body}
            maxLength={LIMITS.bodyMax}
            onChange={(event) => setBody(event.target.value)}
            hint={`${formatArNumber(body.trim().length)} / ${formatArNumber(LIMITS.bodyMax)} — تبدأ الرسالة بتحية باسم الطالب وتُختم باسمك تلقائياً.`}
          />

          {confirming ? (
            <div className="mbm__confirm" role="alertdialog" aria-labelledby="mbm-confirm-text">
              <p id="mbm-confirm-text">
                ستُرسل الرسالة إلى بريد <strong>{studentsLabel(reachable)}</strong> في «{bootcamp.title}». لا يمكن التراجع بعد الإرسال.
              </p>
              <div className="mbm__actions">
                <Button variant="primary" onClick={send} disabled={!ready}>
                  <Send size={16} aria-hidden="true" /> {busy === 'send' ? 'جارٍ الإرسال…' : 'تأكيد الإرسال'}
                </Button>
                <Button variant="ghost" onClick={() => setConfirming(false)} disabled={busy === 'send'}>
                  تراجع
                </Button>
              </div>
            </div>
          ) : (
            <div className="mbm__actions">
              <Button variant="primary" onClick={() => setConfirming(true)} disabled={!ready || reachable === 0}>
                <Send size={16} aria-hidden="true" /> إرسال للطلاب
              </Button>
              <Button variant="secondary" onClick={sendTest} disabled={!ready}>
                {busy === 'test' ? 'جارٍ الإرسال…' : 'إرسال تجربة إلى بريدي'}
              </Button>
            </div>
          )}
        </section>

        <section className="mbm__panel mbm__preview" aria-labelledby="mbm-preview">
          <header className="mbm__panel-head">
            <h2 id="mbm-preview">معاينة</h2>
          </header>
          <EmailPreview bootcampTitle={bootcamp.title} subject={subject} body={body} />
        </section>
      </div>

      <section className="mbm__panel" aria-labelledby="mbm-history">
        <header className="mbm__panel-head">
          <h2 id="mbm-history">الرسائل المرسلة</h2>
        </header>
        <DashboardResourceState
          state={history}
          onRetry={history.retry}
          emptyTitle="لم ترسل رسائل لهذا المعسكر بعد"
          emptyDescription="رسائلك لمشتركي المعسكر تظهر هنا مع حالة وصولها."
        >
          {(rows) => (
            <ol className="mbm__history">
              {rows.map((row) => (
                <li key={row.id}>
                  <div className="mbm__history-head">
                    <strong>{row.subject}</strong>
                    <Badge tone={STATE_LABEL[row.state].tone}>{STATE_LABEL[row.state].text}</Badge>
                  </div>
                  <p className="mbm__history-meta">
                    {WHEN.format(new Date(row.createdAt))} · وصلت {formatArNumber(row.sentCount)} من{' '}
                    {formatArNumber(row.recipientCount)}
                    {row.pendingCount > 0 ? ` · ${formatArNumber(row.pendingCount)} قيد الإرسال` : ''}
                    {row.failedCount > 0 ? ` · ${formatArNumber(row.failedCount)} تعذّرت` : ''}
                    {row.skippedCount > 0 ? ` · ${formatArNumber(row.skippedCount)} لم تعد مؤهلة` : ''}
                  </p>
                  <details>
                    <summary>نص الرسالة</summary>
                    <p className="mbm__history-body">{row.body}</p>
                  </details>
                </li>
              ))}
            </ol>
          )}
        </DashboardResourceState>
        {history.data.some((row) => row.state === 'SENDING') ? (
          <Button variant="ghost" size="sm" onClick={history.retry}>
            تحديث الحالة
          </Button>
        ) : null}
      </section>
    </>
  )
}

/** معاينة تقريبية للبريد — النسخة الدقيقة تصل بـ«إرسال تجربة». */
function EmailPreview({ bootcampTitle, subject, body }: { bootcampTitle: string; subject: string; body: string }) {
  const blocks = body.trim() ? body.trim().split(/\n\s*\n/) : []
  return (
    <div className="mbm__email" dir="rtl">
      <div className="mbm__email-bar" aria-hidden="true" />
      <p className="mbm__email-subject">{subject.trim() || 'عنوان الرسالة'}</p>
      <p className="mbm__email-from">من مرشد معسكر «{bootcampTitle}»</p>
      <p>مرحباً [اسم الطالب]،</p>
      {blocks.length ? (
        blocks.map((block, index) => {
          const lines = block.split('\n').map((line) => line.trim()).filter(Boolean)
          if (lines.length && lines.every((line) => /^[-•]\s+/.test(line))) {
            return (
              <ul key={index}>
                {lines.map((line, i) => (
                  <li key={i}>{renderBold(line.replace(/^[-•]\s+/, ''))}</li>
                ))}
              </ul>
            )
          }
          return (
            <p key={index}>
              {lines.map((line, i) => (
                <span key={i}>
                  {i > 0 ? <br /> : null}
                  {renderBold(line)}
                </span>
              ))}
            </p>
          )
        })
      ) : (
        <p className="mbm__email-placeholder">نص رسالتك يظهر هنا…</p>
      )}
      <p className="mbm__email-sign">مع التحية،<br /><strong>اسمك</strong></p>
      <span className="mbm__email-button">فتح المعسكر</span>
    </div>
  )
}

function renderBold(text: string) {
  return text.split(/(\*\*.+?\*\*)/g).map((part, index) =>
    /^\*\*.+\*\*$/.test(part) ? <strong key={index}>{part.slice(2, -2)}</strong> : <span key={index}>{part}</span>,
  )
}
