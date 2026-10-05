import { ChevronDown } from 'lucide-react'
import './BootcampFaq.css'
import { PlainProse } from '../PlainProse/PlainProse'

/**
 * الأسئلة الشائعة عن المعسكر — قسم الصفحة العامة والمعاينة معاً.
 *
 * `<details>` أصيل: يعمل بلوحة المفاتيح وقارئ الشاشة بلا حالة React، وأنماط
 * الوحدات (`bp-module`) هي نفسها أنماط المنهج فيتّسق المظهر. لا قسم بلا أسئلة.
 */
export function BootcampFaq({
  faqs,
  idPrefix = 'bootcamp',
}: {
  faqs: ReadonlyArray<{ question: string; answer: string }> | null | undefined
  idPrefix?: string
}) {
  const items = (faqs ?? []).filter((faq) => faq.question.trim() && faq.answer.trim())
  if (items.length === 0) return null
  const titleId = `${idPrefix}-faq-title`
  return (
    <section className="bp-section bp-faq" aria-labelledby={titleId}>
      <h2 id={titleId}>الأسئلة الشائعة</h2>
      <div className="bp-modules">
        {items.map((faq, index) => (
          <details key={`${index}-${faq.question}`} className="bp-module bp-faq__item">
            <summary>
              <span className="bp-module__title">{faq.question}</span>
              <ChevronDown className="bp-module__chevron" aria-hidden size={18} strokeWidth={2} />
            </summary>
            <PlainProse className="bp-faq__answer" source={faq.answer} />
          </details>
        ))}
      </div>
    </section>
  )
}
