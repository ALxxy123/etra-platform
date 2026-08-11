import { Check, FileText, GitBranch, MessageSquareQuote, Scissors, Target } from 'lucide-react'
import { SlideFrame } from '../../../components/presentation/SlideFrame'
import { SlideTitle } from '../../../components/presentation/SlidePrimitives'

export function Slide26Checklist() {
  const questions = [
    'هل المشكلة واضحة؟',
    'هل المستخدم محدد؟',
    'هل القيمة واضحة؟',
    'هل الـMVP صغير ومركز؟',
    'هل الـPRD جاهز؟',
    'هل الـFlow واضح؟',
  ]

  return (
    <SlideFrame number={26} title="هل خطتك جاهزة للبناء؟" className="final-check-slide">
      <SlideTitle eyebrow="ست إشارات على الجاهزية">هل خطتك جاهزة للبناء؟</SlideTitle>
      <div className="final-check-grid">
        {questions.map((question, index) => (
          <section className={`reveal reveal--${(index % 4) + 1}`} key={question}>
            <Check aria-hidden="true" /><span>{String(index + 1).padStart(2, '0')}</span><p>{question}</p>
          </section>
        ))}
      </div>
      <div className="ready-banner reveal reveal--5"><span>كل الإجابات: نعم</span><strong>جاهز لليوم الثاني.</strong></div>
    </SlideFrame>
  )
}
export function Slide27Homework() {
  const tasks = [
    { number: '01', text: 'راجع PRD', icon: FileText },
    { number: '02', text: 'احذف أي Feature غير ضرورية', icon: Scissors },
    { number: '03', text: 'ثبّت Flow أساسي واحد', icon: GitBranch },
    { number: '04', text: 'حضّر Pitch لمدة 30 ثانية', icon: MessageSquareQuote },
  ]

  return (
    <SlideFrame number={27} title="قبل اليوم الثاني" tone="dark" className="homework-slide">
      <SlideTitle eyebrow="أربع خطوات تحفظ زخم اليوم" inverted>قبل اليوم الثاني</SlideTitle>
      <div className="homework-path" dir="ltr">
        {tasks.map(({ number, text, icon: Icon }, index) => (
          <section className={`homework-step reveal reveal--${index + 2}`} key={number}>
            <span>{number}</span><Icon aria-hidden="true" /><p dir="rtl">{text}</p>
          </section>
        ))}
      </div>
    </SlideFrame>
  )
}

export function Slide28Closing() {
  return (
    <SlideFrame number={28} title="اليوم عرّفنا المنتج" tone="dark" className="closing-slide">
      <div className="closing-copy">
        <span className="closing-kicker reveal">أغلِق الغموض. افتح طريق البناء.</span>
        <h1 className="reveal reveal--2">اليوم عرّفنا المنتج.</h1>
        <p className="reveal reveal--3">بكرة نعلّم الذكاء الاصطناعي كيف يشتغل معنا.</p>
      </div>
      <div className="closing-next reveal reveal--4">
        <span>اليوم الثاني</span>
        <strong>إدارة الذكاء الاصطناعي كفريق تقني</strong>
      </div>
      <div className="closing-symbol" aria-hidden="true"><Target /></div>
    </SlideFrame>
  )
}
