import {
  Bot,
  BrainCircuit,
  Check,
  FileText,
  Goal,
  Layers3,
  ShieldCheck,
  UserRoundCog,
} from 'lucide-react'
import { SlideFrame } from '../../../components/presentation/SlideFrame'
import { SlideTitle } from '../../../components/presentation/SlidePrimitives'

export function Slide15AiAdvisor() {
  const aiActions = ['يحلّل', 'يتحدى الافتراضات', 'ينظّم', 'يقترح']
  const ownerActions = ['يحدد النطاق', 'يرتّب الأولويات', 'يختار اتجاه المنتج']

  return (
    <SlideFrame number={15} title="الذكاء الاصطناعي مستشار" tone="dark" className="ai-advisor-slide">
      <SlideTitle eyebrow="وضوح الأدوار" inverted>الذكاء الاصطناعي مستشار… مو صاحب القرار.</SlideTitle>
      <div className="advisor-system">
        <section className="advisor-side advisor-side--ai reveal reveal--2">
          <Bot aria-hidden="true" />
          <span>AI · ADVISOR</span>
          <h2>يفكّر معك</h2>
          <ul>{aiActions.map((item) => <li key={item}><Check aria-hidden="true" />{item}</li>)}</ul>
        </section>
        <div className="advisor-link reveal reveal--3" aria-label="تعاون ثنائي الاتجاه">
          <i /><span>↔</span><i />
        </div>
        <section className="advisor-side advisor-side--owner reveal reveal--2">
          <UserRoundCog aria-hidden="true" />
          <span>YOU · PRODUCT OWNER</span>
          <h2>أنت تقرر</h2>
          <ul>{ownerActions.map((item) => <li key={item}><Check aria-hidden="true" />{item}</li>)}</ul>
        </section>
      </div>
    </SlideFrame>
  )
}

export function Slide16PromptStructure() {
  const blocks = [
    { label: 'ROLE', ar: 'من يكون؟', icon: UserRoundCog },
    { label: 'CONTEXT', ar: 'وش يعرف؟', icon: Layers3 },
    { label: 'GOAL', ar: 'وش المطلوب؟', icon: Goal },
    { label: 'CONSTRAINTS', ar: 'وش الحدود؟', icon: ShieldCheck },
  ]

  return (
    <SlideFrame number={16} title="كيف نعطي AI مهمة واضحة؟" className="prompt-slide">
      <SlideTitle eyebrow="أربع قطع تكفي">كيف نعطي AI مهمة واضحة؟</SlideTitle>
      <div className="prompt-rail" dir="ltr">
        {blocks.map(({ label, ar, icon: Icon }, index) => (
          <section className={`prompt-block prompt-block--${index + 1} reveal reveal--${index + 1}`} key={label}>
            <span>{String(index + 1).padStart(2, '0')}</span>
            <Icon aria-hidden="true" />
            <strong>{label}</strong>
            <p dir="rtl">{ar}</p>
          </section>
        ))}
      </div>
      <p className="prompt-footer reveal reveal--5">
        كلما وضّحت المهمة… صار الناتج أقرب لما تحتاجه.
      </p>
    </SlideFrame>
  )
}

export function Slide17Prd() {
  const questions = ['ماذا نبني؟', 'لمن؟', 'لماذا؟', 'وش داخل الـMVP؟', 'وش خارج النطاق؟', 'كيف نعرف أنه يعمل؟']

  return (
    <SlideFrame number={17} title="PRD" className="prd-slide">
      <SlideTitle eyebrow="وثيقة واحدة تجمع القرار">PRD</SlideTitle>
      <p className="prd-subtitle">المرجع الأساسي للمنتج.</p>
      <div className="prd-orbit">
        <div className="prd-document reveal reveal--2">
          <FileText aria-hidden="true" />
          <span>PRODUCT</span>
          <strong>PRD</strong>
          <small>Requirements Document</small>
        </div>
        {questions.map((question, index) => (
          <span className={`prd-question prd-question--${index + 1} reveal reveal--${(index % 4) + 1}`} key={question}>
            {question}
          </span>
        ))}
      </div>
    </SlideFrame>
  )
}

export function Slide18PrdStructure() {
  const rows = [
    ['Product Overview', 'Problem', 'Target User', 'Value Proposition'],
    ['MVP Objective', 'Core Features', 'Out of Scope', 'Roles'],
    ['Pages', 'User Flow', 'Data', 'Acceptance Criteria'],
  ]

  return (
    <SlideFrame number={18} title="بنية وثيقة المنتج" tone="dark" className="prd-structure-slide">
      <SlideTitle eyebrow="من الرؤية إلى شرط الإنجاز" inverted>بنية PRD متماسكة</SlideTitle>
      <div className="prd-structure">
        {rows.map((row, rowIndex) => (
          <section className={`prd-structure__row reveal reveal--${rowIndex + 2}`} key={row[0]}>
            <span>{String(rowIndex + 1).padStart(2, '0')}</span>
            <div>
              {row.map((item, itemIndex) => (
                <strong key={item}>{item}<i aria-hidden="true">{itemIndex < row.length - 1 ? '—' : ''}</i></strong>
              ))}
            </div>
          </section>
        ))}
      </div>
      <div className="prd-structure__meaning reveal reveal--5">
        <BrainCircuit aria-hidden="true" />
        <p>كل قسم يجيب عن سؤال… وكل إجابة تقلّل الغموض قبل البناء.</p>
      </div>
    </SlideFrame>
  )
}
