import Image from 'next/image'
import {
  BriefcaseBusiness,
  CalendarDays,
  CircleUserRound,
  Code2,
  Compass,
  Search,
  Target,
  WalletCards,
} from 'lucide-react'
import { SlideFrame } from '../../../components/presentation/SlideFrame'
import {
  IconDisc,
  SlideTitle,
  StorysetCredit,
} from '../../../components/presentation/SlidePrimitives'

export function Slide01Cover() {
  return (
    <SlideFrame number={1} title="اليوم الأول" tone="dark" className="etra-cover">
      <div className="cover-orbit cover-orbit--one" aria-hidden="true" />
      <div className="cover-orbit cover-orbit--two" aria-hidden="true" />
      <div className="cover-copy">
        <p className="etra-eyebrow reveal">معسكر بناء المنتجات الرقمية بالذكاء الاصطناعي</p>
        <h1 className="reveal reveal--2">اليوم الأول</h1>
        <p className="cover-subtitle reveal reveal--3">من الفكرة إلى خطة منتج واضحة</p>
      </div>
      <div className="cover-journey reveal reveal--4" dir="ltr" aria-label="Idea to Plan">
        {['IDEA', 'PROBLEM', 'USER', 'MVP', 'PRD', 'PLAN'].map((item, index) => (
          <span key={item} className={index === 0 || index === 5 ? 'is-strong' : ''}>
            {item}
          </span>
        ))}
      </div>
      <div className="cover-index" aria-hidden="true">01</div>
    </SlideFrame>
  )
}
export function Slide02Goal() {
  const outcomes = [
    { number: '01', title: 'وضوح الفكرة', copy: 'نعرف المشكلة التي تستحق الحل.' },
    { number: '02', title: 'تحديد MVP', copy: 'نختار أصغر نطاق يثبت القيمة.' },
    { number: '03', title: 'خطة تنفيذ', copy: 'نحوّل القرار إلى وثيقة وتدفق ومهام.' },
  ]

  return (
    <SlideFrame number={2} title="هدف اليوم">
      <SlideTitle eyebrow="النتيجة التي نريدها">هدف اليوم</SlideTitle>
      <p className="goal-statement reveal">
        بنهاية اليوم، تتحول فكرتك إلى <strong>خطة منتج واضحة وقابلة للبناء.</strong>
      </p>
      <div className="goal-pillars">
        {outcomes.map((outcome, index) => (
          <section className={`goal-pillar reveal reveal--${index + 2}`} key={outcome.number}>
            <span>{outcome.number}</span>
            <h2>{outcome.title}</h2>
            <p>{outcome.copy}</p>
          </section>
        ))}
      </div>
    </SlideFrame>
  )
}

export function Slide03Question() {
  return (
    <SlideFrame number={3} title="وش بنبني أصلًا؟" className="question-slide">
      <div className="question-copy">
        <span className="question-mark" aria-hidden="true">؟</span>
        <SlideTitle eyebrow="السؤال قبل الأداة">وش بنبني أصلًا؟</SlideTitle>
        <p className="question-lead reveal reveal--2">
          قبل أي Prompt، لازم نعرف المنتج الذي نريد بناءه.
        </p>
        <p className="question-note reveal reveal--3">
          الذكاء الاصطناعي لا يعرف منتجك… إلا إذا عرّفته أنت أولًا.
        </p>
      </div>
      <div className="question-visual reveal reveal--2">
        <div className="question-visual__halo" aria-hidden="true" />
        <Image
          src="/illustrations/problem-solving-amico.svg"
          alt="رسم توضيحي للتفكير وحل المشكلة"
          width={690}
          height={690}
          priority
        />
        <StorysetCredit />
      </div>
    </SlideFrame>
  )
}

export function Slide04IdeaVsProduct() {
  const stages = [
    { label: 'الفكرة', text: 'أبغى منصة للمستشارين', icon: Compass },
    {
      label: 'المشكلة',
      text: 'الوصول إلى المستشار المناسب عملية مشتتة وغير منظمة.',
      icon: Search,
    },
    { label: 'المنتج', text: 'مكان واحد للبحث، الاختيار، والحجز.', icon: Target },
  ]

  return (
    <SlideFrame number={4} title="الفكرة لا تساوي المنتج" tone="dark" className="idea-product">
      <SlideTitle eyebrow="حوّل الفكرة إلى قرار" inverted>الفكرة ≠ المنتج</SlideTitle>
      <div className="idea-product__flow">
        {stages.map((stage, index) => (
          <section className={`idea-stage reveal reveal--${index + 1}`} key={stage.label}>
            <IconDisc icon={stage.icon} />
            <div>
              <span>{stage.label}</span>
              <p>{stage.text}</p>
            </div>
          </section>
        ))}
      </div>
      <blockquote className="idea-product__takeaway reveal reveal--4">
        لا تبدأ بالسؤال: <span>وش أبني؟</span>
        <br />ابدأ بالسؤال: <strong>وش المشكلة التي أحلها؟</strong>
      </blockquote>
    </SlideFrame>
  )
}

const consultants = [
  { label: 'مستشار أعمال', icon: BriefcaseBusiness, meta: 'نموذج العمل · الاستراتيجية' },
  { label: 'مستشار تقني', icon: Code2, meta: 'المنتج · البنية التقنية' },
  { label: 'مستشار مالي', icon: WalletCards, meta: 'التكاليف · التدفق المالي' },
]

export function Slide05Project() {
  return (
    <SlideFrame number={5} title="المشروع التطبيقي" className="project-slide">
      <div className="project-copy">
        <SlideTitle eyebrow="نطبّق على منتج واحد">المشروع التطبيقي</SlideTitle>
        <h2 className="project-name reveal reveal--2">مستشارك</h2>
        <p className="project-description reveal reveal--3">
          منصة تساعد أصحاب المشاريع على العثور على المستشار المناسب، معرفة تخصصه
          ومواعيده، وحجز جلسة معه من مكان واحد.
        </p>
        <div className="project-value reveal reveal--4">
          <CircleUserRound aria-hidden="true" />
          <span>بحث أوضح</span>
          <span>اختيار أسرع</span>
          <span>حجز منظّم</span>
        </div>
      </div>

      <div className="consultant-mockup reveal reveal--2" aria-label="نموذج واجهة منصة مستشارك">
        <div className="mockup-topbar">
          <div className="mockup-brand">مستشارك</div>
          <div className="mockup-search"><Search aria-hidden="true" /> ابحث بالتخصص</div>
          <div className="mockup-avatar"><CircleUserRound aria-hidden="true" /></div>
        </div>
        <div className="mockup-body">
          <div className="mockup-heading">
            <div>
              <span>اختر خبرتك</span>
              <h3>المستشارون المتاحون</h3>
            </div>
            <div className="mockup-filter">هذا الأسبوع <CalendarDays aria-hidden="true" /></div>
          </div>
          <div className="consultant-list">
            {consultants.map(({ label, icon: Icon, meta }, index) => (
              <article className="consultant-row" key={label}>
                <span className="consultant-avatar"><Icon aria-hidden="true" /></span>
                <div>
                  <h4>{label}</h4>
                  <p>{meta}</p>
                </div>
                <span className="consultant-time">{index === 0 ? '10:30' : index === 1 ? '12:00' : '14:30'}</span>
              </article>
            ))}
          </div>
        </div>
      </div>
    </SlideFrame>
  )
}
