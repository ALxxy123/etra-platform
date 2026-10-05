import { ArrowDown, ArrowUp, Trash2 } from 'lucide-react'
import { Button } from '../components/Button/Button'
import { InputField, TextAreaField } from '../components/InputField/InputField'
import type { BootcampFaq } from '../lib/bootcampForm'
import { formatArNumber } from '../lib/formatAr'
import { Counter } from './adminBootcampEditorParts'

const MAX_FAQS = 15

/** محرّر الأسئلة الشائعة: صفّ لكل سؤال، بترتيب يُعدَّل وحذف وإضافة. */
export function BootcampFaqField({
  faqs,
  onChange,
}: {
  faqs: BootcampFaq[]
  onChange: (faqs: BootcampFaq[]) => void
}) {
  const update = (index: number, patch: Partial<BootcampFaq>) =>
    onChange(faqs.map((faq, i) => (i === index ? { ...faq, ...patch } : faq)))
  const move = (index: number, step: -1 | 1) => {
    const next = [...faqs]
    const target = index + step
    if (target < 0 || target >= next.length) return
    ;[next[index], next[target]] = [next[target]!, next[index]!]
    onChange(next)
  }

  return (
    <fieldset className="bce-faqs">
      <legend>
        الأسئلة الشائعة <span className="etra-small">(اختياري — حتى {formatArNumber(MAX_FAQS)} سؤالاً)</span>
      </legend>
      <p className="etra-small" style={{ margin: 0 }}>
        أسئلة يطرحها المشتري قبل الشراء: الاسترداد، المتطلبات، التسجيلات، الشهادة…
        تظهر في صفحة المعسكر قائمةً تُفتح بالنقر.
      </p>
      <ol className="bce-faqs__list">
        {faqs.map((faq, index) => (
          <li key={index} className="bce-faqs__item">
            <div className="bce-faqs__head">
              <strong>السؤال {formatArNumber(index + 1)}</strong>
              <div className="bce-faqs__tools">
                <Button size="sm" variant="ghost" aria-label="نقل لأعلى" disabled={index === 0} onClick={() => move(index, -1)}>
                  <ArrowUp size={16} aria-hidden />
                </Button>
                <Button size="sm" variant="ghost" aria-label="نقل لأسفل" disabled={index === faqs.length - 1} onClick={() => move(index, 1)}>
                  <ArrowDown size={16} aria-hidden />
                </Button>
                <Button size="sm" variant="ghost" aria-label={`حذف السؤال ${formatArNumber(index + 1)}`} onClick={() => onChange(faqs.filter((_, i) => i !== index))}>
                  <Trash2 size={16} aria-hidden />
                </Button>
              </div>
            </div>
            <InputField
              id={`bc-faq-q-${index}`}
              label="السؤال"
              value={faq.question}
              maxLength={200}
              onChange={(e) => update(index, { question: e.target.value })}
              placeholder="هل أستطيع استرداد المبلغ؟"
              hint={<Counter value={faq.question} max={200} />}
            />
            <TextAreaField
              id={`bc-faq-a-${index}`}
              label="الجواب"
              rows={3}
              value={faq.answer}
              maxLength={1500}
              onChange={(e) => update(index, { answer: e.target.value })}
              hint={<Counter value={faq.answer} max={1500} />}
            />
          </li>
        ))}
      </ol>
      <Button
        size="sm"
        variant="secondary"
        disabled={faqs.length >= MAX_FAQS}
        onClick={() => onChange([...faqs, { question: '', answer: '' }])}
      >
        إضافة سؤال +
      </Button>
    </fieldset>
  )
}
