import {
  ArrowDown,
  CircleUserRound,
  Clock3,
  Compass,
  MousePointerClick,
  Search,
  Target,
} from 'lucide-react'
import { SlideFrame } from '../../../components/presentation/SlideFrame'
import { IconDisc, SlideTitle } from '../../../components/presentation/SlidePrimitives'

export function Slide06Problem() {
  const questions = [
    { number: '01', text: 'ليش المستخدم يحتاج هذا المنتج؟', icon: CircleUserRound },
    { number: '02', text: 'وش يسوي حاليًا بدوننا؟', icon: Compass },
    { number: '03', text: 'وش الشيء البطيء أو المزعج أو المكلف؟', icon: Clock3 },
  ]

  return (
    <SlideFrame number={6} title="ما المشكلة التي نحلها؟" className="problem-slide">
      <SlideTitle eyebrow="التشخيص قبل الحل">ما المشكلة التي نحلها؟</SlideTitle>
      <div className="problem-questions">
        {questions.map(({ number, text, icon: Icon }, index) => (
          <section className={`problem-question reveal reveal--${index + 1}`} key={number}>
            <span className="problem-question__number">{number}</span>
            <IconDisc icon={Icon} />
            <p>{text}</p>
          </section>
        ))}
      </div>
      <div className="problem-statement reveal reveal--4">
        <span>Problem Statement</span>
        <p>
          أصحاب المشاريع يواجهون صعوبة في الوصول إلى المستشار المناسب، معرفة تخصصه
          ومواعيده، والتنسيق معه بطريقة منظمة.
        </p>
      </div>
    </SlideFrame>
  )
}
export function Slide07Exercise() {
  const fields = ['فكرتي', 'المشكلة', 'الحل']

  return (
    <SlideFrame number={7} title="دورك الآن" className="exercise-slide">
      <div className="exercise-heading">
        <SlideTitle eyebrow="تمرين سريع">دورك الآن</SlideTitle>
        <p>ثلاث دقائق لتحويل الفكرة إلى جملة يمكن اختبارها.</p>
      </div>
      <div className="exercise-sheet reveal reveal--2">
        <span className="exercise-sheet__clip" aria-hidden="true" />
        <div className="exercise-fields">
          {fields.map((field, index) => (
            <section key={field}>
              <span>{String(index + 1).padStart(2, '0')}</span>
              <h2>{field}</h2>
              <div aria-hidden="true" />
            </section>
          ))}
        </div>
        <blockquote>
          يعاني <strong>[المستخدم]</strong> من ______ بسبب ______، مما يؤدي إلى ______.
        </blockquote>
      </div>
    </SlideFrame>
  )
}

export function Slide08TargetUser() {
  const attributes = [
    { label: 'الهدف', text: 'قرار أفضل ونمو أسرع', icon: Target },
    { label: 'الألم', text: 'البحث مشتت ويستهلك وقتًا', icon: Search },
    { label: 'السلوك الحالي', text: 'يسأل، يقارن، وينسّق يدويًا', icon: MousePointerClick },
    { label: 'النتيجة المطلوبة', text: 'اختيار واضح وحجز مباشر', icon: ArrowDown },
  ]

  return (
    <SlideFrame number={8} title="من هو المستخدم؟" tone="dark" className="persona-slide">
      <SlideTitle eyebrow="لا تصمم للجميع" inverted>من هو المستخدم؟</SlideTitle>
      <p className="persona-quote reveal">
        إذا كان منتجك للجميع… <strong>فأنت غالبًا لم تحدد مستخدمك بعد.</strong>
      </p>
      <div className="persona-system">
        <div className="persona-core reveal reveal--2">
          <CircleUserRound aria-hidden="true" />
          <span>المستخدم الأساسي</span>
          <h2>صاحب مشروع صغير أو ناشئ</h2>
        </div>
        {attributes.map(({ label, text, icon: Icon }, index) => (
          <section className={`persona-attribute persona-attribute--${index + 1} reveal reveal--${index + 2}`} key={label}>
            <Icon aria-hidden="true" />
            <div><span>{label}</span><p>{text}</p></div>
          </section>
        ))}
      </div>
    </SlideFrame>
  )
}

export function Slide09Value() {
  const steps = [
    { label: 'نساعد', value: 'أصحاب المشاريع' },
    { label: 'على', value: 'الوصول والحجز بثقة' },
    { label: 'بدون', value: 'البحث والتنسيق اليدوي' },
  ]

  return (
    <SlideFrame number={9} title="ليش المستخدم يختارك؟" className="value-slide">
      <SlideTitle eyebrow="القيمة في جملة واحدة">ليش المستخدم يختارك؟</SlideTitle>
      <div className="value-formula">
        {steps.map((step, index) => (
          <section className={`value-step reveal reveal--${index + 1}`} key={step.label}>
            <span>{step.label}</span>
            <strong>{step.value}</strong>
            {index < steps.length - 1 ? <ArrowDown aria-hidden="true" /> : null}
          </section>
        ))}
      </div>
      <p className="value-sentence reveal reveal--4">
        نساعد أصحاب المشاريع على الوصول إلى المستشار المناسب وحجز جلسة معه،
        <strong> بدون البحث والتنسيق اليدوي.</strong>
      </p>
    </SlideFrame>
  )
}
