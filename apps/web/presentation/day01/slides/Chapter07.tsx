import { Check, FileText, GitBranch, MessageSquareQuote, Scissors } from 'lucide-react'
import { SlideFrame } from '../../../components/presentation/SlideFrame'
import { SlideIllustration } from '../../../components/presentation/SlideIllustration'
import { SlideTitle } from '../../../components/presentation/SlidePrimitives'

export function Slide26Checklist() {
  const questions = ['المشكلة واضحة', 'المستخدم محدد', 'القيمة قابلة للشرح', 'الـMVP صغير ومركز', 'الـPRD مكتمل', 'الـFlow متصل']

  return (
    <SlideFrame number={26} title="هل خطتك جاهزة للبناء؟" className="final-check-slide">
      <div className="etra-layout-focus readiness-focus">
        <SlideTitle eyebrow="فحص الجاهزية النهائي">هل خطتك جاهزة للبناء؟</SlideTitle>
        <div className="readiness-status reveal reveal--2"><span>كل الإجابات نعم؟</span><strong>إذا تحققت العلامات الست، فالخطة جاهزة لليوم الثاني.</strong></div>
        <SlideIllustration slide={26} className="readiness-focus__visual" />
        <ul className="readiness-checks">
          {questions.map((question, index) => (
            <li className={`reveal reveal--${(index % 4) + 1}`} key={question}><Check aria-hidden="true" />{question}</li>
          ))}
        </ul>
      </div>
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
    <SlideFrame number={27} title="قبل اليوم الثاني" className="homework-slide">
      <div className="etra-layout-split homework-layout">
        <div className="homework-layout__copy">
          <SlideTitle eyebrow="أربع خطوات تحفظ زخم اليوم">قبل اليوم الثاني</SlideTitle>
          <p className="homework-layout__lead reveal reveal--2">ثبّت قرارات اليوم حتى تبدأ البناء بلا غموض.</p>
          <ol className="homework-list">
            {tasks.map(({ number, text, icon: Icon }, index) => (
              <li className={`reveal reveal--${index + 2}`} key={number}>
                <span>{number}</span><Icon aria-hidden="true" /><strong>{text}</strong>
              </li>
            ))}
          </ol>
        </div>
        <SlideIllustration slide={27} className="homework-layout__visual" />
      </div>
    </SlideFrame>
  )
}

export function Slide28Closing() {
  return (
    <SlideFrame number={28} title="اليوم عرّفنا المنتج" className="closing-slide">
      <div className="etra-layout-closing closing-layout">
        <div className="closing-layout__copy">
          <span className="closing-kicker reveal">من وضوح المنتج إلى قوة التنفيذ</span>
          <h1 className="reveal reveal--2">اليوم عرّفنا المنتج.</h1>
          <p className="reveal reveal--3">غدًا نعلّم الذكاء الاصطناعي كيف يعمل معنا كفريق تقني.</p>
          <div className="closing-next reveal reveal--4">
            <span>اليوم الثاني</span>
            <strong>إدارة الذكاء الاصطناعي كفريق تقني</strong>
          </div>
        </div>
        <SlideIllustration slide={28} className="closing-layout__visual" />
      </div>
    </SlideFrame>
  )
}
