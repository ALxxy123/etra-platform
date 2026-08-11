import {
  Bell,
  Check,
  CreditCard,
  MessageSquare,
  Scissors,
  Sparkles,
  Star,
  TicketPercent,
  X,
} from 'lucide-react'
import { SlideFrame } from '../../../components/presentation/SlideFrame'
import { SlideTitle } from '../../../components/presentation/SlidePrimitives'

export function Slide10Mvp() {
  return (
    <SlideFrame number={10} title="MVP" tone="dark" className="mvp-hero">
      <div className="mvp-hero__big reveal">
        <span>BIG PRODUCT</span>
        <div className="mvp-hero__cut"><Scissors aria-hidden="true" /></div>
      </div>
      <div className="mvp-hero__focus reveal reveal--2">
        <span>FOCUSED</span>
        <h1>MVP</h1>
      </div>
      <p className="mvp-hero__definition reveal reveal--3">
        أصغر نسخة تحقق <strong>القيمة الأساسية</strong> ويمكن تجربتها مع مستخدم حقيقي.
      </p>
    </SlideFrame>
  )
}

export function Slide11MvpMeaning() {
  const isNot = ['منتجًا سيئًا', 'عشرات الخصائص', 'نسخة غير قابلة للاستخدام']
  const isMvp = ['نطاق أصغر', 'قيمة أساسية تعمل', 'قابل للتجربة', 'قابل للتطوير']

  return (
    <SlideFrame number={11} title="ما هو الـMVP؟" className="mvp-meaning">
      <SlideTitle eyebrow="اختصار واعٍ، لا اختصار جودة">الـMVP بوضوح</SlideTitle>
      <div className="mvp-sides">
        <section className="mvp-side mvp-side--not reveal reveal--2">
          <header><X aria-hidden="true" /><h2>الـMVP ليس</h2></header>
          <ul>{isNot.map((item) => <li key={item}>{item}</li>)}</ul>
        </section>
        <section className="mvp-side mvp-side--is reveal reveal--3">
          <header><Check aria-hidden="true" /><h2>الـMVP هو</h2></header>
          <ul>{isMvp.map((item) => <li key={item}>{item}</li>)}</ul>
        </section>
      </div>
      <p className="mvp-meaning__bottom reveal reveal--4">نصغّر النطاق… ونحافظ على القيمة.</p>
    </SlideFrame>
  )
}

const removedFeatures = [
  { label: 'دفع', icon: CreditCard },
  { label: 'مكالمات', icon: MessageSquare },
  { label: 'تقييمات', icon: Star },
  { label: 'Chat', icon: MessageSquare },
  { label: 'AI Matching', icon: Sparkles },
  { label: 'اشتراكات', icon: CreditCard },
  { label: 'إشعارات', icon: Bell },
  { label: 'كوبونات', icon: TicketPercent },
]

export function Slide12Scope() {
  const coreFlow = ['استعراض المستشارين', 'اختيار مستشار', 'اختيار موعد', 'حجز']

  return (
    <SlideFrame number={12} title="نختصر النطاق، لا القيمة" tone="dark" className="scope-slide">
      <SlideTitle eyebrow="كل شيء لاحقًا… ليس الآن" inverted>نختصر النطاق، لا القيمة</SlideTitle>
      <div className="scope-noise" aria-label="خصائص مؤجلة">
        {removedFeatures.map(({ label, icon: Icon }, index) => (
          <span className={`scope-chip scope-chip--${index + 1} reveal`} key={label}>
            <Icon aria-hidden="true" />{label}<i aria-hidden="true" />
          </span>
        ))}
      </div>
      <div className="scope-core reveal reveal--3">
        <span className="scope-core__label">التدفق الذي يثبت القيمة</span>
        <div>
          {coreFlow.map((item, index) => (
            <span key={item}>{item}{index < coreFlow.length - 1 ? <b aria-hidden="true">←</b> : null}</span>
          ))}
        </div>
      </div>
    </SlideFrame>
  )
}

export function Slide13Priorities() {
  const groups = [
    {
      label: 'MUST HAVE',
      title: 'ضروري الآن',
      items: ['تسجيل المستخدم', 'قائمة المستشارين', 'تفاصيل المستشار', 'المواعيد', 'الحجز', 'حجوزاتي'],
    },
    { label: 'SHOULD HAVE', title: 'مهم إن اتسع الوقت', items: ['فلترة', 'إلغاء الحجز', 'إشعار التأكيد'] },
    { label: 'LATER', title: 'مرحلة لاحقة', items: ['الدفع', 'التقييم', 'المحادثات', 'AI Matching', 'تطبيق جوال'] },
  ]

  return (
    <SlideFrame number={13} title="ما الذي يدخل النسخة الأولى؟" className="priority-slide">
      <SlideTitle eyebrow="الأولوية قرار">ما الذي يدخل النسخة الأولى؟</SlideTitle>
      <div className="priority-lanes">
        {groups.map((group, index) => (
          <section className={`priority-lane priority-lane--${index + 1} reveal reveal--${index + 2}`} key={group.label}>
            <span>{group.label}</span>
            <h2>{group.title}</h2>
            <ul>{group.items.map((item) => <li key={item}>{item}</li>)}</ul>
          </section>
        ))}
      </div>
    </SlideFrame>
  )
}

export function Slide14EtraMvpRule() {
  const questions = [
    'هل المنتج يحقق القيمة بدون هذه الخاصية؟',
    'هل نحتاجها فعلًا لاختبار الفكرة؟',
    'هل ستضيف تعقيدًا أكبر من قيمتها الآن؟',
  ]

  return (
    <SlideFrame number={14} title="قاعدة ETRA للـMVP" tone="dark" className="etra-rule-slide">
      <SlideTitle eyebrow="ثلاثة أسئلة قبل إضافة أي Feature" inverted>قاعدة ETRA للـMVP</SlideTitle>
      <div className="etra-rule-mark" aria-hidden="true">ETRA</div>
      <div className="etra-rule-questions">
        {questions.map((question, index) => (
          <section className={`etra-rule-question etra-rule-question--${index + 1} reveal reveal--${index + 2}`} key={question}>
            <span>{String(index + 1).padStart(2, '0')}</span>
            <p>{question}</p>
          </section>
        ))}
      </div>
      <p className="etra-rule-footer reveal reveal--4">إذا لم تختبر القيمة… فهي ليست أولوية الآن.</p>
    </SlideFrame>
  )
}
