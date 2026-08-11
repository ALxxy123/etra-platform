import { Check, FileText } from 'lucide-react'
import { SlideFrame } from '../../../components/presentation/SlideFrame'
import { SlideIllustration } from '../../../components/presentation/SlideIllustration'
import { SlideTitle } from '../../../components/presentation/SlidePrimitives'

export function Slide15AiAdvisor() {
  const roles = [
    {
      label: 'AI · ADVISOR',
      title: 'يفكّر معك',
      items: ['يحلّل المعطيات', 'يتحدى الافتراضات', 'ينظّم الخيارات', 'يقترح بدائل'],
    },
    {
      label: 'YOU · PRODUCT OWNER',
      title: 'أنت تقرر',
      items: ['تحدد النطاق', 'ترتّب الأولويات', 'تختار اتجاه المنتج', 'تتحمل القرار'],
    },
  ]

  return (
    <SlideFrame number={15} title="الذكاء الاصطناعي مستشار" className="ai-advisor-slide">
      <div className="etra-layout-split advisor-layout">
        <div className="advisor-layout__copy">
          <SlideTitle eyebrow="وضوح الأدوار">الذكاء الاصطناعي مستشار… مو صاحب القرار.</SlideTitle>
          <p className="advisor-layout__lead reveal reveal--2">
            أفضل نتيجة تظهر عندما تتكامل سرعة الآلة مع حكم الإنسان.
          </p>
          <div className="advisor-role-grid">
            {roles.map((role, index) => (
              <section className={`advisor-role reveal reveal--${index + 3}`} key={role.label}>
                <span>{role.label}</span>
                <h2>{role.title}</h2>
                <ul>
                  {role.items.map((item) => (
                    <li key={item}><Check aria-hidden="true" />{item}</li>
                  ))}
                </ul>
              </section>
            ))}
          </div>
        </div>
        <SlideIllustration slide={15} className="advisor-layout__visual" />
      </div>
    </SlideFrame>
  )
}

export function Slide16PromptStructure() {
  const blocks = [
    { label: 'ROLE', ar: 'حدّد الدور', detail: 'من يساعدك؟' },
    { label: 'CONTEXT', ar: 'امنحه السياق', detail: 'ماذا يعرف؟' },
    { label: 'GOAL', ar: 'وضّح الهدف', detail: 'ما النتيجة؟' },
    { label: 'CONSTRAINTS', ar: 'ثبّت الحدود', detail: 'ما المسموح؟' },
  ]

  return (
    <SlideFrame number={16} title="كيف نعطي AI مهمة واضحة؟" className="prompt-slide">
      <div className="prompt-composition">
        <SlideTitle eyebrow="أربع قطع تكفي">كيف نعطي AI مهمة واضحة؟</SlideTitle>
        <div className="etra-layout-process prompt-process" dir="ltr">
          <div className="prompt-process__steps">
            {blocks.map(({ label, ar, detail }, index) => (
              <section className={`prompt-step reveal reveal--${index + 1}`} key={label}>
                <span>{String(index + 1).padStart(2, '0')}</span>
                <div dir="rtl">
                  <code>{label}</code>
                  <h2>{ar}</h2>
                  <p>{detail}</p>
                </div>
              </section>
            ))}
          </div>
          <SlideIllustration slide={16} className="prompt-process__visual" />
        </div>
        <p className="prompt-process__summary reveal reveal--5">
          كلما وضّحت المهمة، صار الناتج أقرب لما تحتاجه.
        </p>
      </div>
    </SlideFrame>
  )
}

export function Slide17Prd() {
  const questions = ['ماذا نبني؟', 'لمن؟', 'لماذا؟', 'ما نطاق النسخة الأولى؟', 'كيف نعرف أنها تعمل؟']

  return (
    <SlideFrame number={17} title="PRD" className="prd-slide">
      <div className="etra-layout-split etra-layout-split--reverse prd-layout">
        <SlideIllustration slide={17} className="prd-layout__visual" />
        <div className="prd-layout__copy">
          <SlideTitle eyebrow="وثيقة واحدة تجمع القرار">PRD</SlideTitle>
          <p className="prd-layout__lead reveal reveal--2">
            المرجع الأساسي الذي يحوّل الفكرة إلى مواصفات يفهمها الفريق.
          </p>
          <ul className="prd-question-list reveal reveal--3">
            {questions.map((question) => <li key={question}>{question}</li>)}
          </ul>
          <pre className="prd-sample reveal reveal--4" dir="ltr"><code>{`scope: MVP\nowner: product\ndone_when: acceptance_criteria`}</code></pre>
        </div>
      </div>
    </SlideFrame>
  )
}

export function Slide18PrdStructure() {
  const sections = [
    { number: '01', title: 'السياق', copy: 'المشكلة، المستخدم، والقيمة' },
    { number: '02', title: 'النطاق', copy: 'الهدف، الخصائص، وما هو خارج النسخة' },
    { number: '03', title: 'التجربة', copy: 'الصفحات، التدفق، والأدوار' },
    { number: '04', title: 'التحقق', copy: 'البيانات ومعايير القبول' },
  ]

  return (
    <SlideFrame number={18} title="بنية وثيقة المنتج" className="prd-structure-slide">
      <div className="prd-structure-composition">
        <SlideTitle eyebrow="من الرؤية إلى شرط الإنجاز">بنية PRD متماسكة</SlideTitle>
        <div className="etra-layout-process prd-structure-process">
          <div className="prd-section-sequence">
            {sections.map((section, index) => (
              <section className={`prd-section reveal reveal--${index + 1}`} key={section.number}>
                <span>{section.number}</span>
                <div>
                  <h2>{section.title}</h2>
                  <p>{section.copy}</p>
                </div>
              </section>
            ))}
          </div>
          <SlideIllustration slide={18} className="prd-structure-process__visual" />
        </div>
        <p className="prd-structure-process__summary reveal reveal--5">
          <FileText aria-hidden="true" /> كل قسم يجيب عن سؤال، وكل إجابة تقلّل الغموض قبل البناء.
        </p>
      </div>
    </SlideFrame>
  )
}
