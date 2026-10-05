import { useEffect, useState, type ReactNode } from 'react'
import { AlertCircle, CheckCircle2, Circle } from 'lucide-react'
import {
  BOOTCAMP_FORM_SECTIONS,
  incompleteSections,
  readinessSummary,
  type BootcampSectionId,
  type ReadinessItem,
} from '../lib/bootcampPreview'
import { formatArNumber } from '../lib/formatAr'
import { SaudiRiyalAmount } from '../components/SaudiRiyalAmount/SaudiRiyalAmount'

export const sectionDomId = (id: BootcampSectionId) => `bce-${id}`

/** قسم من النموذج: رقم وعنوان وتلميح ثم الحقول. */
export function EditorSection({
  id,
  children,
}: {
  id: BootcampSectionId
  children: ReactNode
}) {
  const index = BOOTCAMP_FORM_SECTIONS.findIndex((section) => section.id === id)
  const meta = BOOTCAMP_FORM_SECTIONS[index]!
  return (
    <section className="bce-section" id={sectionDomId(id)} aria-labelledby={`${sectionDomId(id)}-title`}>
      <header className="bce-section__head">
        <span className="bce-section__num" aria-hidden>
          {formatArNumber(index + 1)}
        </span>
        <div>
          <h4 id={`${sectionDomId(id)}-title`}>{meta.label}</h4>
          <p>{meta.hint}</p>
        </div>
      </header>
      <div className="bce-section__body">{children}</div>
    </section>
  )
}

/**
 * شريط تنقّل ملتصق: الأقسام بحالة كل منها، ونسبة الجاهزية، وما ينقص.
 * القسم النشط يُتتبَّع بالتمرير فيعرف الأدمن أين هو في نموذجٍ طويل.
 */
export function EditorNav({
  readiness,
  onPreview,
}: {
  readiness: ReadinessItem[]
  onPreview: () => void
}) {
  const [active, setActive] = useState<BootcampSectionId>('basics')
  const summary = readinessSummary(readiness)
  const sections = incompleteSections(readiness)

  useEffect(() => {
    if (typeof IntersectionObserver === 'undefined') return
    const observer = new IntersectionObserver(
      (entries) => {
        const visible = entries
          .filter((entry) => entry.isIntersecting)
          .sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top)[0]
        if (visible) setActive(visible.target.id.replace('bce-', '') as BootcampSectionId)
      },
      { rootMargin: '-15% 0px -70% 0px' },
    )
    for (const { id } of BOOTCAMP_FORM_SECTIONS) {
      const el = document.getElementById(sectionDomId(id))
      if (el) observer.observe(el)
    }
    return () => observer.disconnect()
  }, [])

  const missing = readiness.filter((item) => !item.done)

  return (
    <nav className="bce-nav" aria-label="أقسام نموذج المعسكر">
      <div className="bce-progress" role="group" aria-label="جاهزية المعسكر">
        <div className="bce-progress__row">
          <strong>جاهزية الصفحة</strong>
          <span>{formatArNumber(summary.percent)}٪</span>
        </div>
        <div
          className="bce-progress__bar"
          role="progressbar"
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={summary.percent}
        >
          <span style={{ inlineSize: `${summary.percent}%` }} />
        </div>
      </div>

      <ol className="bce-nav__list">
        {BOOTCAMP_FORM_SECTIONS.map(({ id, label }) => {
          const state = sections[id]
          return (
            <li key={id}>
              <a
                href={`#${sectionDomId(id)}`}
                aria-current={active === id ? 'true' : undefined}
                className={active === id ? 'is-active' : ''}
                onClick={(event) => {
                  event.preventDefault()
                  document
                    .getElementById(sectionDomId(id))
                    ?.scrollIntoView({ behavior: 'smooth', block: 'start' })
                  setActive(id)
                }}
              >
                {state.requiredMissing > 0 ? (
                  <AlertCircle size={16} aria-label="ينقصه حقل مطلوب" className="is-required" />
                ) : state.missing > 0 ? (
                  <Circle size={16} aria-label="ينقصه تحسين" className="is-optional" />
                ) : (
                  <CheckCircle2 size={16} aria-label="مكتمل" className="is-done" />
                )}
                {label}
              </a>
            </li>
          )
        })}
      </ol>

      {missing.length ? (
        <div className="bce-todo">
          <h5>ما ينقص</h5>
          <ul>
            {missing.map((item) => (
              <li key={item.id} className={item.level === 'required' ? 'is-required' : ''}>
                <a
                  href={`#${sectionDomId(item.section)}`}
                  onClick={(event) => {
                    event.preventDefault()
                    document
                      .getElementById(sectionDomId(item.section))
                      ?.scrollIntoView({ behavior: 'smooth', block: 'start' })
                  }}
                  title={item.tip}
                >
                  {item.label}
                  {item.level === 'required' ? <em> · مطلوب</em> : null}
                </a>
              </li>
            ))}
          </ul>
        </div>
      ) : (
        <p className="bce-todo bce-todo--ok">
          <CheckCircle2 size={16} aria-hidden /> كل شيء جاهز للنشر.
        </p>
      )}

      <button type="button" className="bce-nav__preview" onClick={onPreview}>
        معاينة كمنتج في الموقع
      </button>
    </nav>
  )
}

/** ملخّص حيّ للسعر: الخصم والموفَّر، أو سبب عدم عرضه. */
export function PriceSummary({ price, compareAt }: { price: string; compareAt: string }) {
  const current = Number(price)
  const before = compareAt.trim() ? Number(compareAt) : null
  if (!Number.isFinite(current)) return null
  if (current === 0) {
    return <p className="bce-note">سيظهر «مجاناً» ويُسجَّل الطالب مباشرة بلا دفع.</p>
  }
  if (before === null) return <p className="bce-note">بلا عرض خصم — يظهر السعر وحده.</p>
  if (!Number.isFinite(before) || before <= current) {
    return <p className="bce-note bce-note--warn">سعر الشطب يجب أن يفوق السعر الحالي.</p>
  }
  const off = Math.round(((before - current) / before) * 100)
  return (
    <p className="bce-note bce-note--ok">
      خصم {formatArNumber(off)}٪ — يظهر للزائر «وفّرت»{' '}
      <SaudiRiyalAmount amount={before - current} fractionDigits={0} />
    </p>
  )
}

/** عدّاد أحرف يُلصق في التلميح: يقترب من السقف فيُلوَّن. */
export function Counter({ value, max }: { value: string; max: number }) {
  const length = value.length
  return (
    <span className={`bce-counter${length > max * 0.9 ? ' is-near' : ''}`}>
      {formatArNumber(length)} / {formatArNumber(max)}
    </span>
  )
}
