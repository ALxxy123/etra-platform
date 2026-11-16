import { useId, useState, type FormEvent } from 'react'
import { Lightbulb, Send } from 'lucide-react'
import { Button } from '../Button/Button'
import { backendErrorMessage, backendPost } from '../../lib/backendClient'
import { useBackendResource } from '../../lib/useBackendResource'
import './LessonTutor.css'

type Availability = { enabled: boolean; hasMaterial: boolean }
type Reply = { answer: string; evidence: string | null }
const OFF = { enabled: false, hasMaterial: false }

export function LessonTutor({ lessonId }: { lessonId: string }) {
  const id = useId()
  const path = `/lessons/${lessonId}/tutor`
  const availability = useBackendResource<Availability>({
    path, initial: OFF, isEmpty: (value) => !value.enabled, errorMessage: 'تعذّر التحقق من توفر المساعد.',
  })
  const [question, setQuestion] = useState('')
  const [answers, setAnswers] = useState<Array<Reply & { question: string }>>([])
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  if (!availability.data.enabled) return null

  async function ask(event: FormEvent) {
    event.preventDefault()
    const text = question.trim()
    if (text.length < 3 || busy) return
    setError('')
    setBusy(true)
    try {
      const result = await backendPost<Reply>(path, { question: text })
      setAnswers((items) => [{ ...result, question: text }, ...items].slice(0, 6))
      setQuestion('')
    } catch (failure) {
      setError(backendErrorMessage(failure, 'تعذّر الحصول على إجابة. حاول مجددًا.'))
    } finally {
      setBusy(false)
    }
  }

  return (
    <details className="lesson-tutor">
      <summary><Lightbulb size={20} aria-hidden /> مساعد الدرس الذكي</summary>
      <div className="lesson-tutor__body">
        {availability.data.hasMaterial ? (
          <>
            <p>اسأل عن فكرة في هذا الدرس. يعتمد المساعد على النص والوصف المتاحين؛ لا يشاهد الفيديو.</p>
            <form onSubmit={ask}>
              <label htmlFor={id}>سؤالك عن الدرس</label>
              <textarea id={id} dir="auto" rows={3} minLength={3} maxLength={800} required disabled={busy}
                placeholder="مثلًا: اشرح لي الفكرة الرئيسية بمثال بسيط."
                value={question} onChange={(event) => setQuestion(event.target.value)} />
              <small>يُرسل السؤال ونص الدرس إلى مزوّد الذكاء الاصطناعي. لا تكتب بيانات شخصية.</small>
              <Button type="submit" size="sm" disabled={busy || question.trim().length < 3}>
                <Send size={16} aria-hidden /> {busy ? 'جارٍ إعداد الإجابة…' : 'اسأل المساعد'}
              </Button>
            </form>
            {error ? <p role="alert">{error}</p> : null}
            {busy ? <p role="status">جارٍ البحث في محتوى الدرس…</p> : null}
            <div aria-live="polite">
              {answers.map((item, index) => (
                <article className="lesson-tutor__answer" key={`${index}:${item.question}`}>
                  <h3 dir="auto">{item.question}</h3>
                  <p dir="auto">{item.answer}</p>
                  {item.evidence ? (
                    <blockquote><strong>من نص الدرس</strong><p dir="auto">{item.evidence}</p></blockquote>
                  ) : null}
                </article>
              ))}
            </div>
          </>
        ) : <p>لا يوجد نص كافٍ في هذا الدرس لاستخدام المساعد. جرّبه في درس يحتوي على نص أو وصف مفصّل.</p>}
      </div>
    </details>
  )
}
